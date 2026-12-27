import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { byId, navState, STATUS } from "../src/catalog.js";
import { Hub } from "../src/hub.js";
import { askedView, shipPick, type LeftShip, type MyShip, type ShipWay } from "../src/ship.js";
import { Tracker, type GameState } from "../src/state/model.js";

const stops: (() => void)[] = [];
after(() => stops.forEach((s) => s()));

const way = (over: Partial<ShipWay> = {}): ShipWay => ({
	mark_id: "m1", n: 1, of: 4, kind: "jump", to_name: "HUR-L4", km: 30.6e6, left_km: null, travelling: false, bearing: null, target: null, target_name: null,
	climb: null, exact: true, goal_name: "Hurston", ship: "Carrack", owner: null, ...over,
});
const mark: LeftShip = { id: "m1", name: "Carrack", place: "HDMS-Pinewood", at: "2026-12-27T11:40:00Z", gone: null };
const mine = (over: Partial<MyShip> = {}): MyShip => ({ aboard: { name: "Carrack", seated: false }, can_mark: true, why_short: null, ships: [mark], way: null, ...over });
const state = (my: MyShip | null, heading: number | null = null): GameState => {
	const s = Tracker.empty(null);
	s.link = "connected";
	s.myShip = my;
	s.flight.heading = heading;
	return s;
};
const key = (id: string, s: GameState) => byId(STATUS, id)!.view(s);
const asks = (id: string, s: GameState) => byId(STATUS, id)!.ask!(s);

test("MARK MY SHIP marks, and says why not where it cannot", () => {
	assert.deepEqual(key("ship.mark", state(mine())), { label: "MARK", value: "MY SHIP", sub: "Carrack", tone: "info" });
	assert.deepEqual(asks("ship.mark", state(mine())), { do: "mark" });
	const no = state(mine({ can_mark: false, why_short: "in a hangar" }));
	assert.equal(key("ship.mark", no).sub, "in a hangar");
	assert.equal(asks("ship.mark", no), null);
	// An older 7Net sends nothing about the ship.
	assert.equal(key("ship.mark", state(null)).sub, "nothing from 7Net");
	assert.equal(asks("ship.mark", state(null)), null);
});

test("BACK TO MY SHIP starts, and a second press stops", () => {
	assert.equal(key("ship.back", state(mine())).value, "CARRACK");
	assert.deepEqual(asks("ship.back", state(mine())), { do: "back", id: "m1" });
	const on = state(mine({ way: way() }));
	assert.deepEqual([key("ship.back", on).label, key("ship.back", on).sub, asks("ship.back", on)], ["WAY 1 / 4", "press to stop", { do: "stop" }]);
	assert.equal(asks("ship.back", state(mine({ ships: [] }))), null);
	assert.equal(key("ship.back", state(mine({ ships: [{ ...mark, gone: { why: "destroyed" } }] }))).sub, "probably gone");
});

