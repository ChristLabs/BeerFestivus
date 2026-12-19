import { json, adminOk, normName, getAuth, deleteAuth } from "../lib/auth.mjs";

// Admin-only: POST { name } with the "x-admin-key" header.
// Removes the profile's PIN, which signs out every device using it and makes
// the name unclaimed again: the next person to open it sets a new PIN.
// The profile's wishlist, stamps and favorites are kept.

export default async (request) => {
	try {
		if (request.method !== "POST") return json(405, { ok: false, error: "Method Not Allowed" });
		const gate = adminOk(request);
		if (!gate.ok) return gate.res;

		const body = await request.json().catch(() => null);
		const name = normName(body?.name);
		if (!name) return json(400, { ok: false, error: "Missing name" });

		const had = !!(await getAuth(name));
		if (had) await deleteAuth(name);
		return json(200, { ok: true, name, reset: had });
	} catch (e) {
		console.error("admin-reset-pin error:", e);
		return json(500, { ok: false, error: "Server error" });
	}
};
