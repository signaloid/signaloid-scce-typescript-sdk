import { OrganizationsManager } from "./OrganizationsManager";
import { OrganizationDetails, UpdateOrganizationRequest } from "../types/organizations";
import { stubPatchClient } from "../utils/testPages";

const ORGANIZATION_ID = "org_1";

describe("OrganizationsManager.update", () => {
	it.each<[string, UpdateOrganizationRequest]>([
		["the new name", { Name: "Renamed" }],
		["the anonymized IR consent", { ShareAnonymizedIR: { Enabled: true } }],
	])("sends %s to PATCH /organizations/{OrganizationID}", async (_, payload) => {
		const { client, patch } = stubPatchClient({ OrganizationID: ORGANIZATION_ID } as OrganizationDetails);

		await new OrganizationsManager(client).update(ORGANIZATION_ID, payload);

		expect(patch).toHaveBeenCalledWith(`/organizations/${ORGANIZATION_ID}`, payload);
	});

	it("returns the organization the API sends back", async () => {
		const updated = { OrganizationID: ORGANIZATION_ID, Name: "Renamed" } as OrganizationDetails;
		const { client } = stubPatchClient(updated);

		await expect(
			new OrganizationsManager(client).update(ORGANIZATION_ID, { Name: "Renamed" }),
		).resolves.toBe(updated);
	});
});
