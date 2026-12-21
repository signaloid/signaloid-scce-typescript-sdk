import type { PaginatedResponse, PaginationQueryParams } from "./pagination";
import { DataSource, MountableResourceType } from ".";

export type DriveDetails = {
	Object: "Drive";
	DriveID: string;
	Owner: string;
	CreatedAt: number;
	UpdatedAt: number;
	Name: string;
	DataSources: DataSource[];
};

/** A data source in a new Drive. Its type must be one a Task can mount, so a Drive cannot list another Drive. */
export type DriveDataSource = Omit<DataSource, "ResourceType"> & { ResourceType: MountableResourceType };

export type DriveRequest = {
	Name: string;
	DataSources: DriveDataSource[];
};

export type DrivePatchRequest = {
	Name?: string;
	/**
	 * Replaces the whole list. A data source must have a type a Task can mount, except one the
	 * Drive already holds unchanged (same ResourceID, ResourceType and Location), which may stay.
	 * So a Drive from `getOne()` can be sent back as it is.
	 */
	DataSources?: DataSource[];
};

export type ListDrivesQueryParams = PaginationQueryParams;

export type ListDrivesResponse = PaginatedResponse & {
	UserID: string;
	DriveIDs: string[];
	/** The number of Drives in this page. */
	Count: number;
};
