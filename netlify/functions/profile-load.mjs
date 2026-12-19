import { getStore } from "@netlify/blobs";
import { canAccess, normName, pinRequired } from "../lib/auth.mjs";

function json(status, body) {
	return new Response(JSON.stringify(body), {
		status,
		headers: {
			"Content-Type": "application/json",
			"Cache-Control": "no-store",
		},
	});
}

function normalizeBoolMapKeys(obj) {
	const out = {};
	if (!obj || typeof obj !== "object") return out;

	for (const [k, v] of Object.entries(obj)) {
		const key = String(k ?? "").trim();
		if (key && v === true) out[key] = true;
	}
	return out;
}

function normalizeOrder(list) {
	if (!Array.isArray(list)) return [];
	return [...new Set(list.map(x => String(x ?? "").trim()).filter(Boolean))].slice(0, 500);
}

export default async (request) => {
	try {
		if (request.method !== "GET") {
			return json(405, { ok: false, error: "Method Not Allowed" });
		}

		const url = new URL(request.url);
		const key = (url.searchParams.get("key") || "").trim();
		if (!key) return json(400, { ok: false, error: "Missing key" });

		// Only the PIN holder (signed in on this device) can open a profile.
		const name = normName(key);
		if (!(await canAccess(request, name))) return pinRequired(name);

		const store = getStore("beerfest");
		const blobKey = `profiles/${name}.json`;

		// IMPORTANT: strong consistency avoids "saved but not found" right after writes.
		const data = await store.get(blobKey, {
			type: "json",
			consistency: "strong",
		});

		if (!data) {
			return json(200, {
				ok: true,
				key,
				found: false,
				profile: { v: 2, favorites: {}, drank: {}, wishlist: {}, wishlistOrder: [], updatedAt: null },
				context: {
					CONTEXT: process.env.CONTEXT,
					DEPLOY_ID: process.env.DEPLOY_ID,
					SITE_ID: process.env.SITE_ID,
				},
			});
		}

		return json(200, {
			ok: true,
			key,
			found: true,
			profile: {
				v: 2,
				favorites: normalizeBoolMapKeys(data.favorites),
				drank: normalizeBoolMapKeys(data.drank),
				wishlist: normalizeBoolMapKeys(data.wishlist),
				wishlistOrder: normalizeOrder(data.wishlistOrder),
				updatedAt: data.updatedAt ?? null,
			},
			context: {
				CONTEXT: process.env.CONTEXT,
				DEPLOY_ID: process.env.DEPLOY_ID,
				SITE_ID: process.env.SITE_ID,
			},
		});
	} catch (e) {
		console.error("profile-load error:", e);
		return json(500, {
			ok: false,
			error: "Server error",
			hint: e?.message || String(e),
			context: {
				CONTEXT: process.env.CONTEXT,
				DEPLOY_ID: process.env.DEPLOY_ID,
				SITE_ID: process.env.SITE_ID,
			},
		});
	}
};
