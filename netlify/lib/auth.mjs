import { getStore } from "@netlify/blobs";
import { createHmac, randomBytes, scrypt, timingSafeEqual } from "node:crypto";

// Profile PINs and device sign-in, shared by the profile functions.
//
// Blobs (store "beerfest"):
//   profiles/<name>.json   the passport itself (unchanged shape)
//   auth/<name>.json       { salt, hash, tid, claimedAt, fails: [ms, ...] }
//   config/token-secret    random secret for signing device tokens (made on first use;
//                          set a TOKEN_SECRET env var instead if you prefer)
//
// A name with no auth blob is "unclaimed": the first person to set a PIN owns it.
// After a correct PIN the server sets an HttpOnly cookie holding a signed token
// (name + tid). Resetting a PIN (admin) deletes the auth blob, which also
// invalidates every device token for that name because the tid is gone.

export const COOKIE = "bf_auth";
const COOKIE_MAX_AGE = 400 * 24 * 3600; // browsers cap cookies at 400 days
const MAX_FAILS = 5;
const FAIL_WINDOW_MS = 15 * 60 * 1000;

export const store = () => getStore("beerfest");

export function json(status, body, headers = {}) {
	return new Response(JSON.stringify(body), {
		status,
		headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...headers },
	});
}

// Names are case-insensitive: "Bob" and "bob" are the same profile.
export function normName(raw) {
	return String(raw ?? "").trim().toLowerCase();
}
export function validNewName(name) {
	return name.length >= 1 && name.length <= 40 && !/[\/\\]/.test(name);
}
export const validPin = pin => /^\d{4}$/.test(String(pin ?? ""));

export const profileKey = name => `profiles/${name}.json`;
const authKey = name => `auth/${name}.json`;

export async function getAuth(name) {
	return store().get(authKey(name), { type: "json", consistency: "strong" });
}
async function putAuth(name, rec) {
	await store().setJSON(authKey(name), rec);
}
export async function deleteAuth(name) {
	await store().delete(authKey(name));
}
export async function profileExists(name) {
	const d = await store().get(profileKey(name), { type: "json", consistency: "strong" });
	return !!d;
}

// ---- PIN hashing ----
function scryptHex(pin, salt) {
	return new Promise((resolve, reject) =>
		scrypt(String(pin), salt, 32, (err, key) => (err ? reject(err) : resolve(key.toString("hex"))))
	);
}
function hexEqual(a, b) {
	const x = Buffer.from(String(a), "hex");
	const y = Buffer.from(String(b), "hex");
	return x.length === y.length && x.length > 0 && timingSafeEqual(x, y);
}

// ---- token signing ----
let cachedSecret = null;
async function secret() {
	if (process.env.TOKEN_SECRET) return process.env.TOKEN_SECRET;
	if (cachedSecret) return cachedSecret;
	const s = store();
	let v = await s.get("config/token-secret", { type: "text", consistency: "strong" });
	if (!v) {
		v = randomBytes(32).toString("hex");
		await s.set("config/token-secret", v);
	}
	cachedSecret = v;
	return v;
}
const b64u = buf => Buffer.from(buf).toString("base64url");

async function signToken(name, tid) {
	const body = b64u(JSON.stringify({ n: name, t: tid, iat: Date.now() }));
	const sig = createHmac("sha256", await secret()).update(body).digest("base64url");
	return `${body}.${sig}`;
}

function readCookie(request, name) {
	const header = request.headers.get("cookie") || "";
	for (const part of header.split(";")) {
		const i = part.indexOf("=");
		if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
	}
	return null;
}

// Returns the signed-in name for this request, or null.
export async function signedInName(request) {
	const token = readCookie(request, COOKIE);
	if (!token || !token.includes(".")) return null;
	const [body, sig] = token.split(".");
	const expected = createHmac("sha256", await secret()).update(body).digest("base64url");
	const a = Buffer.from(sig || "");
	const b = Buffer.from(expected);
	if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
	let payload;
	try { payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8")); } catch { return null; }
	const name = normName(payload?.n);
	if (!name || !payload?.t) return null;
	const rec = await getAuth(name);
	return rec && rec.tid === payload.t ? name : null;
}

// True when this request may read/write the named profile.
export async function canAccess(request, name) {
	return (await signedInName(request)) === name;
}

export function authCookie(token) {
	return `${COOKIE}=${encodeURIComponent(token)}; Path=/; Max-Age=${COOKIE_MAX_AGE}; HttpOnly; Secure; SameSite=Lax`;
}
export function clearAuthCookie() {
	return `${COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`;
}

// Response for a profile request without a valid sign-in.
export async function pinRequired(name) {
	const claimed = !!(await getAuth(name));
	return json(401, { ok: false, error: "pin_required", claimed });
}

// ---- claim / sign in ----
// Result: { ok: true, token, claimedNow } or { ok: false, status, error, ... }
export async function claimOrSignIn(name, pin) {
	if (!validPin(pin)) return { ok: false, status: 400, error: "bad_pin_format" };
	const rec = await getAuth(name);
	const now = Date.now();

	if (!rec) {
		// Unclaimed: first PIN wins.
		const salt = randomBytes(16).toString("hex");
		const tid = randomBytes(12).toString("hex");
		await putAuth(name, { salt, hash: await scryptHex(pin, salt), tid, claimedAt: new Date(now).toISOString(), fails: [] });
		return { ok: true, token: await signToken(name, tid), claimedNow: true };
	}

	const fails = (Array.isArray(rec.fails) ? rec.fails : []).filter(t => now - t < FAIL_WINDOW_MS);
	if (fails.length >= MAX_FAILS) {
		const retryMin = Math.max(1, Math.ceil((fails[0] + FAIL_WINDOW_MS - now) / 60000));
		return { ok: false, status: 429, error: "too_many_tries", retryMin };
	}

	if (hexEqual(await scryptHex(pin, rec.salt), rec.hash)) {
		if (fails.length) await putAuth(name, { ...rec, fails: [] });
		return { ok: true, token: await signToken(name, rec.tid), claimedNow: false };
	}

	fails.push(now);
	await putAuth(name, { ...rec, fails });
	return { ok: false, status: 401, error: "wrong_pin", triesLeft: MAX_FAILS - fails.length };
}

// ---- admin ----
// Spaces around either key are ignored (an env var pasted with a trailing
// space or newline otherwise never matches what the admin page sends).
function sameKey(given, expected) {
	const a = Buffer.from(String(given ?? "").trim());
	const b = Buffer.from(String(expected ?? "").trim());
	return a.length === b.length && a.length > 0 && timingSafeEqual(a, b);
}

export function adminOk(request) {
	const expected = (globalThis.Netlify?.env?.get?.("ADMIN_KEY") ?? process.env.ADMIN_KEY ?? "").trim();
	if (!expected) return { ok: false, res: json(503, { ok: false, error: "Admin is not set up. Add an ADMIN_KEY environment variable in Netlify." }) };
	const given = request.headers.get("x-admin-key");
	if (sameKey(given, expected)) return { ok: true };
	const hint = sameKey(String(given ?? "").toLowerCase(), expected.toLowerCase())
		? "Wrong admin key (check upper/lower case)"
		: "Wrong admin key";
	return { ok: false, res: json(401, { ok: false, error: hint }) };
}

export async function claimedNames() {
	const { blobs } = await store().list({ prefix: "auth/" });
	return new Set(blobs.map(b => b.key.replace(/^auth\//, "").replace(/\.json$/, "")));
}
