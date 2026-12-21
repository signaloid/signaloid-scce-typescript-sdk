import { AuthManager } from "../auth/AuthManager";
import { RealtimeClient } from "../realtime/RealtimeClient";
import { AuthOptions, ClientOptions } from "../types";
import { getDefaultEndpoints } from "../constants/endpoints";
import { BuildsManager } from "../builds/BuildsManager";
import axios from "axios";
import { RepositoriesManager } from "../repositories/RepositoryManager";
import { isGatewayErrorCode, SdkError } from "../errors/SdkError";
import { TasksManager } from "../tasks/TasksManager";
import { ERROR_CODES, STATUS_ERROR_CODES } from "../errors/codes";
import { CoresManager } from "../cores/CoresManager";
import { BucketsManager } from "../buckets/BucketsManager";
import { SamplesManager } from "../samples/SamplesManager";
import { FilesManager } from "../files/FilesManager";
import { PlottingManager } from "../plotting/PlottingManager";
import { DrivesManager } from "../drives/DrivesManager";
import { KeysManager } from "../keys/KeysManager";
import { UsersManager } from "../users/UsersManager";
import { SubscriptionsManager } from "../subscriptions/SubscriptionsManager";
import { GitHubManager } from "../github/GitHubManager";
import { HealthManager } from "../health/HealthManager";
import { WebhooksManager } from "../webhooks/WebhooksManager";
import { OrganizationsManager } from "../organizations/OrganizationsManager";
import { DatasourcesManager } from "../datasources/DatasourcesManager";
import { TiersManager } from "../tiers/TiersManager";
import { VersionsManager } from "../versions/VersionsManager";
import { requiresSession } from "./sessionOnlyRoutes";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const ASCTIME_DATE = /^(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun) ([A-Z][a-z]{2}) {1,2}(\d{1,2}) (\d{2}):(\d{2}):(\d{2}) (\d{4})$/;

// The obsolete `asctime` form of an HTTP date, such as "Sun Nov  6 08:49:37 1994", carries no zone
// but is UTC (RFC 9110). Date.parse would read it as local time, so it is built explicitly.
function parseAsctimeDate(value: string): number {
	const match = ASCTIME_DATE.exec(value);
	const month = match ? MONTHS.indexOf(match[1]) : -1;
	if (!match || month < 0) {
		return NaN;
	}
	const [, , day, hours, minutes, seconds, year] = match.map(Number);
	return Date.UTC(year, month, day, hours, minutes, seconds);
}

// Retry-After is either a number of seconds or an HTTP date (RFC 9110).
function parseRetryAfter(header: unknown): number | undefined {
	const value = typeof header === "string" ? header.trim() : "";
	if (/^\d+$/.test(value)) {
		return Number(value);
	}
	// The IMF-fixdate and RFC 850 forms end in "GMT"; requiring it keeps Date.parse from accepting
	// malformed values such as "-5" or "1e3".
	const date = value.endsWith("GMT") ? Date.parse(value) : parseAsctimeDate(value);
	return Number.isNaN(date) ? undefined : Math.max(0, Math.ceil((date - Date.now()) / 1000));
}

