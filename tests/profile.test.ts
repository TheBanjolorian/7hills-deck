import assert from "node:assert/strict";
import { test } from "node:test";
import { strFromU8, unzipSync } from "fflate";
import { ACTIONS, navState, STATUS, SWITCHES } from "../src/catalog.js";
import { cellView } from "../src/profile/cells.js";
import { COLS, PAGES, ROWS } from "../src/profile/layout.js";
import { guideTo, dirOf } from "../src/state/nav.js";
import { buildProfile } from "../scripts/gen-profile.js";
import { demoState } from "../scripts/preview.js";

test("every key of the profile exists in the catalog and draws", () => {
	const s = demoState();
	for (const p of PAGES) {
		assert.equal(p.cells.length, COLS * ROWS, p.name);
		for (const c of p.cells) {
			if (!c || c.a === "next" || c.a === "prev") continue;
			const list = c.a === "status" ? STATUS : c.a === "switch" ? SWITCHES : ACTIONS;
			assert.ok((list as { id: string }[]).some((x) => x.id === c.item), `${p.name}: ${c.a} ${c.item}`);
			const v = cellView(c, s, true);
			assert.notEqual(v.sub, "unknown", `${p.name}: ${c.item}`);
		}
	}
});

test("profile file: seven pages, keys as column,row, plugin settings kept", () => {
	const files = unzipSync(buildProfile());
	const names = Object.keys(files);
	assert.ok(names.includes("package.json"));
	const pages = names.filter((n) => /\/Profiles\/[^/]+\/manifest\.json$/.test(n));
	assert.equal(pages.length, 7);
	const root = JSON.parse(strFromU8(files[names.find((n) => /\.sdProfile\/manifest\.json$/.test(n))!]));
	assert.equal(root.Name, "7Hills Engineering");
	assert.equal(root.Pages.Pages.length, 6);
	const first = JSON.parse(strFromU8(files[pages.find((p) => p.includes(root.Pages.Default.toUpperCase()))!]));
	const a = first.Controllers[0].Actions;
	assert.equal(a["0,0"].UUID, "space.7hills.deck.status");
	assert.deepEqual(a["0,0"].Settings, { item: "page", custom: "ENGINEERING 1/7" });
	assert.equal(a["7,3"].UUID, "com.elgato.streamdeck.page.next");
});

test("waypoint guidance: bearing, distance and which arrow lights", () => {
	const t = { id: "w", kind: "operation" as const, name: "Rally", from: null, body: "nyx1", body_name: "Nyx I", lat: 0, lon: 1, space: null, place_id: null, qt_name: null, at: null };
	const g = guideTo(t, { pos: { body: "nyx1", lat: 0, lon: 0, r: 1000, hdg: 0 } }, null);
	assert.equal(g.mode, "body");
	assert.equal(Math.round(g.bearing!), 90);
	assert.equal(Math.round(g.km!), 17); // 1° on a 1000 km body
	assert.equal(dirOf(g.turn!), "e");
	const elsewhere = guideTo({ ...t, body: "pyro5" }, { pos: { body: "nyx1", lat: 0, lon: 0, r: 1000 } }, 0);
	assert.equal(elsewhere.mode, "elsewhere");
	navState.selected = null;
});
