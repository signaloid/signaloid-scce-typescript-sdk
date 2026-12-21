import http from "http";
import { AddressInfo } from "net";
import { createClient } from "../client/createClient";
import { SignaloidClient } from "../client/SignaloidClient";
import { VersionsResponse } from "../types/versions";

// A local server stands in for the API, as GET /versions is not deployed everywhere yet.
describe("VersionsManager", () => {
	let server: http.Server;
	let client: SignaloidClient;
	let body: VersionsResponse;
	let requests: string[] = [];

	beforeAll(async () => {
		server = http.createServer((req, res) => {
			requests.push(`${req.method} ${req.url} ${req.headers.authorization}`);
			res.writeHead(200, { "Content-Type": "application/json" });
			res.end(JSON.stringify(body));
		});
		await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
		const { port } = server.address() as AddressInfo;
		client = createClient(
			{ method: "apiKey", key: "test-key" },
			{ overrideEndpoints: { api: `http://127.0.0.1:${port}` } },
		);
	});

	beforeEach(() => {
		requests = [];
	});

	afterAll(async () => {
		await new Promise((resolve) => server.close(resolve));
	});

	it("gets the versions with the API key", async () => {
		body = { SCCE: { Version: "6.0.0", Commit: "da28448e" }, SDK: { Version: "9.0.0" } };

		await expect(client.versions.get()).resolves.toEqual(body);
		expect(requests).toEqual(["GET /versions test-key"]);
	});

	it("returns a null SDK and Commit when they were not recorded", async () => {
		body = { SCCE: { Version: "6.0.0", Commit: null }, SDK: null };

		await expect(client.versions.get()).resolves.toEqual(body);
	});
});
