/**
 * Draws every page of the profiles (7Hills XL 32 keys, 7Hills 15 keys) with a made-up ship in a
 * fight, as PNGs in dist/preview/: for the README, the news post and a quick look at the keys.
 *
 *   npx tsx scripts/preview.ts
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { navState } from "../src/catalog.js";
import { cellView, pageViews } from "../src/profile/cells.js";
import { COLS, PAGES, PROFILES, ROWS, type Profile } from "../src/profile/layout.js";
import { renderKey } from "../src/render/key.js";
import { Tracker, type GameState } from "../src/state/model.js";

export function demoState(): GameState {
	const s = Tracker.empty("PTU");
	s.live = true;
	s.locomotion = "seated";
	s.role = "pilot";
	s.ship = { name: "AEGS_Sabre_Firebird_1", cls: "AEGS_Sabre_Firebird", maker: "AEGS", display: "SABRE FIREBIRD" };
	s.master = "SCM";
	s.shield = 0.78;
	s.faces = [1, 0.72, 0.41, 0.96];
	s.hull = 0.92;
	s.hitFace = null;
	s.lastHitS = 4;
	s.lastHitFace = 2;
	s.systems.cool = "damaged";
	s.lights.cool = { level: "minor", flashing: false };
	s.systems.qdrv = "critical";
	s.lights.qdrv = { level: "major", flashing: false };
	s.lights.misl = { level: "minor", flashing: true };
	for (const k of Object.keys(s.power) as (keyof GameState["power"])[]) s.power[k] = "on";
	s.power.coolers = "offline";
	s.power.gravity_generators = "off";
	s.guns = [
		{ key: "a", label: "LASER CANNON", size: "S3", maker: "KLWE", state: "ready" },
		{ key: "b", label: "LASER CANNON", size: "S3", maker: "KLWE", state: "ready" },
		{ key: "c", label: "LASER CANNON", size: "S3", maker: "KLWE", state: "ready" },
		{ key: "d", label: "LASER CANNON", size: "S3", maker: "KLWE", state: "inop" },
	];
	s.chaff = 8;
	s.flares = 6;
	s.flight = { ...s.flight, gear: "up", coupled: true, gsafe: true, speed: 670, h2: 0.64, qt: 0.87, boost: 0.78, g: 3.1, gMax: 9, heading: 41, radarAlt: 1400, altitude: 1400, vspeed: -12 };
	s.doors = { locked: true, open: false };
	s.preset = { index: 1, name: "Full guns" };
	s.gimbalsLocked = true;
	s.crew = {
		party: "Nightfall", shipLabel: "AEGS Sabre Firebird", aboard: 4, reportedBy: null, parked: false, ageS: 0, stations: [],
		people: [
			{ userId: "u1", name: "Crimsonbanshee", seat: "copilot", guns: 2, ready: 2 },
			{ userId: "u2", name: "Zedian", seat: "turret_left", guns: 2, ready: 1 },
			{ userId: "u3", name: "Vexa", seat: null, guns: 0, ready: 0 },
		],
	};
	s.voice = {
		on: true, deaf: false,
		nets: [
			{ id: "party:1", type: "party", label: "Party", can_talk: true, on: true, talking: ["Crimsonbanshee"], state: "connected", pan: "left" },
			{ id: "org", type: "org", label: "Org", can_talk: true, on: true, talking: [], state: "connected" },
			{ id: "ship:1", type: "ship", label: "Sabre Firebird", can_talk: true, on: true, talking: [], state: "connected" },
			{ id: "event_squad:1", type: "event_squad", label: "Alpha", color: "#1D9E75", can_talk: true, on: true, talking: [], state: "connected", pan: "right" },
			{ id: "squadron:1", type: "squadron", label: "Hellcats", tag: "HC", color: "#E24B4A", home: true, can_talk: true, on: true, me: true, talking: [], state: "connected" },
			{ id: "squadron:2", type: "squadron", label: "Black Wolves", tag: "BW", color: "#F0B443", can_talk: false, on: true, talking: [], state: "connected" },
			{ id: "squadron_leads", type: "squadron_leads", label: "Squadron Leads", can_talk: true, on: true, talking: [], state: "connected" },
			{ id: "group:1", type: "group", label: "Miners", can_talk: true, on: true, talking: [], state: "connected" },
			{ id: "send:a1b2c3d4", type: "send", label: "Vexa, Zedian", can_talk: true, on: true, talking: [], state: "connected", sub: "Send" },
			{ id: "command:1", type: "command", label: "Command", can_talk: true, on: true, talking: [], state: "connected" },
			{ id: "event:all", type: "send", label: "All squads", can_talk: true, on: true, talking: [], state: "connected", people: 3, sub: "Operation TSG" },
		],
		can_send: true, talkers: [],
		contacts: [{ id: "u2", name: "Zedian", online: true, reachable: true, dnd: false, talking: false }],
		active: { on: true, net: "party:1", label: "Party" },
		ai: { allowed: true, can_listen: true, phase: "idle", left: 26, total: 30, error: null },
	};
	// On the way back to a Carrack: the first of three steps, a jump of 22.9 Gm.
	s.myShip = {
		aboard: { name: "Sabre Firebird", seated: true }, can_mark: true, why_short: null,
		ships: [
			{ id: "m", name: "Carrack", place: "HDMS-Pinewood", at: "2026-12-27T11:40:00Z", gone: null },
			{ id: "n", name: "Arrow", place: "Daymar", at: "2026-12-27T10:15:00Z", gone: null },
		],
		way: { mark_id: "m", n: 1, of: 3, kind: "jump", to_name: "Hurston", km: 22.9e6, left_km: null, travelling: false, bearing: null, target: null, target_name: null, climb: null, exact: true, goal_name: "Hurston", ship: "Carrack", owner: null },
	};
	// The Executive Hangar, 30 minutes into charging: one light green, opens in an hour and a half.
	s.timers = {
		now: Date.parse("2026-12-10T19:30:00Z"),
		timers: [{
			key: "exec-hangar", name: "Executive Hangar", status: "confirmed", drift_ms: 699, anchor_at: "2026-12-10T19:00:00Z",
			phases: [
				{ key: "charging", label: "Charging", seconds: 7200, state: "closed", steps: 5 },
				{ key: "open", label: "Open", seconds: 3600, state: "open", steps: 5 },
				{ key: "reset", label: "Reset", seconds: 300, state: "closed" },
			],
		}],
	};
	s.bars = { class_name: "AEGS_Sabre_Firebird", supply: 20, plants: [{ size: 2, bars: 10, name: "JS-500" }, { size: 2, bars: 10, name: "JS-500" }], max: { engines: 6, weapons: 6, shields: 5, coolers: 3, quantum: 2, radar: 1, life_support: 1, gravity: 1 } };
	s.nav = {
		where: { place_id: "nyx/nyx1", pos: { body: "nyx1", lat: 10, lon: 20, hdg: 41, r: 1100 } },
		targets: [
			{ id: "wp:1", kind: "operation", name: "Rally · TSG", from: "Operation TSG", body: "nyx1", body_name: "Nyx I", lat: 10.3, lon: 20.35, space: null, place_id: null, qt_name: "Castra", at: "2026-12-01T00:00:00Z" },
			{ id: "wp:2", kind: "squad", name: "Castra Pad 4", from: "Alpha · TSG", body: "nyx1", body_name: "Nyx I", lat: 9, lon: 18, space: null, place_id: null, qt_name: "Castra", at: "2026-11-30T23:00:00Z" },
			{ id: "wp:3", kind: "personal", name: "Kill's spot", from: "KillRedBeard", body: "nyx1", body_name: "Nyx I", lat: 9.98, lon: 19.99, space: null, place_id: null, qt_name: "Castra", at: "2026-11-30T22:00:00Z" },
			{ id: "spot:4", kind: "shared", name: "Cache B", from: "Crimson", body: "nyx1", body_name: "Nyx I", lat: 11, lon: 21, space: null, place_id: null, qt_name: "Castra", at: "2026-11-30T21:00:00Z" },
			{ id: "spot:5", kind: "bookmark", name: "Hadanite cave", from: null, body: "nyx1", body_name: "Nyx I", lat: 10.2, lon: 19.6, space: null, place_id: null, qt_name: "Castra", at: "2026-11-29T21:00:00Z" },
			{ id: "spot:6", kind: "bookmark", name: "Ruin dock", from: null, body: "pyro5", body_name: "Pyro V", lat: 1, lon: 1, space: null, place_id: null, qt_name: "Ruin Station", at: "2026-11-28T21:00:00Z" },
		],
	};
	return s;
}

const KEY = 144;
const GAP = 14;
const PAD = 22;

export function pageSvg(i: number, s: GameState, profile: Profile = PROFILES[0]): string {
	const { cols, rows } = profile;
	const w = PAD * 2 + cols * KEY + (cols - 1) * GAP;
	const h = PAD * 2 + rows * KEY + (rows - 1) * GAP;
	const parts = [`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect width="${w}" height="${h}" rx="28" fill="#0C0E11"/>`];
	pageViews(profile.pages[i], s, true).forEach((v, n) => {
		const x = PAD + (n % cols) * (KEY + GAP);
		const y = PAD + Math.floor(n / cols) * (KEY + GAP);
		const svg = renderKey(v).replace(/^<svg[^>]*>/, "").replace(/<\/svg>$/, "");
		parts.push(`<g transform="translate(${x} ${y})">${svg}</g>`);
	});
	parts.push("</svg>");
	return parts.join("");
}

if (process.argv[1] && process.argv[1].endsWith("preview.ts")) {
	const out = path.join("dist", "preview");
	fs.mkdirSync(out, { recursive: true });
	const s = demoState();
	navState.selected = "wp:1";
	for (const profile of PROFILES) {
		const prefix = profile.name === "7Hills 15 keys" ? "side-" : "";
		profile.pages.forEach((p, i) => {
			const file = path.join(out, `${prefix}${String(i + 1).padStart(2, "0")}-${p.name.toLowerCase().replace(/\s+/g, "-")}`);
			fs.writeFileSync(file + ".svg", pageSvg(i, s, profile));
			execFileSync("rsvg-convert", ["-w", profile.cols > 5 ? "1400" : "900", "-o", file + ".png", file + ".svg"]);
			console.log(file + ".png");
		});
	}
}

/** A page as /deck lays it out on an upright phone: 4 × 8, the left half above the right half. */
export function portraitSvg(i: number, s: GameState): string {
	const cols = COLS / 2, rows = ROWS * 2;
	const cells = PAGES[i].cells;
	const order = [...Array.from({ length: ROWS }, (_, r) => cells.slice(r * COLS, r * COLS + cols)).flat(), ...Array.from({ length: ROWS }, (_, r) => cells.slice(r * COLS + cols, (r + 1) * COLS)).flat()];
	const w = PAD * 2 + cols * KEY + (cols - 1) * GAP;
	const h = PAD * 2 + rows * KEY + (rows - 1) * GAP;
	const parts = [`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect width="${w}" height="${h}" rx="40" fill="#07090C"/>`];
	order.forEach((c, n) => {
		const x = PAD + (n % cols) * (KEY + GAP);
		const y = PAD + Math.floor(n / cols) * (KEY + GAP);
		parts.push(`<g transform="translate(${x} ${y})">${renderKey(cellView(c, s, true)).replace(/^<svg[^>]*>/, "").replace(/<\/svg>$/, "")}</g>`);
	});
	parts.push("</svg>");
	return parts.join("");
}

if (process.argv[1] && process.argv[1].endsWith("preview.ts")) {
	const s = demoState();
	const file = path.join("dist", "preview", "phone-waypoint");
	fs.writeFileSync(file + ".svg", portraitSvg(5, s));
	execFileSync("rsvg-convert", ["-w", "700", "-o", file + ".png", file + ".svg"]);
	console.log(file + ".png");
}
