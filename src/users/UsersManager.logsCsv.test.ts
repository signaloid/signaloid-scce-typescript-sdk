import http from "http";
import { AddressInfo } from "net";
import { createClient } from "../client/createClient";
import { SignaloidClient } from "../client/SignaloidClient";

type CannedResponse = { status: number; headers: Record<string, string>; body: string };

const CSV = '"timestamp","eventType"\r\n"2026-12-15 10:00:00.000","SignIn"\r\n';

// A real HTTP exchange, so the text response, its headers and a JSON error go through axios and the interceptors.
describe("UsersManager.getLogsCsv", () => {
	let server: http.Server;
	let client: SignaloidClient;
	let canned: CannedResponse;
	let urls: string[] = [];

	beforeAll(async () => {
		server = http.createServer((req, res) => {
			urls.push(req.url ?? "");
			res.writeHead(canned.status, canned.headers);
			res.end(canned.body);
		});
		await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
		const { port } = server.address() as AddressInfo;
		client = createClient(
			{ method: "apiKey", key: "test-key" },
			{ overrideEndpoints: { api: `http://127.0.0.1:${port}` } },
		);
	});

	beforeEach(() => {
		urls = [];
	});

	afterAll(async () => {
		await new Promise<void>((resolve) => server.close(() => resolve()));
	});

	it("asks for format=csv with the getLogs options, and returns the CSV, its file name and the next cursor", async () => {
		canned = {
			status: 200,
			headers: {
				"Content-Type": "text/csv; charset=utf-8",
				"Content-Disposition":
					'attachment; filename="signaloid-activity-20261208T000000Z-20261215T000000Z.csv"',
				Link: '<https://api.signaloid.io/users/me/logs?limit=1&format=csv&cursor=abc%3D>; rel="next"',
			},
			body: CSV,
		};

		const page = await client.users.getLogsCsv("me", { limit: 1, action: ["CoreCreate", "CoreDelete"] });

		expect(page).toEqual({
			csv: CSV,
			filename: "signaloid-activity-20261208T000000Z-20261215T000000Z.csv",
			cursor: "abc=",
		});
		const query = new URL(urls[0], "http://localhost").searchParams;
		expect(query.get("format")).toBe("csv");
		expect(query.get("limit")).toBe("1");
		expect(query.get("action")).toBe("CoreCreate,CoreDelete");
	});

	it("has no cursor on the last page", async () => {
		canned = { status: 200, headers: { "Content-Type": "text/csv; charset=utf-8" }, body: CSV };

		const page = await client.users.getLogsCsv("me");

		expect(page.cursor).toBeUndefined();
		expect(page.csv).toBe(CSV);
	});

	it("refuses the JSON page of an API that ignores format=csv, instead of returning it as CSV", async () => {
		canned = {
			status: 200,
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ logs: [], totalResults: 0 }),
		};

		await expect(client.users.getLogsCsv("me")).rejects.toMatchObject({ code: "API_FEATURE_UNSUPPORTED" });
	});

	it("passes on the API's message of a JSON error", async () => {
		canned = {
			status: 400,
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ error: "Bad Request", message: "Logs can be searched back 30 days." }),
		};

		await expect(client.users.getLogsCsv("me", { startTime: 0 })).rejects.toMatchObject({
			message: "Logs can be searched back 30 days.",
		});
	});
});
