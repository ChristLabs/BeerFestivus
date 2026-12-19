import { getStore } from "@netlify/blobs";
import { adminOk, claimedNames } from "../lib/auth.mjs";

// Admin-only: returns every saved profile.
// Requires the ADMIN_KEY environment variable (set it in Netlify > Site
// configuration > Environment variables) and a matching "x-admin-key" header.
// If ADMIN_KEY isn't set, this endpoint refuses every request.

function json(status, body) {
	return new Response(JSON.stringify(body), {
		status,
		headers: {
			"Content-Type": "application/json",
			"Cache-Control": "no-store",
		},
	});
}

function trueKeys(obj) {
	if (!obj || typeof obj !== "object") return [];
	return Object.entries(obj).filter(([k, v]) => v === true && String(k).trim()).map(([k]) => String(k).trim());
}

export default async (request) => {
	try {
		if (request.method !== "GET") {
			return json(405, { ok: false, error: "Method Not Allowed" });
		}

		const gate = adminOk(request);
		if (!gate.ok) return gate.res;

		const store = getStore("beerfest");
		const [{ blobs }, claimed] = await Promise.all([store.list({ prefix: "profiles/" }), claimedNames()]);

		const profiles = await Promise.all(blobs.map(async ({ key }) => {
			const data = await store.get(key, { type: "json", consistency: "strong" }).catch(() => null);
			const name = key.replace(/^profiles\//, "").replace(/\.json$/, "");
			return {
				name,
				hasPin: claimed.has(name),
				updatedAt: data?.updatedAt ?? null,
				wishlist: trueKeys(data?.wishlist),
				stamped: trueKeys(data?.drank),
				favorites: trueKeys(data?.favorites),
			};
		}));

		profiles.sort((a, b) => String(b.updatedAt || "").localeCompare(String(a.updatedAt || "")));
		return json(200, { ok: true, count: profiles.length, profiles });
	} catch (e) {
		console.error("profiles-list error:", e);
		return json(500, { ok: false, error: "Server error", hint: e?.message || String(e) });
	}
};
