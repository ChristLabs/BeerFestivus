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
			// Blobs can throw for missing keys depending on runtime/version
			data = null;
		}

		if (!data) {
			return json(200, {
				ok: true,
				key,
				found: false,
				profile: { v: 1, favorites: {}, drank: {}, updatedAt: null },
			});
		}

		return json(200, {
			ok: true,
			key,
			found: true,
			profile: {
				v: 1,
				favorites: data.favorites ?? {},
				drank: data.drank ?? {},
				updatedAt: data.updatedAt ?? null,
			},
		});
	} catch (e) {
		console.error("profile-load error:", e);
		return json(500, {
			ok: false,
			error: "Server error",
			hint: e?.message || String(e),
		});
	}
};
