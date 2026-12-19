import {
	json, normName, validNewName, profileKey, profileExists, getAuth,
	claimOrSignIn, signedInName, authCookie, clearAuthCookie, store,
} from "../lib/auth.mjs";

// POST { action, name, pin }
//   status  -> { exists, claimed, signedIn }   (is this name taken / does it have a PIN?)
//   signin  -> sets the device cookie. Claims the name if it has no PIN yet,
//              otherwise checks the PIN (5 wrong tries per 15 minutes).
//   signout -> clears the device cookie.

export default async (request) => {
	try {
		if (request.method !== "POST") return json(405, { ok: false, error: "Method Not Allowed" });
		const body = await request.json().catch(() => null);
		if (!body || typeof body !== "object") return json(400, { ok: false, error: "Invalid JSON body" });

		const action = String(body.action || "");
		if (action === "signout") {
			return json(200, { ok: true }, { "Set-Cookie": clearAuthCookie() });
		}

		const name = normName(body.name);
		if (!name) return json(400, { ok: false, error: "missing_name" });

		if (action === "status") {
			const [exists, rec, who] = await Promise.all([profileExists(name), getAuth(name), signedInName(request)]);
			return json(200, { ok: true, name, exists, claimed: !!rec, signedIn: who === name });
		}

		if (action === "signin") {
			const existed = await profileExists(name);
			if (!existed && !(await getAuth(name)) && !validNewName(name)) {
				return json(400, { ok: false, error: "bad_name" });
			}
			const r = await claimOrSignIn(name, body.pin);
			if (!r.ok) {
				const { status, ok, ...rest } = r;
				return json(status, { ok: false, ...rest });
			}
			if (r.claimedNow && !existed) {
				// Brand-new profile: create it so the name shows up right away.
				await store().setJSON(profileKey(name), {
					v: 2, favorites: {}, drank: {}, wishlist: {}, wishlistOrder: [], updatedAt: new Date().toISOString(),
				});
			}
			return json(200, { ok: true, name, claimedNow: r.claimedNow, existed }, { "Set-Cookie": authCookie(r.token) });
		}

		return json(400, { ok: false, error: "unknown_action" });
	} catch (e) {
		console.error("profile-auth error:", e);
		return json(500, { ok: false, error: "Server error" });
	}
};
