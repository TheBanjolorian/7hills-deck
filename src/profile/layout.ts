/**
 * The 7Hills Engineering profile: seven pages for a Stream Deck XL (8 × 4).
 *
 * One source for the profile file the plugin ships, the preview images and the full-screen
 * web view on 7Net, so all three show the same keys in the same places.
 */
export type Cell =
	| { a: "status"; item: string; custom?: string }
	| { a: "switch"; item: string }
	| { a: "action"; item: string }
	| { a: "next" }
	| { a: "prev" }
	| null;

export type Page = { name: string; cells: Cell[] };

export const COLS = 8;
export const ROWS = 4;

const st = (item: string, custom?: string): Cell => ({ a: "status", item, custom });
const swi = (item: string): Cell => ({ a: "switch", item });
const act = (item: string): Cell => ({ a: "action", item });
const NEXT: Cell = { a: "next" };
const PREV: Cell = { a: "prev" };
const __ = null;

const NAMES = ["ENGINEERING", "POWER", "COMBAT", "POWER BARS", "SHIELDS", "WAYPOINT", "WAYPOINTS"];
const tile = (i: number) => st("page", `${NAMES[i]} ${i + 1}/${NAMES.length}`);

export const PAGES: Page[] = [
	{
		name: NAMES[0],
		cells: [
			tile(0), st("shiphealth"), st("systems"), st("ship"), st("crew"), st("hull"), st("prox"), st("boost"),
			st("system.pwr"), st("system.wpn"), st("system.thr"), st("system.shld"), st("system.cool"), st("system.qdrv"), st("system.radr"), st("gmeter"),
			st("gun.1"), st("gun.2"), st("gun.3"), st("gun.4"), st("cm"), st("fuel.qt"), st("fuel.h2"), st("doors"),
			PREV, __, __, __, __, __, __, NEXT,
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
			PREV, __, __, __, __, __, __, NEXT,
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
];
