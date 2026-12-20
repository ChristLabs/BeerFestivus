// "My tasting route": the wishlist as an ordered list you drink through.
// Order lives in profile.wishlistOrder (see store.js). Stamped beers stay in the
// order and show under "Done"; removing a beer from the wishlist drops it.

const $ = id => document.getElementById(id);
const BEERS = Array.isArray(window.BEERS) ? window.BEERS : [];
const beerById = new Map(BEERS.map(b => [b.id, b]));
const festKey = b => `${b.season}|${b.year}`;
const toast = bootstrap.Toast.getOrCreateInstance($("toast"), { delay: 2200 });

function notify(text) {
	$("toastText").textContent = text;
	toast.show();
}

function getCurrentSeason(d = new Date()) {
	const m = d.getMonth();
	if (m <= 1 || m === 11) return "Winter";
	if (m <= 4) return "Spring";
	if (m <= 7) return "Summer";
	return "Fall";
}

function populateFests() {
	const fests = [...new Map(BEERS.map(b => [festKey(b), `${b.season} ${b.year}`]))]
		.sort((a, b) => b[0].split("|")[1] - a[0].split("|")[1] || a[0].localeCompare(b[0]));
	$("fest").innerHTML = fests.map(([k, label]) => `<option value="${k}">${label}</option>`).join("");
	const current = `${getCurrentSeason()}|${new Date().getFullYear()}`;
	if (fests.some(([k]) => k === current)) $("fest").value = current;
}

// Beers on the route for the selected festival.
function routeIds() {
	const fest = $("fest").value;
	return profile.wishlistOrder.filter(id => beerById.has(id) && festKey(beerById.get(id)) === fest);
}
const activeIds = () => routeIds().filter(id => profile.wishlist[id] && !profile.drank[id]);
const doneIds = () => routeIds().filter(id => profile.drank[id]);

// Replace this festival's active beers in the global order with `newActive`,
// keeping other festivals and done beers where they were.
function setActiveOrder(newActive) {
	const active = new Set(newActive);
	const queue = [...newActive];
	profile.wishlistOrder = profile.wishlistOrder.map(id => (active.has(id) ? queue.shift() : id));
	persist();
}

function persist() {
	saveLocalProfile();
	queueAutosave();
}

// ---- rendering ----
function beerMeta(b) {
	const timed = (b.timedPours || []).map(t => new Date(t).toLocaleTimeString([], { hour: "numeric", minute: "2-digit", timeZone: window.TIMED_POUR_FESTIVAL?.timeZone }));
	return [timed.length ? `⏰ Timed pour ${timed.join(", ")}` : "", b.brewery, b.style, b.abv != null ? `${Number(b.abv).toFixed(1)}%` : ""].filter(Boolean).join(" · ");
}

// Tap a beer to show its description under it.
const openDesc = new Set();
function textHtml(b, esc) {
	const desc = (b.description || "").trim();
	const open = openDesc.has(b.id);
	const meta = `<span class="route-name">${esc(b.name)}</span><span class="route-meta">${esc(beerMeta(b))}</span>`;
	if (!desc) return `<span class="route-text">${meta}</span>`;
	return `<button type="button" class="route-text has-desc" data-act="desc" aria-expanded="${open}" title="${open ? "Hide" : "Show"} description">${meta}<span class="route-more"><i class="fa-solid fa-chevron-down"></i>${open ? "Hide" : "Description"}</span></button>`;
}
function descHtml(b, esc) {
	const desc = (b.description || "").trim();
	return desc && openDesc.has(b.id) ? `<p class="route-desc">${esc(desc)}</p>` : "";
}

