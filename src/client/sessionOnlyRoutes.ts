// The requests that take a signed-in session (email/password or JWT), as the API refuses an API key for them.
// GET /subscriptions takes an API key, and PUT /subscriptions does not.
const SESSION_ONLY_ROUTES: { path: string; methods: string[] }[] = [{ path: "/subscriptions", methods: ["PUT"] }];

/**
 * Whether the API refuses an API key for `method` on `url`. The path must be the route's own,
 * without its query string or a trailing slash, so that a route that only starts with it,
 * such as `/subscriptions-preview`, does not count.
 */
export function requiresSession(method: string, url: string): boolean {
	const path = url.split("?")[0].replace(/\/+$/, "");
	return SESSION_ONLY_ROUTES.some((route) => path === route.path && route.methods.includes(method.toUpperCase()));
}
