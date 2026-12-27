/**
 * Turns raw telemetry frames into what the keys show.
 *
 * Proto3 leaves out false and 0, so a missing field means false/0, never "keep the last value".
 * Enum names are matched by their ending, so the model works whatever prefix the game uses.
 *
 * Some states are worked out over time (needs memory, hence a class):
 *  - a power flag that drops right after a hit is OFFLINE (knocked out), not just switched off;
 *  - a gun that is powered but not ready for 3 s is INOP; a gun that leaves the list is LOST;
 *  - the shield face that dropped most in the last 5 s is the side taking fire.
 */
import type { Frame } from "../game/client.js";
import type { DeckPower, NavTarget, PartyView, VoicePayload, Where } from "../link/feed.js";
import { crewOf, shipToVehicleState, weaponsFrame, type CrewInfo } from "./crew.js";
import type { MyShip } from "../ship.js";
import type { TimersPayload } from "../timers.js";

export type Level = "ok" | "off" | "minor" | "major";
export type SystemState = "ok" | "off" | "damaged" | "critical";
export type PowerState = "on" | "off" | "offline";
export type GunState = "ready" | "off" | "inop" | "lost";
export type Deploy = "up" | "down" | "moving";

export type Light = { level: Level; flashing: boolean };
export type Gun = { key: string; label: string; size: string; maker: string; state: GunState; via?: string; seat?: string | null };

export const SYSTEMS = ["pwr", "wpn", "thr", "shld", "cool", "qdrv", "radr"] as const;
export const POWER = ["powerplants", "engines", "weapons", "coolers", "life_support", "gravity_generators", "sensors", "shield_generators", "shield_emitters"] as const;
export type SystemKey = (typeof SYSTEMS)[number];
export type PowerKey = (typeof POWER)[number];

export type GameState = {
	live: boolean;
	/** The connection to 7Hills Link (set by the hub): connected, no_link, refused, old_link, connecting. */
	link: string;
	/** This PC is linked to 7Net in 7Hills Link (the party view needs it). */
	pcLinked: boolean;
	channel: string | null;
	locomotion: "seated" | "on_foot" | "eva" | "unknown";
	role: "pilot" | "gunner" | "crew" | null;
	ship: { name: string; cls: string; display: string; maker: string } | null;
	master: "NAV" | "SCM" | "STEALTH" | null;
	spooled: boolean;
	/** 0–1, null when the build does not send it (4.x) or no ship. */
	shield: number | null;
	faces: number[];
	hull: number | null;
	hitFace: number | null;
	/** Seconds since the last hit (HIT light, shields or hull dropping), null when none this ship. */
	lastHitS: number | null;
	/** The face that took the last hit, kept after the 5 s window. */
	lastHitFace: number | null;
	systems: Record<SystemKey, SystemState>;
	lights: Record<SystemKey | "prox" | "hit" | "misl", Light>;
	power: Record<PowerKey, PowerState>;
	guns: Gun[];
	chaff: number | null;
	flares: number | null;
	flight: {
		gear: Deploy | null;
		vtol: Deploy | null;
		landed: boolean;
		coupled: boolean;
		gsafe: boolean;
		prox: boolean;
		lightAmp: boolean;
		speed: number;
		h2: number | null;
		qt: number | null;
		boost: number | null;
		boostCritical: boolean;
		g: number | null;
		gMax: number | null;
		esp: boolean;
		cruise: boolean;
		speedLimit: boolean;
		altitude: number | null;
		radarAlt: number | null;
		vspeed: number | null;
		heading: number | null;
	};
	/** Waypoints and bookmarks (7Net) and where the member is (7Hills Link), set by the hub. */
	nav: { targets: NavTarget[]; where: Where | null };
	/** Power bars of the ship from 7Net's game data, set by the hub. */
	bars: DeckPower | null;
	/** Voice nets in 7Hills Link, set by the hub; null when Link has no voice. */
	voice: VoicePayload | null;
	/** Game timers (the Executive Hangar) from 7Net through 7Hills Link, set by the hub (0.7.0). */
	timers: TimersPayload | null;
	/** The ship they left and the way back to it, from 7Net, set by the hub (0.8.0). */
	myShip: MyShip | null;
	/** Weapon preset of the seat (5.0). */
	preset: { index: number; name: string } | null;
	gimbalsLocked: boolean | null;
	shipLights: boolean;
	doors: { locked: boolean; open: boolean } | null;
	/** The ship from the party view (7Net through 7Hills Link); null when not in a party aboard a ship. */
	crew: CrewInfo | null;
	/** Name of the crewmate the ship values come from, when they are not the member's own. */
	shipVia: string | null;
	body: {
		health: number | null;
		oxygen: number | null;
		hunger: number | null;
		thirst: number | null;
		temp: number | null;
		heart: number | null;
		gravity: number | null;
		pressure: number | null;
		intox: number;
		outside: number | null;
		radiation: number;
		breathable: boolean;
	} | null;
};

