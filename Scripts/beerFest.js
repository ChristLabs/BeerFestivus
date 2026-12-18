// ---- cookies (store active profile key only) ----
function setCookie(name, value, days = 365) {
	const expires = new Date(Date.now() + days * 864e5).toUTCString();
	document.cookie = `${encodeURIComponent(name)}=${encodeURIComponent(value)}; expires=${expires}; path=/; SameSite=Lax`;
}
function getCookie(name) {
	const key = encodeURIComponent(name) + "=";
	const row = document.cookie.split("; ").find(r => r.startsWith(key));
	return row ? decodeURIComponent(row.slice(key.length)) : null;
}
function deleteCookie(name) {
	document.cookie = `${encodeURIComponent(name)}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/; SameSite=Lax`;
}

function normalize(s) {
	return (s ?? "").toString().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();
}

function getCurrentSeason(d = new Date()) {
	const m = d.getMonth(); // 0-11
	if (m <= 1 || m === 11) return "Winter";
	if (m <= 4) return "Spring";
	if (m <= 7) return "Summer";
	return "Fall";
}

// ---- DOM ----
const $ = id => document.getElementById(id);
const el = {
	activeProfileLabel: $("activeProfileLabel"),
	heroSub: $("heroSub"),

	q: $("q"),
	year: $("year"),
	season: $("season"),
	sort: $("sort"),
	activeFilters: $("activeFilters"),
	views: document.querySelectorAll(".view"),
	btnResetFilters: $("btnResetFilters"),

	btnSave: $("btnSave"),
	btnSync: $("btnSync"),
	btnClearProfile: $("btnClearProfile"),

	countAll: $("countAll"),
	countWishlist: $("countWishlist"),
	countStamped: $("countStamped"),
	countFav: $("countFav"),
	statStampedOf: $("statStampedOf"),
	statTotal: $("statTotal"),
	progressBar: $("progressBar"),
	progressFill: $("progressFill"),

	list: $("list"),
	groupTools: $("groupTools"),
	tpl: $("beerTpl"),
	empty: $("empty"),
	emptyTitle: $("emptyTitle"),
	emptyText: $("emptyText"),

	toast: $("toast"),
	toastText: $("toastText"),

	saveModal: $("saveModal"),
	saveKey: $("saveKey"),
	saveModalConfirm: $("saveModalConfirm"),

	syncModal: $("syncModal"),
	syncKey: $("syncKey"),
	syncModalConfirm: $("syncModalConfirm"),
};

const saveModal = new bootstrap.Modal(el.saveModal);
const helpModal = new bootstrap.Modal($("helpModal"));
const syncModal = new bootstrap.Modal(el.syncModal);
const toast = bootstrap.Toast.getOrCreateInstance(el.toast, { delay: 2200 });

function notify(text) {
	el.toastText.textContent = text;
	toast.show();
}

// ---- state ----
// Profile shape (stored in Netlify Blobs and mirrored to localStorage):
//   wishlist:  beers you want to try      (cleared once you stamp the beer)
//   drank:     beers you've tried ("stamped"); key kept as "drank" for old profiles
//   favorites: beers you liked
const LOCAL_KEY = "beerfest_profile";
const emptyProfile = () => ({ v: 2, favorites: {}, drank: {}, wishlist: {}, updatedAt: null });

let beers = [];
let view = "all";
let profileKey = (getCookie("beerfest_profileKey") || "").trim();
let profile = loadLocalProfile();