function itemHtml(b, i, done, count = 0) {
	const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
	if (done) {
		return `<li class="route-item is-done" data-id="${esc(b.id)}">
			<span class="route-num"><i class="fa-solid fa-check"></i></span>
			${textHtml(b, esc)}
			<span class="route-actions">
				<button type="button" class="route-btn fav" data-act="fav" aria-pressed="${!!profile.favorites[b.id]}" title="${profile.favorites[b.id] ? "Remove favorite" : "Favorite"}" aria-label="${profile.favorites[b.id] ? "Remove favorite" : "Favorite"}: ${esc(b.name)}"><i class="fa-${profile.favorites[b.id] ? "solid" : "regular"} fa-star"></i></button>
				<button type="button" class="route-btn" data-act="undo" title="Undo stamp" aria-label="Undo stamp for ${esc(b.name)}"><i class="fa-solid fa-rotate-left"></i></button>
			</span>
			${descHtml(b, esc)}
		</li>`;
	}
	return `<li class="route-item" data-id="${esc(b.id)}">
		<span class="route-handle" title="Drag to reorder" aria-hidden="true"><i class="fa-solid fa-grip-vertical"></i></span>
		<div class="dropdown route-pos">
			<button type="button" class="route-num" data-bs-toggle="dropdown" data-bs-auto-close="outside" aria-expanded="false" title="Move to a spot" aria-label="Move ${esc(b.name)}, now number ${i + 1}">${i + 1}</button>
			<div class="dropdown-menu route-menu">
				<form class="route-move" data-id="${esc(b.id)}">
					<label class="route-move-label" for="mv-${i}">Move to spot</label>
					<div class="d-flex gap-2">
						<input class="form-control form-control-sm" id="mv-${i}" type="number" inputmode="numeric" min="1" max="${count}" value="${i + 1}" aria-label="New spot, 1 to ${count}">
						<button type="submit" class="btn btn-sm btn-festive">Move</button>
					</div>
				</form>
				<hr class="dropdown-divider">
				<button type="button" class="dropdown-item" data-act="top"><i class="fa-solid fa-angles-up fa-fw me-2"></i>Send to top</button>
				<button type="button" class="dropdown-item" data-act="bottom"><i class="fa-solid fa-angles-down fa-fw me-2"></i>Send to bottom</button>
			</div>
		</div>
		${textHtml(b, esc)}
		<span class="route-actions">
			<button type="button" class="route-btn" data-act="up" aria-label="Move ${esc(b.name)} up"><i class="fa-solid fa-chevron-up"></i></button>
			<button type="button" class="route-btn" data-act="down" aria-label="Move ${esc(b.name)} down"><i class="fa-solid fa-chevron-down"></i></button>
			<button type="button" class="route-btn stamp" data-act="stamp" aria-label="Stamp ${esc(b.name)}"><i class="fa-solid fa-stamp"></i></button>
			<button type="button" class="route-btn" data-act="remove" aria-label="Remove ${esc(b.name)} from wishlist"><i class="fa-solid fa-xmark"></i></button>
		</span>
		${descHtml(b, esc)}
	</li>`;
}

function render() {
	const active = activeIds();
	const done = doneIds();
	const total = active.length + done.length;

	$("route").innerHTML = active.map((id, i) => itemHtml(beerById.get(id), i, false, active.length)).join("");
	$("done").innerHTML = done.map((id, i) => itemHtml(beerById.get(id), i, true)).join("");
	$("doneWrap").classList.toggle("d-none", done.length === 0);
	$("hint").classList.toggle("d-none", active.length < 2);
	$("btnLight").disabled = $("btnBrewery").disabled = active.length < 2;

	const empty = total === 0;
	$("empty").classList.toggle("d-none", !empty);
	if (!empty && active.length === 0) {
		$("empty").classList.remove("d-none");
		$("emptyTitle").textContent = "Route complete! 🎉";
	} else {
		$("emptyTitle").textContent = "Your wishlist is empty";
	}

	const next = active[0] && beerById.get(active[0]);
	$("nextUp").classList.toggle("d-none", !next);
	if (next) {
		$("nextName").textContent = next.name;
		$("nextMeta").textContent = beerMeta(next);
		$("nextDesc").textContent = (next.description || "").trim();
	}

	$("doneCount").textContent = done.length;
	$("totalCount").textContent = total;
	const pct = total ? Math.round((done.length / total) * 100) : 0;
	$("progressFill").style.width = `${pct}%`;
	$("progressBar").setAttribute("aria-valuenow", String(pct));
	$("sub").textContent = `${$("fest").selectedOptions[0]?.textContent ?? ""} · ${active.length} to go`;
}

// ---- actions ----
function stamp(id) {
	profile.drank[id] = true;
	delete profile.wishlist[id]; // stays in wishlistOrder, so it shows as done
	persist();
	render();
	notify(`🍺 ${beerById.get(id)?.name ?? "Beer"} stamped!`);
}

function act(id, action) {
	const active = activeIds();
	const i = active.indexOf(id);
	if (action === "up" && i > 0) { [active[i - 1], active[i]] = [active[i], active[i - 1]]; setActiveOrder(active); render(); focusBtn(id, "up"); }
	else if (action === "down" && i >= 0 && i < active.length - 1) { [active[i + 1], active[i]] = [active[i], active[i + 1]]; setActiveOrder(active); render(); focusBtn(id, "down"); }
	else if (action === "top") moveTo(id, 1);
	else if (action === "bottom") moveTo(id, active.length);
	else if (action === "stamp") stamp(id);
	else if (action === "desc") {
		if (openDesc.has(id)) openDesc.delete(id); else openDesc.add(id);
		render();
		($("route").querySelector(`[data-id="${CSS.escape(id)}"] [data-act="desc"]`) || $("done").querySelector(`[data-id="${CSS.escape(id)}"] [data-act="desc"]`))?.focus();
	}
	else if (action === "remove") { removeFromWishlist(id); persist(); render(); notify("Removed from your wishlist"); }
	else if (action === "fav") {
		const name = beerById.get(id)?.name ?? "Beer";
		if (profile.favorites[id]) delete profile.favorites[id];
		else { profile.favorites[id] = true; notify(`⭐ ${name} is a favorite`); }
		persist();
		render();
		$("done").querySelector(`[data-id="${CSS.escape(id)}"] [data-act="fav"]`)?.focus();
	}
	else if (action === "undo") {
		delete profile.drank[id];
		profile.wishlist[id] = true;
		persist();
		render();
	}
}
// Move a beer to spot `pos` (1-based) on the route.
function moveTo(id, pos) {
	const active = activeIds().filter(x => x !== id);
	const to = Math.min(Math.max(1, Math.round(pos) || 1), active.length + 1);
	active.splice(to - 1, 0, id);
	setActiveOrder(active);
	render();
	notify(`${beerById.get(id)?.name ?? "Beer"} moved to #${to}`);
	$("route").querySelector(`[data-id="${CSS.escape(id)}"]`)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
}

