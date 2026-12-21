import type { DrivePatchRequest, DriveRequest } from "../types/drives";

// Type-level checks. ts-jest fails the file if an expected error does not occur.
describe("Drive request types", () => {
	it("lets a new Drive list only data sources a Task can mount", () => {
		const valid: DriveRequest = {
			Name: "drive",
			DataSources: [
				{ Object: "DataSource", ResourceID: "bkt_1", ResourceType: "Bucket", Location: "sd0" },
			],
		};
		const drive = {
			Object: "DataSource",
			ResourceID: "drv_1",
			ResourceType: "Drive",
			Location: "",
		} as const;
		// @ts-expect-error A Drive cannot list another Drive.
		const nested: DriveRequest = { Name: "drive", DataSources: [drive] };
		expect([valid, nested]).toHaveLength(2);
	});

	it("lets an update send back any type, since the API keeps entries the Drive already holds", () => {
		const update: DrivePatchRequest = {
			DataSources: [
				{ Object: "DataSource", ResourceID: "drv_1", ResourceType: "Drive", Location: "" },
			],
		};
		expect(update.DataSources).toHaveLength(1);
	});
});