function loadLocalProfile() {
	try {
		const p = JSON.parse(localStorage.getItem(LOCAL_KEY) || "null");
		return p ? normalizeProfile(p) : emptyProfile();
	} catch {
		return emptyProfile();
	}
}
function saveLocalProfile() {
	try { localStorage.setItem(LOCAL_KEY, JSON.stringify(profile)); } catch { /* private mode */ }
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
function normalizeProfile(p) {
	return {
		v: 2,
		favorites: normalizeBoolMapKeys(p?.favorites),
		drank: normalizeBoolMapKeys(p?.drank),
		wishlist: normalizeBoolMapKeys(p?.wishlist),
		updatedAt: p?.updatedAt ?? null,
	};
}

const isWish = id => !!profile.wishlist[id];
const isStamped = id => !!profile.drank[id];
const isFav = id => !!profile.favorites[id];

function setActiveProfileKey(key) {
	profileKey = (key || "").trim();
	if (profileKey) setCookie("beerfest_profileKey", profileKey, 365);
	else deleteCookie("beerfest_profileKey");
	el.activeProfileLabel.textContent = profileKey ? profileKey : "Not saved";
}

// ---- Netlify functions ----
async function loadProfileFromBlobs(key) {
	const res = await fetch(`/.netlify/functions/profile-load?key=${encodeURIComponent(key)}`, {
		method: "GET",
		cache: "no-store",
	});
	if (!res.ok) throw new Error("Load failed");
	const data = await res.json();
	if (!data.ok) throw new Error(data.error || "Load failed");
	return data.profile;
}

async function saveProfileToBlobs(key, payload) {
	const res = await fetch(`/.netlify/functions/profile-save?key=${encodeURIComponent(key)}`, {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify(payload),
	});
	if (!res.ok) throw new Error("Save failed");
	const data = await res.json();
	if (!data.ok) throw new Error(data.error || "Save failed");
	return data;
}

// ---- tag click -> adds to search ----
function addTagToSearch(tag) {
	const t = (tag || "").trim();
	if (!t) return;
	const current = (el.q.value || "").trim();
	if (!normalize(current).includes(normalize(t))) el.q.value = `${current} ${t}`.trim();
	applyFilters();
}

// ---- filtering ----
// Every word must appear somewhere (name, brewery, style, description, ...).
function matchesQuery(beer, q) {
	const words = normalize(q).split(/\s+/).filter(Boolean);
	if (!words.length) return true;
	return words.every(w => beer._hay.includes(w));
}

function getSelectedYear() {
	const v = el.year.value;
	return v === "All" ? null : Number(v);
}
function getSelectedSeason() {
	const v = el.season.value;
	return v === "All" ? null : v;
}

// Beers for the selected festival (year + season), before search and view.
function festivalBeers() {
	const year = getSelectedYear();
	const season = getSelectedSeason();
	return beers.filter(b => (year == null || b.year === year) && (season == null || b.season === season));
}

const viewFilters = {
	all: () => true,
	wishlist: b => isWish(b.id),
	stamped: b => isStamped(b.id),
	favorites: b => isFav(b.id),
};

const sorters = {
	brewery: (a, b) => a.brewery.localeCompare(b.brewery, undefined, { sensitivity: "base" }) || a.name.localeCompare(b.name),
	name: (a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }),
	"abv-desc": (a, b) => (b.abv ?? -1) - (a.abv ?? -1),
	"abv-asc": (a, b) => (a.abv ?? 999) - (b.abv ?? 999),
};

// ---- badges under search ----
function renderActiveFilterBadges() {
	const badges = [];
	const q = (el.q.value || "").trim();
	if (q) badges.push({ label: `Search: ${q}`, clear: () => { el.q.value = ""; } });

	el.activeFilters.innerHTML = "";
	for (const b of badges) {
		const span = document.createElement("span");
		span.className = "badge rounded-pill filter-badge";
		const text = document.createElement("span");
		text.textContent = b.label;
		const close = document.createElement("button");
		close.type = "button";
		close.className = "btn-close";
		close.ariaLabel = `Clear ${b.label}`;
		close.addEventListener("click", () => { b.clear(); applyFilters(); });
		span.append(text, close);
		el.activeFilters.appendChild(span);
	}
}

// ---- rendering ----
function setPressed(btn, on, labelOn, labelOff) {
	btn.setAttribute("aria-pressed", String(on));
	btn.querySelector("span").textContent = on ? labelOn : labelOff;
}

function paintCard(card, beer) {
	const wish = isWish(beer.id), stamped = isStamped(beer.id), fav = isFav(beer.id);
	card.classList.toggle("is-wish", wish);
	card.classList.toggle("is-stamped", stamped);
	card.classList.toggle("is-fav", fav);

	setPressed(card.querySelector(".act-wish"), wish, "Wishlisted", "Wishlist");
	setPressed(card.querySelector(".act-stamp"), stamped, "Stamped", "Stamp");
	const favBtn = card.querySelector(".act-fav");
	setPressed(favBtn, fav, "Favorite", "Favorite");
	favBtn.querySelector("i").className = fav ? "fa-solid fa-star" : "fa-regular fa-star";
}

function toggle(map, id) {
	if (profile[map][id]) delete profile[map][id];
	else profile[map][id] = true;
}

