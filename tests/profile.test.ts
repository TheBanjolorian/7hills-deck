import assert from "node:assert/strict";
import { test } from "node:test";
import { strFromU8, unzipSync } from "fflate";
import { ACTIONS, navState, STATUS, SWITCHES, VOICE } from "../src/catalog.js";
import { pageViews } from "../src/profile/cells.js";
import { PROFILES } from "../src/profile/layout.js";
import { PAGES as WEB_PAGES } from "../src/web.js";
import { guideTo, dirOf } from "../src/state/nav.js";
import { buildProfile } from "../scripts/gen-profile.js";
import { demoState } from "../scripts/preview.js";

test("every key of both profiles exists in the catalog and draws", () => {
	const s = demoState();
	for (const prof of PROFILES) {
		for (const p of prof.pages) {
			assert.equal(p.cells.length, prof.cols * prof.rows, `${prof.name} ${p.name}`);
			const views = pageViews(p, s, true);
			p.cells.forEach((c, i) => {
				if (!c || c.a === "next" || c.a === "prev") return;
				const list = c.a === "status" ? STATUS : c.a === "switch" ? SWITCHES : c.a === "voice" ? VOICE : ACTIONS;
				assert.ok((list as { id: string }[]).some((x) => x.id === c.item), `${p.name}: ${c.a} ${c.item}`);
				assert.notEqual(views[i].sub, "unknown", `${p.name}: ${c.item}`);
			});
			// The page tile says which page of how many.
			const tile = p.cells[0];
			assert.ok(tile && tile.a === "status" && tile.item === "page" && tile.custom?.endsWith(`/${prof.pages.length}`), `${prof.name} ${p.name} tile`);
		}
	}
});

test("7Hills 15 keys: five pages for a 15-key deck, voice page with the fixed nets, the active channel and the AI", () => {
	const side = PROFILES.find((p) => p.name === "7Hills 15 keys")!;
	assert.equal(side.cols * side.rows, 15);
	assert.deepEqual(side.pages.map((p) => p.name), ["FLIGHT", "ON FOOT", "CREW", "VOICE", "HANGAR"]);
	const files = unzipSync(buildProfile(side));
	const names = Object.keys(files);
	const pages = names.filter((n) => /\/Profiles\/[^/]+\/manifest\.json$/.test(n));
	assert.equal(pages.length, 5);
	const root = JSON.parse(strFromU8(files[names.find((n) => /\.sdProfile\/manifest\.json$/.test(n))!]));
	assert.equal(root.Name, "7Hills 15 keys");
	assert.equal(JSON.parse(strFromU8(files["package.json"])).DeviceModel, "20GBA9901");
	const voice = pages.map((p) => JSON.parse(strFromU8(files[p]))).find((m) => m.Name === "VOICE")!;
	const a = voice.Controllers[0].Actions;
	assert.equal(a["1,0"].UUID, "space.7hills.deck.voice");
	assert.deepEqual(a["1,0"].Settings, { item: "voice.party", custom: "" });
	// 0.6.0: row 2 is the active channel (talk, previous, next), All squads and Org; row 3 Squadron Leads (0.6.1), the AI and Mute all.
	assert.deepEqual(["0,1", "1,1", "2,1", "3,1", "4,1"].map((k) => a[k].Settings.item), ["voice.active.talk", "voice.active.prev", "voice.active.next", "voice.allsquads", "voice.org"]);
	assert.deepEqual(["1,2", "2,2", "3,2"].map((k) => a[k].Settings.item), ["voice.sqnleads", "voice.ai", "voice.mute"]);
	assert.equal(a["4,2"].UUID, "com.elgato.streamdeck.page.next");
	assert.ok(!a["5,0"], "no key outside 5 x 3");
});

test("7Net's web pages leave the Voice page out and number the tiles again", () => {
	assert.equal(WEB_PAGES.length, 7);
	assert.ok(WEB_PAGES.every((p) => !p.cells.some((c) => c?.a === "voice")));
	const tile = WEB_PAGES[6].cells[0];
	assert.ok(tile && tile.a === "status" && tile.custom === "WAYPOINTS 7/7");
});

test("profile file: nine pages, keys as column,row, plugin settings kept", () => {
	const files = unzipSync(buildProfile());
	const names = Object.keys(files);
	assert.ok(names.includes("package.json"));
	const pages = names.filter((n) => /\/Profiles\/[^/]+\/manifest\.json$/.test(n));
	assert.equal(pages.length, 9);
	const root = JSON.parse(strFromU8(files[names.find((n) => /\.sdProfile\/manifest\.json$/.test(n))!]));
	assert.equal(root.Name, "7Hills XL 32 keys");
	assert.equal(root.Pages.Pages.length, 8);
	const first = JSON.parse(strFromU8(files[pages.find((p) => p.includes(root.Pages.Default.toUpperCase()))!]));
	const a = first.Controllers[0].Actions;
	assert.equal(a["0,0"].UUID, "space.7hills.deck.status");
	assert.deepEqual(a["0,0"].Settings, { item: "page", custom: "ENGINEERING 1/9" });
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

test("0.7.0: the Hangar page: lights in a row, the state first, coming openings below", () => {
	const xl = PROFILES[0].pages.find((p) => p.name === "HANGAR")!;
	const items = xl.cells.map((c) => (c && "item" in c ? c.item : c?.a ?? null));
	assert.deepEqual(items.slice(1, 7), ["timer.state", "timer.opens", "timer.closes", "timer.phase", "timer.nextlight", "timer.status"]);
	assert.deepEqual(items.slice(8, 13), [1, 2, 3, 4, 5].map((i) => `timer.light.${i}`));
	assert.deepEqual(items.slice(16, 22), [1, 2, 3, 4, 5, 6].map((i) => `timer.next.${i}`));
	const side = PROFILES[1].pages.find((p) => p.name === "HANGAR")!;
	const s = side.cells.map((c) => (c && "item" in c ? c.item : c?.a ?? null));
	assert.deepEqual(s.slice(1, 5), ["timer.state", "timer.opens", "timer.nextlight", "timer.status"]);
	assert.deepEqual(s.slice(5, 10), [1, 2, 3, 4, 5].map((i) => `timer.light.${i}`));
	assert.deepEqual(s.slice(10), ["prev", "timer.next.1", "timer.next.2", "timer.next.3", "next"]);
});
