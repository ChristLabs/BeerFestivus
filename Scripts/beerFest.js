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
};

const helpModal = new bootstrap.Modal($("helpModal"));
const toast = bootstrap.Toast.getOrCreateInstance(el.toast, { delay: 2200 });

const SHARE_URL = "https://beeeeer.netlify.app/";

function setupShare() {
	const shareModal = new bootstrap.Modal($("shareModal"));
	$("btnShare").addEventListener("click", () => shareModal.show());
	$("menuShare").addEventListener("click", () => shareModal.show());
	$("btnCopyLink").addEventListener("click", async () => {
		try {
			await navigator.clipboard.writeText(SHARE_URL);
			notify("Link copied. Paste it anywhere to share.");
		} catch {
			notify(SHARE_URL);
		}
	});
	if (navigator.share) {
		const btn = $("btnNativeShare");
		btn.classList.remove("d-none");
		btn.addEventListener("click", () => {
			navigator.share({ title: "Beer Festivus", text: "Track the beers you try at the fest", url: SHARE_URL }).catch(() => { /* cancelled */ });
		});
	}
}

function notify(text) {
	el.toastText.textContent = text;
	toast.show();
}

let beers = [];
let view = "all";

const isWish = id => !!profile.wishlist[id];
const isStamped = id => !!profile.drank[id];
const isFav = id => !!profile.favorites[id];

function showProfileLabel() {
	el.activeProfileLabel.textContent = profileKey ? profileKey : "Not saved";
	$("menuProfileLabel").textContent = profileKey ? `Profile: ${profileKey}` : "Profile: not saved";
	el.btnSave.querySelector("span").textContent = profileKey ? "Save now" : "Create a profile";
	el.btnSync.querySelector("span").textContent = profileKey ? "Switch profile" : "Sign in to a profile";
	el.btnClearProfile.closest("li").hidden = !profileKey;
	el.btnClearProfile.closest("li").previousElementSibling.hidden = !profileKey;
}

// store.js calls this after a sign-in, sign-out or server load.
onProfileChange = r => {
	showProfileLabel();
	applyFilters();
	if (r?.name) notify(r.claimedNow ? (r.existed ? `PIN set. ${r.name} is yours.` : `Welcome, ${r.name}!`) : `Signed in as ${r.name}`);
};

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
		if (isWish(beer.id)) removeFromWishlist(beer.id);
		else addToWishlist(beer.id);
		if (isWish(beer.id)) notify(`🎁 ${beer.name} added to your wishlist`);
	} else if (action === "stamp") {
		toggle("drank", beer.id);
		if (isStamped(beer.id)) {
			// Tried it, so it's no longer something you still want to try.
			delete profile.wishlist[beer.id];
			notify(profileKey
				? `🍺 ${beer.name} stamped!`
				: `🍺 ${beer.name} stamped! Create a profile (top right) to show up on the leaderboard.`);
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
	const timedChip = card.querySelector(".chip-timed");
	if (beer.timedPours.length) {
		timedChip.innerHTML = '<i class="fa-solid fa-clock me-1"></i>';
		timedChip.append(`Timed pour ${beer.timedPours.map(fmtTime).join(", ")}`);
		card.classList.add("is-timed");
	}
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
	renderTimed();
}

// ---- timed pours (Scripts/timed-pours.js) ----
const POURING_MINUTES = 20; // how long a pour shows as "Pouring now"
// Always show festival-local time, even on a phone set to another time zone.
const fmtTime = d => d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit", timeZone: window.TIMED_POUR_FESTIVAL?.timeZone });

const ALERT_MINUTES = 10; // pop-up this long before a wishlisted pour

// Countdown like "1:12:05" or "9:42".
function fmtCountdown(ms) {
	const t = Math.max(0, Math.ceil(ms / 1000));
	const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), sec = t % 60;
	const pad = n => String(n).padStart(2, "0");
	return h ? `${h}:${pad(m)}:${pad(sec)}` : `${m}:${pad(sec)}`;
}

function pourStatus(at, now) {
	const ms = at - now;
	if (ms > 0) return { cls: ms <= 60 * 60000 ? "soon" : "later", text: `in ${fmtCountdown(ms)}` };
	if (-ms < POURING_MINUTES * 60000) return { cls: "now", text: "Pouring now" };
	return { cls: "past", text: "Tapped" };
}

