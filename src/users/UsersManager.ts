import { AxiosInstance } from "axios";
import { SuccessMessage } from "../types";
import {
	UserDetails,
	UserPatchRequest,
	UserPatchRemovableField,
	UserCustomization,
	UserLogsResponse,
	UserLogsCsvPage,
	UserLogsQueryParams,
	UserLogActionsResponse,
	UserUpdateResponse,
} from "../types/users";
import { paginationParams } from "../utils/listParams";
import { SdkError } from "../errors/SdkError";
import { ERROR_CODES } from "../errors/codes";

/**
 * Searching the API calls reads the whole API access log, which can take up to API Gateway's 29 s
 * limit, longer than the client's default timeout.
 */
export const LOGS_TIMEOUT_MS = 30_000;

/** The query parameters of `getLogs()` and `getLogsCsv()`. */
function logsParams(options: UserLogsQueryParams | undefined): Record<string, string | number> {
	const params = paginationParams(options);
	if (options?.startTime !== undefined) params.startTime = options.startTime;
	if (options?.endTime !== undefined) params.endTime = options.endTime;
	if (options?.source) params.source = options.source;
	// The API takes several actions as one comma-separated value.
	const action = [options?.action ?? []].flat().join(",");
	if (action) params.action = action;
	if (options?.keyId) params.keyId = options.keyId;
	return params;
}

function isJson(contentType: unknown): boolean {
	return typeof contentType === "string" && contentType.toLowerCase().startsWith("application/json");
}

function parseJson(data: unknown): unknown {
	try {
		return typeof data === "string" ? JSON.parse(data) : data;
	} catch {
		return data;
	}
}

export class UsersManager {
	constructor(private readonly client: AxiosInstance) {}

	public async getOne(userID: string): Promise<UserDetails> {
		const response = await this.client.get(`/users/${userID}`);
		return response.data;
	}

	public async me(): Promise<UserDetails> {
		const response = await this.client.get(`/users/me`);
		return response.data;
	}

	public async update(
		userID: string,
		payload: UserPatchRequest,
		options?: { remove?: UserPatchRemovableField[] },
	): Promise<UserUpdateResponse> {
		let params: URLSearchParams | undefined;
		if (options?.remove && options.remove.length > 0) {
			params = new URLSearchParams();
			for (const field of options.remove) {
				params.append("remove", field);
			}
		}
		const response = await this.client.patch(`/users/${userID}`, payload, {
			params,
		});
		return response.data;
	}

	public async getCustomization(userID: string): Promise<UserCustomization> {
		const response = await this.client.get(`/users/${userID}/customization`);
		return response.data;
	}

	/** The user's activity logs, newest first. `UserLogsQueryParams.source` says which logs it searches. */
	public async getLogs(userID: string, options?: UserLogsQueryParams): Promise<UserLogsResponse> {
		const response = await this.client.get(`/users/${userID}/logs`, {
			params: logsParams(options),
			timeout: LOGS_TIMEOUT_MS,
		});
		return response.data;
	}

	/**
	 * One page of `getLogs()` as CSV, for a spreadsheet or a download. Takes the same options, and
	 * its `cursor` leads to the next page, as the cursor of `getLogs()` does.
	 */
	public async getLogsCsv(userID: string, options?: UserLogsQueryParams): Promise<UserLogsCsvPage> {
		const response = await this.client.get<string>(`/users/${userID}/logs`, {
			params: { ...logsParams(options), format: "csv" },
			timeout: LOGS_TIMEOUT_MS,
			responseType: "text",
			// Errors are still JSON, which the error handling reads.
			transformResponse: [
				(data, headers) => (isJson(headers?.["content-type"]) ? parseJson(data) : data),
			],
		});
		// An API deployed before CSV export ignores `format` and sends a JSON page.
		if (
			!String(response.headers["content-type"] ?? "")
				.toLowerCase()
				.startsWith("text/csv")
		) {
			throw new SdkError(
				ERROR_CODES.API_FEATURE_UNSUPPORTED,
				"This Signaloid Cloud Compute Engine does not export logs as CSV. Use getLogs() instead.",
				undefined,
				response.status,
			);
		}
		const next = /<([^>]*)>;\s*rel="next"/.exec(String(response.headers["link"] ?? ""));
		const filename = /filename="([^"]*)"/.exec(String(response.headers["content-disposition"] ?? ""));
		return {
			csv: response.data,
			...(filename && { filename: filename[1] }),
			...(next && {
				cursor: new URL(next[1], "https://api.invalid").searchParams.get("cursor") ?? undefined,
			}),
		};
	}

	/** The action names that the entries of `getLogs()` have in `eventType`, and that its `action` option takes. */
	public async getLogActions(): Promise<UserLogActionsResponse> {
		const response = await this.client.get<UserLogActionsResponse>("/logs/actions");
		return response.data;
	}

	public async delete(userID: string): Promise<SuccessMessage> {
		const response = await this.client.delete(`/users/${userID}`);
		return response.data;
	}

	public async logoutAllSessions(userID: string): Promise<SuccessMessage> {
		const response = await this.client.post(`/users/${userID}/logout-all-sessions`);
		return response.data;
	}
}
