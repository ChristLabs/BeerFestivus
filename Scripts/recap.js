// Night recap for the admin page: a fun summary of a festival, as text to
// paste in a group chat and as a shareable PNG card drawn on a canvas.
// Usage: const r = Recap.build(profiles, beerIdsFilter, "Winter 2026");
//        Recap.text(r)  -> string
//        await Recap.draw(r) -> <canvas>
(function () {
	const OZ_PER_POUR = 4;

	// Same families as stats.html, so "Hazy IPA" and "West Coast IPA" count together.
	const STYLE_FAMILIES = [
		["Cider", /cider/], ["Non-alcoholic & soda", /non-alcoholic|soda|\bna\b/], ["Stout", /stout/], ["Porter", /porter/],
		["IPA", /\bipa\b|india pale/], ["Sour", /sour|gose|kettle|wild/], ["Wheat", /\bwit\b|hefe|weizen|wheat/],
		["Lager & pilsner", /lager|pils|helles|bock|dunkel|schwarz|k[oö]lsch|vienna/],
		["Belgian & farmhouse", /saison|farmhouse|belgian|tripel|dubbel|bi[eè]re/],
		["Strong & winter ale", /barleywine|wee heavy|scotch|scottish|strong|old ale|winter|warmer|holiday|festive/],
		["Amber, red & brown", /brown|amber|\bred\b|\balt\b/], ["Pale & blonde ale", /pale|blonde|golden|cream ale/],
	];
	const styleFamily = style => (STYLE_FAMILIES.find(([, re]) => re.test(String(style || "").toLowerCase())) || ["Other"])[0];

	const pretty = name => String(name).replace(/\b\p{L}/gu, c => c.toUpperCase());
	const abvOf = b => (typeof b.abv === "number" && b.abv > 0 ? b.abv : null);
	const avg = xs => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
	const plural = (n, one, many = one + "s") => `${n} ${n === 1 ? one : many}`;
	const fmt1 = x => (Math.round(x * 10) / 10).toFixed(1);

	// Everyone tied for the best score: "Sam", "Sam & Alex", "Sam + 2 others".
	function names(list) {
		if (list.length <= 2) return list.join(" & ");
		return `${list[0]} + ${list.length - 1} others`;
	}

	function best(items, score, { min = -Infinity, lowest = false } = {}) {
		let top = null, who = [];
		for (const it of items) {
			const v = score(it);
			if (v == null || Number.isNaN(v) || v < min) continue;
			if (top == null || (lowest ? v < top : v > top)) { top = v; who = [it]; }
			else if (v === top) who.push(it);
		}
		return top == null ? null : { value: top, who };
	}

	function build(profiles, inFest, festLabel) {
		const beerById = new Map((window.BEERS || []).map(b => [b.id, b]));
		const lineup = (window.BEERS || []).filter(b => inFest(b.id));
		const pick = ids => ids.filter(inFest).map(id => beerById.get(id)).filter(Boolean);

		const people = profiles
			.map(p => ({ name: pretty(p.name), s: pick(p.stamped), f: pick(p.favorites), w: pick(p.wishlist) }))
			.filter(p => p.s.length > 0)
			.sort((a, b) => b.s.length - a.s.length || a.name.localeCompare(b.name));

		const beer = new Map(); // id -> { b, s, f, w }
		const get = b => { let x = beer.get(b.id); if (!x) beer.set(b.id, (x = { b, s: 0, f: 0, w: 0 })); return x; };
		for (const p of people) {
			p.s.forEach(b => get(b).s++);
			p.f.forEach(b => get(b).f++);
			p.w.forEach(b => get(b).w++);
			const abvs = p.s.map(abvOf).filter(x => x != null);
			p.abvs = abvs;
			p.avgAbv = abvs.length >= 3 ? avg(abvs) : null;
			p.breweries = new Set(p.s.map(b => b.brewery)).size;
			p.fam = {};
			p.s.forEach(b => { const f = styleFamily(b.style); p.fam[f] = (p.fam[f] || 0) + 1; });
			p.strongest = p.s.filter(abvOf).sort((a, b) => b.abv - a.abv)[0] || null;
		}
		const beers = [...beer.values()];
		const stamped = beers.filter(x => x.s > 0);
		for (const p of people) p.solo = p.s.filter(b => beer.get(b.id).s === 1).length;

		const stamps = people.reduce((n, p) => n + p.s.length, 0);
		const allAbv = people.flatMap(p => p.abvs);
		const totals = {
			tasters: people.length,
			stamps,
			favorites: people.reduce((n, p) => n + p.f.length, 0),
			pints: Math.round((stamps * OZ_PER_POUR) / 16),
			tried: stamped.length,
			lineup: lineup.length,
			pctLineup: lineup.length ? Math.round((stamped.length / lineup.length) * 100) : 0,
			breweries: new Set(stamped.map(x => x.b.brewery)).size,
			avgAbv: avg(allAbv),
			avgPer: people.length ? stamps / people.length : 0,
		};

		// ---- people awards ----
		const awards = [], awarded = new Set();
		const add = (emoji, title, res, detail) => {
			if (!res) return;
			awards.push({ emoji, title, who: names(res.who.map(p => p.name)), detail: detail(res.value, res.who[0]) });
			(res.who.length <= 2 ? res.who : res.who.slice(0, 1)).forEach(p => awarded.add(p)); // only names that show
		};
		add("🏆", "Festivus Champion", best(people, p => p.s.length), v => `${plural(v, "beer")} stamped`);
		const heavy = best(people, p => p.avgAbv);
		add("🥊", "Heavyweight", heavy, v => `${fmt1(v)}% average ABV`);
		const light = people.filter(p => p.avgAbv != null).length >= 3 ? best(people, p => p.avgAbv, { lowest: true }) : null;
		if (light && heavy && light.value !== heavy.value) add("🧃", "Smartest Sipper", light, v => `${fmt1(v)}% average ABV`);
		add("🥃", "Biggest Swing", best(people, p => p.strongest?.abv), (v, p) => `${p.strongest.name} at ${v}%`);
		add("🗺️", "Brewery Hopper", best(people, p => p.breweries, { min: 2 }), v => `${v} breweries visited`);
		add("🌲", "Hop Head", best(people, p => p.fam["IPA"] || 0, { min: 2 }), v => `${v} IPAs`);
		add("🌑", "Dark Side", best(people, p => (p.fam["Stout"] || 0) + (p.fam["Porter"] || 0), { min: 2 }), v => `${v} stouts & porters`);
		add("🍋", "Pucker Up", best(people, p => p.fam["Sour"] || 0, { min: 2 }), v => `${v} sours`);
		if (people.length >= 3) add("🦄", "Trailblazer", best(people, p => p.solo, { min: 1 }), v => `${plural(v, "beer")} nobody else tried`);
		add("❤️", "Big Heart", best(people, p => p.f.length, { min: 1 }), v => `${plural(v, "favorite")}`);
		const critic = best(people.filter(p => p.s.length >= 5), p => p.f.length / p.s.length, { lowest: true });
		if (critic && critic.value < 0.2) add("🧐", "Tough Critic", critic, (v, p) => `${plural(p.f.length, "favorite")} from ${p.s.length} beers`);
		add("📝", "Unfinished Business", best(people, p => p.w.length, { min: 1 }), v => `${v} still on the wishlist`);

		// Everyone gets at least one award: give each person still empty-handed
		// their most distinctive personal stat, avoiding titles already used.
		const used = new Set(awards.map(x => x.title));
		const top = obj => Object.entries(obj).sort((x, y) => y[1] - x[1])[0] || [null, 0];
		for (const p of people.filter(p => !awarded.has(p))) {
			const byBrewery = {};
			p.s.forEach(b => (byBrewery[b.brewery] = (byBrewery[b.brewery] || 0) + 1));
			const [brew, brewN] = top(byBrewery);
			const [fam, famN] = top(Object.fromEntries(Object.entries(p.fam).filter(([f]) => f !== "Other")));
			const shared = p.s.length - p.solo;
			const options = [
				brewN >= 3 && ["🤝", "Brewery Loyalist", `${brewN} beers from ${brew}`],
				famN >= 3 && famN / p.s.length >= 0.3 && ["🎯", `${fam} Specialist`, `${famN} of their ${p.s.length} beers`],
				p.f.length && ["💛", "Signature Pour", `loved ${p.f[0].name}`],
				shared >= 3 && ["👯", "Social Sipper", `${shared} beers shared with the crew`],
				p.strongest && ["🔥", "Personal Best", `${p.strongest.name} at ${p.strongest.abv}%`],
				["🍺", "Showed Up & Delivered", `${plural(p.s.length, "beer")} stamped`],
			].filter(Boolean);
			const [emoji, title, detail] = options.find(o => !used.has(o[1])) || options[0];
			used.add(title);
			awards.push({ emoji, title, who: p.name, detail });
			awarded.add(p);
		}

		// ---- beer awards ----
		const label = x => `${x.b.name} by ${x.b.brewery}`;
		const beerAwards = [];
		const addBeer = (emoji, title, res, detail) => {
			if (!res) return;
			beerAwards.push({ emoji, title, who: res.who.length > 1 ? `${res.who[0].b.name} + ${res.who.length - 1} more` : res.who[0].b.name, sub: res.who[0].b.brewery, full: res.who.length > 2 ? `${label(res.who[0])} + ${res.who.length - 1} more` : res.who.map(label).join(" & "), detail: detail(res.value, res.who[0]) });
		};
		const botn = stamped.filter(x => x.f > 0).sort((a, b) => b.f - a.f || b.s - a.s)[0] || null;
		addBeer("🍻", "Most Poured", best(stamped, x => x.s, { min: 2 }), v => `${v} of ${people.length} tasters stamped it`);
		const darling = best(stamped.filter(x => x.s >= 2 && x !== botn), x => x.f / x.s, { min: 0.5 });
		addBeer("💘", "Crowd Darling", darling, (v, x) => `${x.f} of ${x.s} who tried it loved it`);
		addBeer("💪", "Strongest Pour", best(stamped, x => abvOf(x.b)), v => `${v}% ABV`);
		addBeer("👻", "The One That Got Away", best(beers, x => (x.s === 0 ? x.w : null), { min: 1 }), v => `on ${plural(v, "wishlist")}, never stamped`);

		const breweryCounts = new Map();
		stamped.forEach(x => breweryCounts.set(x.b.brewery, (breweryCounts.get(x.b.brewery) || 0) + x.s));
		const brewery = [...breweryCounts].sort((a, b) => b[1] - a[1])[0] || null;

		const famCounts = {};
		people.forEach(p => Object.entries(p.fam).forEach(([f, n]) => (famCounts[f] = (famCounts[f] || 0) + n)));
		// Top 6 named families, then one "Everything else" row (includes "Other").
		const named = Object.entries(famCounts).filter(([f]) => f !== "Other").sort((a, b) => b[1] - a[1]);
		const styles = named.slice(0, 6);
		const rest = named.slice(6).reduce((n, [, c]) => n + c, 0) + (famCounts.Other || 0);
		if (rest) styles.push(["Everything else", rest]);

		const topBeers = [...stamped].sort((a, b) => b.s - a.s || b.f - a.f || a.b.name.localeCompare(b.b.name)).slice(0, 6);

		const a = totals.avgAbv;
		const vibe = a == null ? "" :
			a >= 8.5 ? "Big beers, bigger night. Drink some water today." :
			a >= 7 ? "A warming, heavy-hitting lineup. Respect." :
			a >= 5.5 ? "Balanced and well paced. Responsible legends." :
			"A sessionable, sensible crew. Pacing champions.";

		return {
			festLabel, totals, people, awards, beerAwards, vibe, styles, topBeers,
			botn: botn && { name: botn.b.name, brewery: botn.b.brewery, style: botn.b.style, abv: abvOf(botn.b), f: botn.f, s: botn.s },
			brewery: brewery && { name: brewery[0], stamps: brewery[1], beers: stamped.filter(x => x.b.brewery === brewery[0]).length },
		};
	}

	// ---------- text ----------
	function text(r) {
		const t = r.totals;
		if (!t.tasters) return `No stamps saved for ${r.festLabel} yet.`;
		const L = [];
		L.push(`🎄🍺 BEER FESTIVUS · ${r.festLabel.toUpperCase()} RECAP 🍺🎄`, "");
		L.push(`${plural(t.tasters, "taster")} stamped ${plural(t.stamps, "beer")} (about ${plural(t.pints, "pint")} at ${OZ_PER_POUR} oz a pour).`);
		L.push(`Together we tried ${t.tried} of the ${t.lineup} beers (${t.pctLineup}% of the lineup) from ${plural(t.breweries, "brewery", "breweries")}.`);
		if (t.avgAbv != null) L.push(`Average ABV: ${fmt1(t.avgAbv)}%. ${r.vibe}`);
		if (r.botn) {
			L.push("", `⭐ BEER OF THE NIGHT`, `${r.botn.name} from ${r.botn.brewery}${r.botn.abv ? ` (${r.botn.abv}%)` : ""}, favorited by ${r.botn.f} of the ${r.botn.s} who tried it.`);
		}
		if (r.awards.length) {
			L.push("", "🏅 AWARDS");
			r.awards.forEach(a => L.push(`${a.emoji} ${a.title}: ${a.who} (${a.detail})`));
		}
		if (r.beerAwards.length || r.brewery) {
			L.push("", "🍺 THE BEERS");
			r.beerAwards.forEach(a => L.push(`${a.emoji} ${a.title}: ${a.full}, ${a.detail}`));
			if (r.brewery) L.push(`🏭 Brewery of the Night: ${r.brewery.name}, ${plural(r.brewery.stamps, "stamp")} across ${plural(r.brewery.beers, "beer")}`);
		}
		L.push("", "📊 LEADERBOARD");
		const medals = ["🥇", "🥈", "🥉"];
		r.people.slice(0, 10).forEach((p, i) => L.push(`${medals[i] || `${i + 1}.`} ${p.name}: ${p.s.length}`));
		if (r.styles.length) {
			L.push("", `🍂 WHAT WE DRANK: ${r.styles.slice(0, 4).map(([f, n]) => `${f} ${n}`).join(", ")}`);
		}
		L.push("", "See you at the next fest! 🎅");
		return L.join("\n");
	}

	// ---------- image ----------
	const C = {
		bg1: "#0d2a1f", bg2: "#071a13", card: "#0f2c21", line: "rgba(232,184,74,.22)",
		snow: "#f6f1e7", dim: "#c9d4cc", muted: "#93a99d", gold: "#e8b84a", berry: "#c8323c", green: "#4fc38a",
		track: "rgba(246,241,231,.07)",
	};
	const SERIF = "Fraunces, Georgia, serif";
	const SANS = "Inter, system-ui, sans-serif";

	function rr(ctx, x, y, w, h, r) {
		ctx.beginPath();
		ctx.roundRect ? ctx.roundRect(x, y, w, h, r) : ctx.rect(x, y, w, h);
	}
	function fit(ctx, s, max) {
		s = String(s);
		if (ctx.measureText(s).width <= max) return s;
		while (s.length > 1 && ctx.measureText(s + "…").width > max) s = s.slice(0, -1);
		return s.trimEnd() + "…";
	}
	function font(ctx, weight, size, fam) { ctx.font = `${weight} ${size}px ${fam}`; }

	async function draw(r) {
		await Promise.all(["800 80px Fraunces", "600 40px Fraunces", "400 20px Inter", "600 20px Inter", "700 20px Inter"]
			.map(f => document.fonts.load(f).catch(() => null)));

		const W = 1080, P = 60, IW = W - P * 2, SCALE = 2;
		const cv = document.createElement("canvas");
		cv.width = W * SCALE; cv.height = 5200 * SCALE;
		const ctx = cv.getContext("2d");
		ctx.scale(SCALE, SCALE);
		ctx.textBaseline = "alphabetic";
		const t = r.totals;

		// background
		const g = ctx.createLinearGradient(0, 0, 0, 5200);
		g.addColorStop(0, C.bg1); g.addColorStop(0.35, C.bg2); g.addColorStop(1, C.bg2);
		ctx.fillStyle = g; ctx.fillRect(0, 0, W, 5200);
		ctx.save();
		ctx.strokeStyle = "rgba(200,50,60,.06)"; ctx.lineWidth = 14;
		for (let x = -600; x < W + 600; x += 40) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x + 380, 380); ctx.stroke(); }
		ctx.restore();
		const fade = ctx.createLinearGradient(0, 200, 0, 420);
		fade.addColorStop(0, "rgba(7,26,19,0)"); fade.addColorStop(1, C.bg2);
		ctx.fillStyle = fade; ctx.fillRect(0, 200, W, 220);

		// string of lights
		ctx.strokeStyle = "rgba(246,241,231,.25)"; ctx.lineWidth = 2;
		ctx.beginPath();
		for (let x = 0; x <= W; x += 6) ctx.lineTo(x, 22 + Math.sin(x / 36 * Math.PI) * 6);
		ctx.stroke();
		const bulbs = [C.berry, C.gold, C.green, C.snow];
		for (let i = 0, x = 18; x < W; x += 72, i++) {
			const y = 28 + Math.sin(x / 36 * Math.PI) * 6;
			ctx.fillStyle = bulbs[i % 4];
			ctx.shadowColor = bulbs[i % 4]; ctx.shadowBlur = 14;
			ctx.beginPath(); ctx.ellipse(x, y + 6, 7, 10, 0, 0, Math.PI * 2); ctx.fill();
		}
		ctx.shadowBlur = 0;

		let y = 130;
		ctx.textAlign = "center";
		font(ctx, 600, 26, SANS); ctx.fillStyle = C.gold;
		ctx.fillText(`${r.festLabel.toUpperCase()}  ·  THE NIGHT IN NUMBERS`, W / 2, y);
		y += 92;
		font(ctx, 800, 96, SERIF); ctx.fillStyle = C.snow;
		ctx.fillText("Beer Festivus", W / 2, y);
		y += 56;
		font(ctx, 400, 28, SANS); ctx.fillStyle = C.dim;
		ctx.fillText(fit(ctx, t.avgAbv != null ? r.vibe : "", IW), W / 2, y);
		y += 50;

		// stat tiles
		const tiles = [
			[t.tasters, "tasters"], [t.stamps, "beers stamped"], [`≈${t.pints}`, `pints (${OZ_PER_POUR} oz pours)`],
			[`${t.pctLineup}%`, `of the ${t.lineup}-beer lineup`], [t.breweries, "breweries"], [t.avgAbv != null ? `${fmt1(t.avgAbv)}%` : "—", "average ABV"],
		];
		const gap = 20, tw = (IW - gap * 2) / 3, th = 160;
		tiles.forEach(([v, l], i) => {
			const x = P + (i % 3) * (tw + gap), ty = y + Math.floor(i / 3) * (th + gap);
			rr(ctx, x, ty, tw, th, 18); ctx.fillStyle = C.card; ctx.fill();
			ctx.strokeStyle = C.line; ctx.lineWidth = 1.5; ctx.stroke();
			font(ctx, 800, 64, SERIF); ctx.fillStyle = C.gold;
			ctx.fillText(String(v), x + tw / 2, ty + 88);
			font(ctx, 500, 22, SANS); ctx.fillStyle = C.muted;
			ctx.fillText(fit(ctx, l, tw - 24), x + tw / 2, ty + 128);
		});
		y += th * 2 + gap + 60;

		// beer of the night spotlight
		if (r.botn) {
			const h = 230;
			const bg = ctx.createLinearGradient(P, y, P + IW, y + h);
			bg.addColorStop(0, "#9b2230"); bg.addColorStop(1, "#5e1420");
			rr(ctx, P, y, IW, h, 22); ctx.fillStyle = bg; ctx.fill();
			ctx.strokeStyle = "rgba(232,184,74,.5)"; ctx.lineWidth = 2; ctx.stroke();
			font(ctx, 700, 24, SANS); ctx.fillStyle = C.gold;
			ctx.fillText("⭐  BEER OF THE NIGHT  ⭐", W / 2, y + 52);
			font(ctx, 800, 60, SERIF); ctx.fillStyle = C.snow;
			ctx.fillText(fit(ctx, r.botn.name, IW - 60), W / 2, y + 122);
			font(ctx, 500, 26, SANS); ctx.fillStyle = "#ffd9dc";
			ctx.fillText(fit(ctx, [r.botn.brewery, r.botn.style, r.botn.abv && `${r.botn.abv}%`].filter(Boolean).join("  ·  "), IW - 60), W / 2, y + 164);
			font(ctx, 600, 24, SANS); ctx.fillStyle = C.snow;
			ctx.fillText(`Favorited by ${r.botn.f} of the ${r.botn.s} who tried it`, W / 2, y + 202);
			y += h + 60;
		}

		const section = title => {
			ctx.textAlign = "left";
			font(ctx, 800, 44, SERIF); ctx.fillStyle = C.snow;
			ctx.fillText(title, P, y + 40);
			const tw2 = ctx.measureText(title).width;
			ctx.strokeStyle = C.line; ctx.lineWidth = 2;
			ctx.beginPath(); ctx.moveTo(P + tw2 + 24, y + 26); ctx.lineTo(P + IW, y + 26); ctx.stroke();
			y += 76;
		};

		const cards = list => {
			const tall = list.some(a => a.sub);
			const cw = (IW - gap) / 2, ch = tall ? 182 : 150;
			list.forEach((a, i) => {
				const x = P + (i % 2) * (cw + gap), cy = y + Math.floor(i / 2) * (ch + gap);
				rr(ctx, x, cy, cw, ch, 18); ctx.fillStyle = C.card; ctx.fill();
				ctx.strokeStyle = C.line; ctx.lineWidth = 1.5; ctx.stroke();
				ctx.textAlign = "center";
				font(ctx, 400, 50, SANS); ctx.fillText(a.emoji, x + 58, cy + ch / 2 + 17);
				ctx.textAlign = "left";
				const tx = x + 108, mw = cw - 128;
				font(ctx, 700, 19, SANS); ctx.fillStyle = C.gold;
				ctx.fillText(fit(ctx, a.title.toUpperCase(), mw), tx, cy + 44);
				font(ctx, 600, 34, SERIF); ctx.fillStyle = C.snow;
				ctx.fillText(fit(ctx, a.who, mw), tx, cy + 88);
				let ly = cy + 122;
				if (a.sub) { font(ctx, 500, 21, SANS); ctx.fillStyle = C.dim; ctx.fillText(fit(ctx, a.sub, mw), tx, ly); ly += 32; }
				font(ctx, 400, 21, SANS); ctx.fillStyle = C.muted;
				ctx.fillText(fit(ctx, a.detail, mw), tx, ly);
			});
			y += Math.ceil(list.length / 2) * (ch + gap) - gap + 60;
		};

		// horizontal bars, one series: label column + bar + value at the bar end
		const bars = (rows, color, labelW) => {
			const max = Math.max(...rows.map(r2 => r2.v), 1);
			const bh = 30, rowH = rows.some(r2 => r2.sub) ? 64 : 50;
			const bx = P + labelW, bw = IW - labelW - 70;
			rows.forEach((row, i) => {
				const ry = y + i * rowH;
				ctx.textAlign = "left";
				font(ctx, 600, 24, SANS); ctx.fillStyle = C.snow;
				ctx.fillText(fit(ctx, row.label, labelW - 20), P, ry + (row.sub ? 18 : 22));
				if (row.sub) { font(ctx, 400, 19, SANS); ctx.fillStyle = C.muted; ctx.fillText(fit(ctx, row.sub, labelW - 20), P, ry + 44); }
				const by = ry + (row.sub ? 8 : 0);
				rr(ctx, bx, by, bw, bh, 4); ctx.fillStyle = C.track; ctx.fill();
				const w = Math.max(8, (row.v / max) * bw);
				rr(ctx, bx, by, w, bh, [0, 4, 4, 0]); ctx.fillStyle = color; ctx.fill();
				font(ctx, 700, 24, SANS); ctx.fillStyle = C.snow;
				ctx.fillText(String(row.v), bx + w + 12, by + 23);
			});
			y += rows.length * rowH + 44;
		};

		if (r.awards.length) { section("The awards"); cards(r.awards); }

		section("Leaderboard");
		const medals = ["🥇", "🥈", "🥉"];
		bars(r.people.slice(0, 8).map((p, i) => ({ label: `${medals[i] || `${i + 1}.`} ${p.name}`, v: p.s.length })), C.gold, 300);

		if (r.topBeers.length) {
			section("Most stamped beers");
			bars(r.topBeers.map(x => ({ label: x.b.name, sub: x.b.brewery, v: x.s })), C.berry, 400);
		}

		const beerCards = [...r.beerAwards];
		if (r.brewery) beerCards.push({ emoji: "🏭", title: "Brewery of the Night", who: r.brewery.name, sub: `${plural(r.brewery.stamps, "stamp")} from the crew`, detail: `across ${plural(r.brewery.beers, "different beer")}` });
		if (beerCards.length) { section("Beer superlatives"); cards(beerCards); }

		if (r.styles.length) {
			section("What we drank");
			bars(r.styles.map(([f, n]) => ({ label: f, v: n })), C.green, 330);
		}

		// footer
		y += 10;
		ctx.textAlign = "center";
		font(ctx, 600, 30, SERIF); ctx.fillStyle = C.gold;
		ctx.fillText("See you at the next fest 🎅", W / 2, y + 10);
		font(ctx, 400, 18, SANS); ctx.fillStyle = C.muted;
		ctx.fillText(`Beer Festivus · ${t.stamps} stamps from ${plural(t.tasters, "taster")}`, W / 2, y + 46);
		y += 90;

		const out = document.createElement("canvas");
		out.width = W * SCALE; out.height = Math.ceil(y * SCALE);
		out.getContext("2d").drawImage(cv, 0, 0);
		return out;
	}

	window.Recap = { build, text, draw };
})();
