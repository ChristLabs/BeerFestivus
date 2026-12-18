import { getStore } from "@netlify/blobs";

// Public festival stats: per-beer counts and a stamp leaderboard.
// Returns counts and profile names only, never anyone's full lists.

function json(status, body, cacheSeconds = 0) {
	return new Response(JSON.stringify(body), {
		status,
		headers: {
			"Content-Type": "application/json",
			"Cache-Control": cacheSeconds ? `public, max-age=${cacheSeconds}` : "no-store",
		},
	});
}

function trueKeys(obj) {
	if (!obj || typeof obj !== "object") return [];
	return Object.entries(obj).filter(([k, v]) => v === true && String(k).trim()).map(([k]) => String(k).trim());
}

// Beer ids look like "<brewery>_<season>-<year>_<beer>", e.g. "dru-bru_winter-2026_night-ski".
function festivalOf(id) {
	const m = /_([a-z]+)-(\d{4})_/.exec(id);
	return m ? `${m[1]}-${m[2]}` : "unknown";
}

export default async (request) => {
	try {
		if (request.method !== "GET") {
			return json(405, { ok: false, error: "Method Not Allowed" });
		}

		const store = getStore("beerfest");
		const { blobs } = await store.list({ prefix: "profiles/" });
		const profiles = await Promise.all(
			blobs.map(({ key }) => store.get(key, { type: "json", consistency: "strong" }).then(d => ({ key, d })).catch(() => ({ key, d: null })))
		);

		const beers = {}; // id -> { s, f, w }
		const people = []; // { name, updatedAt, byFest: { "winter-2026": { s, f, w } } }
		const bump = (id, field) => { (beers[id] ??= { s: 0, f: 0, w: 0 })[field]++; };

		for (const { key, d } of profiles) {
			if (!d) continue;
			const byFest = {};
			const add = (ids, field) => {
				for (const id of ids) {
					bump(id, field);
					const f = (byFest[festivalOf(id)] ??= { s: 0, f: 0, w: 0 });
					f[field]++;
				}
			};
			add(trueKeys(d.drank), "s");
			add(trueKeys(d.favorites), "f");
			add(trueKeys(d.wishlist), "w");
			people.push({
				name: key.replace(/^profiles\//, "").replace(/\.json$/, ""),
				updatedAt: d.updatedAt ?? null,
				byFest,
			});
		}

		return json(200, { ok: true, generatedAt: new Date().toISOString(), beers, people });
	} catch (e) {
		console.error("stats error:", e);
		return json(500, { ok: false, error: "Server error" });
	}
};