function onAction(beer, card, action) {
	if (action === "wish") {
		toggle("wishlist", beer.id);
		if (isWish(beer.id)) notify(`🎁 ${beer.name} added to your wishlist`);
	} else if (action === "stamp") {
		toggle("drank", beer.id);
		if (isStamped(beer.id)) {
			// Tried it, so it's no longer something you still want to try.
			delete profile.wishlist[beer.id];
			notify(profileKey
				? `🍺 ${beer.name} stamped!`
				: `🍺 ${beer.name} stamped! Save a profile (top right) to show up on the leaderboard.`);
		}
	} else if (action === "fav") {
		toggle("favorites", beer.id);
		if (isFav(beer.id)) notify(`⭐ ${beer.name} is a favorite`);
	}
	saveLocalProfile();
	queueAutosave();

	// In a filtered view the card may no longer belong; otherwise update in place
	// so the grid doesn't jump around.
	if (view !== "all" && !viewFilters[view](beer)) applyFilters();
	else { paintCard(card, beer); updateCounts(); refreshGroupHeader(beer.brewery); }
}

function buildCard(beer) {
	const node = el.tpl.content.cloneNode(true);
	const card = node.querySelector(".beer");

	card.querySelector(".beer-name").textContent = beer.name;
	card.querySelector(".beer-brewery").textContent = beer.brewery;
	card.querySelector(".chip-style").textContent = beer.style;
	card.querySelector(".chip-abv").textContent = beer.abv == null || Number.isNaN(beer.abv) ? "" : `${beer.abv.toFixed(1)}% ABV`;
	const desc = card.querySelector(".beer-desc");
	desc.textContent = beer.description;
	desc.title = "Show more";
	desc.addEventListener("click", () => desc.classList.toggle("open"));

	const tagsRow = card.querySelector(".tagsRow");
	for (const t of beer.tags) {
		const btn = document.createElement("button");
		btn.type = "button";
		btn.className = "badge rounded-pill tag-pill";
		btn.textContent = t;
		btn.title = "Add tag to search";
		btn.addEventListener("click", () => addTagToSearch(t));
		tagsRow.appendChild(btn);
	}

	card.querySelector(".act-wish").addEventListener("click", () => onAction(beer, card, "wish"));
	card.querySelector(".act-stamp").addEventListener("click", () => onAction(beer, card, "stamp"));
	card.querySelector(".act-fav").addEventListener("click", () => onAction(beer, card, "fav"));
	for (const [cls, verb] of [[".act-wish", "Wishlist"], [".act-stamp", "Stamp"], [".act-fav", "Favorite"]]) {
		card.querySelector(cls).setAttribute("aria-label", `${verb} ${beer.name}`);
	}

	paintCard(card, beer);
	return node;
}

// ---- brewery groups (collapsible) ----
const COLLAPSE_KEY = "beerfest_collapsed";
let collapsed = new Set();
try { collapsed = new Set(JSON.parse(localStorage.getItem(COLLAPSE_KEY) || "[]")); } catch { /* ignore */ }
function saveCollapsed() {
	try { localStorage.setItem(COLLAPSE_KEY, JSON.stringify([...collapsed])); } catch { /* private mode */ }
}

function groupSummary(beers) {
	const stamped = beers.filter(b => isStamped(b.id)).length;
	const n = beers.length;
	return `${n} beer${n === 1 ? "" : "s"}${stamped ? ` · ${stamped} stamped` : ""}`;
}

function refreshGroupHeader(brewery) {
	const sec = el.list.querySelector(`.brewery-group[data-brewery="${CSS.escape(brewery)}"]`);
	if (sec) sec.querySelector(".grp-sub").textContent = groupSummary(sec._beers);
}

function setGroupOpen(sec, open) {
	sec.classList.toggle("collapsed", !open);
	sec.querySelector(".grp-head").setAttribute("aria-expanded", String(open));
}