function timedRow(pour, beer, status, isNext) {
	const li = document.createElement("li");
	li.className = `timed-row is-${status.cls}${isNext ? " is-next" : ""}`;
	li.classList.toggle("is-wish", isWish(beer.id));
	li.classList.toggle("is-stamped", isStamped(beer.id));
	li.innerHTML = `
		<span class="timed-time"></span>
		<button type="button" class="timed-beer" title="Find this beer"><span class="timed-name"></span><span class="timed-meta"></span></button>
		<span class="timed-status"></span>
		<span class="timed-acts">
			<button type="button" class="timed-act wish" aria-pressed="false"><i class="fa-solid fa-gift"></i></button>
			<button type="button" class="timed-act stamp" aria-pressed="false"><i class="fa-solid fa-stamp"></i></button>
		</span>`;
	li.querySelector(".timed-time").textContent = fmtTime(pour.at);
	li.querySelector(".timed-name").textContent = beer.name;
	li.querySelector(".timed-meta").textContent = [beer.brewery, beer.abv != null ? `${beer.abv.toFixed(1)}%` : "", pour.note].filter(Boolean).join(" · ");
	const st = li.querySelector(".timed-status");
	st.textContent = status.text;
	st.dataset.at = String(pour.at.getTime());
	st.dataset.cls = status.cls;

	const wish = li.querySelector(".wish"), stamp = li.querySelector(".stamp");
	wish.setAttribute("aria-pressed", String(isWish(beer.id)));
	stamp.setAttribute("aria-pressed", String(isStamped(beer.id)));
	wish.setAttribute("aria-label", `${isWish(beer.id) ? "Remove from" : "Add to"} wishlist: ${beer.name}`);
	stamp.setAttribute("aria-label", `${isStamped(beer.id) ? "Unstamp" : "Stamp"} ${beer.name}`);
	wish.addEventListener("click", () => timedAction(beer, "wish"));
	stamp.addEventListener("click", () => timedAction(beer, "stamp"));
	li.querySelector(".timed-beer").addEventListener("click", () => {
		el.q.value = beer.name;
		setView("all");
		el.list.scrollIntoView({ behavior: "smooth", block: "start" });
	});
	return li;
}

function timedAction(beer, action) {
	if (action === "wish") {
		if (isWish(beer.id)) removeFromWishlist(beer.id);
		else { addToWishlist(beer.id); notify(`🎁 ${beer.name} added to your wishlist`); }
	} else {
		toggle("drank", beer.id);
		if (isStamped(beer.id)) { delete profile.wishlist[beer.id]; notify(`🍺 ${beer.name} stamped!`); }
	}
	saveLocalProfile();
	queueAutosave();
	applyFilters();
}

// ---- pop-up for wishlisted pours that are about to start ----
const ALERTED_KEY = "beerfest_pour_alerts";
let alerted = new Set();
try { alerted = new Set(JSON.parse(localStorage.getItem(ALERTED_KEY) || "[]")); } catch { /* ignore */ }
let pourModal = null, alertOpen = null;

function checkPourAlerts(now) {
	if (alertOpen) return;
	const inFest = new Map(festivalBeers().map(b => [b.id, b]));
	for (const pour of window.TIMED_POUR_LIST || []) {
		const beer = inFest.get(pour.id);
		const ms = pour.at - now;
		const k = `${pour.id}@${pour.at.getTime()}`;
		if (!beer || !isWish(beer.id) || alerted.has(k)) continue;
		if (ms > ALERT_MINUTES * 60000 || ms < -POURING_MINUTES * 60000) continue;
		alerted.add(k);
		try { localStorage.setItem(ALERTED_KEY, JSON.stringify([...alerted])); } catch { /* private mode */ }
		showPourAlert(pour, beer);
		return;
	}
}

function showPourAlert(pour, beer) {
	pourModal ??= new bootstrap.Modal($("pourAlertModal"));
	alertOpen = { pour, beer };
	$("pourAlertName").textContent = beer.name;
	$("pourAlertMeta").textContent = [beer.brewery, pour.note].filter(Boolean).join(" · ");
	$("pourAlertTime").textContent = fmtTime(pour.at);
	tickPourAlert(new Date());
	try { navigator.vibrate?.([200, 100, 200]); } catch { /* unsupported */ }
	pourModal.show();
}

