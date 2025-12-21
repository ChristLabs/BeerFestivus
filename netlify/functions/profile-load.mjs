import { getStore } from "@netlify/blobs";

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

export default async (request) => {
	try {
		if (request.method !== "GET") {
			return json(405, { ok: false, error: "Method Not Allowed" });
		}

		const url = new URL(request.url);
		const key = (url.searchParams.get("key") || "").trim();
		if (!key) return json(400, { ok: false, error: "Missing key" });

		const store = getStore("beerfest");
		const blobKey = `profiles/${key.toLowerCase()}.json`;

		let data = null;
		try {
			data = await store.getJSON(blobKey);
		} catch (e) {
			// if missing/not readable, treat as not found
			data = null;
		}

		if (!data) {
			return json(200, {
				ok: true,
				key,
				found: false,
				profile: { v: 1, favorites: {}, drank: {}, updatedAt: null },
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
				v: 1,
				favorites: normalizeBoolMapKeys(data.favorites),
				drank: normalizeBoolMapKeys(data.drank),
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
