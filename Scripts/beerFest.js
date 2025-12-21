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
	return (s ?? "").toString().toLowerCase().trim();
}

function getCurrentSeason(d = new Date()) {
	const m = d.getMonth(); // 0-11
	if (m <= 1 || m === 11) return "Winter";
	if (m <= 4) return "Spring";
	if (m <= 7) return "Summer";
	return "Fall";
}

// ---- DOM ----
const el = {
	activeProfileLabel: document.getElementById("activeProfileLabel"),

	q: document.getElementById("q"),
	year: document.getElementById("year"),
	season: document.getElementById("season"),
	activeFilters: document.getElementById("activeFilters"),

	onlyFav: document.getElementById("onlyFav"),
	onlyDrank: document.getElementById("onlyDrank"),
	btnResetFilters: document.getElementById("btnResetFilters"),

	btnSave: document.getElementById("btnSave"),
	btnSync: document.getElementById("btnSync"),
	btnClearProfile: document.getElementById("btnClearProfile"),

	statShown: document.getElementById("statShown"),
	statFav: document.getElementById("statFav"),
	statDrank: document.getElementById("statDrank"),

	list: document.getElementById("list"),
	tpl: document.getElementById("beerTpl"),

	saveModal: document.getElementById("saveModal"),
	saveKey: document.getElementById("saveKey"),
	saveModalConfirm: document.getElementById("saveModalConfirm"),

	syncModal: document.getElementById("syncModal"),
	syncKey: document.getElementById("syncKey"),
	syncModalConfirm: document.getElementById("syncModalConfirm"),
};

const saveModal = new bootstrap.Modal(el.saveModal);
const syncModal = new bootstrap.Modal(el.syncModal);

// ---- state ----
let beers = [];
let profileKey = (getCookie("beerfest_profileKey") || "").trim();
let profile = { v: 1, favorites: {}, drank: {}, updatedAt: null };

function setActiveProfileKey(key) {
	profileKey = (key || "").trim();
	if (profileKey) setCookie("beerfest_profileKey", profileKey, 365);
	else deleteCookie("beerfest_profileKey");

	el.activeProfileLabel.textContent = profileKey ? `Profile: ${profileKey}` : "No profile";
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
	const parts = current ? current.split(/\s+/).filter(Boolean) : [];
	const lower = new Set(parts.map(p => p.toLowerCase()));

	if (!lower.has(t.toLowerCase())) parts.push(t);

	el.q.value = parts.join(" ").trim();
	applyFilters();
}

// ---- filtering ----
function matchesQuery(beer, q) {
	if (!q) return true;

	const tags = Array.isArray(beer.tags) ? beer.tags.join(" ") : "";
	const hay = `${beer.name} ${beer.brewery} ${beer.style} ${beer.description} ${beer.year} ${beer.season} ${beer.abv ?? ""} ${tags}`;

	return normalize(hay).includes(normalize(q));
}


function getSelectedYear() {
	const v = el.year.value;
	return v === "All" ? null : Number(v);
}
function getSelectedSeason() {
	const v = el.season.value;
	return v === "All" ? null : v;
}

// ---- badges under search ----
function renderActiveFilterBadges() {
	const badges = [];

	const q = (el.q.value || "").trim();
	const year = el.year.value;
	const season = el.season.value;

	if (q) {
		badges.push({
			id: "q",
			label: `Search: ${q}`,
			clear: () => { el.q.value = ""; }
		});
	}

	if (year && year !== "All") {
		badges.push({
			id: "year",
			label: `Year: ${year}`,
			clear: () => { el.year.value = "All"; }
		});
	}

	if (season && season !== "All") {
		badges.push({
			id: "season",
			label: `Season: ${season}`,
			clear: () => { el.season.value = "All"; }
		});
	}

	if (el.onlyFav.checked) {
		badges.push({
			id: "onlyFav",
			label: "Favorites",
			clear: () => { el.onlyFav.checked = false; }
		});
	}

	if (el.onlyDrank.checked) {
		badges.push({
			id: "onlyDrank",
			label: "Drank",
			clear: () => { el.onlyDrank.checked = false; }
		});
	}

	el.activeFilters.innerHTML = "";

	for (const b of badges) {
		const span = document.createElement("span");
		span.className = "badge rounded-pill text-bg-secondary filter-badge";

		const text = document.createElement("span");
		text.textContent = b.label;

		const close = document.createElement("button");
		close.type = "button";
		close.className = "btn-close btn-close-white";
		close.ariaLabel = "Clear filter";

		close.addEventListener("click", () => {
			b.clear();
			applyFilters();
		});

		span.appendChild(text);
		span.appendChild(close);
		el.activeFilters.appendChild(span);
	}
}

