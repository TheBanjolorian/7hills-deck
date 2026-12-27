/**
 * Everything a key can show or do. The property inspectors list these (scripts/gen-catalog.ts).
 */
import type { GameState, PowerKey, SystemKey } from "./state/model.js";
import type { KeyView, Tone } from "./render/key.js";
import type { NavTarget } from "./link/feed.js";
import { nextJump, SHIP_STATUS, type ShipAsk } from "./ship.js";
import { hangarOpen, timerView } from "./timers.js";
import { ARROWS, DIRS, dirOf, distanceText, guideTo, NavState, type Dir, type Guide } from "./state/nav.js";

/** Which waypoint is followed, the list's filter and page: one for every key. */
export const navState = new NavState();

type Item = { id: string; label: string; group: string; hint?: string };
/** Per-key settings a view may use (the page tile's name). */
export type ViewOpts = { custom?: string };
export type StatusItem = Item & { view(s: GameState, o?: ViewOpts): KeyView; /** A press does something (waypoint keys). */ press?(s: GameState): void; /** A press asks 7Net for something (ship.ts); null when there is nothing to ask. */ ask?(s: GameState): ShipAsk | null };
export type SwitchItem = Item & { read(s: GameState): boolean | null; on: string; off: string; onText: string; offText: string; needsShip: boolean };
export type ActionItem = Item & { action: string; holdMs?: number; confirmMs?: number; holdable?: boolean };

const pct = (v: number | null) => (v == null ? "–" : `${Math.round(v * 100)}%`);
const level = (v: number | null, warn = 0.5, alarm = 0.25): Tone => (v == null ? "off" : v < alarm ? "alarm" : v < warn ? "warn" : "on");
const noShip = (label: string): KeyView => ({ label, value: "NO SHIP", tone: "off" });

/** When 7Hills Link is not there, every key says so. */
export function linkProblem(s: GameState, label: string): KeyView | null {
	switch (s.link) {
		case "connected":
			return null;
		case "old_link":
			return { label, value: "UPDATE", sub: "7Hills Link is newer", tone: "warn" };
		case "refused":
			return { label, value: "NEW KEY", sub: "reconnecting…", tone: "off" };
		case "connecting":
			return { label, value: "…", sub: "7Hills Link", tone: "off" };
		default:
			return { label, value: "START LINK", sub: "open 7Hills Link", tone: "warn" };
	}
}

/** "via Crimson" when a crewmate's game reports the ship; "parked · 2 min" when nobody seated does. */
const viaSub = (s: GameState): string | undefined => {
	if (s.crew?.parked) return `parked${s.crew.ageS != null ? ` · ${Math.max(1, Math.round(s.crew.ageS / 60))} min` : ""}`;
	return s.shipVia ? `via ${s.shipVia}` : undefined;
};
const parkedTone = (s: GameState, t: Tone): Tone => (s.crew?.parked ? "off" : t);
const noData = (label: string, why = "5.0 ONLY"): KeyView => ({ label, value: "–", sub: why, tone: "off" });

const SYSTEM_LABELS: Record<SystemKey, string> = { pwr: "POWER PLANT", wpn: "WEAPONS", thr: "THRUSTERS", shld: "SHIELDS", cool: "COOLERS", qdrv: "QUANTUM", radr: "RADAR" };
const POWER_LABELS: Record<PowerKey, string> = {
	powerplants: "PWR PLANT", engines: "ENGINES", weapons: "WEAPONS", coolers: "COOLERS", life_support: "LIFE SUPP.",
	gravity_generators: "GRAVITY", sensors: "SENSORS", shield_generators: "SHIELD GEN", shield_emitters: "EMITTERS",
};
const FACE_LABELS = ["SHIELD 1", "SHIELD 2", "SHIELD 3", "SHIELD 4"];

function systemView(k: SystemKey): StatusItem {
	return {
		id: `system.${k}`, label: SYSTEM_LABELS[k], group: "Systems (damage lights)",
		view(s) {
			const label = SYSTEM_LABELS[k];
			if (!s.ship) return noShip(label);
			const l = s.lights[k];
			const st = s.systems[k];
			const map: Record<string, [string, Tone]> = { ok: ["OK", "ok"], off: ["OFF", "off"], damaged: ["DAMAGED", "warn"], critical: ["CRITICAL", "alarm"] };
			const [state, tone] = map[st];
			return { label: "", value: label, sub: state, tone, flash: l.flashing };
		},
	};
}

function powerView(k: PowerKey): StatusItem {
	return {
		id: `power.${k}`, label: POWER_LABELS[k], group: "Power",
		view(s) {
			const label = POWER_LABELS[k];
			if (!s.ship) return noShip(label);
			const p = s.power[k];
			if (p === "offline") return { label: "", value: label, sub: "OFFLINE · hit", tone: "alarm", flash: true };
			return { label: "", value: label, sub: p === "on" ? "ON" : "OFF", tone: p === "on" ? "on" : "off" };
		},
	};
}

function faceView(i: number): StatusItem {
	return {
		id: `shield.face${i + 1}`, label: FACE_LABELS[i], group: "Shields", hint: "Ships with 4 shield faces (Idris, Polaris, Carrack…). Which number is which side is still to be checked in game.",
		view(s) {
			const label = FACE_LABELS[i];
			if (!s.ship) return noShip(label);
			if (s.shield == null) return noData(label);
			if (s.faces.length < 2) return { label, value: "–", sub: "one-face ship", tone: "off" };
			if (s.master === "NAV") return { label, value: "NAV", sub: "shields off", tone: "off" };
			const f = s.faces[i] ?? null;
			return { label, value: pct(f), bar: f ?? 0, tone: level(f), flash: f === 0 || s.hitFace === i };
		},
	};
}

function gunView(i: number): StatusItem {
	return {
		id: `gun.${i + 1}`, label: `GUN ${i + 1}`, group: "Guns", hint: "Guns of the seat you sit in, in the order the game lists them.",
		view(s) {
			const g = s.guns[i];
			if (!g) return { label: "", value: `GUN ${i + 1}`, sub: "–", tone: "none" };
			const full = `${g.size} ${g.label}`.trim();
			const label = (full.length <= 14 ? full : `${g.size} ${g.label.split(" ").pop()}`.trim()) || "";
			const map: Record<string, [string, Tone]> = { ready: ["READY", "ok"], off: ["OFF", "off"], inop: ["INOP", "alarm"], lost: ["LOST", "alarm"] };
			const [state, tone] = map[g.state];
			return { label, value: `GUN ${i + 1}`, sub: g.via ? `${state} · ${g.via}` : state, tone, flash: g.state === "inop" };
		},
	};
}

function vital(id: string, label: string, get: (b: NonNullable<GameState["body"]>) => number | null, warn = 0.5, alarm = 0.25): StatusItem {
	return {
		id, label, group: "Body",
		view(s) {
			if (!s.body) return { label, value: "–", tone: "off" };
			const v = get(s.body);
			return { label, value: pct(v), bar: v ?? 0, tone: level(v, warn, alarm), flash: v != null && v < alarm };
		},
	};
}

const SIDE_LABELS = ["FRONT", "REAR", "LEFT", "RIGHT"];
const SYS_SHORT: Record<string, string> = { pwr: "PWR", wpn: "WPN", thr: "THR", shld: "SHLD", cool: "COOL", qdrv: "QDRV", radr: "RADR" };

/** Faults among the seven system lights, worst first. */
function faults(s: GameState): { lit: string[]; major: boolean } {
	const lit = (Object.keys(SYS_SHORT) as SystemKey[]).filter((k) => s.systems[k] === "damaged" || s.systems[k] === "critical");
	return { lit: lit.map((k) => SYS_SHORT[k]), major: lit.some((k) => s.systems[k] === "critical") };
}
const offlineCount = (s: GameState) => (Object.values(s.power) as string[]).filter((p) => p === "offline").length;