$("route").addEventListener("submit", e => {
	const form = e.target.closest(".route-move");
	if (!form) return;
	e.preventDefault();
	moveTo(form.dataset.id, Number(form.querySelector("input").value));
});
$("route").addEventListener("shown.bs.dropdown", e => {
	const input = e.target.closest(".route-pos")?.querySelector("input");
	input?.focus();
	input?.select();
});

function focusBtn(id, action) {
	$("route").querySelector(`[data-id="${CSS.escape(id)}"] [data-act="${action}"]`)?.focus();
}

for (const list of [$("route"), $("done")]) {
	list.addEventListener("click", e => {
		const btn = e.target.closest("[data-act]");
		if (btn) act(btn.closest(".route-item").dataset.id, btn.dataset.act);
	});
}

$("nextStamp").addEventListener("click", () => { const id = activeIds()[0]; if (id) stamp(id); });

$("btnLight").addEventListener("click", () => {
	const abv = id => beerById.get(id)?.abv ?? 99;
	setActiveOrder([...activeIds()].sort((a, b) => abv(a) - abv(b)));
	render();
	notify("Ordered lightest to strongest");
});

$("btnBrewery").addEventListener("click", () => {
	// Keep the first appearance of each brewery, pull its other beers up next to it.
	const active = activeIds();
	const order = [...new Set(active.map(id => beerById.get(id).brewery))];
	setActiveOrder([...active].sort((a, b) => order.indexOf(beerById.get(a).brewery) - order.indexOf(beerById.get(b).brewery)));
	render();
	notify("Grouped by brewery");
});

$("fest").addEventListener("change", render);

// ---- drag to reorder (mouse + touch via pointer events) ----
let drag = null;

$("route").addEventListener("pointerdown", e => {
	const handle = e.target.closest(".route-handle");
	if (!handle) return;
	const item = handle.closest(".route-item");
	e.preventDefault();
	handle.setPointerCapture(e.pointerId);
	const rect = item.getBoundingClientRect();
	drag = { item, handle, startY: e.clientY, offset: 0, height: rect.height };
	item.classList.add("dragging");
});

$("route").addEventListener("pointermove", e => {
	if (!drag) return;
	const { item } = drag;
	const dy = e.clientY - drag.startY;
	item.style.transform = `translateY(${dy - drag.offset}px)`;

	// Swap with a neighbour once we've passed its midpoint.
	const prev = item.previousElementSibling;
	const next = item.nextElementSibling;
	const mid = el => { const r = el.getBoundingClientRect(); return r.top + r.height / 2; };
	if (next && e.clientY > mid(next)) {
		next.after(item);
		drag.offset += next.getBoundingClientRect().height + 8;
		item.style.transform = `translateY(${dy - drag.offset}px)`;
		renumber();
	} else if (prev && e.clientY < mid(prev)) {
		prev.before(item);
		drag.offset -= prev.getBoundingClientRect().height + 8;
		item.style.transform = `translateY(${dy - drag.offset}px)`;
		renumber();
	}
	// Scroll the page when dragging near the edges.
	if (e.clientY < 70) window.scrollBy(0, -12);
	else if (e.clientY > innerHeight - 70) window.scrollBy(0, 12);
});

function endDrag() {
	if (!drag) return;
	drag.item.classList.remove("dragging");
	drag.item.style.transform = "";
	drag = null;
	setActiveOrder([...$("route").children].map(li => li.dataset.id));
	render();
}
$("route").addEventListener("pointerup", endDrag);
$("route").addEventListener("pointercancel", endDrag);

function renumber() {
	[...$("route").children].forEach((li, i) => { li.querySelector(".route-num").textContent = i + 1; });
}

// ---- boot ----
populateFests();
render();
onProfileChange = render;
syncActiveProfile(); // asks for the PIN if this phone isn't signed in yet
