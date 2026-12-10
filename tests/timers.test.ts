import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { clock, countdown, cycleMs, dayOf, hangarOpen, lightStates, span, stateAt, timerView, upcomingWindows, type GameTimer, type TimersPayload } from "../src/timers.js";
import { STATUS, byId } from "../src/catalog.js";
import { Tracker } from "../src/state/model.js";

const HANGAR: GameTimer = {
	key: "exec-hangar", name: "Executive Hangar",
	phases: [
		{ key: "charging", label: "Charging", seconds: 7200, state: "closed", steps: 5 },
		{ key: "open", label: "Open", seconds: 3600, state: "open", steps: 5 },
		{ key: "reset", label: "Reset", seconds: 300, state: "closed" },
	],
	drift_ms: 699, anchor_at: "2026-12-10T10:00:00.000Z", status: "confirmed",
};
const A = Date.parse(HANGAR.anchor_at!);
const at = (minutes: number, extra: Partial<TimersPayload> = {}, timer: Partial<GameTimer> = {}): TimersPayload => ({ timers: [{ ...HANGAR, ...timer }], now: A + minutes * 60000, ...extra });

test("the same numbers as 7Net's lib/game-timers.mjs (fixture written from it)", () => {
	const fx = JSON.parse(readFileSync(new URL("./fixtures/timers-7net.json", import.meta.url), "utf8"));
	assert.equal(cycleMs(HANGAR), fx.cycle);
	for (const row of fx.out) {
		const now = A + row.m * 60000;
		const s = stateAt(HANGAR, now)!;
		assert.deepEqual(
			{ phase: s.phase.key, step: s.step, steps: s.steps, open: s.isOpen, toStep: Math.round(s.msToNextStep), toEnd: Math.round(s.msToPhaseEnd), nextOpen: s.nextOpenAt! - A, nextClose: s.nextCloseAt! - A,
				lights: lightStates(HANGAR, s).map((x) => x[0]).join(""), win: upcomingWindows(HANGAR, now, 3).map((w) => [w.opensAt - A, w.closesAt - A]) },
			{ phase: row.phase, step: row.step, steps: row.steps, open: row.open, toStep: row.toStep, toEnd: row.toEnd, nextOpen: row.nextOpen, nextClose: row.nextClose, lights: row.lights, win: row.win },
			`at ${row.m} min`,
		);
	}
});

test("closed and charging: red key, countdown, lights turn green one by one", () => {
	const p = at(30); // 30 min in: light 1 is green, 90 min to opening
	assert.deepEqual(timerView("state", p), { label: "HANGAR", value: "CLOSED", sub: "opens in 1:30:00", tone: "alarm", colors: ["#3A1210", "#E2483F", "#FFD9D5"] });
	assert.deepEqual([1, 2, 3, 4, 5].map((i) => timerView(`light.${i}`, p).value), ["GREEN", "RED", "RED", "RED", "RED"]);
	const next = timerView("nextlight", p);
	assert.equal(next.value, "18:00");
	assert.equal(next.sub, "a light goes green");
	assert.equal(timerView("phase", p).value, "CHARGING");
	assert.equal(timerView("phase", p).sub, "light 2 of 5");
	assert.equal(hangarOpen(p), null);
});