function render(list) {
	el.list.innerHTML = "";
	const frag = document.createDocumentFragment();
	const grouped = el.sort.value === "brewery";
	const searching = !!(el.q.value || "").trim();
	el.list.classList.toggle("grouped", grouped);
	el.groupTools.classList.toggle("d-none", !grouped || list.length === 0);

	if (!grouped) {
		const row = document.createElement("div");
		row.className = "row g-3";
		for (const beer of list) row.appendChild(buildCard(beer));
		frag.appendChild(row);
	} else {
		const groups = new Map();
		for (const beer of list) {
			if (!groups.has(beer.brewery)) groups.set(beer.brewery, []);
			groups.get(beer.brewery).push(beer);
		}
		for (const [brewery, beers] of groups) {
			const sec = document.createElement("section");
			sec.className = "brewery-group";
			sec.dataset.brewery = brewery;
			sec._beers = beers;

			const head = document.createElement("button");
			head.type = "button";
			head.className = "grp-head";
			head.innerHTML = '<span class="grp-title"></span><span class="grp-sub"></span><i class="fa-solid fa-chevron-down grp-chev" aria-hidden="true"></i>';
			head.querySelector(".grp-title").textContent = brewery;
			head.querySelector(".grp-sub").textContent = groupSummary(beers);
			head.addEventListener("click", () => {
				const open = sec.classList.contains("collapsed");
				setGroupOpen(sec, open);
				if (open) collapsed.delete(brewery); else collapsed.add(brewery);
				saveCollapsed();
			});

			const row = document.createElement("div");
			row.className = "row g-3 grp-body";
			for (const beer of beers) row.appendChild(buildCard(beer));

			sec.append(head, row);
			// While searching, show every match even in collapsed breweries.
			setGroupOpen(sec, searching || !collapsed.has(brewery));
			frag.appendChild(sec);
		}
	}
	el.list.appendChild(frag);

	const emptyMsgs = {
		all: ["No beers match", "Try a different search or clear the filters."],
		wishlist: ["Your wishlist is empty", "Tap 🎁 Wishlist on any beer you want to try at the fest."],
		stamped: ["No stamps yet", "Tap Stamp after you try a beer to fill up your passport."],
		favorites: ["No favorites yet", "Tap ⭐ Favorite on the beers you loved."],
	};
	const showEmpty = list.length === 0;
	el.empty.classList.toggle("d-none", !showEmpty);
	if (showEmpty) {
		const searching = (el.q.value || "").trim() && view !== "all";
		[el.emptyTitle.textContent, el.emptyText.textContent] = searching ? emptyMsgs.all : emptyMsgs[view];
	}
}

function updateCounts() {
	const fest = festivalBeers();
	const wish = fest.filter(b => isWish(b.id)).length;
	const stamped = fest.filter(b => isStamped(b.id)).length;
	const fav = fest.filter(b => isFav(b.id)).length;

	el.countAll.textContent = fest.length;
	el.countWishlist.textContent = wish;
	el.countStamped.textContent = stamped;
	el.countFav.textContent = fav;

	el.statStampedOf.textContent = stamped;
	el.statTotal.textContent = fest.length;
	const pct = fest.length ? Math.round((stamped / fest.length) * 100) : 0;
	el.progressFill.style.width = `${pct}%`;
	el.progressBar.setAttribute("aria-valuenow", String(pct));

	const y = getSelectedYear(), s = getSelectedSeason();
	el.heroSub.textContent = y || s ? `${s ?? ""} ${y ?? ""} tasting passport`.replace(/\s+/g, " ").trim() : "Tasting passport · all festivals";
}

function applyFilters() {
	const q = el.q.value;
	const list = festivalBeers()
		.filter(b => matchesQuery(b, q) && viewFilters[view](b))
		.sort(sorters[el.sort.value] || sorters.brewery);

	render(list);
	updateCounts();
	renderActiveFilterBadges();
}

function setView(v) {
	view = viewFilters[v] ? v : "all";
	for (const btn of el.views) {
		const on = btn.dataset.view === view;
		btn.classList.toggle("on", on);
		btn.setAttribute("aria-selected", String(on));
	}
	applyFilters();
}

function populateFilters() {
	const years = Array.from(new Set(beers.map(b => b.year))).sort((a, b) => b - a);
	const seasons = Array.from(new Set(beers.map(b => b.season))).sort();

	el.year.innerHTML = `<option value="All">All years</option>` + years.map(y => `<option value="${y}">${y}</option>`).join("");
	el.season.innerHTML = `<option value="All">All seasons</option>` + seasons.map(s => `<option value="${s}">${s}</option>`).join("");

	// Default to this year's festival, or the newest one we have.
	const currentYear = new Date().getFullYear();
	el.year.value = String(years.includes(currentYear) ? currentYear : years[0] ?? "All");
	const currentSeason = getCurrentSeason();
	if (seasons.includes(currentSeason)) el.season.value = currentSeason;
}

// ---- Save / Sync behavior ----
async function doSaveWithKey(key) {
	await saveProfileToBlobs(key, {
		favorites: profile.favorites,
		drank: profile.drank,
		wishlist: profile.wishlist,
	});
}

async function doSyncWithKey(key) {
	profile = normalizeProfile(await loadProfileFromBlobs(key));
	saveLocalProfile();
}

