import { AxiosInstance } from "axios";
import { VersionsResponse } from "../types/versions";

export class VersionsManager {
	constructor(private readonly client: AxiosInstance) {}

	/** The SCCE version, and the SDK version its compute engine runs. */
	public async get(): Promise<VersionsResponse> {
		const response = await this.client.get<VersionsResponse>("/versions");
		return response.data;
	}
}
