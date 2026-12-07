/**
 * The party view from 7Net (through 7Hills Link) turned into what the keys need: the ship
 * the member is aboard, who reports it, and every crewmate's seat guns.
 *
 * 7Net stores a ship in its own shape (lib/telemetry-server.ts normalizeFrame, enum tails
 * in lower case). `shipToVehicleState` turns it back into the game's frame shape, so the
 * same model reads both a member's own frame and the ship a crewmate reports.
 */
import type { PartyView } from "../link/feed.js";

type Json = Record<string, any>;

export type CrewInfo = {
	party: string;
	shipLabel: string;
	aboard: number;
	/** Name of the crewmate whose game reports the ship values; null when it is the member. */
	reportedBy: string | null;
	parked: boolean;
	ageS: number | null;
	stations: { userId: string; name: string; seat: string | null; weapons: { name: string; powered: boolean; ready: boolean }[] }[];
	/** Everyone else aboard (seated or not), seated first, for the crew keys. */
	people: { userId: string; name: string; seat: string | null; guns: number; ready: number }[];
};

const up = (v: unknown) => (typeof v === "string" ? v.toUpperCase() : v);

/** 7Net's stored ship (normalizeFrame) → the game's VehicleState shape. */
export function shipToVehicleState(id: string, s: Json): Json {
	const ifcs: Json = s.ifcs ?? {};
	const settings: Json = {};
	for (const [k, v] of Object.entries(ifcs)) settings[`ifcs_${k}`] = v;
	const ann: Json = {};
	for (const [k, v] of Object.entries(s.annunciators ?? {})) ann[k] = up(v);
	const vs: Json = {
		name: id,
		class_name: s.class_name ?? id.replace(/_\d+$/, ""),
		lights_enabled: Boolean(s.lights),
		annunciators: ann,
		power: s.power ?? {},
		flight: {
			state: { gear: up(s.gear) ?? "", vtol: up(s.vtol) ?? "", is_landed: Boolean(s.landed) },
			settings,
			instruments: {
				speed: s.speed ?? 0, hydrogen_fuel: s.hydrogen ?? 0, quantum_fuel: s.quantum ?? 0,
				radar_altitude: s.radar_altitude ?? 0, vertical_speed_indicator: s.vsi ?? 0,
				...(s.altitude != null ? { altitude: s.altitude } : {}), ...(s.heading != null ? { heading: s.heading } : {}),
				g_meter: { current: s.g ?? 0, max: s.g_max ?? 0 },
				boost: s.boost ?? {},
			},
		},
	};
	// 4.x builds send no hull, shields or master mode: leave the keys out, as the game does.
	if (typeof s.health === "number") vs.health = s.health;
	if (s.shields && typeof s.shields.level === "number") vs.shields = s.shields;
	if (s.master_mode) vs.master_mode = { mode: up(s.master_mode), spooled: Boolean(s.spooled) };
	return vs;
}

export function weaponsFrame(s: Json): Json | null {
	const w = s.weapons;
	if (!w) return null;
	return {
		...(w.preset_index != null ? { preset_index: w.preset_index, preset_name: w.preset_name ?? "" } : {}),
		...(w.gimbals_locked != null ? { settings: { gimbals_locked: Boolean(w.gimbals_locked) } } : {}),
		weapons: (w.items ?? []).map((i: Json) => ({ name: i.name ?? "", is_powered: Boolean(i.powered), ready_to_fire: Boolean(i.ready) })),
		countermeasures: (w.countermeasures ?? []).map((c: Json) => ({ type: up(c.type), amount: c.amount ?? 0 })),
	};
}

/** The member's ship in the party view, or null when not in a party or not aboard one. */
export function crewOf(view: PartyView | null | undefined, now: number): { info: CrewInfo; ship: Json | null; shipId: string } | null {
	if (!view?.party || !view.my_ship_id) return null;
	const ship = (view.ships ?? []).find((s) => s.vehicle_id === view.my_ship_id);
	if (!ship) return null;
	const names = new Map((view.players ?? []).map((p) => [p.user_id, p.name]));
	const me = view.me ?? "";
	const updated = Date.parse(ship.updated_at || "");
	const seatOf = new Map((view.players ?? []).map((p) => [p.user_id, p.seat_name ?? null]));
	const stationOf = new Map((ship.stations ?? []).map((st) => [st.user_id, st]));
	const seated = new Set(ship.crew_seated ?? []);
	const people = [...new Set([...(ship.crew_seated ?? []), ...(ship.crew_aboard ?? [])])]
		.filter((id) => id !== me)
		.map((id) => {
			const st = stationOf.get(id);
			const guns = st?.weapons ?? [];
			return { userId: id, name: names.get(id) ?? "crew", seat: st?.seat_name ?? seatOf.get(id) ?? null, guns: guns.length, ready: guns.filter((w) => w.ready).length, seated: seated.has(id) };
		})
		.sort((a, b) => Number(b.seated) - Number(a.seated) || a.name.localeCompare(b.name))
		.map(({ seated: _s, ...p }) => p);
	return {
		shipId: ship.vehicle_id,
		ship: ship.ship,
		info: {
			party: view.party.name,
			shipLabel: ship.label,
			aboard: new Set([...(ship.crew_seated ?? []), ...(ship.crew_aboard ?? [])]).size,
			reportedBy: ship.reported_by && ship.reported_by !== me ? names.get(ship.reported_by) ?? "crew" : null,
			parked: Boolean(ship.parked),
			ageS: Number.isFinite(updated) ? Math.max(0, Math.round((now - updated) / 1000)) : null,
			stations: (ship.stations ?? [])
				.filter((st) => st.user_id !== me)
				.map((st) => ({
					userId: st.user_id,
					name: names.get(st.user_id) ?? "crew",
					seat: st.seat_name,
					weapons: (st.weapons ?? []).map((w) => ({ name: w.name ?? "", powered: Boolean(w.powered), ready: Boolean(w.ready) })),
				})),
			people,
		},
	};
}

/**
 * A member's own row as 7Net stores it (telemetry_live, lib/telemetry-server.ts
 * normalizeFrame) turned back into a game frame, for 7Net's full-screen deck page: the
 * same model then reads it as the plugin reads Link's frames.
 */
export function frameFromLive(row: Json | null | undefined): Json | null {
	if (!row) return null;
	const v: Json = row.vitals ?? {};
	const e: Json = row.environment ?? {};
	const frame: Json = {
		actor: {
			state: { locomotion: up(row.locomotion) ?? "", crew_role: up(row.crew_role) ?? "", seat_name: row.seat_name ?? "" },
			vitals: {
				health: v.health, oxygen: v.oxygen, hunger: v.hunger, thirst: v.thirst, body_temperature: v.body_temperature,
				heart_rate: v.heart_rate, gravity: v.gravity, pressure: v.pressure, intoxication_level: v.intoxication ?? 0,
			},
			environment: { external_temperature: e.temperature, ambient_radiation_rate: e.radiation, breathable_atmosphere: Boolean(e.breathable) },
		},
	};
	if (row.ship && row.vehicle_id) {
		frame.vehicle = { state: shipToVehicleState(row.vehicle_id, row.ship) };
		const w = weaponsFrame(row.ship);
		if (w) frame.weapons = w;
	}
	return frame;
}
