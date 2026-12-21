import { AxiosInstance } from "axios";
import { SuccessMessage } from "../types";
import {
	CreateTaskResponse,
	ListTasksQueryParams,
	ListTasksResponse,
	ListTasksSummaryResponse,
	TaskDetail,
	TaskOutputs,
	OutputStream,
	CreateTaskRequest,
	CreatePublicTaskRequest,
} from "../types/tasks";
import { AuthManager } from "../auth/AuthManager";
import { RealtimeClient } from "../realtime/RealtimeClient";
import { SdkError } from "../errors/SdkError";
import { ERROR_CODES } from "../errors/codes";
import { DatasourcesManager } from "../datasources/DatasourcesManager";
import { UsersManager } from "../users/UsersManager";
import { idToChannelName } from "../utils/channel";
import { serializeListParams, timeFilteredListParams } from "../utils/listParams";
import { parseStatusEvent } from "../utils/statusEvent";
import type { RealtimeEvent } from "../types/realtime";

export class TasksManager {
	constructor(
		private readonly client: AxiosInstance,
		private readonly realtime: RealtimeClient,
		private readonly publicRealtime: RealtimeClient,
		private readonly auth: AuthManager,
		private readonly datasources: DatasourcesManager,
		private readonly users: UsersManager,
	) {}

	/**
	 * The API refuses with 400 a Task on a build of the C0-microSD, C0-microSD-plus or C0-SD Core
	 * classes. Run those builds on the matching Compute Module, after `builds.getBinary()`.
	 */
	public async createTask(
		buildID: string,
		payload: CreateTaskRequest,
		options?: { useSignaloidCloudStorage: boolean },
	): Promise<CreateTaskResponse> {
		if (options?.useSignaloidCloudStorage) {
			const signaloidCloudStorage = await this.datasources.getSignaloidCloudStorage();
			payload = {
				...payload,
				DataSources: [...(payload?.DataSources || []), signaloidCloudStorage],
			};
		}
		const response = await this.client.post(`/builds/${buildID}/tasks`, payload);
		return response.data;
	}

	public async list(options?: ListTasksQueryParams): Promise<ListTasksResponse> {
		const response = await this.client.get<ListTasksResponse>("/tasks", {
			params: this.buildListParams(options),
			paramsSerializer: serializeListParams,
		});
		return response.data;
	}

	public async listSummary(options?: Omit<ListTasksQueryParams, "noexpand">): Promise<ListTasksSummaryResponse> {
		const response = await this.client.get<ListTasksSummaryResponse>("/tasks", {
			params: this.buildListParams({ ...options, noexpand: true }),
			paramsSerializer: serializeListParams,
		});
		return response.data;
	}

	private buildListParams(options?: ListTasksQueryParams): Record<string, any> {
		const params: Record<string, any> = timeFilteredListParams(options);
		if (options?.noexpand) params.noexpand = "true";
		return params;
	}

	public async getOne(taskID: string): Promise<TaskDetail> {
		const response = await this.client.get(`/tasks/${taskID}`);
		return response.data;
	}

	public async deleteOne(taskID: string): Promise<SuccessMessage> {
		const response = await this.client.delete<SuccessMessage>(`/tasks/${taskID}`);
		return response.data;
	}

	public async cancel(taskID: string): Promise<SuccessMessage> {
		const response = await this.client.post<SuccessMessage>(`/tasks/${taskID}/cancel`);
		return response.data;
	}

	public async getStatus(taskID: string): Promise<string> {
		return (await this.getOne(taskID)).Status;
	}