// A GET that gets 503 with Retry-After is retried this many times. The API sends that when the
// database was too busy to answer, so the same request should succeed shortly.
const MAX_BUSY_RETRIES = 3;
// A longer Retry-After is passed to the caller instead of waited out.
const MAX_BUSY_RETRY_AFTER_SECONDS = 30;

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export class SignaloidClient {
	public auth: AuthManager;
	public realtime: RealtimeClient;
	public publicRealtime: RealtimeClient;
	public builds: BuildsManager;
	public repositories: RepositoriesManager;
	public tasks: TasksManager;
	public cores: CoresManager;
	public buckets: BucketsManager;
	public samples: SamplesManager;
	public files: FilesManager;
	public plotting: PlottingManager;
	public drives: DrivesManager;
	public keys: KeysManager;
	public users: UsersManager;
	public subscriptions: SubscriptionsManager;
	public github: GitHubManager;
	public health: HealthManager;
	public webhooks: WebhooksManager;
	public organizations: OrganizationsManager;
	public datasources: DatasourcesManager;
	public tiers: TiersManager;
	public versions: VersionsManager;

	constructor(authOptions: AuthOptions, clientOptions?: Partial<ClientOptions>) {
		const endpoints = {
			...getDefaultEndpoints(),
			...(clientOptions?.overrideEndpoints || {}),
		};

		this.auth = new AuthManager(authOptions, {
			cognito: clientOptions?.cognito,
			manageAmplifyConfig: clientOptions?.manageAmplifyConfig,
		});

		const signaloidApiClient = axios.create({
			baseURL: endpoints.api,
			timeout: 10000 /* 10 seconds */,
			transitional: { clarifyTimeoutError: true },
		});

		// Auth compatibility interceptor
		signaloidApiClient.interceptors.request.use(async (config) => {
			const url = config.url || "";
			const method = config.method?.toUpperCase() || "GET";

			if (requiresSession(method, url) && !this.auth.isCompatibleWithDefaultAuth()) {
				throw new SdkError(
					ERROR_CODES.AUTH_UNSUPPORTED_METHOD,
					`${method} ${url} requires email/password or JWT authentication. API key authentication is not supported for this endpoint.`,
				);
			}

			// Add authorization header
			config.headers = config.headers || {};
			config.headers["Authorization"] = await this.auth.getAuthorizationHeader();
			return config;
		});

		// Retry a GET that got 503 with a short Retry-After. Registered before the sanitizer below,
		// so it sees the raw axios error, and a retry goes through every interceptor again.
		signaloidApiClient.interceptors.response.use(undefined, async (err) => {
			const config = err?.config;
			const isBusyGet =
				err?.response?.status === 503 && (config?.method ?? "get").toLowerCase() === "get";
			const retries: number = config?._busyRetries ?? 0;
			const retryAfter = isBusyGet
				? parseRetryAfter(err.response.headers?.["retry-after"])
				: undefined;
			if (
				retryAfter === undefined ||
				retryAfter > MAX_BUSY_RETRY_AFTER_SECONDS ||
				retries >= MAX_BUSY_RETRIES
			) {
				throw err;
			}
			config._busyRetries = retries + 1;
			await sleep(retryAfter * 1000);
			return signaloidApiClient(config);
		});

		// sanitize all errors
		signaloidApiClient.interceptors.response.use(
			(r) => r,
			async (err) => {
				const original = err.config as any;

				const status = err?.response?.status;
				const is401 = status === 401;
				const canRefresh = this.auth.getAuthMethod() === "email";

				if (is401 && canRefresh && !original?._retry) {
					original._retry = true;
					try {
						await this.auth.refreshTokens();

						// Inject the fresh Authorization header again
						original.headers = original.headers || {};
						original.headers["Authorization"] =
							await this.auth.getAuthorizationHeader();

						return signaloidApiClient(original);
					} catch (refreshErr) {
						// fall through to sanitizer below
					}
				}
				if (err.response) {
					const { status, data } = err.response;
					const body: { message?: string; error?: unknown; code?: unknown } =
						(typeof data === "object" && data) || {};
					const message = body.message || err.message;

					// For 5xx, the precise code is on err.status
					const code =
						typeof status === "number" && status >= 500 && status <= 599
							? ERROR_CODES.API_SERVER_ERROR
							: (STATUS_ERROR_CODES[status] ?? ERROR_CODES.API_FATAL);
					const errorType = typeof body.error === "string" ? body.error : undefined;
					const retryAfter = parseRetryAfter(err.response.headers?.["retry-after"]);
					const gatewayCode = isGatewayErrorCode(body.code) ? body.code : undefined;

					return Promise.reject(
						new SdkError(code, message, body, status, {
							errorType,
							retryAfter,
							gatewayCode,
						}),
					);
				}

				if (!axios.isAxiosError(err) || err.code === "ERR_CANCELED") {
					return Promise.reject(err);
				}

				const details = { code: err.code, message: err.message };
				return Promise.reject(
					err.code === "ETIMEDOUT"
						? new SdkError(
								ERROR_CODES.API_TIMEOUT,
								"The request took too long. Please try again.",
								details,
							)
						: new SdkError(
								ERROR_CODES.API_NETWORK_ERROR,
								"Could not connect to the server. Check your internet connection, then try again.",
								details,
							),
				);
			},
		);

		// Initialize managers
		this.users = new UsersManager(signaloidApiClient);
		this.realtime = new RealtimeClient(this.auth, endpoints.websocket, endpoints.host, clientOptions);
		this.publicRealtime = new RealtimeClient(
			this.auth,
			endpoints.publicWebsocket,
			endpoints.publicHost,
			clientOptions,
		);
		this.builds = new BuildsManager(signaloidApiClient, this.realtime, this.auth, this.users);
		this.repositories = new RepositoriesManager(signaloidApiClient);
		this.cores = new CoresManager(signaloidApiClient);
		this.buckets = new BucketsManager(signaloidApiClient);
		this.samples = new SamplesManager(signaloidApiClient);
		this.files = new FilesManager(signaloidApiClient);
		this.plotting = new PlottingManager(signaloidApiClient);
		this.drives = new DrivesManager(signaloidApiClient);
		this.keys = new KeysManager(signaloidApiClient);
		this.subscriptions = new SubscriptionsManager(signaloidApiClient);
		this.github = new GitHubManager(signaloidApiClient);
		this.health = new HealthManager(signaloidApiClient);
		this.webhooks = new WebhooksManager(signaloidApiClient);
		this.organizations = new OrganizationsManager(signaloidApiClient);
		this.tiers = new TiersManager(signaloidApiClient);
		this.versions = new VersionsManager(signaloidApiClient);
		this.datasources = new DatasourcesManager(this.auth, this.users);
		this.tasks = new TasksManager(
			signaloidApiClient,
			this.realtime,
			this.publicRealtime,
			this.auth,
			this.datasources,
			this.users,
		);
	}
}
