/**
 * Your ship, where you left it, and the way back to it (0.8.0, 7Net migration 299).
 *
 * 7Net keeps the mark and works out the way (lib/ship-mark-server.ts there); it comes with the party
 * view as `my_ship`, so these keys, /live and Cockpit always show the same step. Two of the keys ask 7Net:
 * 7Hills Link passes the press on (POST /v1/ship). NEXT SHIP only picks, on the deck itself, which ship BACK TO
 * goes to. Nothing here touches the game.
 */
import type { StatusItem } from "./catalog.js";
import type { KeyView } from "./render/key.js";
import type { GameState } from "./state/model.js";
import { ARROWS, dirOf, distanceText, turnBy } from "./state/nav.js";

/** The step the member is on (7Net lib/live-map/way-now.mjs). Distances in km. */
export type ShipWay = {
	/** The mark it leads to. */
	mark_id: string;
	n: number;
	of: number;
	kind: "jump" | "tunnel" | "fly" | "there";
	to_name: string | null;
	km: number | null;
	left_km: number | null;
	travelling: boolean;
	bearing: number | null;
	target: "right" | "wrong" | null;
	target_name: string | null;
	climb: { need_m: number; at_m: number; body: string | null } | null;
	exact: boolean;
	goal_name: string | null;
	ship: string;
	owner: string | null;
};
/** A ship they left; `gone` when it is probably not there any more. */
export type LeftShip = { id: string; name: string; place: string; at: string; gone: { why: string } | null };
export type MyShip = {
	/** The last ship they sat in. */
	aboard: { name: string; seated: boolean } | null;
	can_mark: boolean;
	/** Why it cannot be marked here, short enough for a key. */
	why_short: string | null;
	/** The ships they left, the one to go back to first at the front; those that seem gone last. */
	ships: LeftShip[];
	way: ShipWay | null;
};
/** What a press asks 7Net for; `id`: the ship to go back to. */
export type ShipAsk = { do: "mark" | "back" | "stop"; id?: string };
/** What 7Net answers, through Link: the text and the new state, or why not. */
export type ShipAnswer = { ok?: boolean; text?: string; error?: string; /** The error in the few words a key has room for. */ short?: string; ship?: MyShip | null };

/** The version of 7Hills Link that passes the presses on. */
export const SHIP_LINK = "0.56.0";

const GROUP = "Your ship";
const up = (t: string | null | undefined) => {
	const s = String(t ?? "").toUpperCase();
	return s.length <= 18 ? s : s.slice(0, 17) + "…";
};
/** The time on this PC's clock: what tells two Carracks apart. */
const clock = (iso: string) => {
	const d = new Date(iso);
	return Number.isNaN(d.getTime()) ? "" : d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
};
const km1 = (m: number) => `${(m / 1000).toFixed(1)} km`;
const away = (label: string, s: GameState): KeyView | null => (s.myShip ? null : { label, value: "–", sub: "nothing from 7Net", tone: "off" });

/**
 * Which ship BACK TO goes to, shared by every ship key: the one 7Net puts first, until NEXT SHIP picks another.
 * A ship marked later, or a way started anywhere, lets the pick go.
 */
export class ShipPick {
	private id: string | null = null;
	private way: string | null = null;
	private newest = "";

	private sync(my: MyShip): LeftShip[] {
		const newest = my.ships.reduce((a, m) => (m.at > a ? m.at : a), "");
		if (newest > this.newest) this.id = null;
		this.newest = newest;
		const way = my.way?.mark_id ?? null;
		if (way !== this.way) {
			// Once a way ends, BACK TO still says the ship it led to.
			if (way) this.id = way;
			this.way = way;
		}
		return my.ships;
	}

	current(my: MyShip): LeftShip | null {
		const ships = this.sync(my);
		return ships.find((m) => m.id === this.id) ?? ships[0] ?? null;
	}

	/** The ships NEXT SHIP goes through: the ones that seem gone only when there are no others. */
	list(my: MyShip): LeftShip[] {
		const there = my.ships.filter((m) => !m.gone);
		return there.length ? there : my.ships;
	}

	next(my: MyShip): void {
		const cur = this.current(my);
		const list = this.list(my);
		if (list.length) this.id = list[(list.findIndex((m) => m.id === cur?.id) + 1) % list.length].id;
	}

	/** Another ship than the one the way leads to was picked: BACK TO changes to it. */
	other(my: MyShip): LeftShip | null {
		const cur = this.current(my);
		return my.way && cur && this.id === cur.id && cur.id !== my.way.mark_id ? cur : null;
	}
}
export const shipPick = new ShipPick();

/** The jump to make while the way is on: the QT POINT key and the waypoint line say the same. */
export const nextJump = (s: GameState): ShipWay | null => {
	const w = s.myShip?.way;
	return w && (w.kind === "jump" || w.kind === "tunnel") ? w : null;
};

