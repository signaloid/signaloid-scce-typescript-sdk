import http from "http";
import { AddressInfo } from "net";
import { createClient } from "./createClient";
import { SignaloidClient } from "./SignaloidClient";
import { ERROR_CODES } from "../errors/codes";
import { requiresSession } from "./sessionOnlyRoutes";

const SUBSCRIPTION = { Tier: "FreeTier", StartDate: null };

// A local server stands in for the API, so the auth check of the client runs without reaching it.
describe("SignaloidClient with an API key", () => {
	let server: http.Server;
	let client: SignaloidClient;
	let requests: string[] = [];

	beforeAll(async () => {
		server = http.createServer((req, res) => {
			requests.push(`${req.method} ${req.url}`);
			res.writeHead(200, { "Content-Type": "application/json" });
			res.end(JSON.stringify({ subscription: SUBSCRIPTION }));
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

	it("reads the subscription", async () => {
		await expect(client.subscriptions.get()).resolves.toEqual(SUBSCRIPTION);
		expect(requests).toEqual(["GET /subscriptions"]);
	});

	it("refuses to change the subscription without calling the API", async () => {
		await expect(client.subscriptions.update({ Tier: "ProTier" })).rejects.toMatchObject({
			code: ERROR_CODES.AUTH_UNSUPPORTED_METHOD,
		});
		expect(requests).toEqual([]);
	});
});

describe("requiresSession", () => {
	it.each([
		["PUT", "/subscriptions"],
		["put", "/subscriptions"],
		["PUT", "/subscriptions/"],
		["PUT", "/subscriptions?dryRun=true"],
	])("%s %s needs a signed-in session", (method, url) => {
		expect(requiresSession(method, url)).toBe(true);
	});

	it.each([
		["GET", "/subscriptions"],
		["PUT", "/subscriptions-preview"],
		["PUT", "/subscriptionsX"],
		["PUT", "/subscriptions/extra"],
		["PUT", "/users/usr_1/subscriptions"],
	])("%s %s takes an API key", (method, url) => {
		expect(requiresSession(method, url)).toBe(false);
	});
});