/** Page tile: the profile sets the text, "ENGINEERING 1/7". */
export const PAGE_COLORS: Record<string, [string, string, string]> = {
	ENGINEERING: ["#2A2350", "#7F77DD", "#E4DDFF"],
	POWER: ["#1C2A3A", "#6AA7E0", "#CFE6FF"],
	COMBAT: ["#2E2440", "#B08AE0", "#EBDDFF"],
	"POWER BARS": ["#16303A", "#4FB3C8", "#C9F1FA"],
	SHIELDS: ["#1A2E44", "#5B8FD6", "#D2E4FF"],
	WAYPOINT: ["#1E2A2E", "#7FA3AD", "#DCEFF3"],
	WAYPOINTS: ["#1E2A2E", "#7FA3AD", "#DCEFF3"],
	VOICE: ["#2E2A16", "#F0B443", "#FBEBC8"],
	FLIGHT: ["#1C2A3A", "#6AA7E0", "#CFE6FF"],
	"ON FOOT": ["#1A2E22", "#5DCAA5", "#D3F3E6"],
	CREW: ["#2A2350", "#7F77DD", "#E4DDFF"],
	HANGAR: ["#2E2A16", "#F0B443", "#FBEBC8"],
};
export function parsePage(custom: string | undefined): { name: string; i: number; n: number } {
	const m = /^(.*?)\s+(\d+)\s*\/\s*(\d+)\s*$/.exec(String(custom ?? "").trim());
	if (!m) return { name: String(custom ?? "").trim().toUpperCase() || "PAGE", i: 0, n: 0 };
	return { name: m[1].toUpperCase(), i: Number(m[2]) - 1, n: Number(m[3]) };
}

function MORE_STATUS(): StatusItem[] {
	const sideView = (i: number): StatusItem => ({
		id: `shield.${SIDE_LABELS[i].toLowerCase()}`, label: SIDE_LABELS[i], group: "Shields",
		hint: "One shield side on ships with four faces. Which game face is which side is still to be checked in game.",
		view(s) {
			const label = SIDE_LABELS[i];
			if (!s.ship) return noShip(label);
			if (s.shield == null) return noData(label);
			if (s.faces.length < 2) return i === 0 ? { label: "", value: "SHIELDS", sub: pct(s.shield), bar: s.shield, tone: level(s.shield) } : { label: "", value: label, sub: "one-face ship", tone: "off" };
			if (s.master === "NAV") return { label: "", value: label, sub: "NAV · off", tone: "off" };
			const f = s.faces[i] ?? null;
			return { label, value: pct(f), bar: f ?? 0, tone: level(f), flash: f === 0 || s.hitFace === i };
		},
	});
	return [
		{
			id: "page", label: "PAGE TILE", group: "Page", hint: "Names the page. Write the name and the page number in the box below, e.g. ENGINEERING 1/7. Shows faults from the other pages.",
			view(s, o) {
				const p = parsePage(o?.custom);
				const colors = PAGE_COLORS[p.name] ?? PAGE_COLORS.ENGINEERING;
				let sub: string | undefined;
				let tone: Tone = "plan";
				const off = offlineCount(s);
				const f = faults(s);
				if (s.ship && s.lights.misl.level === "major") sub = "MISSILE INBOUND";
				else if (s.ship && off && p.name !== "POWER") sub = `POWER ${off} OFF`;
				else if (s.ship && f.lit.length && p.name !== "ENGINEERING") sub = `${f.lit.length} FAULT${f.lit.length > 1 ? "S" : ""}`;
				// The Executive Hangar is open (0.7.0): said on every other page while nothing is wrong, in green.
				const open = !sub && p.name !== "HANGAR" ? hangarOpen(s.timers) : null;
				if (open) return { label: "", value: p.name, sub: open, tone, colors: [colors[0], "#2FBF71", colors[2]], dots: p.n > 1 ? { i: p.i, n: p.n } : undefined };
				const talker = p.name === "VOICE" && !sub ? s.voice?.nets.find((n) => n.talking?.length) : undefined;
				if (talker) return { label: "", value: p.name, sub: `${talker.talking![0]} · ${String(talker.label).toUpperCase()}`.slice(0, 19), tone, colors, dots: p.n > 1 ? { i: p.i, n: p.n } : undefined };
				return { label: "", value: p.name, sub, tone, colors: sub ? [colors[0], "#E2483F", colors[2]] : colors, dots: p.n > 1 ? { i: p.i, n: p.n } : undefined };
			},
		},
		{
			id: "shiphealth", label: "SHIP HEALTH", group: "Ship", hint: "Hull, shields and the warning lights in one key: OK, WARN or CRIT.",
			view(s) {
				if (!s.ship) return noShip("SHIP HEALTH");
				const f = faults(s);
				const off = offlineCount(s);
				const crit = (s.hull != null && s.hull < 0.25) || f.major || off > 0 || s.lights.misl.level === "major";
				const warn = (s.hull != null && s.hull < 0.75) || (s.shield != null && s.master !== "NAV" && s.shield < 0.5) || f.lit.length > 0;
				const why = f.lit.length ? f.lit.join(" ") : off ? `${off} power off` : s.hull != null ? `hull ${pct(s.hull)}` : "";
				return { label: "", value: "SHIP HEALTH", sub: crit ? `CRIT · ${why}` : warn ? `WARN · ${why}` : "OK", tone: crit ? "alarm" : warn ? "warn" : "ok", flash: crit };
			},
		},
		{
			id: "systems", label: "SYSTEMS", group: "Systems (damage lights)", hint: "How many of the seven system lights show damage, and which.",
			view(s) {
				if (!s.ship) return noShip("SYSTEMS");
				const f = faults(s);
				if (!f.lit.length) return { label: "", value: "SYSTEMS", sub: "ALL OK", tone: "ok" };
				return { label: "", value: "SYSTEMS", sub: `${f.lit.length} · ${f.lit.join(" ")}`, tone: f.major ? "alarm" : "warn", flash: f.major };
			},
		},
		{
			id: "prox", label: "PROX", group: "Combat", hint: "The proximity (collision) warning light.",
			view(s) {
				if (!s.ship) return noShip("PROX");
				const l = s.lights.prox;
				if (l.level === "major") return { label: "", value: "PROX", sub: "COLLISION", tone: "alarm", flash: true };
				if (l.level === "minor") return { label: "", value: "PROX", sub: "CLOSE", tone: "warn", flash: l.flashing };
				return { label: "", value: "PROX", sub: "clear", tone: "ok" };
			},
		},
		{
			id: "threat", label: "THREAT", group: "Combat", hint: "Missile, hits and collision warning in one key.",
			view(s) {
				if (!s.ship) return noShip("THREAT");
				const parts: string[] = [];
				if (s.lights.misl.level === "major") parts.push("MISSILE");
				else if (s.lights.misl.level === "minor") parts.push("LOCK");
				if (s.lights.hit.level === "major" || s.lights.hit.level === "minor") parts.push("HIT");
				if (s.lights.prox.level === "major") parts.push("PROX");
				if (!parts.length) return { label: "", value: "THREAT", sub: "none", tone: "ok" };
				const alarm = parts.includes("MISSILE") || parts.includes("HIT") || parts.includes("PROX");
				return { label: "", value: "THREAT", sub: parts.join(" · "), tone: alarm ? "alarm" : "warn", flash: alarm };
			},
		},
		{
			id: "lasthit", label: "LAST HIT", group: "Combat", hint: "Which side took the last hit and how long ago (sides on four-face ships only).",
			view(s) {
				if (!s.ship) return noShip("LAST HIT");
				if (s.lastHitS == null) return { label: "", value: "LAST HIT", sub: "none", tone: "off" };
				const side = s.lastHitFace != null ? SIDE_LABELS[s.lastHitFace] : "";
				const ago = s.lastHitS < 60 ? `${s.lastHitS} s` : `${Math.round(s.lastHitS / 60)} min`;
				return { label: "", value: "LAST HIT", sub: [side, ago].filter(Boolean).join(" · "), tone: s.lastHitS <= 5 ? "alarm" : s.lastHitS <= 30 ? "warn" : "off", flash: s.lastHitS <= 2 };
			},
		},
		{
			id: "cm", label: "CM", group: "Combat", hint: "Countermeasures: chaff / flares.",
			view(s) {
				if (s.chaff == null || s.flares == null) return noShip("CM");
				const low = Math.min(s.chaff, s.flares);
				return { label: "CM", value: `${s.chaff} / ${s.flares}`, sub: "chaff / flares", tone: low === 0 ? "alarm" : low <= 2 ? "warn" : "ok" };
			},
		},
		{
			id: "power.count", label: "POWER x/9", group: "Power", hint: "How many of the nine power groups are on; red when one was knocked out.",
			view(s) {
				if (!s.ship) return noShip("POWER");
				const vals = Object.values(s.power) as string[];
				const on = vals.filter((p) => p === "on").length;
				const off = offlineCount(s);
				return { label: "", value: `POWER ${on}/${vals.length}`, sub: off ? `${off} OFFLINE` : on === vals.length ? "all on" : `${vals.length - on} off`, tone: off ? "alarm" : on ? "ok" : "off", flash: off > 0 };
			},
		},
		{
			id: "gmeter", label: "G-METER", group: "Flight", hint: "G-force now against the ship's limit (5.0).",
			view(s) {
				if (!s.ship) return noShip("G-METER");
				if (s.flight.g == null) return noData("G-METER");
				const r = s.flight.gMax ? s.flight.g / s.flight.gMax : 0;
				return { label: "G-METER", value: `${s.flight.g.toFixed(1)} g`, sub: s.flight.gMax ? `max ${s.flight.gMax.toFixed(0)} g` : undefined, bar: r, tone: r > 0.9 ? "alarm" : r > 0.7 ? "warn" : "ok" };
			},
		},
		{
			id: "doors", label: "DOORS", group: "Ship",
			view(s) {
				if (!s.ship || !s.doors) return noShip("DOORS");
				return { label: "", value: "DOORS", sub: `${s.doors.open ? "open" : "closed"} · ${s.doors.locked ? "locked" : "unlocked"}`, tone: s.doors.open ? "warn" : s.doors.locked ? "ok" : "info" };
			},
		},
		{
			id: "preset", label: "PRESET", group: "Guns", hint: "Active weapon preset of your seat (5.0).",
			view(s) {
				if (!s.preset) return { label: "PRESET", value: "–", tone: "off" };
				return { label: "PRESET", value: String(s.preset.index + 1), sub: s.preset.name || undefined, tone: "info" };
			},
		},
		{
			id: "gimbals", label: "GIMBALS", group: "Guns",
			view: (s) => (s.gimbalsLocked == null ? { label: "", value: "GIMBALS", sub: "–", tone: "off" } : { label: "", value: "GIMBALS", sub: s.gimbalsLocked ? "LOCKED" : "FREE", tone: s.gimbalsLocked ? "info" : "ok" }),
		},
		{
			id: "esp", label: "ESP", group: "Flight",
			view: (s) => (s.ship ? { label: "", value: "ESP", sub: s.flight.esp ? "ON" : "OFF", tone: s.flight.esp ? "ok" : "off" } : noShip("ESP")),
		},
		{
			id: "cruise", label: "CRUISE", group: "Flight",
			view: (s) => (s.ship ? { label: "", value: "CRUISE", sub: s.flight.cruise ? "ON" : "OFF", tone: s.flight.cruise ? "ok" : "off" } : noShip("CRUISE")),
		},
		{
			id: "speedlimit", label: "SPEED LIMIT", group: "Flight",
			view: (s) => (s.ship ? { label: "", value: "SPEED LIMIT", sub: s.flight.speedLimit ? "ON" : "OFF", tone: s.flight.speedLimit ? "ok" : "off" } : noShip("SPEED LIMIT")),
		},
		{
			id: "altitude", label: "ALTITUDE", group: "Flight",
			view: (s) => (s.ship && s.flight.altitude != null ? { label: "ALTITUDE", value: dist(s.flight.altitude), tone: "info" } : noShip("ALTITUDE")),
		},
		{
			id: "radaralt", label: "RADAR ALT", group: "Flight", hint: "Height above the ground.",
			view: (s) => (s.ship && s.flight.radarAlt != null ? { label: "RADAR ALT", value: dist(s.flight.radarAlt), tone: s.flight.radarAlt < 50 && !s.flight.landed ? "warn" : "info" } : noShip("RADAR ALT")),
		},
		{
			id: "vspeed", label: "V-SPEED", group: "Flight",
			view: (s) => (s.ship && s.flight.vspeed != null ? { label: "V-SPEED", value: `${s.flight.vspeed > 0 ? "▲" : s.flight.vspeed < 0 ? "▼" : ""}${Math.abs(Math.round(s.flight.vspeed))}`, sub: "m/s", tone: "info" } : noShip("V-SPEED")),
		},
		{
			id: "heading", label: "HEADING", group: "Flight",
			view: (s) => (s.ship && s.flight.heading != null ? { label: "HEADING", value: `${String(Math.round(((s.flight.heading % 360) + 360) % 360)).padStart(3, "0")}°`, tone: "info" } : noShip("HEADING")),
		},
		...[0, 1, 2, 3].map(sideView),
	];
}


