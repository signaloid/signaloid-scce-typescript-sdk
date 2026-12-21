import { AxiosInstance } from "axios";
import { SuccessMessage } from "../types";
import {
	CreateSourceBuildRequest,
	CreateSourceBuildResponse,
	CreateRepositoryBuildRequest,
	CreateRepositoryBuildResponse,
	ListBuildTasksQueryParams,
	ListBuildsQueryParams,
	ListBuildsResponse,
	ListBuildsSummaryResponse,
	BuildDetails,
	BuildVariablesQueryParams,
	BuildVariablesResponse,
	Variable,
	BuildStatus,
	BuildBinaryResponse,
	BuildOutputs,
	UpdateBuildRequest,
} from "../types/builds";
import { ListBuildTasksResponse } from "../types/tasks";
import { RealtimeClient } from "../realtime/RealtimeClient";
import { AuthManager } from "../auth/AuthManager";
import { SdkError } from "../errors/SdkError";
import { ERROR_CODES } from "../errors/codes";
import { UsersManager } from "../users/UsersManager";
import { idToChannelName } from "../utils/channel";
import { paginationParams, serializeListParams, timeFilteredListParams, withLegacyStartKey } from "../utils/listParams";
import { listAllItems } from "../utils/paginate";
import type { ListAllOptions } from "../types/pagination";
import { parseStatusEvent } from "../utils/statusEvent";
import type { RealtimeEvent } from "../types/realtime";

export class BuildsManager {
	constructor(
		private readonly client: AxiosInstance,
		private readonly realtime: RealtimeClient,
		private readonly auth: AuthManager,
		private readonly users: UsersManager,
	) {}

	/**
	 * `discoverVars` must not be `true` for the `r7i` Core class: the API refuses it with 400.
	 *
	 * Fails with 403 when the Core's class or microarchitecture is not on the caller's tier, and
	 * with 429 (`API_TOO_MANY_REQUESTS`) when a build limit is reached. Branch on
	 * `SdkError.errorType`: `ConcurrencyLimitExceeded` clears once in-flight builds complete, so
	 * retry after `retryAfter` seconds. `BuildTimeLimitExceeded` does not clear until the billing
	 * period resets or the account is upgraded, so do not retry it.
	 *
	 * Fails with 413 (`API_PAYLOAD_TOO_LARGE`) when the Build is over 384 KB, counting its decoded
	 * source code, `ConfigMk`, `DataSources` and `TraceVariables`. Build larger sources from a
	 * connected Repository with `createFromRepository()` instead.
	 */
	public async createFromSourceCode(
		payload: CreateSourceBuildRequest,
		discoverVars?: boolean,
	): Promise<CreateSourceBuildResponse> {
		const config = discoverVars !== undefined ? { params: { DiscoverVariables: discoverVars } } : undefined;
		const response = await this.client.post<CreateSourceBuildResponse>(
			"/sourcecode/builds",
			payload,
			config,
		);
		return response.data;
	}

	/**
	 * `discoverVars` must not be `true` for the `r7i` Core class: the API refuses it with 400.
	 * For that class, the `TraceVariables` stored on the Repository are ignored.
	 *
	 * Fails with 403 and 429 as {@link createFromSourceCode} does.
	 */
	public async createFromRepository(
		repositoryID: string,
		payload?: CreateRepositoryBuildRequest,
		discoverVars?: boolean,
	): Promise<CreateRepositoryBuildResponse> {
		const url = `/repositories/${repositoryID}/builds`;
		const config = discoverVars !== undefined ? { params: { DiscoverVariables: discoverVars } } : undefined;

		const response = await this.client.post<CreateRepositoryBuildResponse>(url, payload, config);
		return response.data;
	}

	/** One page of Builds. See `cursor` for the next one. */
	public async list(options?: ListBuildsQueryParams): Promise<ListBuildsResponse> {
		const response = await this.client.get<ListBuildsResponse>("/builds", {
			params: timeFilteredListParams(options),
			paramsSerializer: serializeListParams,
		});
		return response.data;
	}

	/**
	 * List builds in the lightweight "no expand" mode. The backend returns
	 * only `{ BuildID, Owner, CreatedAt }` for each build, allowing a much
	 * larger page size (up to 500 vs 25 for the expanded `list()`).
	 *
	 * Use this when you only need to enumerate builds (e.g., to fan out status
	 * checks) and do not need the full `BuildDetails`.
	 */
	public async listSummary(options?: ListBuildsQueryParams): Promise<ListBuildsSummaryResponse> {
		const response = await this.client.get<ListBuildsSummaryResponse>("/builds", {
			params: { ...timeFilteredListParams(options), noexpand: true },
			paramsSerializer: serializeListParams,
		});
		return response.data;
	}

