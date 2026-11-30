/**
 * Everything a key can show or do. The property inspectors list these (scripts/gen-catalog.ts).
 */
import type { GameState, PowerKey, SystemKey } from "./state/model.js";
import type { KeyView, Tone } from "./render/key.js";

type Item = { id: string; label: string; group: string; hint?: string };
export type StatusItem = Item & { view(s: GameState): KeyView };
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
			const [value, tone] = map[st];
			return { label, value, sub: k.toUpperCase(), tone, flash: l.flashing };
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
			if (p === "offline") return { label, value: "OFFLINE", sub: "lost after hit", tone: "alarm", flash: true };
			return { label, value: p === "on" ? "ON" : "OFF", tone: p === "on" ? "on" : "off" };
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
			if (!g) return { label: `GUN ${i + 1}`, value: "–", tone: "none" };
			const full = `${g.size} ${g.label}`.trim();
			const label = (full.length <= 14 ? full : `${g.size} ${g.label.split(" ").pop()}`.trim()) || `GUN ${i + 1}`;
			const map: Record<string, [string, Tone]> = { ready: ["READY", "ok"], off: ["OFF", "off"], inop: ["INOP", "alarm"], lost: ["LOST", "alarm"] };
			const [value, tone] = map[g.state];
			return { label, value, sub: g.via ? `via ${g.via}` : g.maker, tone, flash: g.state === "inop" };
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
			return { label: s.ship.maker || "SHIP", value: s.ship.display, sub: [s.master, role, aboard].filter(Boolean).join(" · "), tone: s.crew?.parked ? "off" : "on" };
		},
	},
	{
		id: "crew", label: "CREW", group: "Ship", hint: "Your party's crew in this ship, from 7Net through 7Hills Link (the same as the party page).",
		view(s) {
			const lp = linkProblem(s, "CREW");
			if (lp) return lp;
			if (!s.pcLinked) return { label: "CREW", value: "LINK PC", sub: "in 7Hills Link", tone: "warn" };
			if (!s.crew) return { label: "CREW", value: "SOLO", sub: "no party ship", tone: "off" };
			return { label: "CREW", value: `${s.crew.aboard} ABOARD`, sub: s.crew.party, tone: s.crew.parked ? "off" : "on" };
		},
	},
	{
		id: "mode", label: "MODE", group: "Ship", hint: "NAV or SCM (5.0). Flashes while spooling.",
		view(s) {
			if (!s.ship) return noShip("MODE");
			if (!s.master) return noData("MODE");
			return { label: "MODE", value: s.master, sub: s.master === "SCM" ? "shields on" : s.master === "NAV" ? "shields off" : "", tone: s.master === "SCM" ? "on" : s.master === "STEALTH" ? "plan" : "warn" };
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
		view: (s) => (s.ship ? { label: "SPEED", value: String(Math.round(s.flight.speed)), sub: "m/s", tone: "on" } : noShip("SPEED")),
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

export const byId = <T extends Item>(list: T[], id: string | undefined): T | undefined => list.find((x) => x.id === id);
