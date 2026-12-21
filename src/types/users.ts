import type { SuccessMessage } from ".";
import type { Tier, TierCapabilities } from "./tiers";
import type { CursorPaginatedResponse, CursorQueryParams } from "./pagination";
import type { AnonymizedIRConsent, ShareAnonymizedIRRequest } from "./consent";

export type UserPreferences = {
	UpdatedAt: number;
	Editor_Compilation_Flags?: string;
	Editor_Execution_Arguments?: string;
	Editor_Execution_CodeLanguage?: string;
	Editor_Execution_Core?: string;
	Editor_Execution_DataSources?: string;
	Editor_Layout?: string;
	Editor_Layout_VariableViewer?: string;
	Editor_SourceCode?: string;
	Editor_Theme?: string;
	Execution_DefaultCore?: string;
	Execution_DefaultDataSources?: string;
	Execution_DefaultReferenceCore?: string;
	[key: string]: any;
};

export type UserResourceUsage = {
	APIAccessCount: number;
	BucketCount: number;
	BuildTimeInMillisecondsCount: number;
	CloudStorageBytes: number;
	ConcurrentBuildCount: number;
	ConcurrentTaskCount: number;
	CoreCount: number;
	DataDriveCount: number;
	DataSourceCount: number;
	DynamicInstructionCount: number;
	ExecutionTimeInMillisecondsCount: number;
	KeyCount: number;
	PlotCount: number;
	RegistryStorageBytes: number;
	RepositoryCount: number;
	ResetsAt: number;
	AnchorDay?: number;
	TaskCount: number;
	UpdatedAt: number;
	[key: string]: any;
};

/** Onboarding flags, plus an `UpdatedAt` the server sets in Unix seconds. */
export type UserOnboardingState = Record<string, boolean | number>;

export type UserDetails = TierCapabilities & {
	Object: "User";
	UserID: string;
	Username: string; // Contains the email address
	CreatedAt: number;
	Preferences: UserPreferences;
	ResourceUsage: UserResourceUsage;
	OnboardingState?: UserOnboardingState;
	Role?: string | null;
	Industry?: string | null;
	Tier: Tier;
	/** Present only for a member of an organization. */
	OrganizationID?: string;
	/** Applies only to a user without an organization. */
	ShareAnonymizedIR?: AnonymizedIRConsent;
	[key: string]: any;
};

/** A closed set: the API refuses any other preference key with 400. */
export type UserPatchRequestPreferences = {
	Editor_Compilation_Flags?: string;
	Editor_Execution_Arguments?: string;
	Editor_Execution_CodeLanguage?: string;
	Editor_Execution_Core?: string;
	Editor_Execution_DataSources?: string;
	Editor_Layout?: string;
	Editor_Layout_VariableViewer?: string;
	Editor_SourceCode?: string;
	Editor_Theme?: string;
	Execution_DefaultCore?: string;
	Execution_DefaultDataSources?: string;
	Execution_DefaultReferenceCore?: string;
};

export type UserPatchRequest = {
	Preferences?: UserPatchRequestPreferences;
	// at most 50 keys, merged into the stored map
	OnboardingState?: Record<string, boolean>;
	// null clears the stored value, an omitted key leaves it unchanged
	Role?: string | null;
	Industry?: string | null;
	/** The API refuses it with 403 from a member of an organization. */
	ShareAnonymizedIR?: ShareAnonymizedIRRequest;
};

// the only preferences the API removes; it ignores any other ?remove= value
export type UserPatchRemovableField = "Editor_Execution_Core" | "Editor_Execution_DataSources";

export type UserUpdateResponsePreferences = {
	UpdatedAt: number;
	Editor_Compilation_Flags?: string;
	Editor_Execution_Arguments?: string;
	Editor_Execution_CodeLanguage?: string;
	Editor_Execution_Core?: string;
	Editor_Execution_DataSources?: string;
	Editor_Layout?: string;
	Editor_Layout_VariableViewer?: string;
	Editor_SourceCode?: string;
	Editor_Theme?: string;
	Execution_DefaultCore?: string;
	Execution_DefaultDataSources?: string;
	Execution_DefaultReferenceCore?: string;
	[key: string]: any;
};

export type UserUpdateResponse = {
	// the API returns only the attributes touched by the patch
	Preferences?: UserUpdateResponsePreferences;
	OnboardingState?: UserOnboardingState;
	Role?: string;
	Industry?: string;
	ShareAnonymizedIR?: AnonymizedIRConsent;
} & SuccessMessage;

/**
 * For a member of a branded organization without a customization of their own, the API builds
 * this object from the organization, so `Object` and `LogoURL` are absent and `Organizations`
 * holds the organization's branding key.
 */
export type UserCustomization = {
	Object?: "UserCustomization";
	UserID: string;
	LogoURL?: string;
	AtomicNetworks: string[];
	Organizations: string[];
};

/** Which logs `users.getLogs()` searches: account events, API calls, or both. */
export type UserLogSource = "console" | "api" | "all";

