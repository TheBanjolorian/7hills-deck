/**
 * The profiles the plugin ships:
 *  - 7Hills XL 32 keys: nine pages for a Stream Deck XL (8 × 4);
 *  - 7Hills 15 keys: five pages for a 15-key Stream Deck (5 × 3: MK.2, Scissor Keys, the first
 *    Stream Deck). Turned on its side or upside down it still works: Stream Deck's own
 *    Device Orientation setting turns the keys with it.
 *
 * One source for the profile files, the preview images and the full-screen web view on
 * 7Net, so all of them show the same keys in the same places.
 */
export type Cell =
	| { a: "status"; item: string; custom?: string }
	| { a: "switch"; item: string }
	| { a: "action"; item: string }
	| { a: "voice"; item: string }
	| { a: "next" }
	| { a: "prev" }
	| null;

export type Page = { name: string; cells: Cell[] };

export const COLS = 8;
export const ROWS = 4;

const st = (item: string, custom?: string): Cell => ({ a: "status", item, custom });
const swi = (item: string): Cell => ({ a: "switch", item });
const act = (item: string): Cell => ({ a: "action", item });
const vo = (item: string): Cell => ({ a: "voice", item });
const slot = (n: number): Cell => vo(`voice.slot.${n}`);
const NEXT: Cell = { a: "next" };
const PREV: Cell = { a: "prev" };
const __ = null;

const NAMES = ["ENGINEERING", "POWER", "COMBAT", "POWER BARS", "SHIELDS", "WAYPOINT", "WAYPOINTS", "VOICE", "HANGAR"];
const tile = (i: number) => st("page", `${NAMES[i]} ${i + 1}/${NAMES.length}`);

export const PAGES: Page[] = [
	{
		name: NAMES[0],
		cells: [
			tile(0), st("shiphealth"), st("systems"), st("ship"), st("crew"), st("hull"), st("prox"), st("boost"),
			st("system.pwr"), st("system.wpn"), st("system.thr"), st("system.shld"), st("system.cool"), st("system.qdrv"), st("system.radr"), st("gmeter"),
			st("gun.1"), st("gun.2"), st("gun.3"), st("gun.4"), st("cm"), st("fuel.qt"), st("fuel.h2"), st("doors"),
			// 0.7.1 (7Hills Link 0.30.0, decided 2026-12-13): Comms −, Comms + and Mute comms on the first page.
			PREV, vo("voice.comms.down"), vo("voice.comms.up"), vo("voice.mute"), __, __, __, NEXT,
		],
	},
	{
		name: NAMES[1],
		cells: [
			tile(1), st("power.count"), st("mode"), swi("power"), swi("shields"), swi("weapons"), swi("thrusters"), __,
			st("power.powerplants"), st("power.engines"), st("power.weapons"), st("power.coolers"), st("power.shield_generators"), st("power.shield_emitters"), st("power.sensors"), st("power.life_support"),
			st("power.gravity_generators"), st("shield.front"), st("shield.rear"), st("shield.left"), st("shield.right"), st("preset"), st("gimbals"), st("cruise"),
			PREV, __, __, __, __, __, __, NEXT,
		],
	},
	{
		name: NAMES[2],
		cells: [
			tile(2), st("threat"), st("lasthit"), st("shield.cross"), st("shield.total"), st("hull"), st("missile"), st("cm"),
			st("gun.1"), st("gun.2"), st("gun.3"), st("gun.4"), st("gun.5"), st("gun.6"), st("preset"), st("prox"),
			act("ping"), act("mode.guns"), act("mode.scan"), swi("mode"), __, __, __, __,
			PREV, __, __, __, __, __, act("eject"), NEXT,
		],
	},
	{
		name: NAMES[3],
		cells: [
			tile(3), st("bars.supply"), st("bars.demand"), st("bars.plant.1"), st("bars.plant.2"), st("bars.plant.3"), st("bars.plant.4"), __,
			st("bars.engines"), st("bars.weapons"), st("bars.shields"), st("bars.coolers"), st("bars.quantum"), st("bars.radar"), st("bars.life_support"), st("bars.gravity"),
			swi("power"), swi("shields"), swi("weapons"), swi("thrusters"), __, __, __, __,
			PREV, __, __, __, __, __, __, NEXT,
		],
	},
	{
		name: NAMES[4],
		cells: [
			tile(4), st("shield.total"), st("hull"), st("lasthit"), st("mode"), st("power.shield_generators"), st("power.shield_emitters"), __,
			__, __, st("shield.front"), __, __, __, __, __,
			__, st("shield.left"), st("ship"), st("shield.right"), __, __, __, __,
			PREV, __, st("shield.rear"), __, __, __, __, NEXT,
		],
	},
	{
		name: NAMES[5],
		cells: [
			tile(5), st("wp.name"), st("wp.prev"), st("wp.next"), st("wp.dir.nw"), st("wp.dir.n"), st("wp.dir.ne"), __,
			st("wp.distance"), st("wp.eta"), st("wp.heading"), st("wp.qt"), st("wp.dir.w"), st("wp.center"), st("wp.dir.e"), __,
			st("wp.altitude"), st("speed"), st("wp.follow"), __, st("wp.dir.sw"), st("wp.dir.s"), st("wp.dir.se"), __,
			// 0.8.0: mark the ship, which ship, the way back to it, and the jump to make now.
			PREV, st("ship.mark"), st("ship.next"), st("ship.back"), st("ship.step"), __, __, NEXT,
		],
	},
	{
		name: NAMES[6],
		cells: [
			tile(6), st("wp.filter"), st("wp.sort"), __, __, __, __, __,
			...Array.from({ length: 8 }, (_, i) => st(`wp.list.${i + 1}`)),
			...Array.from({ length: 8 }, (_, i) => st(`wp.list.${i + 9}`)),
			PREV, st("wp.listprev"), __, __, __, __, st("wp.listnext"), NEXT,
		],
	},
	{
		// 0.6.0. Row 1: the fixed nets, always in the same place, All squads and Mute all.
		// Row 2: what you steer with (the active channel, the 7Net AI, Talk to…), then net slots.
		// Squadron Leads has its own key (0.6.1). Rows 2–4: slots 1–16 fill with every other net 7Hills Link is in (send keys from People
		// first, then squadrons, Squadron Leads, groups); the last turns into MORE when they do not fit.
		name: NAMES[7],
		cells: [
			tile(7), vo("voice.org"), vo("voice.party"), vo("voice.ship"), vo("voice.squad"), vo("voice.command"), vo("voice.allsquads"), vo("voice.mute"),
			vo("voice.active.talk"), vo("voice.active.prev"), vo("voice.active.next"), vo("voice.ai"), vo("voice.talkto.hold"), vo("voice.sqnleads"), slot(1), slot(2),
			...Array.from({ length: 8 }, (_, i) => slot(i + 3)),
			PREV, ...Array.from({ length: 6 }, (_, i) => slot(i + 11)), NEXT,
		],
	},
	{
		// 0.7.0: the Executive Hangar's timer from 7Net. Row 1: open or closed with the countdown,
		// when it opens and closes (local time), the phase, the next light change, confirmed or not.
		// Row 2: the five lights, red or green. Row 3: the six coming openings.
		name: NAMES[8],
		cells: [
			tile(8), st("timer.state"), st("timer.opens"), st("timer.closes"), st("timer.phase"), st("timer.nextlight"), st("timer.status"), __,
			...Array.from({ length: 5 }, (_, i) => st(`timer.light.${i + 1}`)), __, __, __,
			...Array.from({ length: 6 }, (_, i) => st(`timer.next.${i + 1}`)), __, __,
			PREV, __, __, __, __, __, __, NEXT,
		],
	},
];

