import { AxiosInstance } from "axios";
import { TasksManager } from "./TasksManager";
import type { TaskDataSource } from "../types/tasks";

const CLOUD_STORAGE: TaskDataSource = { ResourceID: "res_storage", ResourceType: "SignaloidCloudStorage" };

describe("TasksManager.createTask", () => {
	it("keeps MaxDurationSeconds when it adds Signaloid Cloud Storage", async () => {
		const post = jest.fn(async () => ({ data: { TaskID: "tsk_1" } }));
		const datasources = { getSignaloidCloudStorage: async () => CLOUD_STORAGE };
		const tasks = new TasksManager(
			{ post } as unknown as AxiosInstance,
			{} as never,
			{} as never,
			{} as never,
			datasources as never,
			{} as never,
		);

		await tasks.createTask("bld_1", { MaxDurationSeconds: 90 }, { useSignaloidCloudStorage: true });

		expect(post).toHaveBeenCalledWith("/builds/bld_1/tasks", {
			MaxDurationSeconds: 90,
			DataSources: [CLOUD_STORAGE],
		});
	});
});

describe("TasksManager.createPublicTask", () => {
	const tasksWith = (post: jest.Mock) =>
		new TasksManager(
			{ post } as unknown as AxiosInstance,
			{} as never,
			{} as never,
			{} as never,
			{} as never,
			{} as never,
		);

	it("posts to the public route, with an empty body when there is no payload", async () => {
		const post = jest.fn(async () => ({ data: { TaskID: "tsk_1" } }));
		await tasksWith(post).createPublicTask("bld_1");
		expect(post).toHaveBeenCalledWith("/builds/bld_1/tasks/public", {});
	});

	it("does not let the payload set DataSources, which the API refuses on this route", async () => {
		const post = jest.fn(async () => ({ data: { TaskID: "tsk_1" } }));
		// @ts-expect-error A public Task mounts only the Build's default data sources.
		await tasksWith(post).createPublicTask("bld_1", { DataSources: [CLOUD_STORAGE] });
		await tasksWith(post).createPublicTask("bld_1", { Arguments: "-x", MaxDurationSeconds: 60 });
		expect(post).toHaveBeenLastCalledWith("/builds/bld_1/tasks/public", {
			Arguments: "-x",
			MaxDurationSeconds: 60,
		});
	});
});
