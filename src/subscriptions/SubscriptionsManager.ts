import { AxiosInstance } from "axios";
import { SubscriptionDetails, SubscriptionUpdateRequest, SubscriptionUpdateResponse } from "../types/subscriptions";

export class SubscriptionsManager {
	constructor(private readonly client: AxiosInstance) {}

	/** Reads the subscription, with a signed-in session or an API key. */
	public async get(): Promise<SubscriptionDetails> {
		const response = await this.client.get<{ subscription: SubscriptionDetails }>("/subscriptions");
		return response.data.subscription;
	}

	/** Changes the subscription. It takes a signed-in session, as the API refuses an API key with 403. */
	public async update(
		payload: SubscriptionUpdateRequest,
		options?: { freeTrialOption?: boolean },
	): Promise<SubscriptionUpdateResponse> {
		// The API treats any freeTrialOption value, including "false", as a free-trial request.
		const response = await this.client.put<SubscriptionUpdateResponse>("/subscriptions", payload, {
			params: options?.freeTrialOption === true ? { freeTrialOption: true } : undefined,
		});
		return response.data;
	}
}