const KIND_COLORS: Record<NavTarget["kind"], [string, string, string]> = {
	operation: ["#2A2350", "#7F77DD", "#E4DDFF"],
	squad: ["#0F2A2A", "#1D9E75", "#BFF0E0"],
	party: ["#0F2A2A", "#1D9E75", "#BFF0E0"],
	personal: ["#0F1A24", "#378ADD", "#9FD8FF"],
	shared: ["#0F1A24", "#378ADD", "#9FD8FF"],
	bookmark: ["#1B232C", "#4A5866", "#C9D3DD"],
};
const KIND_LABEL: Record<NavTarget["kind"], string> = { operation: "OPERATION", squad: "SQUAD", party: "PARTY", personal: "PERSONAL", shared: "SHARED", bookmark: "BOOKMARK" };
const LIST_SIZE = 16;
const short = (t: string, n = 16) => (t.length <= n ? t : t.slice(0, n - 1) + "…");

/** The followed target and how to get there. */
function followed(s: GameState): Guide | null {
	const t = navState.current(s.nav.targets);
	return t ? guideTo(t, s.nav.where, s.flight.heading) : null;
}
const turnTone = (g: Guide): Tone => (g.arrived ? "ok" : g.turn == null ? "info" : Math.abs(g.turn) <= 10 ? "ok" : Math.abs(g.turn) > 120 ? "alarm" : "warn");

function whereLine(g: Guide, s?: GameState): string {
	if (g.mode === "nopos") return "no position";
	if (g.mode === "elsewhere") {
		const qt = (g.target.ship && s ? nextJump(s)?.to_name : null) ?? g.target.qt_name;
		return qt ? `QT → ${qt}` : g.target.body_name ?? "elsewhere";
	}
	return g.km != null ? distanceText(g.km) : "here";
}

