import axios, { AxiosInstance } from "axios";
import {
	FileItem,
	FileListItem,
	ListFilesResponse,
	ListFilesQueryParams,
	UploadFileResponse,
	CreateDirectoryResponse,
	DeleteFileResponse,
} from "../types/files";
import { paginationParams } from "../utils/listParams";
import { listAllItems } from "../utils/paginate";
import type { ListAllOptions } from "../types/pagination";
import { SdkError } from "../errors/SdkError";
import { ERROR_CODES } from "../errors/codes";

export function encodeStoragePath(path: string): string {
	return path.split("/").map(encodeURIComponent).join("/");
}

/** Converts upload content into a body that axios sends byte for byte. */
function toUploadBody(content: Blob | ArrayBuffer | ArrayBufferView | string): Blob | ArrayBuffer | ArrayBufferView {
	if (typeof content === "string") {
		return new Blob([content]); // Its size is the UTF-8 byte length.
	}
	if (content instanceof Blob || content instanceof ArrayBuffer) {
		return content;
	}
	if (ArrayBuffer.isView(content)) {
		return viewedBytes(content);
	}
	throw new Error("Unsupported content type");
}

/**
 * axios sends a Node `Buffer`'s own bytes, but a typed array's whole underlying buffer, and it serializes a
 * `SharedArrayBuffer` as JSON. So pass exactly the viewed bytes, copying them only when there is no other way.
 */
function viewedBytes(view: ArrayBufferView): ArrayBuffer | ArrayBufferView {
	if (typeof Buffer !== "undefined") {
		// A Buffer over the same memory: no copy, and it also accepts a SharedArrayBuffer.
		return Buffer.from(view.buffer, view.byteOffset, view.byteLength);
	}
	if (view.buffer instanceof ArrayBuffer && view.byteOffset === 0 && view.byteLength === view.buffer.byteLength) {
		return view.buffer;
	}
	return new Uint8Array(view.buffer, view.byteOffset, view.byteLength).slice().buffer;
}

export class FilesManager {
	constructor(private readonly client: AxiosInstance) {}

	/** One page of Files. See `cursor` for the next one. */
	public async list(options?: ListFilesQueryParams): Promise<ListFilesResponse> {
		const params = paginationParams(options);
		if (options?.path) {
			params.path = options.path;
		}

		const response = await this.client.get("/files", { params });
		return response.data;
	}

	/** Every File under `path` across all pages, read 100 per page unless `limit` says otherwise. */
	public async listAll(options?: ListAllOptions<ListFilesQueryParams>): Promise<FileListItem[]> {
		return listAllItems(
			(query) => this.list(query),
			options,
			(page) => page.Files,
		);
	}

	/**
	 * Gets a File's metadata.
	 *
	 * With `download` set, the API returns a JSON body that includes a presigned `DownloadURL`,
	 * valid for 900 seconds. That body is returned unparsed: in browsers it is a `Blob`, and in
	 * Node it is a string. Parse it to read `DownloadURL`, for example
	 * `JSON.parse(String(await client.files.get(path, true)))` in Node.
	 */
	public async get(path: string, download?: false): Promise<FileItem>;
	public async get(path: string, download: true): Promise<Blob | string>;
	public async get(path: string, download?: boolean): Promise<FileItem | Blob | string>;
	public async get(path: string, download?: boolean): Promise<FileItem | Blob | string> {
		const params: Record<string, string> = {};
		if (download) {
			params.download = "true";
		}

		const response = await this.client.get(`/files/${encodeStoragePath(path)}`, {
			params,
			...(download && { responseType: "blob" }),
		});
		return response.data;
	}

	/**
	 * Uploads `content` to `path`. `content` may be a string, a `File` or `Blob`, an `ArrayBuffer`,
	 * or a typed array such as a `Uint8Array` or a Node `Buffer`. It must be at least 1 byte long.
	 */
	public async upload(
		path: string,
		content: File | Blob | ArrayBuffer | ArrayBufferView | string,
	): Promise<{ message: string }> {
		const body = toUploadBody(content);
		const size = body instanceof Blob ? body.size : body.byteLength;
		if (size === 0) {
			throw new Error("Cannot upload an empty file: the API requires at least 1 byte");
		}

		const params: Record<string, string> = {
			size: size.toString(),
		};

		// Get presigned URL from API
		const response = await this.client.put(`/files/${encodeStoragePath(path)}`, null, { params });
		const uploadData = response.data as UploadFileResponse;

		// Without a presigned URL nothing has been uploaded, so fail rather than report success.
		if (!uploadData.UploadURL) {
			throw new Error("The API did not return an UploadURL for the file upload");
		}

		// Upload to the presigned URL. axios rejects on a non-2xx status.
		try {
			await axios.put(uploadData.UploadURL, body, {
				headers: {
					"Content-Type": "application/octet-stream",
				},
			});
		} catch (err) {
			throw new SdkError(
				ERROR_CODES.FILE_UPLOAD_FAILED,
				"We could not upload the file. Please try again. If this issue persists, please contact Signaloid Support at developer-support@signaloid.com.",
				axios.isAxiosError(err)
					? {
							code: err.code,
							status: err.response?.status,
							data: err.response?.data,
						}
					: err,
			);
		}

		return { message: "File uploaded successfully" };
	}

	public async createDirectory(path: string): Promise<CreateDirectoryResponse> {
		const params: Record<string, string> = {
			directory: "true",
		};

		const response = await this.client.put(`/files/${encodeStoragePath(path)}`, null, { params });
		return response.data;
	}

	public async delete(
		path: string,
		options?: { recursive?: boolean; directory?: boolean },
	): Promise<DeleteFileResponse> {
		const params: Record<string, string> = {};
		if (options?.recursive) {
			params.recursive = "true";
		}
		if (options?.directory) {
			params.directory = "true";
		}

		const response = await this.client.delete(`/files/${encodeStoragePath(path)}`, { params });
		return response.data;
	}
}
