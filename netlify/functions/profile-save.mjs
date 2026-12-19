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
		if (request.method !== "POST") {
			return json(405, { ok: false, error: "Method Not Allowed" });
		}

		const url = new URL(request.url);
		const key = (url.searchParams.get("key") || "").trim();
		if (!key) return json(400, { ok: false, error: "Missing key" });

		// Only the PIN holder (signed in on this device) can change a profile.
		const name = normName(key);
		if (!(await canAccess(request, name))) return pinRequired(name);

		const data = await request.json().catch(() => null);
		if (!data || typeof data !== "object") {
			return json(400, { ok: false, error: "Invalid JSON body" });
		}

		// normalize payload
		const payload = {
			v: 2,
			favorites: normalizeBoolMapKeys(data.favorites),
			drank: normalizeBoolMapKeys(data.drank),
			wishlist: normalizeBoolMapKeys(data.wishlist),
			wishlistOrder: normalizeOrder(data.wishlistOrder),
			updatedAt: new Date().toISOString(),
		};

		const store = getStore("beerfest");
		const blobKey = `profiles/${name}.json`;

		await store.setJSON(blobKey, payload);

		return json(200, {
			ok: true,
			key,
			updatedAt: payload.updatedAt,
			context: {
				CONTEXT: process.env.CONTEXT,
				DEPLOY_ID: process.env.DEPLOY_ID,
				SITE_ID: process.env.SITE_ID,
			},
		});
	} catch (e) {
		console.error("profile-save error:", e);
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