test("NEXT SHIP picks which one BACK TO goes to", () => {
	const at = (iso: string) => new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
	const arrow: LeftShip = { id: "a1", name: "Arrow", place: "Daymar", at: "2026-12-27T10:15:00Z", gone: null };
	const twin: LeftShip = { ...mark, id: "m2", place: "Yela", at: "2026-12-27T09:00:00Z" };
	const lost: LeftShip = { id: "g1", name: "Pisces", place: "Yela", at: "2026-12-27T08:00:00Z", gone: { why: "shard" } };
	const s = state(mine({ ships: [mark, arrow, twin, lost] }));
	const now = () => [key("ship.next", s).label, key("ship.next", s).value, key("ship.next", s).sub, key("ship.back", s).value];
	const press = () => byId(STATUS, "ship.next")!.press!(s);
	assert.deepEqual(now(), [`SHIP 1/3 · ${at(mark.at)}`, "CARRACK", "HDMS-Pinewood", "CARRACK"]);
	press();
	assert.deepEqual([...now(), asks("ship.back", s)], [`SHIP 2/3 · ${at(arrow.at)}`, "ARROW", "Daymar", "ARROW", { do: "back", id: "a1" }]);
	press();
	assert.deepEqual([...now(), asks("ship.back", s)], [`SHIP 3/3 · ${at(twin.at)}`, "CARRACK", "Yela", "CARRACK", { do: "back", id: "m2" }]);
	press(); // past the one that seems gone, and around
	assert.equal(now()[0], `SHIP 1/3 · ${at(mark.at)}`);

	// On a way: a pick changes nothing until BACK TO is pressed.
	s.myShip = { ...s.myShip!, way: way() };
	assert.equal(key("ship.back", s).sub, "press to stop");
	press();
	assert.deepEqual([key("ship.back", s).value, key("ship.back", s).sub, asks("ship.back", s)], ["ARROW", "press to change", { do: "back", id: "a1" }]);
	s.myShip = { ...s.myShip!, way: way({ mark_id: "a1", ship: "Arrow" }) };
	assert.deepEqual([key("ship.back", s).value, asks("ship.back", s)], ["ARROW", { do: "stop" }]);
	// Stopped: still the same ship. A ship they leave now comes first again.
	s.myShip = { ...s.myShip!, way: null };
	assert.equal(key("ship.back", s).value, "ARROW");
	s.myShip = { ...s.myShip!, ships: [{ ...lost, id: "n1", name: "Fury", at: "2026-12-27T12:00:00Z", gone: null }, mark, arrow] };
	assert.equal(key("ship.back", s).value, "FURY");
	// A way to a ship of the party is no pick of theirs.
	s.myShip = { ...s.myShip!, way: way({ mark_id: "theirs", ship: "Idris", owner: "KillRedBeard" }) };
	assert.deepEqual([key("ship.back", s).value, asks("ship.back", s)], ["IDRIS", { do: "stop" }]);

	assert.deepEqual([key("ship.next", state(mine({ ships: [] }))).sub, key("ship.next", state(mine())).label], ["none marked", `SHIP · ${at(mark.at)}`]);
	assert.equal(key("ship.next", state(mine({ ships: [lost] }))).sub, "probably gone");
	assert.equal(shipPick.current(mine({ ships: [] })), null);
});

test("NEXT JUMP shows the one thing to do now", () => {
	const v = (w: Partial<ShipWay>, heading: number | null = null) => key("ship.step", state(mine({ way: way(w) }), heading));
	assert.deepEqual(v({}), { label: "JUMP 1 / 4", value: "HUR-L4", sub: "30.6 Gm", tone: "info" });
	assert.equal(v({ target: "right" }).tone, "ok");
	const wrong = v({ target: "wrong", target_name: "microTech", climb: { need_m: 10875, at_m: 5000, body: "Hurston" } });
	assert.deepEqual([wrong.tone, wrong.flash, wrong.sub], ["alarm", true, "map: microTech"]);
	assert.deepEqual(v({ climb: { need_m: 10875, at_m: 5000, body: "Hurston" } }), { label: "CLIMB FIRST", value: "10.9 km", sub: "you: 5.0 km", tone: "warn" });
	const jumping = v({ travelling: true, left_km: 15.3e6 });
	assert.deepEqual([jumping.label, jumping.sub, jumping.bar], ["JUMPING 1 / 4", "15.3 Gm left", 0.5]);
	assert.equal(v({ kind: "tunnel", to_name: "Pyro" }).label, "GO THROUGH 1 / 4");
	const fly = { n: 4, kind: "fly" as const, km: 13.4, bearing: 23 };
	assert.deepEqual([v(fly).value, v(fly).sub], ["13.4 km", "CARRACK"]);
	assert.equal(v(fly, 350).sub, "↗ turn 33°");
	assert.deepEqual([v(fly, 20).sub, v(fly, 20).tone], ["↑ on course", "ok"]);
	assert.equal(v({ ...fly, exact: false }).sub, "near HURSTON");
	assert.equal(v({ kind: "there", km: 0.1 }).sub, "you are there");
	assert.equal(key("ship.step", state(mine())).tone, "off");
});