	public async getOne(buildID: string): Promise<BuildDetails> {
		const response = await this.client.get(`/builds/${buildID}`);
		return response.data;
	}

	public async updateOne(buildID: string, payload: UpdateBuildRequest): Promise<BuildDetails & SuccessMessage> {
		const response = await this.client.patch<BuildDetails & SuccessMessage>(`/builds/${buildID}`, payload);
		return response.data;
	}

	public async deleteOne(buildID: string): Promise<SuccessMessage> {
		const response = await this.client.delete<SuccessMessage>(`/builds/${buildID}`);
		return response.data;
	}

	public async cancel(buildID: string): Promise<SuccessMessage> {
		const response = await this.client.post<SuccessMessage>(`/builds/${buildID}/cancel`);
		return response.data;
	}

	public async getStatus(buildID: string): Promise<string> {
		return (await this.getOne(buildID)).Status;
	}

	/**
	 * One page of the Build's variables. See `cursor` for the next one. A string argument is the
	 * deprecated `startKey`.
	 */
	public async getVariables(
		buildID: string,
		options?: BuildVariablesQueryParams | string,
	): Promise<BuildVariablesResponse> {
		const response = await this.client.get<BuildVariablesResponse>(`/builds/${buildID}/variables`, {
			params: paginationParams(withLegacyStartKey(options)),
		});
		return response.data;
	}

	/** Every variable of the Build across all pages. */
	public async getAllVariables(
		buildID: string,
		options?: ListAllOptions<BuildVariablesQueryParams>,
	): Promise<Variable[]> {
		return listAllItems(
			(query) => this.getVariables(buildID, query),
			options,
			(page) => page.Variables,
		);
	}

	/** One page of a Build's Tasks. See `cursor` for the next one. */
	public async listTasks(buildID: string, options?: ListBuildTasksQueryParams): Promise<ListBuildTasksResponse> {
		const params = timeFilteredListParams(options);

		const response = await this.client.get<ListBuildTasksResponse>(`/builds/${buildID}/tasks`, { params });
		return response.data;
	}

	public async getOutputs(buildID: string): Promise<BuildOutputs> {
		const response = await this.client.get<BuildOutputs>(`/builds/${buildID}/outputs`);
		return response.data;
	}

	/** Only for builds on the C0-microSD, C0-microSD-plus and C0-SD Core classes. */
	public async getBinary(buildID: string): Promise<BuildBinaryResponse> {
		const response = await this.client.get<BuildBinaryResponse>(`/builds/${buildID}/binary`);
		return response.data;
	}

	/**
	 * @deprecated Use {@link waitForBuild} instead.
	 *
	 * This method is deprecated and will be removed in a future release.
	 */
	public async waitForBuildAndGetOutputs(
		buildID: string,
		options: { timeoutMs?: number; userId?: string } = {},
	): Promise<{ status: BuildStatus; outputs: any }> {
		const timeoutMs = options.timeoutMs ?? 60000;
		let userId: string | undefined = options.userId;

		if (!userId) {
			userId = await this.auth.getUserId().catch(() => undefined);
		}
		if (!userId) {
			userId = (await this.users.me()).UserID;
		}

		// The backend publishes to, and the realtime authorizer allows, only the channel named by the ID's suffix.
		const channel = await this.realtime.channel(`build-status/${idToChannelName(userId)}`).subscribe();
		let isResolved = false; // Prevent multiple resolutions

		try {
			return new Promise((resolve, reject) => {
				const cleanup = async () => {
					if (isResolved) return;
					isResolved = true;
					try {
						await channel.close();
					} catch (error) {
						// Silent cleanup failure
					}
				};

				const timeout = setTimeout(async () => {
					await cleanup();
					reject(
						new SdkError(
							ERROR_CODES.REALTIME_TIMEOUT,
							"Timed out waiting for build completion",
						),
					);
				}, timeoutMs);

				channel.on("message", async (msg) => {
					try {
						const { id: incomingId, status: incomingStatus } = parseStatusEvent(
							msg,
							"BuildID",
						);

						if (incomingId !== buildID) return;

						if (
							incomingStatus &&
							["Completed", "Cancelled", "Stopped"].includes(incomingStatus)
						) {
							if (isResolved) return;

							clearTimeout(timeout);
							await cleanup();

							try {
								const outputs = await this.getOutputs(buildID);
								resolve({
									status: incomingStatus as BuildStatus,
									outputs,
								});
							} catch (outputError) {
								reject(outputError);
							}
						}
					} catch (err) {
						if (isResolved) return;
						clearTimeout(timeout);
						await cleanup();
						reject(err);
					}
				});

				channel.on("error", async (err) => {
					if (isResolved) return;
					clearTimeout(timeout);
					await cleanup();
					reject(err);
				});
			});
		} catch (subscribeError) {
			// If subscription fails, still try to clean up
			try {
				channel.close();
			} catch {
				// Silent cleanup failure
			}
			throw subscribeError;
		}
	}