function wireEvents() {
	el.q.addEventListener("input", applyFilters);
	for (const ctl of [el.year, el.season, el.sort]) ctl.addEventListener("change", applyFilters);
	for (const btn of el.views) btn.addEventListener("click", () => setView(btn.dataset.view));

	$("btnExpandAll").addEventListener("click", () => {
		collapsed.clear();
		saveCollapsed();
		for (const sec of el.list.querySelectorAll(".brewery-group")) setGroupOpen(sec, true);
	});
	$("btnCollapseAll").addEventListener("click", () => {
		for (const sec of el.list.querySelectorAll(".brewery-group")) {
			collapsed.add(sec.dataset.brewery);
			setGroupOpen(sec, false);
		}
		saveCollapsed();
	});

	el.btnResetFilters.addEventListener("click", () => {
		el.q.value = "";
		el.sort.value = "brewery";
		populateFilters();
		setView("all");
	});

	$("btnHelp").addEventListener("click", () => helpModal.show());
	$("helpModal").addEventListener("hidden.bs.modal", () => {
		try { localStorage.setItem("beerfest_seen_help", "1"); } catch { /* private mode */ }
	});

	el.btnSave.addEventListener("click", async () => {
		if (!profileKey) {
			el.saveKey.value = "";
			saveModal.show();
			return;
		}
		try {
			await doSaveWithKey(profileKey);
			notify(`Saved to ${profileKey}`);
		} catch {
			notify("Couldn't save right now. Your picks are still kept on this device.");
		}
	});

	el.saveModal.addEventListener("shown.bs.modal", () => el.saveKey.focus());
	el.syncModal.addEventListener("shown.bs.modal", () => el.syncKey.focus());
	el.saveKey.addEventListener("keydown", e => { if (e.key === "Enter") el.saveModalConfirm.click(); });
	el.syncKey.addEventListener("keydown", e => { if (e.key === "Enter") el.syncModalConfirm.click(); });

	el.saveModalConfirm.addEventListener("click", async () => {
		const key = (el.saveKey.value || "").trim();
		if (!key) return;
		try {
			setActiveProfileKey(key);
			await doSaveWithKey(key);
			saveModal.hide();
			notify(`Saved to ${key}`);
		} catch {
			notify("Couldn't save right now. Your picks are still kept on this device.");
		}
	});

	el.btnSync.addEventListener("click", () => {
		el.syncKey.value = profileKey || "";
		syncModal.show();
	});

	el.syncModalConfirm.addEventListener("click", async () => {
		const key = (el.syncKey.value || "").trim();
		if (!key) return;
		try {
			await doSyncWithKey(key);
			setActiveProfileKey(key);
			syncModal.hide();
			applyFilters();
			notify(`Loaded ${key}`);
		} catch {
			notify("Couldn't load that profile.");
		}
	});

	el.btnClearProfile.addEventListener("click", () => {
		setActiveProfileKey("");
		profile = emptyProfile();
		saveLocalProfile();
		applyFilters();
		notify("Signed out. Starting a fresh passport.");
	});
}

// ---- Auto save ----
let autosaveTimer = null;

function queueAutosave() {
	if (!profileKey) return; // picks are kept in localStorage; server save needs a profile name
	if (autosaveTimer) clearTimeout(autosaveTimer);
	autosaveTimer = setTimeout(async () => {
		autosaveTimer = null;
		try {
			await doSaveWithKey(profileKey);
		} catch {
			console.warn("Auto-save failed");
		}
	}, 600);
}

// ---- boot (NO fetch; uses window.BEERS so file:// works) ----
function main() {
	wireEvents();

	const data = Array.isArray(window.BEERS) ? window.BEERS : [];
	beers = data.map(b => {
		const beer = {
			id: String(b.id ?? "").trim(),
			name: b.name ?? "Unnamed Beer",
			brewery: b.brewery ?? "Unknown Brewery",
			style: b.style ?? "",
			description: b.description ?? "",
			year: Number(b.year),
			season: b.season ?? "Unknown",
			abv: b.abv == null || b.abv === "" ? null : Number(b.abv),
			tags: Array.isArray(b.tags) ? b.tags : [],
		};
		beer._hay = normalize(`${beer.name} ${beer.brewery} ${beer.style} ${beer.description} ${beer.year} ${beer.season} ${beer.abv ?? ""} ${beer.tags.join(" ")}`);
		return beer;
	}).filter(b => b.id);

	populateFilters();
	setActiveProfileKey(profileKey);
	applyFilters();

	// Server sync only works on Netlify (functions available). Locally it fails
	// quietly and the localStorage copy is used.
	// First visit: explain wishlist / stamp / favorite.
	let seenHelp = false;
	try { seenHelp = localStorage.getItem("beerfest_seen_help") === "1"; } catch { /* private mode */ }
	if (!seenHelp) helpModal.show();

	if (profileKey) {
		doSyncWithKey(profileKey).then(applyFilters).catch(() => { });
	}
}

main();