function NAV_STATUS(): StatusItem[] {
	const none: KeyView = { label: "", value: "NO WAYPOINT", sub: "set one on 7Net", tone: "off" };
	const dirKey = (d: Dir): StatusItem => ({
		id: `wp.dir.${d}`, label: `ARROW ${d.toUpperCase()}`, group: "Waypoint", hint: "One of the eight arrows around the center: lights when that is the way to turn.",
		view(s) {
			const g = followed(s);
			const idle: KeyView = { label: "", value: "", glyph: ARROWS[d], tone: "off" };
			if (!g || !navState.follow) return idle;
			if (g.arrived) return { label: "", value: "", glyph: ARROWS[d], tone: "ok" };
			if (g.turn == null || dirOf(g.turn) !== d) return idle;
			const a = Math.abs(Math.round(g.turn));
			return { label: "", value: "", glyph: ARROWS[d], sub: d === "n" ? "on course" : `turn ${a}°`, tone: turnTone(g), flash: a > 120 };
		},
	});
	return [
		{
			id: "wp.arrow", label: "WAYPOINT ARROW", group: "Waypoint", hint: "One key for small decks: an arrow the way to turn and the distance. Press for the next waypoint.",
			view(s) {
				const g = followed(s);
				if (!g) return none;
				if (g.arrived) return { label: "WAYPOINT", value: "HERE", sub: short(g.target.name.toUpperCase(), 18), tone: "ok" };
				if (g.mode === "body" && g.turn != null) {
					const a = Math.abs(Math.round(g.turn));
					return { label: "", value: "", glyph: ARROWS[dirOf(g.turn)], sub: `${g.km != null ? distanceText(g.km) : "–"}${a > 10 ? ` · ${a}°` : ""}`, tone: turnTone(g), flash: a > 120 };
				}
				return { label: "WAYPOINT", value: g.km != null && (g.mode === "body" || g.mode === "space") ? distanceText(g.km) : "–", sub: whereLine(g, s), tone: g.mode === "elsewhere" || g.mode === "nopos" ? "off" : "info" };
			},
			press: (s) => navState.step(s.nav.targets, 1),
		},
		{
			id: "wp.center", label: "WAYPOINT CENTER", group: "Waypoint", hint: "The middle of the arrows: distance to the followed waypoint.",
			view(s) {
				const g = followed(s);
				if (!g) return none;
				if (g.arrived) return { label: "", value: "HERE", sub: g.km != null ? distanceText(g.km) : undefined, tone: "ok" };
				return { label: "", value: g.km != null ? distanceText(g.km) : "–", sub: g.mode === "elsewhere" ? whereLine(g, s) : g.mode === "nopos" ? "no position" : g.mode === "space" ? "open space" : undefined, tone: g.mode === "body" || g.mode === "space" ? turnTone(g) : "off" };
			},
		},
		...DIRS.map(dirKey),
		{
			id: "wp.name", label: "WAYPOINT", group: "Waypoint", hint: "The waypoint you follow, and where it comes from.",
			view(s) {
				const t = navState.current(s.nav.targets);
				if (!t) return none;
				return { label: KIND_LABEL[t.kind], value: short(t.name.toUpperCase(), 18), sub: t.from ?? t.body_name ?? undefined, tone: "info", colors: KIND_COLORS[t.kind] };
			},
		},
		{
			id: "wp.prev", label: "‹ PREV", group: "Waypoint", hint: "Follow the previous waypoint.",
			view(s) {
				const n = s.nav.targets.length;
				const t = navState.current(s.nav.targets);
				const i = t ? s.nav.targets.findIndex((x) => x.id === t.id) + 1 : 0;
				return { label: "", value: "‹ PREV", sub: n ? `${i} / ${n}` : "none", tone: n > 1 ? "info" : "off" };
			},
			press: (s) => navState.step(s.nav.targets, -1),
		},
		{
			id: "wp.next", label: "NEXT ›", group: "Waypoint", hint: "Follow the next waypoint.",
			view(s) {
				const n = s.nav.targets.length;
				const t = navState.current(s.nav.targets);
				const nx = n ? s.nav.targets[((t ? s.nav.targets.findIndex((x) => x.id === t.id) : -1) + 1) % n] : null;
				return { label: "", value: "NEXT ›", sub: nx ? short(nx.name, 18) : "none", tone: n > 1 ? "info" : "off" };
			},
			press: (s) => navState.step(s.nav.targets, 1),
		},
		{
			id: "wp.distance", label: "DISTANCE", group: "Waypoint",
			view(s) {
				const g = followed(s);
				if (!g) return { ...none, value: "DISTANCE" };
				return { label: "DISTANCE", value: g.km != null ? distanceText(g.km) : "–", sub: g.mode === "elsewhere" ? whereLine(g, s) : undefined, tone: g.arrived ? "ok" : g.km != null ? "info" : "off" };
			},
		},
		{
			id: "wp.eta", label: "ETA", group: "Waypoint", hint: "Time to the waypoint at your speed now.",
			view(s) {
				const g = followed(s);
				const v = s.flight.speed;
				if (!g || g.km == null || !s.ship || v < 1) return { label: "ETA", value: "–", tone: "off" };
				const sec = Math.round((g.km * 1000) / v);
				const txt = sec >= 3600 ? `${Math.floor(sec / 3600)}:${String(Math.floor((sec % 3600) / 60)).padStart(2, "0")} h` : `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;
				return { label: "ETA", value: txt, sub: `at ${Math.round(v)} m/s`, tone: "info" };
			},
		},
		{
			id: "wp.heading", label: "HEADING", group: "Waypoint", hint: "Your heading and the waypoint's bearing.",
			view(s) {
				const g = followed(s);
				const deg = (d: number) => `${String(Math.round(d) % 360).padStart(3, "0")}°`;
				if (!g || g.heading == null) return { label: "HEADING", value: "–", tone: "off" };
				return { label: "HEADING", value: deg(g.heading), sub: g.bearing != null ? `target ${deg(g.bearing)}` : undefined, tone: "info" };
			},
		},
		{
			id: "wp.qt", label: "QT POINT", group: "Waypoint", hint: "The quantum travel point nearest the waypoint.",
			view(s) {
				const g = followed(s);
				// On the way back to a ship: the next jump, also between two places on one planet (0.8.0).
				const jump = g?.target.ship ? nextJump(s) : null;
				if (jump) return { label: `QT POINT ${jump.n} / ${jump.of}`, value: short((jump.to_name ?? "–").toUpperCase(), 18), sub: jump.travelling ? "jumping" : "jump here next", tone: jump.target === "wrong" ? "alarm" : "warn" };
				if (!g?.target.qt_name) return { label: "QT POINT", value: "–", tone: "off" };
				return { label: "QT POINT", value: short(g.target.qt_name.toUpperCase(), 18), sub: g.mode === "elsewhere" ? "jump here first" : "you are there", tone: g.mode === "elsewhere" ? "warn" : "info" };
			},
		},
		{
			id: "wp.altitude", label: "ALTITUDE", group: "Waypoint", hint: "Your height above the ground; waypoints are on the ground.",
			view(s) {
				const g = followed(s);
				const alt = s.flight.radarAlt;
				if (!g || g.mode !== "body" || alt == null) return { label: "ALTITUDE", value: "–", tone: "off" };
				const m = Math.round(alt);
				return { label: "ALTITUDE", value: m >= 1000 ? `▼ ${(m / 1000).toFixed(1)} km` : `▼ ${m} m`, sub: "to the ground", tone: g.km != null && g.km < 5 && m > 500 ? "warn" : "info" };
			},
		},
		{
			id: "wp.follow", label: "FOLLOW", group: "Waypoint", hint: "Press to start or stop the arrows.",
			view: () => ({ label: "", value: "FOLLOW", sub: navState.follow ? "on · press to stop" : "off · press to start", tone: navState.follow ? "ok" : "off" }),
			press: () => {
				navState.follow = !navState.follow;
			},
		},
		{
			id: "wp.filter", label: "LIST FILTER", group: "Waypoint list", hint: "Press: all, waypoints only, bookmarks only.",
			view: () => ({ label: "", value: "SHOW", sub: navState.filter.toUpperCase(), tone: "info" }),
			press: () => {
				navState.filter = navState.filter === "all" ? "waypoints" : navState.filter === "waypoints" ? "bookmarks" : "all";
				navState.page = 0;
			},
		},
		{
			id: "wp.sort", label: "LIST SORT", group: "Waypoint list", hint: "Press: nearest first or newest first.",
			view: () => ({ label: "", value: "SORT", sub: navState.sort.toUpperCase(), tone: "info" }),
			press: () => {
				navState.sort = navState.sort === "nearest" ? "newest" : "nearest";
			},
		},
		{
			id: "wp.listprev", label: "LIST ‹ PAGE", group: "Waypoint list",
			view(s) {
				const pages = Math.max(1, Math.ceil(navState.list(s.nav.targets, s.nav.where, s.flight.heading).length / LIST_SIZE));
				return { label: "", value: "‹ LIST", sub: `${Math.min(navState.page, pages - 1) + 1} / ${pages}`, tone: navState.page > 0 ? "info" : "off" };
			},
			press: () => {
				navState.page = Math.max(0, navState.page - 1);
			},
		},
		{
			id: "wp.listnext", label: "LIST PAGE ›", group: "Waypoint list",
			view(s) {
				const pages = Math.max(1, Math.ceil(navState.list(s.nav.targets, s.nav.where, s.flight.heading).length / LIST_SIZE));
				return { label: "", value: "LIST ›", sub: `${Math.min(navState.page, pages - 1) + 1} / ${pages}`, tone: navState.page < pages - 1 ? "info" : "off" };
			},
			press: (s) => {
				const pages = Math.max(1, Math.ceil(navState.list(s.nav.targets, s.nav.where, s.flight.heading).length / LIST_SIZE));
				navState.page = Math.min(pages - 1, navState.page + 1);
			},
		},
		...Array.from({ length: LIST_SIZE }, (_, i): StatusItem => ({
			id: `wp.list.${i + 1}`, label: `LIST ${i + 1}`, group: "Waypoint list", hint: "One waypoint or bookmark; press to follow it.",
			view(s) {
				const g = navState.list(s.nav.targets, s.nav.where, s.flight.heading)[navState.page * LIST_SIZE + i];
				if (!g) return { label: "", value: "", tone: "none" };
				const t = g.target;
				const arrow = g.turn != null && g.mode === "body" ? ` ${ARROWS[dirOf(g.turn)]}` : "";
				const cur = navState.current(s.nav.targets);
				return { label: KIND_LABEL[t.kind], value: short(t.name.toUpperCase(), 18), sub: g.mode === "body" || g.mode === "space" ? `${g.km != null ? distanceText(g.km) : "here"}${arrow}` : whereLine(g, s), tone: "info", colors: KIND_COLORS[t.kind], selected: cur?.id === t.id };
			},
			press(s) {
				const g = navState.list(s.nav.targets, s.nav.where, s.flight.heading)[navState.page * LIST_SIZE + i];
				if (g) navState.pick(g.target.id);
			},
		})),
	];
}

const BAR_GROUPS: [id: string, label: string, power: keyof GameState["power"]][] = [
	["engines", "ENGINES", "engines"], ["weapons", "WEAPONS", "weapons"], ["shields", "SHIELDS", "shield_generators"], ["coolers", "COOLERS", "coolers"],
	["quantum", "QUANTUM", "engines"], ["radar", "RADAR", "sensors"], ["life_support", "LIFE SUPP.", "life_support"], ["gravity", "GRAVITY", "gravity_generators"],
];

function BAR_STATUS(): StatusItem[] {
	const noBars = (label: string): KeyView => ({ label: "", value: label, sub: "no ship data", tone: "off" });
	return [
		{
			id: "bars.supply", label: "SUPPLY", group: "Power bars", hint: "Bars the ship's power plants give (stock fit, from 7Net).",
			view(s) {
				if (!s.ship) return noShip("SUPPLY");
				if (!s.bars?.supply) return noBars("SUPPLY");
				const on = s.power.powerplants === "on";
				return { label: "SUPPLY", value: String(s.bars.supply), sub: on ? "bars" : "power plants off", tone: on ? "ok" : s.power.powerplants === "offline" ? "alarm" : "off" };
			},
		},
		{
			id: "bars.demand", label: "DEMAND", group: "Power bars", hint: "Most bars the groups can take together; amber when more than the supply.",
			view(s) {
				if (!s.ship) return noShip("DEMAND");
				if (!s.bars) return noBars("DEMAND");
				const total = Object.values(s.bars.max).reduce((a, n) => a + n, 0);
				const over = s.bars.supply != null && total > s.bars.supply;
				return { label: "DEMAND", value: String(total), sub: over ? "more than supply" : "max if all on", tone: over ? "warn" : "ok" };
			},
		},
		...[0, 1, 2, 3].map((i): StatusItem => ({
			id: `bars.plant.${i + 1}`, label: `POWER PLANT ${i + 1}`, group: "Power bars",
			view(s) {
				const p = s.bars?.plants[i];
				if (!s.ship || !p) return { label: "", value: "", tone: "none" };
				const st = s.power.powerplants;
				return { label: p.size ? `S${p.size}` : "", value: `PWR PLANT ${i + 1}`, sub: `${st === "offline" ? "OFFLINE" : st === "on" ? "ON" : "OFF"} · ${p.bars ?? "?"} bars`, segs: p.bars ? { n: st === "on" ? p.bars : 0, max: p.bars } : undefined, tone: st === "on" ? "ok" : st === "offline" ? "alarm" : "off", flash: st === "offline" };
			},
		})),
		...BAR_GROUPS.map(([id, label, pk]): StatusItem => ({
			id: `bars.${id}`, label, group: "Power bars", hint: "Most bars this group can take (stock fit), and whether it is on. Where the pips are set is not in the telemetry.",
			view(s) {
				if (!s.ship) return noShip(label);
				const max = s.bars?.max[id];
				if (!max) return noBars(label);
				const st = id === "quantum" ? "on" : s.power[pk];
				return { label: "", value: label, sub: `${st === "offline" ? "OFFLINE" : st === "on" ? "max" : "OFF ·"} ${max}`, segs: { n: st === "on" ? max : 0, max }, tone: st === "on" ? "ok" : st === "offline" ? "alarm" : "off", flash: st === "offline" };
			},
		})),
	];
}

function dist(m: number): string {
	const a = Math.abs(m);
	if (a >= 1e6) return `${(m / 1e6).toFixed(1)} Mm`;
	if (a >= 1000) return `${(m / 1000).toFixed(1)} km`;
	return `${Math.round(m)} m`;
}

export const STATUS: StatusItem[] = [
	{
		id: "ship", label: "SHIP", group: "Ship",
		view(s) {
			const lp = linkProblem(s, "7HILLS DECK");
			if (lp) return lp;
			if (!s.live) return { label: "7HILLS DECK", value: "NO GAME", sub: "start Star Citizen", tone: "off" };
			if (!s.ship) return { label: s.channel ?? "GAME", value: s.locomotion === "eva" ? "EVA" : "ON FOOT", sub: "no ship", tone: "off" };
			const role = s.role ? s.role.toUpperCase() : "";
			const aboard = s.crew ? `${s.crew.aboard} aboard` : "";
			return { label: s.ship.maker || "SHIP", value: s.ship.display, sub: [s.master, role, aboard].filter(Boolean).join(" · "), tone: s.crew?.parked ? "off" : "info" };
		},
	},
	{
		id: "crew", label: "CREW", group: "Ship", hint: "Your party's crew in this ship, from 7Net through 7Hills Link (the same as the party page).",
		view(s) {
			const lp = linkProblem(s, "CREW");
			if (lp) return lp;
			if (!s.pcLinked) return { label: "CREW", value: "LINK PC", sub: "in 7Hills Link", tone: "warn" };
			if (!s.crew) return { label: "CREW", value: "SOLO", sub: "no party ship", tone: "off" };
			return { label: "CREW", value: `${s.crew.aboard} ABOARD`, sub: s.crew.party, tone: s.crew.parked ? "off" : "info" };
		},
	},
	...Array.from({ length: 8 }, (_, i): StatusItem => ({
		id: `crew.${i + 1}`, label: `CREWMATE ${i + 1}`, group: "Crew", hint: "One crewmate aboard your party ship: name, seat and their guns. Seated first.",
		view(s) {
			const p = s.crew?.people?.[i];
			if (!p) return i === 0 && !s.crew ? { label: "CREW", value: "SOLO", sub: "no party ship", tone: "off" } : { label: "", value: "", tone: "none" };
			const seat = (p.seat ?? "aboard").replace(/_/g, " ").toUpperCase();
			return { label: seat.length > 14 ? seat.slice(0, 13) + "…" : seat, value: p.name.toUpperCase(), sub: p.guns ? `${p.ready}/${p.guns} guns ready` : undefined, tone: s.crew?.parked ? "off" : "info" };
		},
	})),
	{
		id: "mode", label: "MODE", group: "Ship", hint: "NAV or SCM (5.0). Flashes while spooling.",
		view(s) {
			if (!s.ship) return noShip("MODE");
			if (!s.master) return noData("MODE");
			return { label: "MODE", value: s.master, sub: s.master === "SCM" ? "shields on" : s.master === "NAV" ? "shields off" : "", tone: s.master === "STEALTH" ? "plan" : "info" };
		},
	},
	{
		id: "shield.total", label: "SHIELDS", group: "Shields",
		view(s) {
			if (!s.ship) return noShip("SHIELDS");
			if (s.shield == null) return noData("SHIELDS");
			if (s.master === "NAV") return { label: "SHIELDS", value: "NAV", sub: "off in NAV", tone: "off" };
			return { label: "SHIELDS", value: pct(s.shield), bar: s.shield, sub: viaSub(s), tone: parkedTone(s, level(s.shield)), flash: !s.crew?.parked && s.shield === 0 };
		},
	},
	{
		id: "shield.cross", label: "SHIELD CROSS", group: "Shields", hint: "All four faces on one key, the side taking fire outlined in red.",
		view(s) {
			if (!s.ship) return noShip("SHIELDS");
			if (s.shield == null) return noData("SHIELDS");
			if (s.master === "NAV") return { label: "SHIELDS", value: "NAV", sub: "off in NAV", tone: "off" };
			const faces = s.faces.length > 1 ? s.faces : [s.shield, s.shield, s.shield, s.shield];
			return { label: "SHIELDS", value: pct(s.shield), tone: level(s.shield), cross: { values: faces.slice(0, 4), hit: s.hitFace } };
		},
	},
	...[0, 1, 2, 3].map(faceView),
	{
		id: "shield.hitside", label: "HIT SIDE", group: "Shields", hint: "The face that dropped most in the last 5 s.",
		view(s) {
			if (!s.ship) return noShip("HIT SIDE");
			if (s.hitFace == null) return { label: "HIT SIDE", value: "–", tone: "off" };
			return { label: "HIT SIDE", value: FACE_LABELS[s.hitFace].replace("SHIELD ", "#"), tone: "alarm", flash: true };
		},
	},
	{
		id: "hull", label: "HULL", group: "Ship",
		view(s) {
			if (!s.ship) return noShip("HULL");
			if (s.hull == null) return noData("HULL");
			return { label: "HULL", value: pct(s.hull), bar: s.hull, sub: viaSub(s), tone: parkedTone(s, level(s.hull, 0.75, 0.25)), flash: !s.crew?.parked && s.hull < 0.1 };
		},
	},
	{
		id: "missile", label: "MISSILE", group: "Combat",
		view(s) {
			if (!s.ship) return noShip("MISSILE");
			const l = s.lights.misl;
			if (l.level === "major") return { label: "MISSILE", value: "INBOUND", tone: "alarm", flash: true };
			if (l.level === "minor") return { label: "MISSILE", value: "LOCK", tone: "warn", flash: l.flashing };
			return { label: "MISSILE", value: "CLEAR", tone: "ok" };
		},
	},
	{
		id: "hit", label: "HIT", group: "Combat",
		view(s) {
			if (!s.ship) return noShip("HIT");
			const l = s.lights.hit;
			return l.level === "major" || l.level === "minor" ? { label: "HIT", value: "TAKING", tone: "alarm", flash: l.flashing } : { label: "HIT", value: "NONE", tone: "ok" };
		},
	},
	{
		id: "caution", label: "CAUTION", group: "Combat", hint: "Master caution: how many warning lights are lit, and the worst one.",
		view(s) {
			if (!s.ship) return noShip("CAUTION");
			const keys = ["pwr", "wpn", "thr", "shld", "cool", "qdrv", "radr", "prox", "hit", "misl"] as const;
			const lit = keys.filter((k) => s.lights[k].level === "minor" || s.lights[k].level === "major");
			if (!lit.length) return { label: "CAUTION", value: "CLEAR", tone: "ok" };
			const major = lit.filter((k) => s.lights[k].level === "major");
			return { label: "CAUTION", value: `${lit.length} LIT`, sub: (major.length ? major : lit).map((k) => k.toUpperCase()).join(" "), tone: major.length ? "alarm" : "warn", flash: major.length > 0 };
		},
	},
	{
		id: "chaff", label: "CHAFF", group: "Combat",
		view(s) {
			if (s.chaff == null) return noShip("CHAFF");
			return { label: "CHAFF", value: String(s.chaff), tone: s.chaff === 0 ? "alarm" : s.chaff <= 2 ? "warn" : "on", sub: s.chaff === 0 ? "WINCHESTER" : s.chaff <= 2 ? "BINGO" : undefined };
		},
	},
	{
		id: "flares", label: "FLARES", group: "Combat",
		view(s) {
			if (s.flares == null) return noShip("FLARES");
			return { label: "FLARES", value: String(s.flares), tone: s.flares === 0 ? "alarm" : s.flares <= 2 ? "warn" : "on", sub: s.flares === 0 ? "WINCHESTER" : s.flares <= 2 ? "BINGO" : undefined };
		},
	},
	...(["pwr", "wpn", "thr", "shld", "cool", "qdrv", "radr"] as SystemKey[]).map(systemView),
	...(["powerplants", "engines", "weapons", "coolers", "life_support", "gravity_generators", "sensors", "shield_generators", "shield_emitters"] as PowerKey[]).map(powerView),
	...Array.from({ length: 12 }, (_, i) => gunView(i)),
	{
		id: "fuel.h2", label: "H2 FUEL", group: "Flight",
		view: (s) => (s.ship ? { label: "H2 FUEL", value: pct(s.flight.h2), bar: s.flight.h2 ?? 0, tone: level(s.flight.h2, 0.25, 0.15) } : noShip("H2 FUEL")),
	},
	{
		id: "fuel.qt", label: "QT FUEL", group: "Flight",
		view: (s) => (s.ship ? { label: "QT FUEL", value: pct(s.flight.qt), bar: s.flight.qt ?? 0, tone: level(s.flight.qt, 0.25, 0.2) } : noShip("QT FUEL")),
	},
	{
		id: "boost", label: "BOOST", group: "Flight",
		view: (s) => (s.ship ? { label: "BOOST", value: pct(s.flight.boost), bar: s.flight.boost ?? 0, tone: s.flight.boostCritical ? "alarm" : level(s.flight.boost, 0.3, 0.1), flash: s.flight.boostCritical } : noShip("BOOST")),
	},
	{
		id: "speed", label: "SPEED", group: "Flight",
		view: (s) => (s.ship ? { label: "SPEED", value: String(Math.round(s.flight.speed)), sub: "m/s", tone: "info" } : noShip("SPEED")),
	},
	{
		id: "gear.state", label: "GEAR", group: "Flight",
		view(s) {
			if (!s.ship) return noShip("GEAR");
			const g = s.flight.gear;
			return { label: "GEAR", value: g === "down" ? "DOWN" : g === "moving" ? "MOVING" : "UP", tone: g === "down" ? "ok" : g === "moving" ? "warn" : "off", sub: s.flight.landed ? "landed" : undefined };
		},
	},
	vital("body.health", "HEALTH", (b) => b.health),
	vital("body.oxygen", "OXYGEN", (b) => b.oxygen, 0.4, 0.2),
	vital("body.thirst", "THIRST", (b) => b.thirst, 0.4, 0.2),
	vital("body.hunger", "HUNGER", (b) => b.hunger, 0.4, 0.2),
	{
		id: "body.heart", label: "HEART", group: "Body",
		view: (s) => (s.body?.heart != null ? { label: "HEART", value: String(Math.round(s.body.heart)), sub: "bpm", tone: s.body.heart > 150 ? "alarm" : s.body.heart > 120 ? "warn" : "on" } : { label: "HEART", value: "–", tone: "off" }),
	},
	{
		id: "body.temp", label: "BODY TEMP", group: "Body",
		view: (s) => (s.body?.temp != null ? { label: "BODY TEMP", value: `${s.body.temp.toFixed(1)}°`, tone: s.body.temp > 39 || s.body.temp < 35 ? "alarm" : "on" } : { label: "BODY TEMP", value: "–", tone: "off" }),
	},
	{
		id: "env.outside", label: "OUTSIDE", group: "Body",
		view: (s) => (s.body?.outside != null ? { label: "OUTSIDE", value: `${Math.round(s.body.outside)}°`, tone: s.body.outside > 45 || s.body.outside < -20 ? "warn" : "on" } : { label: "OUTSIDE", value: "–", tone: "off" }),
	},
	{
		id: "env.air", label: "AIR", group: "Body",
		view: (s) => (s.body ? (s.body.breathable ? { label: "AIR", value: "OK", tone: "ok" } : { label: "AIR", value: "NO AIR", sub: "helmet on", tone: "alarm" }) : { label: "AIR", value: "–", tone: "off" }),
	},
	{
		id: "env.radiation", label: "RADIATION", group: "Body",
		view: (s) => (s.body ? { label: "RADIATION", value: s.body.radiation > 0 ? s.body.radiation.toFixed(1) : "0", tone: s.body.radiation > 0 ? "alarm" : "off", flash: s.body.radiation > 0 } : { label: "RADIATION", value: "–", tone: "off" }),
	},
	{
		id: "env.gravity", label: "GRAVITY", group: "Body",
		view: (s) => (s.body?.gravity != null ? { label: "GRAVITY", value: `${s.body.gravity.toFixed(1)} g`, tone: s.body.gravity === 0 ? "warn" : "on" } : { label: "GRAVITY", value: "–", tone: "off" }),
	},
	{
		id: "state", label: "STATE", group: "Body",
		view: (s) => ({ label: "STATE", value: s.live ? s.locomotion.replace("_", " ").toUpperCase() : "NO GAME", tone: s.live ? "on" : "off" }),
	},
	...MORE_STATUS(),
	...NAV_STATUS(),
	...SHIP_STATUS,
	...BAR_STATUS(),
	// The Executive Hangar's timer (timers.ts): kept on 7Net, counted down here.
	{ id: "timer.state", label: "HANGAR: OPEN / CLOSED", group: "Executive Hangar", hint: "Open (green) or closed (red), with the countdown to the change. From 7Net's timer through 7Hills Link 0.26.0.", view: (s) => timerView("state", s.timers) },
	{ id: "timer.opens", label: "HANGAR: OPENS AT", group: "Executive Hangar", hint: "When it opens next, in this PC's local time.", view: (s) => timerView("opens", s.timers) },
	{ id: "timer.closes", label: "HANGAR: CLOSES AT", group: "Executive Hangar", hint: "When the open window (this one or the next) closes, in this PC's local time.", view: (s) => timerView("closes", s.timers) },
	{ id: "timer.phase", label: "HANGAR: PHASE", group: "Executive Hangar", hint: "Charging, open or reset, and which light it is on.", view: (s) => timerView("phase", s.timers) },
	{ id: "timer.nextlight", label: "HANGAR: NEXT LIGHT CHANGE", group: "Executive Hangar", hint: "Countdown to the next light turning green or red.", view: (s) => timerView("nextlight", s.timers) },
	{ id: "timer.status", label: "HANGAR: TIMER CONFIRMED?", group: "Executive Hangar", hint: "Whether someone has confirmed the timer in the game since the last patch. Unsure: the times may be off.", view: (s) => timerView("status", s.timers) },
	...Array.from({ length: 5 }, (_, i): StatusItem => ({
		id: `timer.light.${i + 1}`, label: `HANGAR: LIGHT ${i + 1}`, group: "Executive Hangar", hint: "One of the five lights: red or green, as on the hangar.",
		view: (s) => timerView(`light.${i + 1}`, s.timers),
	})),
	...Array.from({ length: 6 }, (_, i): StatusItem => ({
		id: `timer.next.${i + 1}`, label: `HANGAR: COMING OPENING ${i + 1}`, group: "Executive Hangar", hint: "A coming opening: the day and the time in this PC's local time, and how long until then.",
		view: (s) => timerView(`next.${i + 1}`, s.timers),
	})),
];

const sw = (id: string, label: string, group: string, read: SwitchItem["read"], on: string, off: string, onText = "ON", offText = "OFF"): SwitchItem => ({ id, label, group, read, on, off, onText, offText, needsShip: true });

export const SWITCHES: SwitchItem[] = [
	sw("mode", "MODE", "Flight", (s) => (s.master ? s.master === "SCM" : null), "v_master_mode_set_scm", "v_master_mode_set_nav", "SCM", "NAV"),
	sw("gear", "GEAR", "Flight", (s) => (s.flight.gear ? s.flight.gear !== "up" : null), "v_deploy_landing_system", "v_retract_landing_system", "DOWN", "UP"),
	sw("decoupled", "COUPLED", "Flight", (s) => !s.flight.coupled, "v_ifcs_vector_decoupling_on", "v_ifcs_vector_decoupling_off", "DECOUPLED", "COUPLED"),
	sw("vtol", "VTOL", "Flight", (s) => (s.flight.vtol ? s.flight.vtol !== "up" : null), "v_vtol_on", "v_vtol_off"),
	sw("gsafe", "G-SAFE", "Flight", (s) => s.flight.gsafe, "v_ifcs_gsafe_on", "v_ifcs_gsafe_off"),
	sw("prox", "PROX ASSIST", "Flight", (s) => s.flight.prox, "v_ifcs_proximity_assist_on", "v_ifcs_proximity_assist_off"),
	sw("hud", "ADV. HUD", "Flight", () => null, "v_flight_advanced_hud_on", "v_flight_advanced_hud_off"),
	sw("power", "POWER", "Power", (s) => s.power.powerplants !== "off", "v_power_set_on", "v_power_set_off"),
	sw("shields", "SHIELDS", "Power", (s) => s.power.shield_generators !== "off", "v_power_set_shields_on", "v_power_set_shields_off"),
	sw("weapons", "WEAPONS", "Power", (s) => s.power.weapons !== "off", "v_power_set_weapons_on", "v_power_set_weapons_off"),
	sw("esp", "ESP", "Flight", (s) => s.flight.esp, "v_ifcs_toggle_esp", "v_ifcs_toggle_esp"),
	sw("doorlock", "DOOR LOCK", "Ship", (s) => (s.doors ? s.doors.locked : null), "v_lock_all_doors", "v_unlock_all_doors", "LOCKED", "OPEN"),
	sw("thrusters", "THRUSTERS", "Power", (s) => s.power.engines !== "off", "v_power_set_thrusters_on", "v_power_set_thrusters_off"),
	sw("lights", "LIGHTS", "Ship", (s) => s.shipLights, "v_lights_on", "v_lights_off"),
	sw("doors", "DOORS", "Ship", (s) => (s.doors ? s.doors.locked : null), "v_lock_all_doors", "v_unlock_all_doors", "LOCKED", "UNLOCKED"),
	sw("doorsopen", "DOORS OPEN", "Ship", (s) => (s.doors ? s.doors.open : null), "v_open_all_doors", "v_close_all_doors", "OPEN", "CLOSED"),
	sw("ports", "PORTS", "Ship", () => null, "v_lock_all_ports", "v_unlock_all_ports", "LOCKED", "UNLOCKED"),
	sw("nightvision", "NIGHT VISION", "Ship", (s) => s.flight.lightAmp, "v_light_amplification_on", "v_light_amplification_off"),
];

const act = (id: string, label: string, group: string, action: string, extra: Partial<ActionItem> = {}): ActionItem => ({ id, label, group, action, ...extra });

export const ACTIONS: ActionItem[] = [
	act("flightready", "FLIGHT READY", "Ship", "v_flightready"),
	act("qt", "QUANTUM", "Flight", "v_toggle_qdrive_engagement"),
	act("atc", "ATC", "Flight", "v_atc_request"),
	act("docking", "DOCKING", "Flight", "v_toggle_docking_request"),
	act("modecycle", "MODE CYCLE", "Flight", "v_master_mode_cycle"),
	act("gear.toggle", "GEAR", "Flight", "v_toggle_landing_system"),
	act("gmeter", "RESET G", "Flight", "v_ifcs_reset_gmeter_max"),
	act("ping", "PING", "Combat", "v_invoke_ping", { holdable: true, hint: "Hold the key as long as you want the ping held." }),
	act("hail", "HAIL", "Combat", "v_target_hail"),
	act("mode.guns", "GUNS MODE", "Seat modes", "v_set_guns_mode"),
	act("mode.flight", "FLIGHT MODE", "Seat modes", "v_set_flight_mode"),
	act("mode.quantum", "QT MODE", "Seat modes", "v_set_quantum_mode"),
	act("mode.scan", "SCAN MODE", "Seat modes", "v_set_scan_mode"),
	act("mode.mining", "MINING MODE", "Seat modes", "v_set_mining_mode"),
	act("mode.salvage", "SALVAGE MODE", "Seat modes", "v_set_salvage_mode"),
	act("mode.refuel", "REFUEL MODE", "Seat modes", "v_set_refuel_mode"),
	act("operator.next", "OPERATOR ›", "Seat modes", "v_operator_mode_cycle_forward"),
	act("operator.prev", "‹ OPERATOR", "Seat modes", "v_operator_mode_cycle_back"),
	act("turret1", "REMOTE T1", "Seat modes", "v_enter_remote_turret_1"),
	act("turret2", "REMOTE T2", "Seat modes", "v_enter_remote_turret_2"),
	act("turret3", "REMOTE T3", "Seat modes", "v_enter_remote_turret_3"),
	act("eject", "EJECT", "Emergency", "v_eject", { confirmMs: 2000, hint: "Hold 2 s." }),
	act("exit", "EMERGENCY EXIT", "Emergency", "v_emergency_exit", { confirmMs: 2000, hint: "Hold 2 s." }),
	act("selfdestruct", "SELF DESTRUCT", "Emergency", "v_self_destruct", { confirmMs: 3000, hint: "Hold 3 s." }),
	act("mobiglas", "MOBIGLAS", "On foot", "mobiglas"),
	act("starmap", "STARMAP", "On foot", "v_starmap"),
	act("flashlight", "FLASHLIGHT", "On foot", "toggle_flashlight"),
	act("visor", "VISOR WIPE", "On foot", "visor_wipe"),
	act("emote.agree", "AGREE", "Emotes", "emote_agree"),
	act("emote.whistle", "WHISTLE", "Emotes", "emote_whistle"),
	act("custom", "CUSTOM", "Other", "", { hint: "Type any action name the game lists (5.0 has 112)." }),
];

/** Voice keys (voice.ts): fixed nets, net slots that follow 7Hills Link, Mute comms and Comms − / +. */
export const VOICE: Item[] = [
	{ id: "voice.org", label: "ORG", group: "Voice: always here", hint: "Org net. Hold to talk." },
	{ id: "voice.party", label: "PARTY", group: "Voice: always here", hint: "Your party's net. Dimmed when you are not in a party. Hold to talk." },
	{ id: "voice.ship", label: "SHIP", group: "Voice: always here", hint: "Everyone in the same ship as you (7Hills Link 0.18.0). Dimmed when you are not in one. Hold to talk." },
	{ id: "voice.squad", label: "EVENT SQUAD", group: "Voice: always here", hint: "Your event squad. Dimmed when you are in none. Hold to talk." },
	{ id: "voice.command", label: "COMMAND (EVENT LEAD, CO-HOSTS AND SQUAD LEADS)", group: "Voice: always here", hint: "The event's Command net: the event lead, co-hosts, squad leads and squad co-leads. Dimmed when you are none of them. Hold to talk." },
	{ id: "voice.sqnleads", label: "SQUADRON LEADS", group: "Voice: always here", hint: "The Squadron Leads net: the lead of every squadron and Org Command. Dimmed when you are not in it. Hold to talk." },
	{ id: "voice.net", label: "A NET BY NAME (PICK BELOW WHILE 7HILLS LINK RUNS)", group: "Voice: a net by name", hint: "With 7Hills Link running, this list shows your squadrons, Squadron Leads, groups and send keys by name. Pick one and the key stays on that net; when you are not in it the name stays, dimmed." },
	...Array.from({ length: 24 }, (_, i): Item => ({
		id: `voice.slot.${i + 1}`, label: `NET SLOT ${i + 1}`, group: "Voice: follows 7Hills Link",
		hint: "Shows the next net 7Hills Link is in that no fixed key on this deck shows: squadrons, Squadron Leads, your groups. A new net fills the next free slot by itself. The last slot turns into MORE when there are more nets than slots.",
	})),
	{ id: "voice.allsquads", label: "ALL SQUADS", group: "Voice: always here", hint: "For the lead and co-hosts of an event: hold to be heard in every squad of it at once. Set its button once in 7Hills Link (Voice › All squads); dimmed until then. Needs 7Hills Link 0.24.0." },
	{ id: "voice.active.talk", label: "ACTIVE: TALK", group: "Voice: active channel", hint: "Hold to talk in the active channel, the one picked in 7Hills Link. Shows its name. Needs 7Hills Link 0.25.0." },
	{ id: "voice.active.prev", label: "ACTIVE: PREVIOUS CHANNEL", group: "Voice: active channel", hint: "Makes the previous net you may talk in the active channel. Needs 7Hills Link 0.25.0." },
	{ id: "voice.active.next", label: "ACTIVE: NEXT CHANNEL", group: "Voice: active channel", hint: "Makes the next net you may talk in the active channel. Needs 7Hills Link 0.25.0." },
	{ id: "voice.ai", label: "7NET AI (HOLD TO ASK)", group: "Voice", hint: "Hold, ask the 7Net AI, let go: the answer is read in your headphones by 7Hills Link. Shows how many questions are left in the 24 hours. Works with Voice off. Needs 7Hills Link 0.25.0." },
	{ id: "voice.mute", label: "MUTE COMMS", group: "Voice", hint: "Silence what other players say in every net, and press again to hear them. Callouts and the AI keep playing and you can still talk. Red while muted. The same as Mute comms in 7Hills Link (Mute all before 0.30.0)." },
	{ id: "voice.comms.down", label: "COMMS −", group: "Voice", hint: "Lower the comms level (Voices in 7Hills Link) by 10, with a tick in your headphones. Shows the level. Needs 7Hills Link 0.30.0." },
	{ id: "voice.comms.up", label: "COMMS +", group: "Voice", hint: "Raise the comms level (Voices in 7Hills Link) by 10, up to 150, with a tick in your headphones. Shows the level. Needs 7Hills Link 0.30.0." },
	{ id: "voice.talkto.pick", label: "TALK TO… (PICK, THEN TALK)", group: "Voice: talk to", hint: "Press to pick one of your groups or friends on the deck; then hold this key to talk to them. Double tap to pick again. Needs 7Hills Link 0.19.0." },
	{ id: "voice.talkto.hold", label: "TALK TO… (HOLD ON THE LIST)", group: "Voice: talk to", hint: "Press to show your groups and friends on the deck; hold a name to talk to them. Back, or 10 seconds without a press, closes the list. Needs 7Hills Link 0.19.0." },
	{ id: "voice.who", label: "WHO'S TALKING", group: "Voice: talk to", hint: "Who talks now and in which net, in the net's color; red while you send. Needs 7Hills Link 0.19.0." },
];

export const byId = <T extends Item>(list: T[], id: string | undefined): T | undefined => list.find((x) => x.id === id);