const ends = (v: unknown, suffix: string) => String(v ?? "").toUpperCase().endsWith(suffix);
const num = (v: unknown, d = 0) => (typeof v === "number" && Number.isFinite(v) ? v : d);
const gauge = (g: any): number | null => (g && num(g.max) > 0 ? num(g.current) / num(g.max) : g ? 0 : null);
/** Fuel and similar may come as 0–1 or 0–100; always give 0–1. */
const fraction = (v: unknown) => {
	const n = num(v);
	return n > 1.0001 ? n / 100 : n;
};

export function light(v: unknown): Light {
	const s = String(v ?? "").toUpperCase();
	const flashing = s.includes("FLASH");
	if (s.includes("MAJOR")) return { level: "major", flashing };
	if (s.includes("MINOR")) return { level: "minor", flashing };
	if (s.endsWith("OFF")) return { level: "off", flashing: false };
	return { level: "ok", flashing: false };
}

function deploy(v: unknown): Deploy | null {
	const s = String(v ?? "").toUpperCase();
	if (s.endsWith("DEPLOYED")) return "down";
	if (s.endsWith("DEPLOYING") || s.endsWith("RETRACTING")) return "moving";
	if (s.endsWith("RETRACTED") || s === "") return "up";
	return null;
}

/** "AEGS_Idris_P" → { maker: "AEGS", display: "IDRIS P" } */
export function shipName(cls: string): { maker: string; display: string } {
	const parts = cls.split("_").filter(Boolean);
	const maker = parts.length > 1 ? parts.shift()! : "";
	return { maker, display: parts.join(" ").toUpperCase() };
}

/** "KLWE_LaserRepeater_S3_1234567" → { maker: "KLWE", size: "S3", label: "LASER REPEATER" } */
export function gunName(name: string): { maker: string; size: string; label: string; key: string } {
	const parts = name.split("_").filter(Boolean);
	if (parts.length && /^\d+$/.test(parts[parts.length - 1])) parts.pop();
	const key = parts.join("_");
	const sizeAt = parts.findIndex((p) => /^S\d{1,2}$/i.test(p));
	const size = sizeAt >= 0 ? parts.splice(sizeAt, 1)[0].toUpperCase() : "";
	const maker = parts.length > 1 ? parts.shift()! : "";
	const label = parts
		.join(" ")
		.replace(/([a-z])([A-Z])/g, "$1 $2")
		.toUpperCase();
	return { maker, size, label, key };
}

const HIT_WINDOW_MS = 5000;
const INOP_MS = 3000;

export type ModelOptions = { hasHull: boolean };

export class Tracker {
	private vehicle = "";
	private seat = "";
	private lastHitAt = -Infinity;
	private lastHitFace: number | null = null;
	private prevPower: Partial<Record<PowerKey, boolean>> = {};
	private offline = new Set<PowerKey>();
	private gunsSeen = new Map<string, { label: string; size: string; maker: string; order: number }>();
	private notReadySince = new Map<string, number>();
	private faceHistory: { at: number; faces: number[] }[] = [];
	private prevShield = 0;
	private prevHull = 0;
	private crewSeen = new Map<string, Set<string>>();
	state: GameState = Tracker.empty(null);

	constructor(private opts: ModelOptions = { hasHull: true }) {}

	setOptions(opts: ModelOptions): void {
		this.opts = opts;
	}

