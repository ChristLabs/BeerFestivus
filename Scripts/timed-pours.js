// Timed pours: limited kegs tapped at set times during the fest.
// Load right after beers.js. Add one line per pour:
//
//   { brewery: "Fremont Brewing", name: "B-Bomb Reserve", at: "19:00", abv: 14, style: "Barrel-Aged Winter Ale", note: "Booth 12" },
//
// - at: festival-day time, 24h "HH:MM" in Pacific time ("2026-12-19T19:00" also works).
// - brewery + name: if the beer is already in beers.js it just gets the time;
//   otherwise it is added to the lineup so it can be wishlisted and stamped.
// - abv, style, description, note: optional. The same beer can be listed twice
//   for two pours.
window.TIMED_POUR_FESTIVAL = { season: "Winter", year: 2026, date: "2026-12-19", utcOffset: "-08:00", timeZone: "America/Los_Angeles" };

window.TIMED_POURS = [
];

// ---- merge into window.BEERS (no edits needed below) ----
(function () {
	const fest = window.TIMED_POUR_FESTIVAL;
	const beers = (window.BEERS = Array.isArray(window.BEERS) ? window.BEERS : []);
	const slug = s => String(s ?? "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
		.replace(/&/g, " and ").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
	const key = (brewery, name) => `${slug(brewery)}|${slug(name)}`;

	const festBeers = new Map();
	for (const b of beers) {
		if (b.season === fest.season && Number(b.year) === fest.year) festBeers.set(key(b.brewery, b.name), b);
	}

	function parseAt(at) {
		const s = String(at ?? "").trim();
		const iso = /^\d{1,2}:\d{2}$/.test(s) ? `${fest.date}T${s.padStart(5, "0")}` : s;
		const d = new Date(/[zZ]|[+-]\d{2}:?\d{2}$/.test(iso) ? iso : `${iso}:00${fest.utcOffset}`);
		return Number.isNaN(d.getTime()) ? null : d;
	}

	const list = [];
	for (const p of window.TIMED_POURS || []) {
		const at = parseAt(p.at);
		if (!p || !p.name || !at) continue;
		let beer = festBeers.get(key(p.brewery, p.name));
		if (!beer) {
			beer = {
				id: `${slug(p.brewery)}_${slug(fest.season)}-${fest.year}_${slug(p.name) || "unnamed"}`,
				brewery: p.brewery || "Unknown Brewery",
				name: p.name,
				abv: p.abv ?? null,
				style: p.style || "",
				description: p.description || "Limited timed pour.",
				season: fest.season,
				year: fest.year,
			};
			beers.push(beer);
			festBeers.set(key(beer.brewery, beer.name), beer);
		}
		(beer.timedPours ??= []).push(at.toISOString());
		beer.timedPours.sort();
		list.push({ id: beer.id, at, note: p.note || "" });
	}
	list.sort((a, b) => a.at - b.at);
	window.TIMED_POUR_LIST = list;
})();
