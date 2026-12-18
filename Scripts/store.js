// Shared passport state for every page (passport, wishlist route).
// Classic script: the top-level names below are shared with later scripts.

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

// ---- profile ----
// Profile shape (stored in Netlify Blobs and mirrored to localStorage):
//   wishlist:      beers you want to try      (cleared once you stamp the beer)
//   wishlistOrder: your tasting route, in order; stamped beers stay in it as "done"
//   drank:         beers you've tried ("stamped"); key kept as "drank" for old profiles
//   favorites:     beers you liked
const LOCAL_KEY = "beerfest_profile";
const emptyProfile = () => ({ v: 2, favorites: {}, drank: {}, wishlist: {}, wishlistOrder: [], updatedAt: null });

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
function normalizeOrder(list) {
	if (!Array.isArray(list)) return [];
	return [...new Set(list.map(x => String(x ?? "").trim()).filter(Boolean))];
}
function normalizeProfile(p) {
	const out = {
		v: 2,
		favorites: normalizeBoolMapKeys(p?.favorites),
		drank: normalizeBoolMapKeys(p?.drank),
		wishlist: normalizeBoolMapKeys(p?.wishlist),
		wishlistOrder: normalizeOrder(p?.wishlistOrder),
		updatedAt: p?.updatedAt ?? null,
	};
	// Older profiles have no order yet: wishlisted beers go on the end.
	for (const id of Object.keys(out.wishlist)) if (!out.wishlistOrder.includes(id)) out.wishlistOrder.push(id);
	return out;
}

function addToWishlist(id) {
	profile.wishlist[id] = true;
	profile.wishlistOrder = profile.wishlistOrder.filter(x => x !== id);
	profile.wishlistOrder.push(id);
}
function removeFromWishlist(id) {
	delete profile.wishlist[id];
	profile.wishlistOrder = profile.wishlistOrder.filter(x => x !== id);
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

async function doSaveWithKey(key) {
	await saveProfileToBlobs(key, {
		favorites: profile.favorites,
		drank: profile.drank,
		wishlist: profile.wishlist,
		wishlistOrder: profile.wishlistOrder,
	});
}

async function doSyncWithKey(key) {
	profile = normalizeProfile(await loadProfileFromBlobs(key));
	saveLocalProfile();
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

// Save the latest picks if the page is closed mid-debounce.
window.addEventListener("pagehide", () => {
	if (!autosaveTimer || !profileKey) return;
	clearTimeout(autosaveTimer);
	autosaveTimer = null;
	const body = JSON.stringify({
		favorites: profile.favorites, drank: profile.drank,
		wishlist: profile.wishlist, wishlistOrder: profile.wishlistOrder,
	});
	navigator.sendBeacon?.(`/.netlify/functions/profile-save?key=${encodeURIComponent(profileKey)}`, new Blob([body], { type: "application/json" }));
});