	static empty(channel: string | null): GameState {
		const sys = Object.fromEntries(SYSTEMS.map((k) => [k, "ok"])) as Record<SystemKey, SystemState>;
		const lights = Object.fromEntries([...SYSTEMS, "prox", "hit", "misl"].map((k) => [k, { level: "ok", flashing: false }])) as GameState["lights"];
		const power = Object.fromEntries(POWER.map((k) => [k, "off"])) as Record<PowerKey, PowerState>;
		return {
			live: false, link: "connected", pcLinked: true, channel, locomotion: "unknown", role: null, ship: null, master: null, spooled: false,
			shield: null, faces: [], hull: null, hitFace: null, lastHitS: null, lastHitFace: null, systems: sys, lights, power, guns: [], chaff: null, flares: null,
			flight: { gear: null, vtol: null, landed: false, coupled: false, gsafe: false, prox: false, lightAmp: false, speed: 0, h2: null, qt: null, boost: null, boostCritical: false,
				g: null, gMax: null, esp: false, cruise: false, speedLimit: false, altitude: null, radarAlt: null, vspeed: null, heading: null },
			preset: null, gimbalsLocked: null, nav: { targets: [], where: null }, bars: null, voice: null, timers: null, myShip: null,
			shipLights: false, doors: null, body: null, crew: null, shipVia: null,
		};
	}

	/** Forget everything tied to one ship (new ship, or left the seat for good). */
	private resetShip(): void {
		this.prevPower = {};
		this.offline.clear();
		this.gunsSeen.clear();
		this.notReadySince.clear();
		this.faceHistory = [];
		this.lastHitAt = -Infinity;
		this.lastHitFace = null;
		this.prevShield = 0;
		this.prevHull = 0;
		this.crewSeen.clear();
	}

