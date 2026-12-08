/**
 * Consent to share the anonymized intermediate representation (IR) of builds with Signaloid.
 * Members of an organization follow its setting. A missing value means off.
 */
export type AnonymizedIRConsent = {
	Enabled: boolean;
	/** ISO 8601. */
	UpdatedAt: string;
	/** The user ID of whoever last changed the setting. */
	UpdatedBy: string;
};

/** The API sets `UpdatedAt` and `UpdatedBy` itself and refuses them in a request. */
export type ShareAnonymizedIRRequest = Pick<AnonymizedIRConsent, "Enabled">;
