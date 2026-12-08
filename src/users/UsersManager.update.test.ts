import { UsersManager } from "./UsersManager";
import { UserPatchRequest, UserUpdateResponse } from "../types/users";
import { stubPatchClient } from "../utils/testPages";

const USER_ID = "me";
const PAYLOAD: UserPatchRequest = { ShareAnonymizedIR: { Enabled: true } };

describe("UsersManager.update", () => {
	it("sends the anonymized IR consent to PATCH /users/{UserID}", async () => {
		const { client, patch } = stubPatchClient<UserUpdateResponse>({ message: "Done successfully." });

		await new UsersManager(client).update(USER_ID, PAYLOAD);

		expect(patch).toHaveBeenCalledWith(`/users/${USER_ID}`, PAYLOAD, { params: undefined });
	});

	it("returns the consent the API sends back", async () => {
		const updated: UserUpdateResponse = {
			message: "Done successfully.",
			ShareAnonymizedIR: {
				Enabled: true,
				UpdatedAt: "2026-11-09T12:00:00Z",
				UpdatedBy: "user_1",
			},
		};
		const { client } = stubPatchClient(updated);

		await expect(new UsersManager(client).update(USER_ID, PAYLOAD)).resolves.toBe(updated);
	});
});
