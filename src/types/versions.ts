/** The versions of the Signaloid Cloud Compute Engine and of the SDK that its compute engine runs. */
export type VersionsResponse = {
	SCCE: {
		/** The SCCE release, such as "6.0.0". */
		Version: string;
		/** The commit the API was deployed from, or null when the deployment did not record one. */
		Commit: string | null;
	};
	/** Null until a compute engine deployment records which SDK it runs. */
	SDK: {
		/** The SDK release, such as "9.0.0". */
		Version: string;
	} | null;
};