test("QT POINT shows the next jump on the way to the ship, also on the same planet", () => {
	const s = state(mine({ way: way({ n: 2, of: 3, to_name: "HDMS-Pinewood" }) }));
	const at = { body: "stanton/hurston", body_name: "Hurston", space: null, place_id: null, from: null, at: null };
	const ship = { ...at, id: "wp:1", kind: "personal" as const, name: "Carrack", lat: 9.4, lon: 5.6, qt_name: "HDMS-Pinewood", ship: true };
	const spot = { ...at, id: "spot:1", kind: "bookmark" as const, name: "Cave", lat: 1, lon: 1, qt_name: "Lorville" };
	s.nav = { targets: [spot, ship], where: { pos: { body: "stanton/hurston", lat: -20, lon: 100 } } };
	navState.selected = "spot:1";
	assert.equal(key("wp.qt", s).sub, "you are there");
	navState.followShip();
	assert.deepEqual([key("wp.qt", s).label, key("wp.qt", s).value, key("wp.qt", s).sub], ["QT POINT 2 / 3", "HDMS-PINEWOOD", "jump here next"]);
	// Picking another one lets the ship go.
	navState.step(s.nav.targets, 1);
	assert.equal(navState.current(s.nav.targets)?.id, "spot:1");
	navState.selected = null;
});

test("a press goes to 7Hills Link, and the answer is on the keys at once", async () => {
	const seen: { path?: string; body: string }[] = [];
	let answer: [number, unknown] = [200, { ok: true, text: "Carrack marked", ship: mine({ way: way() }) }];
	const server = http.createServer((req, res) => {
		let body = "";
		req.on("data", (c) => (body += c));
		req.on("end", () => {
			seen.push({ path: req.url, body });
			res.writeHead(answer[0], { "Content-Type": "application/json" }).end(answer[1] === null ? "" : JSON.stringify(answer[1]));
		});
	});
	await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
	stops.push(() => server.close());
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), "deck-ship-"));
	fs.writeFileSync(path.join(dir, "deck.json"), JSON.stringify({ api: 1, port: (server.address() as { port: number }).port, key: "k" }));
	process.env.SEVENHILLS_LINK_DIR = dir;
	const hub = new Hub();
	hub.feed.state = "connected";
	hub.feed.view = { party: null, my_ship: mine() };
	const said: string[] = [];
	hub.flashMessage = (_id, v) => void said.push([v.value, v.sub].filter(Boolean).join(" · "));

	const back = { do: "back" as const, id: "m1" };
	await Promise.all([hub.askShip("a", back), hub.askShip("a", back)]);
	assert.deepEqual(seen, [{ path: "/v1/ship", body: '{"do":"back","id":"m1"}' }], "one press, one question");
	assert.equal(hub.state.myShip?.way?.to_name, "HUR-L4");
	assert.equal(navState.ship, true);

	answer = [409, { error: "Here your ship is in a hangar", short: "in a hangar" }];
	await hub.askShip("a", { do: "mark" });
	answer = [404, { error: "none", short: "none marked" }];
	await hub.askShip("a", back);
	answer = [404, { error: "not found" }]; // what an older Link says
	await hub.askShip("a", { do: "mark" });
	hub.feed.state = "no_link";
	await hub.askShip("a", { do: "stop" });
	assert.deepEqual(said.filter((t) => t !== "…"), ["CARRACK · on the way", "NOT MARKED · in a hangar", "CAN'T · none marked", "UPDATE · 7Hills Link 0.56.0", "NOT SENT · 7Hills Link?"]);
	navState.ship = false;
});

test("askedView never shows more than fits", () => {
	assert.equal(askedView("back", 409, { error: "x", short: "probably gone" }).value, "CAN'T");
	assert.equal(askedView("stop", 200, { ok: true }).value, "STOPPED");
});