export type UserLogsQueryParams = CursorQueryParams & {
	/**
	 * Start of the window, as a Unix timestamp in milliseconds. Defaults to 7 days before its end,
	 * or 30 days ago when that is later. The logs can be searched back 30 days: an earlier
	 * `startTime` or `endTime` is refused with 400.
	 */
	startTime?: number;
	/** End of the window, as a Unix timestamp in milliseconds. Defaults to now. At most 30 days ago. */
	endTime?: number;
	/**
	 * Which logs to search. Defaults to `"console"`, the account events, unless `action` or
	 * `keyId` is set, in which case it defaults to the sources they can match. `action` and
	 * `keyId` also narrow `"all"`: with `keyId`, only API calls are searched. The API refuses
	 * filters that cannot match any entry together with 400, such as `source: "console"` with
	 * `keyId`, or `source: "api"` with only account-event actions.
	 */
	source?: UserLogSource;
	/**
	 * Only entries with one of these action names, such as `"RepositoryConnect"`.
	 * `users.getLogActions()` lists them. The API refuses an unknown name with 400.
	 */
	action?: string | string[];
	/** Only API calls made with the API key of this `KeyID`, as `keys.list()` returns it. */
	keyId?: string;
};

/**
 * An account event, such as a sign-in. Its `source` is `"console"`, and API deployments
 * from before API calls were logged leave it out. The API leaves out any field that has no
 * value, such as `city` when the location is not known.
 */
export type UserConsoleLogEntry = {
	source?: "console";
	timestamp: string;
	eventType: string;
	userName?: string;
	/**
	 * `"Pass"`, `"Fail"` or `"InProgress"`. A sign-in appears twice, first as `"InProgress"`,
	 * then, within a second, with its outcome.
	 */
	eventResponse?: string;
	ipAddress?: string;
	deviceName?: string;
	city?: string;
	country?: string;
};

/** A call to the API made by the user, with an API key or while signed in. */
export type UserApiLogEntry = {
	source: "api";
	/** When the call was made, in UTC, as `YYYY-MM-DD hh:mm:ss.sss`. */
	timestamp: string;
	/** The action name, as `users.getLogActions()` lists it, or `"ApiCall"` for a call that is not one of them. */
	eventType: string;
	/** `"Pass"` for a status from 200 to 399, `"Fail"` otherwise. */
	eventResponse: "Pass" | "Fail";
	httpMethod: string;
	/** The path of the method called, with path parameters by name, such as `/cores/{CoreID}`. */
	resourcePath: string;
	/** The HTTP status of the response, as a string. */
	status: string;
	/** The ID API Gateway gave the request, as in the response's `x-amzn-RequestId` header. Quote it to Signaloid support. */
	requestId?: string;
	/**
	 * Present only when API Gateway answered the call itself instead of the API: why, such as
	 * `"THROTTLED"`, `"QUOTA_EXCEEDED"`, `"BAD_REQUEST_BODY"` or `"INTEGRATION_TIMEOUT"`.
	 */
	errorType?: string;
	/** API Gateway's message, such as `"Too Many Requests"`. Present with `errorType`. */
	errorMessage?: string;
	/** `"apiKey"` for a call made with an API key, `"session"` for one made while signed in. */
	authType: "apiKey" | "session";
	/** The `KeyID` of the API key the call was made with. Present only when `authType` is `"apiKey"`. */
	keyId?: string;
	ipAddress?: string;
};

/** An entry of `users.getLogs()`. Check `source === "api"` to tell an API call from an account event. */
export type UserLogEntry = UserConsoleLogEntry | UserApiLogEntry;

export type UserLogQueryTimeRange = {
	startTime: number;
	endTime: number;
};

/** The filters `users.getLogs()` searched with, after the API applied its defaults. */
export type UserLogsFilters = {
	source: UserLogSource;
	/** The action names, sorted and separated by commas. */
	action?: string;
	keyId?: string;
};

/** A name that the entries of `users.getLogs()` have in `eventType`, and that its `action` option takes. */
export type UserLogAction = {
	name: string;
	source: Exclude<UserLogSource, "all">;
	description: string;
	/** API actions only. */
	method?: string;
	/** API actions only. The path, with path parameters by name, such as `/cores/{CoreID}`. */
	path?: string;
};

/** The action names of the logs. The list grows as Signaloid adds actions. */
export type UserLogActionsResponse = {
	actions: UserLogAction[];
	/** The `eventType` of an API call that is not one of the actions, such as a read. */
	otherApiCalls: { eventType: "ApiCall"; description: string };
};

/**
 * One page of `users.getLogsCsv()`: the same entries as `users.getLogs()` returns, as CSV. Every page
 * starts with the same header row, so drop it from each page after the first when joining them.
 */
export type UserLogsCsvPage = {
	/**
	 * A header row, then a row for each entry, newest first, with CRLF line ends. Every field of
	 * either source has a column, so a field an entry does not have is an empty cell. A value a
	 * spreadsheet would run as a formula starts with `'`.
	 */
	csv: string;
	/** The file name the API suggests, after the window searched. */
	filename?: string;
	/** Pass as `cursor`, with the same other options, for the next page. Absent on the last page. */
	cursor?: string;
};

/** Newest first. `Pagination.Links.Next` leads to the entries older than the last one here. */
export type UserLogsResponse = CursorPaginatedResponse & {
	logs: UserLogEntry[];
	queryTimeRange: UserLogQueryTimeRange;
	/** Absent from API deployments from before API calls were logged. */
	filters?: UserLogsFilters;
	totalResults: number;
};
