/** The codes of the errors API Gateway sends before a request reaches Signaloid's services */
const GATEWAY_ERROR_CODES = [
	"RouteNotFound",
	"Unauthenticated",
	"AccessDenied",
	"InvalidSignature",
	"InvalidRequestBody",
	"Throttled",
	"IntegrationTimeout",
	"RequestRejected",
	"GatewayError",
] as const;

export type GatewayErrorCode = (typeof GATEWAY_ERROR_CODES)[number];

export function isGatewayErrorCode(code: unknown): code is GatewayErrorCode {
	return GATEWAY_ERROR_CODES.includes(code as GatewayErrorCode);
}

export class SdkError extends Error {
	public code: string;
	public details?: unknown;
	public status?: number;
	/** The short error label the API sent, such as "ConcurrencyLimitExceeded", if any. */
	public errorType?: string;
	/** Seconds to wait before retrying, from the `Retry-After` header when the API sends one. */
	public retryAfter?: number;
	/**
	 * The code of an error API Gateway sent before the request reached Signaloid's services, such as "RouteNotFound"
	 * for a method and path that no endpoint has. An API deployed before these codes sends none, so a missing code does
	 * not tell which side sent the error.
	 */
	public gatewayCode?: GatewayErrorCode;

	constructor(
		code: string,
		message: string,
		details?: unknown,
		status?: number,
		extras?: { errorType?: string; retryAfter?: number; gatewayCode?: GatewayErrorCode },
	) {
		super(message);
		this.code = code;
		this.details = details;
		this.status = status;
		this.errorType = extras?.errorType;
		this.retryAfter = extras?.retryAfter;
		this.gatewayCode = extras?.gatewayCode;
		this.name = "SdkError";
	}
}