// ---- rendering ----
function render(list) {
	el.list.innerHTML = "";

	let favCount = 0;
	let drankCount = 0;

	for (const beer of list) {
		const node = el.tpl.content.cloneNode(true);

		node.querySelector(".beer-name").textContent = beer.name;
		node.querySelector(".brewery").textContent = beer.brewery;
		node.querySelector(".style").textContent = beer.style;
		node.querySelector(".meta").textContent = `${beer.year} • ${beer.season}`;
		node.querySelector(".desc").textContent = beer.description;
		const abvText = (beer.abv == null || Number.isNaN(beer.abv)) ? "ABV: —" : `ABV: ${beer.abv.toFixed(1)}%`;
		node.querySelector(".abv").textContent = abvText;

		// tags row (clickable)
		const tagsRow = node.querySelector(".tagsRow");
		const tags = Array.isArray(beer.tags) ? beer.tags : [];
		for (const t of tags) {
			const btn = document.createElement("button");
			btn.type = "button";
			btn.className = "badge rounded-pill tag-pill text-light";
			btn.textContent = t;
			btn.title = "Add tag to search";
			btn.addEventListener("click", () => addTagToSearch(t));
			tagsRow.appendChild(btn);
		}

		const btnFav = node.querySelector(".btn-fav");
		const chkDrank = node.querySelector(".chk-drank");

		const isFav = !!profile.favorites[beer.id];
		const isDrank = !!profile.drank[beer.id];

		btnFav.innerHTML = isFav ? '<i class="fa-solid fa-star"></i>' : '<i class="fa-regular fa-star"></i>';
		btnFav.classList.toggle("on", isFav);

		chkDrank.checked = isDrank;

		btnFav.addEventListener("click", () => {
			if (profile.favorites[beer.id]) delete profile.favorites[beer.id];
			else profile.favorites[beer.id] = true;

			applyFilters();
			queueAutosave();
		});

		chkDrank.addEventListener("change", () => {
			if (chkDrank.checked) profile.drank[beer.id] = true;
			else delete profile.drank[beer.id];

			applyFilters();
			queueAutosave();
		});

		el.list.appendChild(node);
	}

	for (const beer of list) {
		if (profile.favorites[beer.id]) favCount++;
		if (profile.drank[beer.id]) drankCount++;
	}

	el.statShown.textContent = String(list.length);
	el.statFav.textContent = String(favCount);
	el.statDrank.textContent = String(drankCount);
}

function applyFilters() {
	const q = el.q.value;
	const year = getSelectedYear();
	const season = getSelectedSeason();

	let list = beers.filter(b =>
		matchesQuery(b, q) &&
		(year == null || b.year === year) &&
		(season == null || b.season === season)
	);

	if (el.onlyFav.checked) list = list.filter(b => !!profile.favorites[b.id]);
	if (el.onlyDrank.checked) list = list.filter(b => !!profile.drank[b.id]);

	render(list);
	renderActiveFilterBadges();
}

function populateFilters() {
	const years = Array.from(new Set(beers.map(b => b.year))).sort((a, b) => b - a);
	const seasons = Array.from(new Set(beers.map(b => b.season))).sort();

	el.year.innerHTML = `<option value="All">All</option>` + years.map(y => `<option value="${y}">${y}</option>`).join("");
	el.season.innerHTML = `<option value="All">All</option>` + seasons.map(s => `<option value="${s}">${s}</option>`).join("");

	const currentYear = new Date().getFullYear();
	const currentSeason = getCurrentSeason();

	if (years.includes(currentYear)) el.year.value = String(currentYear);
	if (seasons.includes(currentSeason)) el.season.value = currentSeason;
}