	/**
	 * Waits until the build reaches a final status, and returns it.
	 *
	 * Build status events go only to the owner's private `build-status` channel, whether or
	 * not the build is public. So the owner gets live events, while any other caller relies on
	 * the status check that runs every 10 seconds, as does the owner if subscribing fails.
	 *
	 * A Build that runs longer than its `MaxDurationSeconds` ends `Stopped`. To tell that apart
	 * from other stops, pass the result of `getOne()` to `getStopReason()`.
	 */
	public async waitForBuild(
		buildID: string,
		options: { timeoutSec?: number; userId?: string } = {},
	): Promise<string> {
		const isAliveIntervalSec = 10;
		const completeStatus = ["Completed", "Cancelled", "Stopped"];
		const timeoutSec = options.timeoutSec ?? 60;

		// One lookup gives the owner, which decides whether live events can arrive, and the
		// current status. Its errors, such as an invalid key or a missing build, propagate here
		// instead of turning into a timeout. getUserId() returns "" for an API key, so
		// users.me() fills in the ID there.
		const [build, userId] = await Promise.all([
			this.getOne(buildID),
			options.userId ||
				this.auth.getUserId().then(
					(id) =>
						id ||
						this.users
							.me()
							.then((user) => user.UserID)
							.catch(() => ""),
				),
		]);
		if (completeStatus.includes(build.Status)) {
			return build.Status;
		}

		// Subscription establishing can take up to 10sec.
		//  -> Therefore we will likely miss updates of quick builds.
		// Since we cannot make any assumptions we start checking in parallel (Promise.race())
		//  - If the channel is established and build is running likely everything will go fine (and fast)
		//  - If the build had finished we need to rely on the old .getStatus() to break out.
		// NOTE: there is an inherent *race condition*:
		//  1. getStatus() notices the build is still running
		//  2. While the channel is being established build finishes
		//  -> We do not get any updates, we get blocked and timeout
		// For several reasons updates might not come
		//  -> Therefore every N seconds we must check the state the old way.

		// Build status events go only to the owner's channel, so anyone else would wait on a
		// channel that never carries this build. A failed subscription falls back to polling.
		const channelPromise =
			userId && userId === build.Owner
				? this.realtime
						.channel(`build-status/${idToChannelName(userId)}`)
						.subscribe()
						.catch(() => undefined)
				: undefined;

		const getBuildDoneStatus = () =>
			this.getStatus(buildID).then(
				(status) => (completeStatus.includes(status) && status) || null,
				() => null,
			);

		const buildAlreadyDonePromise = getBuildDoneStatus();
		const potentialEndState = await Promise.race(
			channelPromise ? [channelPromise, buildAlreadyDonePromise] : [buildAlreadyDonePromise],
		);

		if (typeof potentialEndState === "string") {
			// oops, build is finished. Unsubscribe and return
			let channel = await channelPromise?.catch(() => {});
			channel?.close();
			return potentialEndState;
		}

		// Otherwise either (1) `endState` is null (still running/error) or (2) the channel finished first
		// Either way we need to immediately install handlers to not lose updates.
		// We can still check the result of buildAlreadyDonePromise after.
		let channel = await channelPromise;

		return new Promise((resolve, reject) => {
			let isDone = false;

			const timeout = setTimeout(async () => {
				if (isDone) return;
				isDone = true;
				cleanup();
				reject(new SdkError(ERROR_CODES.REALTIME_TIMEOUT, "Build waiting timeout"));
			}, timeoutSec * 1000);

			const regularChecks = setInterval(async () => {
				if (isDone) return;
				const endState = await getBuildDoneStatus();
				if (endState) {
					setComplete(true, endState);
				}
			}, isAliveIntervalSec * 1000);

			const messageHandler = async (msg: RealtimeEvent) => {
				const { id: incomingId, status: incomingStatus } = parseStatusEvent(msg, "BuildID");
				if (incomingId !== buildID) {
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
				channel?.close();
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

			channel?.on("message", messageHandler);
			channel?.on("error", errorHandler);

			// Also setComplete() if the original promise succeeds
			buildAlreadyDonePromise.then((finishedState) => {
				if (finishedState != null) {
					setComplete(true, finishedState);
				}
			});
		});
	}
}
