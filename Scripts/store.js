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
// A profile can only be loaded or saved from a device signed in with its PIN
// (the server keeps that in an HttpOnly cookie). Without it the server answers
// 401 "pin_required"; that error carries .pinRequired and .claimed.
async function pinError(res, fallback) {
	const data = await res.json().catch(() => ({}));
	const err = new Error(data.error || fallback);
	if (res.status === 401 && data.error === "pin_required") {
		err.pinRequired = true;
		err.claimed = !!data.claimed;
	}
	return err;
}

async function loadProfileFromBlobs(key) {
	const res = await fetch(`/.netlify/functions/profile-load?key=${encodeURIComponent(key)}`, {
		method: "GET",
		cache: "no-store",
	});
	if (!res.ok) throw await pinError(res, "Load failed");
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
	if (!res.ok) throw await pinError(res, "Save failed");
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
		} catch (err) {
			if (err.pinRequired) requirePin(err);
			else console.warn("Auto-save failed");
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

// ---- profile sign-in (name + 4-digit PIN) ----
// Pages set onProfileChange to re-render after a sign-in, sign-out or load.
let onProfileChange = () => { };

function setProfileKey(key) {
	profileKey = (key || "").trim();
	if (profileKey) setCookie("beerfest_profileKey", profileKey, 365);
	else deleteCookie("beerfest_profileKey");
}

async function authCall(body) {
	const res = await fetch("/.netlify/functions/profile-auth", {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify(body),
	});
	const data = await res.json().catch(() => ({ ok: false, error: "network" }));
	return { status: res.status, ...data };
}

async function signOutProfile() {
	await authCall({ action: "signout" }).catch(() => { });
	setProfileKey("");
	profile = emptyProfile();
	saveLocalProfile();
	onProfileChange();
}

// Loads the active profile from the server. If this device isn't signed in
// (an existing profile that has no PIN yet, or a PIN set elsewhere), asks for it.
async function syncActiveProfile() {
	if (!profileKey) return;
	try {
		await doSyncWithKey(profileKey);
		onProfileChange();
	} catch (err) {
		if (err.pinRequired) requirePin(err);
		// Otherwise offline / running locally: keep the copy on this device.
	}
}

let pinPromptOpen = false;
function requirePin(err) {
	if (pinPromptOpen || !profileKey) return;
	signInFlow({ name: profileKey, forced: true, claimed: err?.claimed });
}

// Shows the PIN dialog, then loads (existing profile) or creates (new name)
// the profile. Resolves true when signed in.
async function signInFlow(opts = {}) {
	if (pinPromptOpen) return false;
	pinPromptOpen = true;
	try {
		const r = await openPinDialog(opts);
		if (!r) return false;
		if (r.signedOut) { await signOutProfile(); return false; }
		setProfileKey(r.name);
		if (r.claimedNow && !r.existed) await doSaveWithKey(r.name); // new profile keeps this device's picks
		else await doSyncWithKey(r.name);
		onProfileChange(r);
		return true;
	} finally {
		pinPromptOpen = false;
	}
}

const PIN_MODAL_HTML = `
<div class="modal fade" id="pinModal" tabindex="-1" aria-labelledby="pinTitle" aria-hidden="true">
	<div class="modal-dialog modal-dialog-centered">
		<form class="modal-content" id="pinForm" novalidate>
			<div class="modal-header">
				<h5 class="modal-title" id="pinTitle">Your profile</h5>
				<button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Close" id="pinClose"></button>
			</div>
			<div class="modal-body">
				<div id="pinStepName">
					<p class="muted mb-2">Enter your profile name. New here? Pick a name and you'll choose a 4-digit PIN next.</p>
					<label class="form-label" for="pinName">Profile name</label>
					<input class="form-control" id="pinName" placeholder="Name" maxlength="40" autocomplete="username" autocapitalize="off" spellcheck="false" />
					<div class="form-text">Not case-sensitive.</div>
				</div>
				<div id="pinStepPin" hidden>
					<p class="mb-2" id="pinLead"></p>
					<label class="form-label" for="pinCode" id="pinCodeLabel">PIN</label>
					<input class="form-control pin-input" id="pinCode" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="4" autocomplete="off" />
					<div id="pinConfirmWrap" hidden>
						<label class="form-label mt-3" for="pinConfirm">Type it again</label>
						<input class="form-control pin-input" id="pinConfirm" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="4" autocomplete="off" />
					</div>
					<div class="form-text" id="pinHint"></div>
				</div>
				<div class="pin-error mt-3" id="pinErr" role="alert"></div>
			</div>
			<div class="modal-footer">
				<button type="button" class="btn btn-festive-ghost me-auto" id="pinBack" hidden>Use a different name</button>
				<button type="button" class="btn btn-festive-ghost" id="pinSignOut" hidden>Sign out</button>
				<button type="submit" class="btn btn-festive" id="pinGo">Next</button>
			</div>
		</form>
	</div>
</div>`;

// opts: { name, forced, claimed }
//   forced: an existing signed-in device that now needs a PIN; can't be dismissed,
//           only completed, switched to another name, or signed out.
// Resolves { name, claimedNow, existed } | { signedOut: true } | null (cancelled).
async function openPinDialog(opts = {}) {
	if (!document.getElementById("pinModal")) document.body.insertAdjacentHTML("beforeend", PIN_MODAL_HTML);
	// Don't stack on another open dialog (e.g. the first-visit help).
	const open = document.querySelector(".modal.show");
	if (open) await new Promise(r => open.addEventListener("hidden.bs.modal", r, { once: true }));

	const $p = id => document.getElementById(id);
	const modalEl = $p("pinModal");
	bootstrap.Modal.getInstance(modalEl)?.dispose();
	const modal = new bootstrap.Modal(modalEl, opts.forced ? { backdrop: "static", keyboard: false } : {});
	$p("pinClose").hidden = !!opts.forced;
	$p("pinSignOut").hidden = !opts.forced;

	let step = "name";
	let name = "";
	let status = null; // { exists, claimed }
	let result = null;

	const err = t => { $p("pinErr").textContent = t || ""; };
	const busy = on => { $p("pinGo").disabled = on; };
	const digitsOnly = e => { e.target.value = e.target.value.replace(/\D/g, "").slice(0, 4); };
	$p("pinCode").oninput = digitsOnly;
	$p("pinConfirm").oninput = digitsOnly;

	function showName() {
		step = "name";
		$p("pinTitle").textContent = "Sign in or create a profile";
		$p("pinStepName").hidden = false;
		$p("pinStepPin").hidden = true;
		$p("pinBack").hidden = true;
		$p("pinGo").textContent = "Next";
		err("");
		setTimeout(() => $p("pinName").focus(), 50);
	}

	function showPin() {
		step = "pin";
		const n = escapeHtml(name);
		const setting = !status.claimed;
		$p("pinStepName").hidden = true;
		$p("pinStepPin").hidden = false;
		$p("pinBack").hidden = false;
		$p("pinConfirmWrap").hidden = !setting;
		$p("pinCode").value = "";
		$p("pinConfirm").value = "";
		$p("pinCode").autocomplete = setting ? "new-password" : "current-password";
		$p("pinCodeLabel").textContent = setting ? "Choose a 4-digit PIN" : "PIN";
		if (status.claimed) {
			$p("pinTitle").textContent = "Enter your PIN";
			$p("pinLead").innerHTML = `<strong>${n}</strong> is protected with a PIN.`;
			$p("pinHint").textContent = "Not your profile? That name is taken, so pick another. Forgot your PIN? Ask the organizer to reset it.";
			$p("pinGo").textContent = "Sign in";
		} else if (status.exists) {
			$p("pinTitle").textContent = "Protect your profile";
			$p("pinLead").innerHTML = `Profiles now need a PIN. Choose one for <strong>${n}</strong> so only you can open and change it.`;
			$p("pinHint").textContent = "You'll only type it once on each phone.";
			$p("pinGo").textContent = "Set PIN";
		} else {
			$p("pinTitle").textContent = "Create your profile";
			$p("pinLead").innerHTML = `Choose a PIN for <strong>${n}</strong>. You'll need it to open your passport on another phone.`;
			$p("pinHint").textContent = "You'll only type it once on each phone.";
			$p("pinGo").textContent = "Create profile";
		}
		err("");
		setTimeout(() => $p("pinCode").focus(), 50);
	}

	async function goName() {
		name = $p("pinName").value.trim();
		if (!name) return err("Enter a name.");
		if (name.length > 40 || /[\/\\]/.test(name)) return err("Use up to 40 characters, without slashes.");
		busy(true);
		try {
			const r = await authCall({ action: "status", name });
			if (!r.ok) return err("Couldn't reach the server. Try again in a moment.");
			status = r;
			showPin();
		} catch {
			err("Couldn't reach the server. Try again in a moment.");
		} finally { busy(false); }
	}

	async function goPin() {
		const pin = $p("pinCode").value;
		if (!/^\d{4}$/.test(pin)) return err("The PIN is 4 digits.");
		if (!status.claimed && $p("pinConfirm").value !== pin) return err("The two PINs don't match.");
		busy(true);
		try {
			const r = await authCall({ action: "signin", name, pin });
			if (r.ok) {
				result = { name, claimedNow: r.claimedNow, existed: r.existed };
				modal.hide();
				return;
			}
			$p("pinCode").value = "";
			if (r.error === "wrong_pin") {
				// Someone may have just claimed it, or it's not theirs.
				if (!status.claimed) { status = { ...status, claimed: true }; showPin(); }
				err(r.triesLeft > 0
					? `Wrong PIN. ${r.triesLeft} ${r.triesLeft === 1 ? "try" : "tries"} left before a 15-minute wait. Name taken? Pick another.`
					: "Wrong PIN. Too many tries, so wait 15 minutes. Name taken? Pick another.");
			} else if (r.error === "too_many_tries") {
				err(`Too many wrong PINs. Try again in ${r.retryMin} minute${r.retryMin === 1 ? "" : "s"}, or pick another name.`);
			} else if (r.error === "bad_name") {
				showName(); err("Use up to 40 characters, without slashes.");
			} else {
				err("Couldn't sign in right now. Try again in a moment.");
			}
		} catch {
			err("Couldn't reach the server. Try again in a moment.");
		} finally { busy(false); }
	}

	$p("pinForm").onsubmit = e => { e.preventDefault(); step === "name" ? goName() : goPin(); };
	$p("pinBack").onclick = () => { $p("pinName").value = ""; showName(); };
	$p("pinSignOut").onclick = () => { result = { signedOut: true }; modal.hide(); };

	if (opts.name) {
		name = opts.name;
		$p("pinName").value = name;
		status = { exists: true, claimed: !!opts.claimed };
		showPin();
	} else {
		$p("pinName").value = "";
		showName();
	}

	return new Promise(resolve => {
		modalEl.addEventListener("hidden.bs.modal", () => resolve(result), { once: true });
		modal.show();
	});
}

function escapeHtml(s) {
	return String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}