// ---- Save / Sync behavior ----
async function doSaveWithKey(key) {
	await saveProfileToBlobs(key, {
		favorites: profile.favorites,
		drank: profile.drank,
	});
}

async function doSyncWithKey(key) {
	const loaded = await loadProfileFromBlobs(key);

	profile = {
		v: 1,
		favorites: normalizeBoolMapKeys(loaded.favorites),
		drank: normalizeBoolMapKeys(loaded.drank),
		updatedAt: loaded.updatedAt ?? null,
	};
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

function wireEvents() {
	for (const ctl of [el.q, el.year, el.season, el.onlyFav, el.onlyDrank]) {
		ctl.addEventListener("input", applyFilters);
		ctl.addEventListener("change", applyFilters);
	}

	el.btnResetFilters.addEventListener("click", () => {
		el.q.value = "";
		el.onlyFav.checked = false;
		el.onlyDrank.checked = false;

		el.year.value = "All";
		el.season.value = "All";

		applyFilters();
	});

	// NAV: Save
	el.btnSave.addEventListener("click", async () => {
		if (!profileKey) {
			el.saveKey.value = "";
			saveModal.show();
			return;
		}
		try {
			await doSaveWithKey(profileKey);
			el.activeProfileLabel.textContent = `Profile: ${profileKey} (saved)`;
			setTimeout(() => setActiveProfileKey(profileKey), 1200);
		} catch {
			alert("Save failed.");
		}
	});

	el.saveModalConfirm.addEventListener("click", async () => {
		const key = (el.saveKey.value || "").trim();
		if (!key) return;

		try {
			setActiveProfileKey(key);
			await doSaveWithKey(key);
			saveModal.hide();
			applyFilters();
		} catch {
			alert("Save failed.");
		}
	});

	// NAV: Sync
	el.btnSync.addEventListener("click", () => {
		el.syncKey.value = profileKey || "";
		syncModal.show();
	});

	el.syncModalConfirm.addEventListener("click", async () => {
		const key = (el.syncKey.value || "").trim();
		if (!key) return;

		try {
			setActiveProfileKey(key);
			await doSyncWithKey(key);
			syncModal.hide();
			applyFilters();
		} catch {
			alert("Sync failed.");
		}
	});

	// Clear active profile
	el.btnClearProfile.addEventListener("click", () => {
		setActiveProfileKey("");
		profile = { v: 1, favorites: {}, drank: {}, updatedAt: null };
		applyFilters();
	});
}

// ---- boot (NO fetch; uses window.BEERS so file:// works) ----
function main() {
	wireEvents();

	const data = Array.isArray(window.BEERS) ? window.BEERS : [];

	beers = data.map(b => ({
		id: String(b.id ?? "").trim(),
		name: b.name ?? "Unnamed Beer",
		brewery: b.brewery ?? "Unknown Brewery",
		style: b.style ?? "Unknown Style",
		description: b.description ?? "",
		year: Number(b.year),
		season: b.season ?? "Unknown",
		abv: b.abv == null || b.abv === "" ? null : Number(b.abv),
		tags: Array.isArray(b.tags) ? b.tags : [],
	})).filter(b => b.id);

	populateFilters();
	setActiveProfileKey(profileKey);

	// Auto-sync only works when running on Netlify (functions available).
	// If you open locally via file:// this will just fail silently.
	if (profileKey) {
		doSyncWithKey(profileKey)
			.catch(() => { })
			.finally(() => applyFilters());
	} else {
		applyFilters();
	}
}

//-- Auto save
let autosaveTimer = null;

function queueAutosave() {
	if (!profileKey) return; // only autosave when a profile is active

	// debounce so rapid clicking doesn't hammer the function
	if (autosaveTimer) clearTimeout(autosaveTimer);

	autosaveTimer = setTimeout(async () => {
		autosaveTimer = null;
		try {
			await doSaveWithKey(profileKey);
			// optional tiny status flash
			el.activeProfileLabel.textContent = `Profile: ${profileKey} (saved)`;
			setTimeout(() => setActiveProfileKey(profileKey), 900);
		} catch {
			// don’t block UI for autosave failures
			console.warn("Auto-save failed");
		}
	}, 600);
}


main();