/** 7Hills 15 keys: a 15-key Stream Deck (5 × 3) beside the main one. */
export const SIDE_COLS = 5;
export const SIDE_ROWS = 3;
const SIDE_NAMES = ["FLIGHT", "ON FOOT", "CREW", "VOICE", "HANGAR"];
const sideTile = (i: number) => st("page", `${SIDE_NAMES[i]} ${i + 1}/${SIDE_NAMES.length}`);

export const SIDE_PAGES: Page[] = [
	{
		name: SIDE_NAMES[0],
		cells: [
			sideTile(0), st("ship"), st("mode"), st("shield.cross"), st("hull"),
			st("threat"), st("lasthit"), st("cm"), st("wp.arrow"), st("fuel.qt"),
			PREV, st("crew"), st("speed"), st("body.heart"), NEXT,
		],
	},
	{
		name: SIDE_NAMES[1],
		cells: [
			sideTile(1), st("state"), st("body.health"), st("body.oxygen"), st("body.heart"),
			st("body.temp"), st("env.air"), st("env.outside"), st("env.radiation"), st("env.gravity"),
			PREV, st("body.thirst"), st("body.hunger"), st("wp.arrow"), NEXT,
		],
	},
	{
		name: SIDE_NAMES[2],
		cells: [
			sideTile(2), st("crew"), st("ship"), st("mode"), st("shiphealth"),
			st("crew.1"), st("crew.2"), st("crew.3"), st("crew.4"), st("crew.5"),
			PREV, st("crew.6"), st("crew.7"), st("crew.8"), NEXT,
		],
	},
	{
		name: SIDE_NAMES[3],
		cells: [
			// 0.6.0. No net slots: squadrons and groups are reached with the active channel (‹ ›).
			sideTile(3), vo("voice.party"), vo("voice.ship"), vo("voice.squad"), vo("voice.command"),
			vo("voice.active.talk"), vo("voice.active.prev"), vo("voice.active.next"), vo("voice.allsquads"), vo("voice.org"),
			// 0.6.1: Squadron Leads where Talk to… was; Talk to… can be put on any key by hand.
			PREV, vo("voice.sqnleads"), vo("voice.ai"), vo("voice.mute"), NEXT,
		],
	},
	{
		// 0.7.0: the Executive Hangar. Row 1 the state and times, row 2 the five lights, row 3 coming openings.
		name: SIDE_NAMES[4],
		cells: [
			sideTile(4), st("timer.state"), st("timer.opens"), st("timer.nextlight"), st("timer.status"),
			...Array.from({ length: 5 }, (_, i) => st(`timer.light.${i + 1}`)),
			PREV, st("timer.next.1"), st("timer.next.2"), st("timer.next.3"), NEXT,
		],
	},
];

export type Profile = {
	name: string;
	/** As the profile file names the deck (checked against a profile exported from Stream Deck 7.6.1 for the XL). */
	model: string;
	cols: number;
	rows: number;
	pages: Page[];
};

export const PROFILES: Profile[] = [
	{ name: "7Hills XL 32 keys", model: "20GAT9901", cols: COLS, rows: ROWS, pages: PAGES },
	{ name: "7Hills 15 keys", model: "20GBA9901", cols: SIDE_COLS, rows: SIDE_ROWS, pages: SIDE_PAGES },
];