function stepView(s: GameState): KeyView {
	const none = away("JUMP", s);
	if (none) return none;
	const w = s.myShip!.way;
	if (!w) return { label: "JUMP", value: "–", sub: "press BACK TO", tone: "off" };
	const count = `${w.n} / ${w.of}`;
	if (w.kind === "there") return { label: "", value: up(w.ship), sub: "you are there", tone: "ok" };
	if (w.kind === "tunnel") return { label: `GO THROUGH ${count}`, value: up(w.to_name), sub: "the jump point", tone: "info" };
	if (w.kind === "fly") {
		const heading = s.flight.heading;
		const turn = w.bearing != null && heading != null ? turnBy(((heading % 360) + 360) % 360, w.bearing) : null;
		const way = turn == null ? up(w.exact ? w.ship : w.goal_name) : Math.abs(turn) <= 10 ? "↑ on course" : `${ARROWS[dirOf(turn)]} turn ${Math.round(Math.abs(turn))}°`;
		return { label: `FLY ${count}`, value: w.km != null ? distanceText(w.km) : "–", sub: w.exact ? way : `near ${up(w.goal_name)}`, tone: turn != null && Math.abs(turn) <= 10 ? "ok" : "info" };
	}
	const label = `JUMP ${count}`;
	if (w.travelling) {
		const done = w.left_km != null && w.km ? Math.max(0, Math.min(1, 1 - w.left_km / w.km)) : undefined;
		return { label: `JUMPING ${count}`, value: up(w.to_name), sub: w.left_km != null ? `${distanceText(w.left_km)} left` : undefined, bar: done, tone: "on" };
	}
	// The first thing to do comes first: another place in the starmap, then too low to jump.
	if (w.target === "wrong") return { label, value: up(w.to_name), sub: `map: ${w.target_name ?? "other place"}`, tone: "alarm", flash: true };
	if (w.climb) return { label: "CLIMB FIRST", value: km1(w.climb.need_m), sub: `you: ${km1(w.climb.at_m)}`, tone: "warn" };
	const far = w.km != null ? distanceText(w.km) : "";
	if (w.target === "right") return { label, value: up(w.to_name), sub: [far, "set ✓"].filter(Boolean).join(" · "), tone: "ok" };
	return { label, value: up(w.to_name), sub: far || "same planet", tone: "info" };
}

export const SHIP_STATUS: StatusItem[] = [
	{
		id: "ship.mark", label: "MARK MY SHIP", group: GROUP, hint: `Press to mark your ship where it stands. 7Net also marks it by itself when you leave the pilot seat. Needs 7Hills Link ${SHIP_LINK}.`,
		view(s) {
			const none = away("MARK", s);
			if (none) return none;
			const me = s.myShip!;
			if (!me.can_mark) return { label: "MARK", value: "MY SHIP", sub: me.why_short ?? "not here", tone: "off" };
			return { label: "MARK", value: "MY SHIP", sub: me.aboard?.name, tone: "info" };
		},
		ask: (s) => (s.myShip?.can_mark ? { do: "mark" } : null),
	},
	{
		id: "ship.back", label: "BACK TO MY SHIP", group: GROUP, hint: `Press for the way back to the ship you marked, one jump at a time; press again to stop. With more than one ship, NEXT SHIP picks which. Needs 7Hills Link ${SHIP_LINK}.`,
		view(s) {
			const none = away("BACK TO", s);
			if (none) return none;
			const { way } = s.myShip!;
			const other = shipPick.other(s.myShip!);
			if (way && !other) return { label: `WAY ${way.n} / ${way.of}`, value: up(way.ship), sub: "press to stop", tone: "on" };
			const mark = other ?? shipPick.current(s.myShip!);
			if (!mark) return { label: "BACK TO", value: "MY SHIP", sub: "none marked", tone: "off" };
			if (mark.gone) return { label: "BACK TO", value: up(mark.name), sub: "probably gone", tone: "off" };
			return { label: "BACK TO", value: up(mark.name), sub: other ? "press to change" : "press to start", tone: "info" };
		},
		ask(s) {
			if (!s.myShip) return null;
			const other = shipPick.other(s.myShip);
			if (s.myShip.way && !other) return { do: "stop" };
			const mark = other ?? shipPick.current(s.myShip);
			return mark ? { do: "back", id: mark.id } : null;
		},
	},
	{
		id: "ship.next", label: "NEXT SHIP", group: GROUP, hint: "Press to go through the ships you left: where each one stands and when you left it. BACK TO MY SHIP then goes to the one shown.",
		view(s) {
			const none = away("SHIP", s);
			if (none) return none;
			const list = shipPick.list(s.myShip!);
			const cur = shipPick.current(s.myShip!);
			if (!cur) return { label: "NEXT SHIP", value: "–", sub: "none marked", tone: "off" };
			const i = list.findIndex((m) => m.id === cur.id);
			const label = list.length > 1 ? `SHIP ${i < 0 ? "–" : i + 1} / ${list.length}` : "SHIP";
			// The time first: a long place is cut, and two of one model can stand at the same place.
			return { label, value: up(cur.name), sub: cur.gone ? "probably gone" : [clock(cur.at), cur.place].filter(Boolean).join(" "), tone: cur.gone || list.length < 2 ? "off" : "info" };
		},
		press: (s) => (s.myShip ? shipPick.next(s.myShip) : undefined),
	},
	{
		id: "ship.step", label: "NEXT JUMP", group: GROUP, hint: "The step you are on, on the way back to your ship: where to jump, climb first, how far is left. Red when your starmap is set to another place.",
		view: stepView,
	},
];

/** What the key says for a moment after a press. */
export function askedView(what: ShipAsk["do"], status: number | null, r: ShipAnswer | null): KeyView {
	const label = what === "mark" ? "MY SHIP" : "BACK TO";
	if (status === null) return { label, value: "NOT SENT", sub: "7Hills Link?", tone: "warn" };
	// A Link from before 0.56.0 does not know the address.
	if (status === 404 && (!r?.error || r.error === "not found")) return { label, value: "UPDATE", sub: `7Hills Link ${SHIP_LINK}`, tone: "warn" };
	if (status >= 400 || !r?.ok) return { label, value: what === "mark" ? "NOT MARKED" : "CAN'T", sub: r?.short ?? "7Net said no", tone: "warn" };
	if (what === "mark") return { label, value: "MARKED", sub: r.ship?.aboard?.name, tone: "ok" };
	return what === "back" ? { label, value: up(r.ship?.way?.ship ?? "MY SHIP"), sub: "on the way", tone: "ok" } : { label, value: "STOPPED", tone: "off" };
}
