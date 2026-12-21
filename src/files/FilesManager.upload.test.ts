import http from "http";
import { AddressInfo } from "net";
import { createClient } from "../client/createClient";
import { SignaloidClient } from "../client/SignaloidClient";
import { ERROR_CODES } from "../errors/codes";

/**
 * Starts a local server that plays both the API and S3. `PUT /files/...` returns an `UploadURL` pointing back at
 * the server, and every other request goes to `onUpload` with the `size` the API was asked for.
 */
async function startFakeApi(
	onUpload: (size: string | null, req: http.IncomingMessage, res: http.ServerResponse) => void,
): Promise<{ client: SignaloidClient; close: () => Promise<void> }> {
	let size: string | null = null;
	const server = http.createServer((req, res) => {
		const url = new URL(req.url ?? "/", "http://localhost");
		if (url.pathname.startsWith("/files/")) {
			size = url.searchParams.get("size");
			res.writeHead(200, { "Content-Type": "application/json" });
			res.end(JSON.stringify({ UploadURL: `${base}/s3` }));
			return;
		}
		onUpload(size, req, res);
	});
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
	const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
	return {
		client: createClient({ method: "apiKey", key: "test-key" }, { overrideEndpoints: { api: base } }),
		close: () => new Promise((resolve) => server.close(() => resolve())),
	};
}

describe("FilesManager.upload to a presigned URL", () => {
	let api: Awaited<ReturnType<typeof startFakeApi>>;

	beforeAll(async () => {
		api = await startFakeApi((_size, _req, res) => {
			res.writeHead(403, { "Content-Type": "application/xml" });
			res.end("<Error><Code>AccessDenied</Code></Error>");
		});
	});

	afterAll(() => api.close());

	it("raises FILE_UPLOAD_FAILED without S3's status or axios's message on the error", async () => {
		const error = await api.client.files.upload("a.txt", "x").catch((e) => e);

		expect(error).toMatchObject({
			name: "SdkError",
			code: ERROR_CODES.FILE_UPLOAD_FAILED,
			status: undefined,
			message: "We could not upload the file. Please try again. If this issue persists, please contact Signaloid Support at developer-support@signaloid.com.",
			details: { status: 403, data: "<Error><Code>AccessDenied</Code></Error>" },
		});
		expect(error.details).not.toHaveProperty("message");
	});
});

describe("FilesManager.upload content types", () => {
	let api: Awaited<ReturnType<typeof startFakeApi>>;
	let uploads: { size: string | null; body: Buffer }[];

	beforeAll(async () => {
		api = await startFakeApi((size, req, res) => {
			const chunks: Uint8Array[] = [];
			req.on("data", (c) => chunks.push(c));
			req.on("end", () => {
				uploads.push({ size, body: Buffer.concat(chunks) });
				res.writeHead(200);
				res.end();
			});
		});
	});

	beforeEach(() => {
		uploads = [];
	});

	afterAll(() => api.close());

	it("uploads a string as its UTF-8 bytes", async () => {
		await api.client.files.upload("a.txt", "héllo");

		expect(uploads).toEqual([{ size: "6", body: Buffer.from("héllo") }]);
	});

	it("uploads a Node Buffer", async () => {
		await api.client.files.upload("a.bin", Buffer.from("hello"));

		expect(uploads).toEqual([{ size: "5", body: Buffer.from("hello") }]);
	});

	it("uploads only the viewed bytes of a typed array", async () => {
		const whole = new Uint8Array([0, 1, 2, 3, 4, 5]);
		await api.client.files.upload("a.bin", whole.subarray(2, 5));

		expect(uploads).toEqual([{ size: "3", body: Buffer.from([2, 3, 4]) }]);
	});

	it("uploads a typed array backed by a SharedArrayBuffer as bytes", async () => {
		const shared = new Uint8Array(new SharedArrayBuffer(4));
		shared.set([9, 8, 7, 6]);
		await api.client.files.upload("a.bin", shared);

		expect(uploads).toEqual([{ size: "4", body: Buffer.from([9, 8, 7, 6]) }]);
	});

	it("rejects an empty Buffer before calling the API", async () => {
		await expect(api.client.files.upload("a.bin", Buffer.alloc(0))).rejects.toThrow(
			"Cannot upload an empty file",
		);
		expect(uploads).toEqual([]);
	});
});
