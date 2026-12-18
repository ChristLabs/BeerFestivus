#!/usr/bin/env node
// Generates the beer list for one festival (season + year) and merges it into
// Scripts/beers.js.
//
//   npm run beers -- --season Winter --year 2026 <source>
//
// <source> can be:
//   - the festival's tasting-passport page URL, e.g.
//     https://wbg-winter-beer-fest-2026-passport.unitedcart4.chatgpt.site/
//     (or that page saved as .html, or its "lineup" JSON saved as .json).
//     The list is read from the page's <script id="lineup"> JSON, and a copy
//     is saved to data/<season>-<year>.csv so it can be hand-fixed and re-run.
//   - a CSV/TSV file, e.g. data/winter-2026.csv (see data/beers-template.csv).
//
// CSV/TSV columns (header row required, case-insensitive, order doesn't matter):
//   brewery      required
//   name         required
//   abvStyle     optional  free text as the brewery wrote it, e.g. "7.3% Winter IPA"
//   abv          optional  number; overrides what is parsed from abvStyle
//   style        optional  text; overrides what is parsed from abvStyle
//   description  optional
//
// Entries already in beers.js for the same season + year are replaced; all
// other years are kept exactly as they are. Run with --dry-run to print a
// summary without writing the file.

"use strict";

const fs = require("fs");
const path = require("path");

const BEERS_FILE = path.join(__dirname, "..", "Scripts", "beers.js");
const HEADER = "// beers-data.js\n// Local-friendly: no fetch needed, just a global variable.\n";

function usage(msg) {
	if (msg) console.error(`Error: ${msg}\n`);
	console.error("Usage: node tools/generate-beers.js --season <Season> --year <YYYY> [--dry-run] <file.csv|file.tsv>");
	process.exit(1);
}

function parseArgs(argv) {
	const opts = { dryRun: false };
	for (let i = 0; i < argv.length; i++) {
		const a = argv[i];
		if (a === "--season") opts.season = argv[++i];
		else if (a === "--year") opts.year = Number(argv[++i]);
		else if (a === "--dry-run") opts.dryRun = true;
		else if (a === "-h" || a === "--help") usage();
		else if (a.startsWith("--")) usage(`unknown option ${a}`);
		else opts.file = a;
	}
	if (!opts.season) usage("--season is required");
	if (!Number.isInteger(opts.year)) usage("--year must be a whole number");
	if (!opts.file) usage("input file is required");
	opts.season = opts.season[0].toUpperCase() + opts.season.slice(1).toLowerCase();
	return opts;
}

// RFC 4180-style parser: quoted fields, doubled quotes, newlines inside quotes.
function parseDelimited(text, delim) {
	const rows = [];
	let row = [], field = "", inQuotes = false;
	for (let i = 0; i < text.length; i++) {
		const c = text[i];
		if (inQuotes) {
			if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
			else if (c === '"') inQuotes = false;
			else field += c;
		} else if (c === '"' && field === "") inQuotes = true;
		else if (c === delim) { row.push(field); field = ""; }
		else if (c === "\n" || c === "\r") {
			if (c === "\r" && text[i + 1] === "\n") i++;
			row.push(field); rows.push(row); row = []; field = "";
		} else field += c;
	}
	if (field !== "" || row.length) { row.push(field); rows.push(row); }
	return rows.filter(r => r.some(f => f.trim() !== ""));
}

