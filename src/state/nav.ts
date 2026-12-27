/**
 * Waypoint guidance: which way and how far to each waypoint or bookmark.
 *
 * The targets come from 7Net through 7Hills Link (view.nav); the member's own position
 * from 7Hills Link's screen reading (where, local only); the heading from the ship's
 * telemetry, else the course Link worked out. The maths is the same as 7Net's
 * lib/live-map/direction.mjs, so the keys agree with the compass on /live.
 */
import type { NavTarget, Where } from "../link/feed.js";

const RAD = Math.PI / 180;
export const norm360 = (d: number) => ((d % 360) + 360) % 360;

export function bearing(from: [number, number], to: [number, number]): number {
	const la = from[0] * RAD, lb = to[0] * RAD, dl = (to[1] - from[1]) * RAD;
	const y = Math.sin(dl) * Math.cos(lb);
	const x = Math.cos(la) * Math.sin(lb) - Math.sin(la) * Math.cos(lb) * Math.cos(dl);
	return norm360(Math.atan2(y, x) / RAD);
}

export function groundKm(from: [number, number], to: [number, number], radiusKm: number): number {
	const la = from[0] * RAD, lb = to[0] * RAD;
	const c = Math.sin(la) * Math.sin(lb) + Math.cos(la) * Math.cos(lb) * Math.cos((from[1] - to[1]) * RAD);
	return Math.acos(Math.min(1, Math.max(-1, c))) * radiusKm;
}

/** How far to turn from a heading to a bearing: -180 … 180, positive = right. */
export const turnBy = (heading: number, to: number) => ((to - heading + 540) % 360) - 180;

export function distanceText(km: number): string {
	if (km < 1) return `${Math.max(10, Math.round(km * 100) * 10)} m`;
	if (km >= 1e6) return `${(km / 1e6).toFixed(1)} Gm`;
	if (km >= 10000) return `${Math.round(km / 1000)} Mm`;
	return `${km < 100 ? km.toFixed(1) : Math.round(km)} km`;
}

export type Guide = {
	target: NavTarget;
	/** Where the member stands relative to it. */
	mode: "body" | "space" | "elsewhere" | "nopos";
	km: number | null;
	bearing: number | null;
	turn: number | null;
	heading: number | null;
	/** Metres to climb (+) or descend (-), on a body. */
	climb: number | null;
	/** Under 200 m. */
	arrived: boolean;
};

const AT_KM = 0.2;

export function guideTo(t: NavTarget, where: Where | null, shipHeading: number | null): Guide {
	const g: Guide = { target: t, mode: "nopos", km: null, bearing: null, turn: null, heading: null, climb: null, arrived: false };
	if (!where) return g;
	const pos = where.pos;
	const hdg = shipHeading != null && Number.isFinite(shipHeading) ? norm360(shipHeading) : pos?.hdg != null ? norm360(pos.hdg) : null;
	g.heading = hdg;
	if (t.space) {
		const sp = where.space;
		if (sp && sp.sys === t.body) {
			g.mode = "space";
			g.km = Math.sqrt((sp.x - t.space.x) ** 2 + (sp.y - t.space.y) ** 2 + (sp.z - t.space.z) ** 2);
		} else g.mode = "elsewhere";
	} else if (t.body && t.lat != null && t.lon != null) {
		if (pos && pos.body === t.body) {
			g.mode = "body";
			const from: [number, number] = [pos.lat, pos.lon];
			const to: [number, number] = [t.lat, t.lon];
			g.bearing = bearing(from, to);
			g.km = pos.r && pos.r > 0 ? groundKm(from, to, pos.r) : null;
			g.turn = hdg != null ? turnBy(hdg, g.bearing) : null;
		} else g.mode = "elsewhere";
	} else if (t.place_id) {
		g.mode = where.place_id && (where.place_id === t.place_id || where.place_id.startsWith(t.place_id + "/")) ? "body" : "elsewhere";
		if (g.mode === "body") g.km = 0;
	}
	g.arrived = g.km != null && g.km <= AT_KM;
	return g;
}

/** The eight compass keys around the center, clockwise from straight ahead. */
export const DIRS = ["n", "ne", "e", "se", "s", "sw", "w", "nw"] as const;
export type Dir = (typeof DIRS)[number];
export const ARROWS: Record<Dir, string> = { n: "↑", ne: "↗", e: "→", se: "↘", s: "↓", sw: "↙", w: "←", nw: "↖" };
/** Which of the eight keys a turn lights: n = straight ahead. */
export const dirOf = (turn: number): Dir => DIRS[Math.round(norm360(turn) / 45) % 8];

/** Selection and list state, shared by every waypoint key. */
export class NavState {
	selected: string | null = null;
	/** BACK TO MY SHIP was pressed on this deck: the arrows follow the ship until another one is picked. */
	ship = false;
	follow = true;
	filter: "all" | "waypoints" | "bookmarks" = "all";
	sort: "nearest" | "newest" = "nearest";
	page = 0;

	list(targets: NavTarget[], where: Where | null, heading: number | null): Guide[] {
		let ts = targets;
		if (this.filter === "waypoints") ts = ts.filter((t) => t.kind !== "bookmark" && t.kind !== "shared");
		else if (this.filter === "bookmarks") ts = ts.filter((t) => t.kind === "bookmark" || t.kind === "shared");
		const gs = ts.map((t) => guideTo(t, where, heading));
		if (this.sort === "nearest") gs.sort((a, b) => (a.km ?? Infinity) - (b.km ?? Infinity));
		else gs.sort((a, b) => String(b.target.at ?? "").localeCompare(String(a.target.at ?? "")));
		return gs;
	}

	/** The followed target: the one picked, else the first operation, squad, party or personal waypoint. */
	current(targets: NavTarget[]): NavTarget | null {
		if (!targets.length) return null;
		const mine = this.ship ? targets.find((t) => t.ship) : null;
		if (mine) return mine;
		const picked = this.selected ? targets.find((t) => t.id === this.selected) : null;
		if (picked) return picked;
		const order = ["operation", "squad", "party", "personal", "shared", "bookmark"];
		return [...targets].sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind))[0];
	}

	step(targets: NavTarget[], by: number): void {
		if (!targets.length) return;
		const cur = this.current(targets);
		const i = cur ? targets.findIndex((t) => t.id === cur.id) : -1;
		this.pick(targets[(i + by + targets.length) % targets.length].id);
	}

	/** Follow this one. */
	pick(id: string): void {
		this.selected = id;
		this.ship = false;
		this.follow = true;
	}

	followShip(): void {
		this.ship = true;
		this.follow = true;
	}
}