function tickPourAlert(now) {
	if (!alertOpen) return;
	const ms = alertOpen.pour.at - now;
	$("pourAlertTitle").textContent = ms > 0 ? "Timed pour coming up!" : "Timed pour is pouring now!";
	$("pourAlertCountdown").textContent = ms > 0 ? fmtCountdown(ms) : "Now";
}

// Every second: tick the countdowns, re-render when a pour changes state.
function tickTimed() {
	const now = new Date();
	let changed = false;
	for (const st of document.querySelectorAll("#timedPours .timed-status[data-at]")) {
		const status = pourStatus(new Date(Number(st.dataset.at)), now);
		if (status.cls !== st.dataset.cls) { changed = true; break; }
		st.textContent = status.text;
	}
	if (changed) renderTimed();
	tickPourAlert(now);
	checkPourAlerts(now);
}
function renderTimed() {
	const sec = $("timedPours");
	const inFest = new Map(festivalBeers().map(b => [b.id, b]));
	const pours = (window.TIMED_POUR_LIST || []).filter(p => inFest.has(p.id));
	sec.classList.toggle("d-none", pours.length === 0);
	if (!pours.length) return;

	const now = new Date();
	const up = $("timedUpcoming"), past = $("timedPast");
	up.innerHTML = "";
	past.innerHTML = "";
	let nextMarked = false, pastCount = 0;
	for (const pour of pours) {
		const beer = inFest.get(pour.id);
		const status = pourStatus(pour.at, now);
		if (status.cls === "past") {
			past.prepend(timedRow(pour, beer, status, false));
			pastCount++;
			continue;
		}
		const isNext = !nextMarked && status.cls !== "now";
		if (isNext) nextMarked = true;
		up.appendChild(timedRow(pour, beer, status, isNext));

	}
	if (!up.children.length) {
		const li = document.createElement("li");
		li.className = "timed-empty";
		li.textContent = "That's all the timed pours for today.";
		up.appendChild(li);
	}
	$("timedPastWrap").classList.toggle("d-none", pastCount === 0);
	$("timedPastCount").textContent = pastCount;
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
	$("menuHelp").addEventListener("click", () => helpModal.show());
	setupShare();
	$("helpModal").addEventListener("hidden.bs.modal", () => {
		try { localStorage.setItem("beerfest_seen_help", "1"); } catch { /* private mode */ }
	});

	const signIn = () => signInFlow().catch(() => notify("Couldn't reach your profile right now. Try again in a moment."));

	el.btnSave.addEventListener("click", async () => {
		if (!profileKey) return signIn();
		try {
			await doSaveWithKey(profileKey);
			notify(`Saved to ${profileKey}`);
		} catch (err) {
			if (err.pinRequired) requirePin(err);
			else notify("Couldn't save right now. Your picks are still kept on this device.");
		}
	});

	el.btnSync.addEventListener("click", signIn);

	el.btnClearProfile.addEventListener("click", async () => {
		await signOutProfile();
		notify("Signed out. Starting a fresh passport.");
	});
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
			timedPours: Array.isArray(b.timedPours) ? b.timedPours.map(t => new Date(t)) : [],
		};
		beer._hay = normalize(`${beer.name} ${beer.brewery} ${beer.style} ${beer.description} ${beer.year} ${beer.season} ${beer.abv ?? ""} ${beer.tags.join(" ")}`);
		return beer;
	}).filter(b => b.id);

	populateFilters();
	showProfileLabel();
	applyFilters();
	$("pourAlertModal").addEventListener("hidden.bs.modal", () => { alertOpen = null; });
	$("pourAlertFind").addEventListener("click", () => {
		const beer = alertOpen?.beer;
		pourModal.hide();
		if (!beer) return;
		el.q.value = beer.name;
		setView("all");
		el.list.scrollIntoView({ behavior: "smooth", block: "start" });
	});
	tickTimed();
	setInterval(tickTimed, 1000);

	// Server sync only works on Netlify (functions available). Locally it fails
	// quietly and the localStorage copy is used.
	// First visit: explain wishlist / stamp / favorite.
	let seenHelp = false;
	try { seenHelp = localStorage.getItem("beerfest_seen_help") === "1"; } catch { /* private mode */ }
	if (!seenHelp) helpModal.show();

	// Existing profiles without a PIN (or a new phone) get the PIN screen here.
	syncActiveProfile();
}

main();