// The passport site embeds its pour list as <script type="application/json" id="lineup">.
function rowsFromLineupHtml(html) {
	const m = html.match(/<script[^>]*id=["']lineup["'][^>]*>([\s\S]*?)<\/script>/i);
	if (!m) throw new Error('no <script id="lineup"> data found in the page');
	return rowsFromLineupJson(JSON.parse(m[1]));
}

function rowsFromLineupJson(list) {
	if (!Array.isArray(list)) throw new Error("lineup JSON is not a list");
	return list.map(p => ({
		brewery: String(p.brewery || "").trim(),
		name: String(p.name || "").trim(),
		abvstyle: String(p.meta || "").trim(),
		description: String(p.notes || "").trim(),
	}));
}

async function readSource(src) {
	if (/^https?:\/\//i.test(src)) {
		const res = await fetch(src, { headers: { "User-Agent": "Mozilla/5.0 (beerfestivus generator)" } });
		if (!res.ok) throw new Error(`${src} returned HTTP ${res.status}`);
		return { rows: rowsFromLineupHtml(await res.text()), fromLineup: true };
	}
	if (/\.html?$/i.test(src)) return { rows: rowsFromLineupHtml(fs.readFileSync(src, "utf8")), fromLineup: true };
	if (/\.json$/i.test(src)) return { rows: rowsFromLineupJson(JSON.parse(fs.readFileSync(src, "utf8"))), fromLineup: true };
	return { rows: readRows(src), fromLineup: false };
}

function toCsv(rows) {
	const cols = ["brewery", "name", "abvStyle", "style", "description"];
	const esc = v => (/[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
	const body = rows.map(r => cols.map(c => esc(r[c.toLowerCase()] || "")).join(","));
	return [cols.join(","), ...body].join("\n") + "\n";
}

function readRows(file) {
	const text = fs.readFileSync(file, "utf8").replace(/^\uFEFF/, "");
	const firstLine = text.split(/\r?\n/, 1)[0];
	const delim = file.endsWith(".tsv") || firstLine.includes("\t") ? "\t" : ",";
	const [header, ...rows] = parseDelimited(text, delim);
	const keys = header.map(h => h.trim().toLowerCase().replace(/[^a-z]/g, ""));
	const alias = { abvstyleraw: "abvstyle", abvandstyle: "abvstyle", beer: "name", beername: "name" };
	const cols = keys.map(k => alias[k] || k);
	for (const req of ["brewery", "name"]) {
		if (!cols.includes(req)) usage(`input is missing a "${req}" column (found: ${header.join(", ")})`);
	}
	return rows.map(r => Object.fromEntries(cols.map((c, i) => [c, (r[i] ?? "").trim()])));
}

function slug(s) {
	return String(s)
		.toLowerCase()
		.normalize("NFD").replace(/[\u0300-\u036f]/g, "")
		.replace(/&/g, " and ")
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-+|-+$/g, "");
}

// Pull the ABV and style out of free text like "7.3% Winter IPA",
// "Holiday Ale / ABV: 8.6%", "9% - Pastry Stout" or "7.3% ABV 24 IBU".
function parseAbvStyle(raw) {
	let text = String(raw || "").trim();
	let abv = null;

	const withPct = text.match(/~?\s*(\d+(?:\.\d+)?)\s*%/);
	const leadingNum = text.match(/^~?\s*(\d+(?:\.\d+)?)(?=\s|$|,|;|\/)/);
	const m = withPct || leadingNum;
	if (m) {
		const n = Number(m[1]);
		if (n >= 0 && n <= 70) { abv = n; text = text.replace(m[0], " "); }
	}

	let style = text
		.replace(/\bABV\b\s*:?/gi, " ")
		.replace(/\b\d+\s*IBUs?\b/gi, " ")
		.replace(/\s+/g, " ")
		.replace(/^[\s,;/|.\-–:]+|[\s,;/|.\-–:]+$/g, "")
		.trim();
	if (/^n\/?a$/i.test(style)) style = "";

	return { abv, style };
}

// Flatten hard-wrapped text to one line, and drop a leading line that only
// repeats the beer name and a trailing "OG 1.090 / ABV 8.3% / IBU 35" spec line.
function cleanDescription(text, name) {
	const lines = String(text || "").split(/\r?\n/).map(l => l.trim()).filter(Boolean);
	const norm = s => s.toLowerCase().replace(/[^a-z0-9]/g, "");
	if (lines.length > 1 && lines[0].length <= 60 && !/[.!?]$/.test(lines[0]) && norm(lines[0]).startsWith(norm(name))) lines.shift();
	if (lines.length > 1 && /^OG\s*\d/i.test(lines[lines.length - 1])) lines.pop();
	return lines.join(" ").replace(/\s+/g, " ").trim();
}

function toBeer(row, season, year) {
	const parsed = parseAbvStyle(row.abvstyle);
	const abv = row.abv !== undefined && row.abv !== ""
		? Number(String(row.abv).replace(/[%~]/g, ""))
		: parsed.abv;
	const style = row.style || parsed.style;
	const abvStyleRaw = row.abvstyle ?? [abv != null ? `${abv}%` : "", style].filter(Boolean).join(" ");
	return {
		id: `${slug(row.brewery)}_${slug(season)}-${year}_${slug(row.name) || "unnamed"}`,
		brewery: row.brewery,
		name: row.name,
		abv: Number.isFinite(abv) ? Math.round(abv * 10) / 10 : null,
		style,
		abvStyleRaw,
		description: cleanDescription(row.description, row.name),
		season,
		year,
	};
}

function loadExisting() {
	if (!fs.existsSync(BEERS_FILE)) return [];
	const sandbox = { window: {} };
	new Function("window", fs.readFileSync(BEERS_FILE, "utf8"))(sandbox.window);
	return Array.isArray(sandbox.window.BEERS) ? sandbox.window.BEERS : [];
}

// Matches the existing file: 4-space entries, ABV always shown with one decimal.
function serialize(beers) {
	const json = JSON.stringify(beers, null, 2)
		.replace(/^(\s*"abv": )(\d+)(,?)$/gm, "$1$2.0$3")
		.split("\n")
		.map((line, i) => (i === 0 ? line : "  " + line))
		.join("\n");
	return `${HEADER}window.BEERS = ${json};\n`;
}

async function main() {
	const opts = parseArgs(process.argv.slice(2));
	const { rows, fromLineup } = await readSource(opts.file);
	if (!rows.length) usage(`${opts.file} has no beer rows`);
	const fresh = rows.map(r => toBeer(r, opts.season, opts.year));

	const seen = new Map();
	for (const b of fresh) {
		const n = (seen.get(b.id) || 0) + 1;
		seen.set(b.id, n);
		if (n > 1) b.id = `${b.id}-${n}`;
	}
	fresh.sort((a, b) => a.brewery.localeCompare(b.brewery, "en", { sensitivity: "base" }) || 0);

	const existing = loadExisting();
	const kept = existing.filter(b => !(b.season === opts.season && Number(b.year) === opts.year));
	const replaced = existing.length - kept.length;
	const merged = [...kept, ...fresh];

	const noAbv = fresh.filter(b => b.abv == null);
	const noStyle = fresh.filter(b => !b.style);
	console.log(`${opts.season} ${opts.year}: ${fresh.length} beers from ${new Set(fresh.map(b => b.brewery)).size} breweries` +
		(replaced ? ` (replacing ${replaced} existing)` : ""));
	if (noAbv.length) console.log(`  No ABV: ${noAbv.map(b => `${b.brewery} / ${b.name}`).join("; ")}`);
	if (noStyle.length) console.log(`  No style: ${noStyle.map(b => `${b.brewery} / ${b.name}`).join("; ")}`);
	console.log(`Total in beers.js: ${merged.length}`);

	if (opts.dryRun) return;
	if (fromLineup) {
		const csvFile = path.join(__dirname, "..", "data", `${slug(opts.season)}-${opts.year}.csv`);
		fs.mkdirSync(path.dirname(csvFile), { recursive: true });
		fs.writeFileSync(csvFile, toCsv(rows));
		console.log(`Saved source list to ${path.relative(process.cwd(), csvFile)}`);
	}
	fs.writeFileSync(BEERS_FILE, serialize(merged));
	console.log(`Wrote ${path.relative(process.cwd(), BEERS_FILE)}`);
}

if (require.main === module) {
	main().catch(err => { console.error(`Error: ${err.message}`); process.exit(1); });
}

module.exports = { parseAbvStyle, parseDelimited, cleanDescription, slug, toBeer, serialize };