	/**
	 * Waits until the task reaches a final status, and returns it. A Task that runs longer than
	 * its `MaxDurationSeconds` ends `Stopped`. To tell that apart from other stops, pass the
	 * result of `getOne()` to `getStopReason()`.
	 */
	public async waitForTask(
		taskID: string,
		options: { timeoutSec?: number; userId?: string; isPublic?: boolean } = {},
	): Promise<string> {
		const isAliveIntervalSec = 10;
		const completeStatus = ["Completed", "Cancelled", "Stopped"];
		const timeoutSec = options.timeoutSec ?? 60;

		let isPublic = options.isPublic;
		if (isPublic === undefined) {
			try {
				isPublic = (await this.getOne(taskID)).IsPublic ?? false;
			} catch (err) {
				// Only treat 404 as non-public; other errors must propagate so we do not subscribe to the wrong real-time channel.
				if (err instanceof SdkError && err.code === ERROR_CODES.API_NOT_FOUND) {
					isPublic = false;
				} else {
					throw err;
				}
			}
		}

		const realtime = isPublic ? this.publicRealtime : this.realtime;
		const channelName = isPublic
			? `public-task-status/${idToChannelName(taskID)}`
			: `task-status/${idToChannelName(options.userId || (await this.auth.getUserId()) || (await this.users.me()).UserID)}`;

		// Subscription establishing can take up to 10sec.
		//  -> Therefore we will likely miss updates of quick tasks.
		// Since we cannot make any assumptions we start checking in parallel (Promise.race())
		//  - If the channel is established and task is running likely everything will go fine (and fast)
		//  - If the task had finished we need to rely on the old .getStatus() to break out.
		// NOTE: there is an inherent *race condition*:
		//  1. getStatus() notices the task is still running
		//  2. While the channel is being established task finishes
		//  -> We do not get any updates, we get blocked and timeout
		// For several reasons updates might not come
		//  -> Therefore every N seconds we must check the state the old way.

		const channelPromise = realtime.channel(channelName).subscribe();

		const getTaskDoneStatus = () =>
			this.getStatus(taskID).then(
				(status) => (completeStatus.includes(status) && status) || null,
				() => null,
			);

		const taskAlreadyDonePromise = getTaskDoneStatus();
		const potentialEndState = await Promise.race([channelPromise, taskAlreadyDonePromise]);

		if (typeof potentialEndState === "string") {
			// oops, task is finished. Unsubscribe and return
			let channel = await channelPromise.catch(() => {});
			channel?.close();
			return potentialEndState;
		}

		// Otherwise either (1) `endState` is null (still running/error) or (2) the channel finished first
		// Either way we need to immediately install handlers to not lose updates.
		// We can still check the result of taskAlreadyDonePromise after.
		let channel = await channelPromise;

		return new Promise((resolve, reject) => {
			let isDone = false;

			const timeout = setTimeout(async () => {
				if (isDone) return;
				isDone = true;
				cleanup();
				reject(new SdkError(ERROR_CODES.REALTIME_TIMEOUT, "Task waiting timeout"));
			}, timeoutSec * 1000);

			const regularChecks = setInterval(async () => {
				if (isDone) return;
				const endState = await getTaskDoneStatus();
				if (endState) {
					setComplete(true, endState);
				}
			}, isAliveIntervalSec * 1000);

			const messageHandler = async (msg: RealtimeEvent) => {
				const { id: incomingId, status: incomingStatus } = parseStatusEvent(msg, "TaskID");
				if (incomingId !== taskID) {
					return;
				}
				if (incomingStatus && completeStatus.includes(incomingStatus)) {
					await setComplete(true, incomingStatus);
				}
			};

			const errorHandler = async (err: any) => {
				await setComplete(false, err?.message || err);
			};

			const cleanup = () => {
				clearTimeout(timeout);
				clearInterval(regularChecks);
				channel.close();
			};

			const setComplete = async (ok: boolean, msg: string) => {
				if (isDone) {
					return;
				}
				isDone = true;
				cleanup();
				if (ok) {
					resolve(msg);
				} else {
					reject(new SdkError(ERROR_CODES.API_SERVER_ERROR, msg));
				}
			};

			channel.on("message", messageHandler);
			channel.on("error", errorHandler);

			// Also setComplete() if the original promise succeeds
			taskAlreadyDonePromise.then((finishedState) => {
				if (finishedState != null) {
					setComplete(true, finishedState);
				}
			});
		});
	}

	public async getOutputURLs(taskID: string): Promise<TaskOutputs> {
		const response = await this.client.get(`/tasks/${taskID}/outputs`);
		return response.data;
	}

	/**
	 * Return the selected output to the user. The backend will serve cached data if available.
	 * Set the `skipCache` option to `true` to force a fresh read from S3, bypassing the DynamoDB output cache.
	 */
	public async getOutput(
		taskID: string,
		outStream: OutputStream,
		options?: { skipCache?: boolean },
	): Promise<string> {
		const params: Record<string, string> = {};
		if (options?.skipCache) {
			params.skipCache = "true";
		}
		const response = await this.client.get(`/tasks/${taskID}/output/${outStream}`, {
			params,
			responseType: "text",
			transformResponse: [(d) => d],
		});
		return response.data;
	}

	public async getPublic(taskID: string): Promise<TaskDetail> {
		const response = await this.client.get<TaskDetail>(`/tasks/${taskID}/public`);
		return response.data;
	}

	public async getPublicOutputURLs(taskID: string): Promise<TaskOutputs> {
		const response = await this.client.get<TaskOutputs>(`/tasks/${taskID}/outputs/public`);
		return response.data;
	}

	/**
	 * Creates a Task on a public Build, without authentication. The Task runs as the Build's owner
	 * and mounts only the Build's default data sources, so the payload cannot set `DataSources`.
	 */
	public async createPublicTask(
		buildID: string,
		payload: CreatePublicTaskRequest = {},
	): Promise<CreateTaskResponse> {
		const response = await this.client.post<CreateTaskResponse>(`/builds/${buildID}/tasks/public`, payload);
		return response.data;
	}
}