test("open: green key, lights go red one by one, the page tile says so", () => {
	const p = at(121); // a minute into the open hour
	const v = timerView("state", p);
	assert.equal(v.value, "OPEN");
	assert.equal(v.sub, "closes in 59:00");
	assert.equal(v.tone, "on");
	assert.deepEqual([1, 2, 3, 4, 5].map((i) => timerView(`light.${i}`, p).value), ["GREEN", "GREEN", "GREEN", "GREEN", "GREEN"]);
	assert.deepEqual([1, 2, 3, 4, 5].map((i) => timerView(`light.${i}`, at(150)).value), ["RED", "RED", "GREEN", "GREEN", "GREEN"]);
	assert.equal(timerView("nextlight", p).sub, "a light goes red");
	assert.equal(hangarOpen(p), "HANGAR OPEN 59 m");
	// The page tile on another page turns green; on the Hangar page it does not repeat itself.
	const s = new Tracker().update(null, Date.now(), false, null, null);
	s.timers = p;
	const tile = byId(STATUS, "page")!;
	assert.equal(tile.view(s, { custom: "COMBAT 3/9" }).sub, "HANGAR OPEN 59 m");
	assert.equal(tile.view(s, { custom: "HANGAR 9/9" }).sub, undefined);
	s.timers = at(30);
	assert.equal(tile.view(s, { custom: "COMBAT 3/9" }).sub, undefined);
});

test("opening and closing times are in the PC's local time, with the day", () => {
	const p = at(30); // 10:30 UTC; opens 12:00 UTC, closes 13:00 UTC
	const opens = timerView("opens", p, "Europe/Stockholm");
	assert.deepEqual([opens.label, opens.value, opens.sub], ["OPENS", "13:00", "TODAY · in 1 h 30 m"]);
	assert.equal(timerView("closes", p, "Europe/Stockholm").value, "14:00");
	assert.equal(timerView("opens", p, "America/New_York").value, "07:00");
	// While open, "opens" is the next window, and "next 1" is the same one: the open window is not "next".
	const open = at(121);
	const again = timerView("opens", open, "Europe/Stockholm");
	assert.deepEqual([again.label, again.value], ["OPENS AGAIN", "16:05"]);
	assert.equal(timerView("next.1", open, "Europe/Stockholm").value, "16:05");
	assert.equal(timerView("closes", open, "Europe/Stockholm").sub, "in 59 m");
	// The coming openings: three hours five minutes apart, the day named when it is not today.
	const next = [1, 2, 3, 4, 5, 6].map((i) => timerView(`next.${i}`, p, "Europe/Stockholm"));
	assert.deepEqual(next.map((v) => v.value), ["13:00", "16:05", "19:10", "22:15", "01:20", "04:25"]);
	assert.deepEqual(next.map((v) => v.label), ["TODAY", "TODAY", "TODAY", "TODAY", "TOMORROW", "TOMORROW"]);
	assert.equal(dayOf(A + 3 * 86400000, p, "Europe/Stockholm"), "SUN 13");
});

test("a PC clock that is off: 7Net's clock decides the countdown, the PC's the time of day", () => {
	// The PC is 10 minutes behind 7Net. 7Net's now is 30 min after the anchor.
	const p: TimersPayload = { timers: [HANGAR], now: A + 20 * 60000, clock_offset_ms: 10 * 60000 };
	assert.equal(timerView("state", p).sub, "opens in 1:30:00");
	// Opens 12:00 UTC on 7Net's clock, which this PC's clock will show as 11:50 UTC = 12:50 in Stockholm.
	assert.equal(clock(A + 120 * 60000, p, "Europe/Stockholm"), "12:50");
});

test("unconfirmed, switched off, no anchor, an older 7Hills Link", () => {
	const unsure = at(30, {}, { status: "unconfirmed", status_reason: "Confirmed under 4.4.0, live is now 4.5.0" });
	const v = timerView("status", unsure);
	assert.deepEqual([v.value, v.tone], ["UNSURE", "warn"]);
	assert.equal(timerView("next.1", unsure).tone, "off");
	assert.equal(timerView("status", at(30)).value, "CONFIRMED");
	assert.equal(timerView("state", { timers: [] }).value, "TIMER OFF");
	assert.equal(timerView("state", at(30, {}, { anchor_at: null })).value, "NOT SET");
	assert.equal(timerView("state", null).sub, "7Hills Link 0.26.0");
	assert.equal(countdown(3723000), "1:02:03");
	assert.equal(span(134 * 60000), "2 h 14 m");
});