	update(frame: Frame | null, now: number, live: boolean, channel: string | null, view: PartyView | null = null): GameState {
		const crew = crewOf(view, now);
		// Aboard but not seated: the member's own frame has no ship; take the one the crew reports.
		if (frame && live && !frame.vehicle?.state && crew?.ship) {
			// Countermeasures from the ship; its guns come per seat from the stations below,
			// so the reporter's own guns are not counted twice.
			const ws = weaponsFrame(crew.ship);
			frame = { ...frame, vehicle: { state: shipToVehicleState(crew.shipId, crew.ship) }, weapons: ws ? { ...ws, weapons: [] } : frame.weapons };
		} else if (crew) {
			crew.info.reportedBy = null; // seated: the ship values are the member's own
		}
		if (!frame || !live) {
			this.state = { ...Tracker.empty(channel), live: false };
			return this.state;
		}
		const st = Tracker.empty(channel);
		st.live = true;
		st.crew = crew?.info ?? null;
		st.shipVia = crew?.info.reportedBy ?? null;

		const actor = frame.actor ?? {};
		const astate = actor.state ?? {};
		const loco = String(astate.locomotion ?? "");
		st.locomotion = ends(loco, "SEATED") ? "seated" : ends(loco, "EVA") ? "eva" : ends(loco, "FOOT") ? "on_foot" : "unknown";
		const role = String(astate.crew_role ?? "");
		st.role = ends(role, "PILOT") ? "pilot" : ends(role, "GUNNER") ? "gunner" : ends(role, "CREW") ? "crew" : null;

		if (actor.vitals || actor.environment) {
			const v = actor.vitals ?? {};
			const env = actor.environment ?? {};
			st.body = {
				health: gauge(v.health), oxygen: gauge(v.oxygen), hunger: gauge(v.hunger), thirst: gauge(v.thirst),
				temp: v.body_temperature ? num(v.body_temperature.current) : null, heart: v.heart_rate != null ? num(v.heart_rate) : null,
				gravity: v.gravity != null ? num(v.gravity) : 0, pressure: v.pressure != null ? num(v.pressure) : 0, intox: num(v.intoxication_level),
				outside: env.external_temperature != null ? num(env.external_temperature) : 0, radiation: num(env.ambient_radiation_rate), breathable: Boolean(env.breathable_atmosphere),
			};
		}

		const vs = frame.vehicle?.state;
		// 7Hills Link prints every field the build has, so a 5.0 frame always carries health.
		if (vs && typeof vs === "object" && ("health" in vs || "shields" in vs)) this.opts = { ...this.opts, hasHull: true };
		else if (vs && typeof vs === "object" && "annunciators" in vs && !("health" in vs)) this.opts = { ...this.opts, hasHull: false };
		const seat = String(astate.seat_name ?? "");
		const vname = vs ? String(vs.name ?? "") : "";
		if (vname !== this.vehicle || (vname && seat !== this.seat)) this.resetShip();
		this.vehicle = vname;
		this.seat = seat;

		if (vs) {
			const cls = String(vs.class_name ?? vname.replace(/_\d+$/, ""));
			st.ship = { name: vname, cls, ...shipName(cls) };
			const mm = vs.master_mode ?? {};
			st.master = ends(mm.mode, "SCM") ? "SCM" : ends(mm.mode, "STEALTH") ? "STEALTH" : ends(mm.mode, "NAVIGATION") || ends(mm.mode, "NAV") ? "NAV" : this.opts.hasHull ? "NAV" : null;
			st.spooled = Boolean(mm.spooled);

			const an = vs.annunciators ?? {};
			for (const k of [...SYSTEMS, "prox", "hit", "misl"] as const) st.lights[k] = light(an[k]);
			for (const k of SYSTEMS) {
				const l = st.lights[k];
				st.systems[k] = l.level === "major" ? "critical" : l.level === "minor" ? "damaged" : l.level === "off" ? "off" : "ok";
			}

			if (this.opts.hasHull) {
				const sh = vs.shields ?? {};
				st.shield = num(sh.level);
				st.faces = (sh.faces ?? []).map((f: unknown) => num(f));
				st.hull = num(vs.health);
			}

			// Hit memory: the HIT light, or shields or hull going down.
			const hitNow = st.lights.hit.level !== "ok" && st.lights.hit.level !== "off";
			const dropped = (st.shield != null && st.shield < this.prevShield - 0.005) || (st.hull != null && st.hull < this.prevHull - 0.001);
			if (hitNow || dropped) this.lastHitAt = now;
			this.prevShield = st.shield ?? 0;
			this.prevHull = st.hull ?? 0;
			const recentHit = now - this.lastHitAt <= HIT_WINDOW_MS;

			const pw = vs.power ?? {};
			for (const k of POWER) {
				const on = Boolean(pw[k]);
				if (on) this.offline.delete(k);
				else if (this.prevPower[k] === true && recentHit) this.offline.add(k);
				this.prevPower[k] = on;
				st.power[k] = on ? "on" : this.offline.has(k) ? "offline" : "off";
			}

			// Which face dropped most over the last 5 s.
			if (st.faces.length > 1) {
				this.faceHistory.push({ at: now, faces: st.faces });
				while (this.faceHistory.length && now - this.faceHistory[0].at > HIT_WINDOW_MS) this.faceHistory.shift();
				const first = this.faceHistory[0].faces;
				let best = -1;
				let drop = 0.01;
				st.faces.forEach((f, i) => {
					const d = num(first[i]) - f;
					if (d > drop) {
						drop = d;
						best = i;
					}
				});
				st.hitFace = best >= 0 ? best : null;
				if (st.hitFace != null) this.lastHitFace = st.hitFace;
			}
			st.lastHitS = Number.isFinite(this.lastHitAt) ? Math.max(0, Math.round((now - this.lastHitAt) / 1000)) : null;
			st.lastHitFace = this.lastHitFace;

			const fl = vs.flight ?? {};
			const fs = fl.state ?? {};
			const set = fl.settings ?? {};
			const ins = fl.instruments ?? {};
			st.flight = {
				gear: deploy(fs.gear), vtol: fs.vtol != null ? deploy(fs.vtol) : null, landed: Boolean(fs.is_landed),
				coupled: Boolean(set.ifcs_coupled?.active), gsafe: Boolean(set.ifcs_g_safe?.active), prox: Boolean(set.ifcs_proximity_assist?.active),
				lightAmp: Boolean(set.flight_light_amplification), speed: num(ins.speed),
				h2: ins.hydrogen_fuel != null || this.opts.hasHull ? fraction(ins.hydrogen_fuel) : null,
				qt: ins.quantum_fuel != null || this.opts.hasHull ? fraction(ins.quantum_fuel) : null,
				boost: ins.boost ? fraction(ins.boost.reserves) : 0, boostCritical: Boolean(ins.boost?.critical),
				g: ins.g_meter ? num(ins.g_meter.current) : null, gMax: ins.g_meter && num(ins.g_meter.max) > 0 ? num(ins.g_meter.max) : null,
				esp: Boolean(set.ifcs_esp?.active), cruise: Boolean(set.ifcs_cruise_mode?.active), speedLimit: Boolean(set.ifcs_speed_limiter?.active),
				altitude: ins.altitude != null ? num(ins.altitude) : null, radarAlt: ins.radar_altitude != null ? num(ins.radar_altitude) : null,
				vspeed: ins.vertical_speed_indicator != null ? num(ins.vertical_speed_indicator) : null, heading: ins.heading != null ? num(ins.heading) : null,
			};
			st.shipLights = Boolean(vs.lights_enabled);
			const doors = vs.doors ?? {};
			st.doors = { locked: ends(doors.lock_state, "LOCKED") && !ends(doors.lock_state, "UNLOCKED"), open: ends(doors.open_state, "OPENED") || ends(doors.open_state, "OPEN") };
		}

		// Guns: the weapons frame is for the seat you sit in.
		const weapons: any[] = frame.weapons?.weapons ?? [];
		const present = new Set<string>();
		for (const w of weapons) {
			const n = gunName(String(w.name ?? ""));
			const id = String(w.name ?? "");
			present.add(id);
			if (!this.gunsSeen.has(id)) this.gunsSeen.set(id, { label: n.label, size: n.size, maker: n.maker, order: this.gunsSeen.size });
			const powered = Boolean(w.is_powered);
			const ready = Boolean(w.ready_to_fire);
			if (powered && !ready) {
				if (!this.notReadySince.has(id)) this.notReadySince.set(id, now);
			} else this.notReadySince.delete(id);
		}
		// An empty list is no data (between frames, seat changes), not every gun lost at once.
		st.guns = weapons.length === 0 ? [] : [...this.gunsSeen.entries()]
			.sort((a, b) => a[1].order - b[1].order)
			.map(([id, g]) => {
				const w = weapons.find((x) => String(x.name ?? "") === id);
				let state: GunState;
				if (!w) state = "lost";
				else if (!w.is_powered) state = "off";
				else if (w.ready_to_fire) state = "ready";
				else state = now - (this.notReadySince.get(id) ?? now) >= INOP_MS ? "inop" : "ready";
				return { key: id, label: g.label, size: g.size, maker: g.maker, state };
			});

		// Crewmates' seat guns (turrets) from the party view: their own game reports them.
		if (crew) {
			for (const station of crew.info.stations) {
				const seen = this.crewSeen.get(station.userId) ?? new Set<string>();
				const present = new Set(station.weapons.map((w) => w.name));
				for (const w of station.weapons) {
					seen.add(w.name);
					const n = gunName(w.name);
					st.guns.push({ key: `${station.userId}:${w.name}`, label: n.label, size: n.size, maker: n.maker, via: station.name, seat: station.seat, state: !w.powered ? "off" : w.ready ? "ready" : "inop" });
				}
				for (const name of seen) {
					if (present.has(name) || !station.weapons.length) continue;
					const n = gunName(name);
					st.guns.push({ key: `${station.userId}:${name}`, label: n.label, size: n.size, maker: n.maker, via: station.name, seat: station.seat, state: "lost" });
				}
				this.crewSeen.set(station.userId, seen);
			}
		}

		if (frame.weapons) {
			const w = frame.weapons;
			if (w.preset_name != null || w.preset_index != null) st.preset = { index: num(w.preset_index), name: String(w.preset_name ?? "") };
			if (w.settings) st.gimbalsLocked = Boolean(w.settings.gimbals_locked);
		}

		const cms: any[] = frame.weapons?.countermeasures ?? [];
		if (frame.weapons) {
			st.chaff = 0;
			st.flares = 0;
			for (const c of cms) {
				if (ends(c.type, "NOISE")) st.chaff = num(c.amount);
				else if (ends(c.type, "DECOY")) st.flares = num(c.amount);
			}
		}

		this.state = st;
		return st;
	}
}
