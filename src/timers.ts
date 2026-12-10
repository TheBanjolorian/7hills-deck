/**
 * Game timers on the keys (0.7.0): the Executive Hangar's lights, countdown and coming openings.
 *
 * 7Net keeps each timer as an anchor and a list of phases (docs/wiki/game-timers.md there);
 * 7Hills Link hands the list on (0.26.0) and everything here is worked out from the clock, so the
 * keys tick without the network. The maths is the same as 7Net's lib/game-timers.mjs: the state at
 * any time is (now - anchor) mod cycle. tests/timers.test.ts holds both to the same numbers.
 */
import type { KeyView } from "./render/key.js";

export type TimerPhase = { key: string; label: string; seconds: number; state: "open" | "closed"; steps?: number };
export type GameTimer = {
	key: string;
	name: string;
	location?: string | null;
	phases: TimerPhase[];
	drift_ms?: number | null;
	anchor_at: string | null;
	cycle_ms?: number;
	/** confirmed | unconfirmed | none, with 7Net's patch check already applied. */
	status: string;
	status_reason?: string | null;
	confirmed_at?: string | null;
};
/** From 7Hills Link: the timers, and how far this PC's clock is from 7Net's. `now` is for tests and previews. */
export type TimersPayload = { timers: GameTimer[]; clock_offset_ms?: number; fetched_at?: number; now?: number };

export type TimerState = {
	phaseIndex: number; phase: TimerPhase; isOpen: boolean; step: number; steps: number;
	msToPhaseEnd: number; msToNextStep: number; nextOpenAt: number | null; nextCloseAt: number | null; cycleStartAt: number;
};

const mod = (a: number, n: number) => ((a % n) + n) % n;
const drift = (t: GameTimer) => (typeof t.drift_ms === "number" && Number.isFinite(t.drift_ms) ? Math.trunc(t.drift_ms) : 0);

export function cycleMs(t: GameTimer): number {
	return t.phases.reduce((sum, p) => sum + p.seconds * 1000, 0) + drift(t);
}

function offsets(t: GameTimer): number[] {
	const out: number[] = [];
	let at = 0;
	for (const p of t.phases) {
		out.push(at);
		at += p.seconds * 1000;
	}
	return out;
}

/** Where the timer is at `now`; null without an anchor. */
export function stateAt(t: GameTimer, now: number): TimerState | null {
	const anchor = t.anchor_at ? Date.parse(t.anchor_at) : NaN;
	const cycle = cycleMs(t);
	if (Number.isNaN(anchor) || !t.phases.length || cycle <= 0) return null;
	const into = mod(now - anchor, cycle);
	const off = offsets(t);
	let i = t.phases.length - 1;
	for (let k = 0; k < off.length; k++) {
		const end = k + 1 < off.length ? off[k + 1] : cycle;
		if (into < end) {
			i = k;
			break;
		}
	}
	const phase = t.phases[i];
	const phaseEnd = i + 1 < off.length ? off[i + 1] : cycle;
	const steps = Math.max(1, phase.steps ?? 1);
	const stepMs = (phase.seconds * 1000) / steps;
	const step = Math.min(steps, Math.floor((into - off[i]) / stepMs) + 1);
	const cycleStartAt = now - into;
	const msToNextStep = step < steps ? off[i] + step * stepMs - into : phaseEnd - into;
	let nextOpenAt: number | null = null;
	let nextCloseAt: number | null = null;
	for (let k = 1; k <= t.phases.length * 2 && (nextOpenAt === null || nextCloseAt === null); k++) {
		const idx = (i + k) % t.phases.length;
		const prev = t.phases[(i + k - 1) % t.phases.length];
		const at = cycleStartAt + Math.floor((i + k) / t.phases.length) * cycle + off[idx];
		if (t.phases[idx].state !== prev.state) {
			if (t.phases[idx].state === "open" && nextOpenAt === null) nextOpenAt = at;
			if (t.phases[idx].state === "closed" && nextCloseAt === null) nextCloseAt = at;
		}
	}
	return { phaseIndex: i, phase, isOpen: phase.state === "open", step, steps, msToPhaseEnd: phaseEnd - into, msToNextStep, nextOpenAt, nextCloseAt, cycleStartAt };
}

/** The lights, one per entry: in the game a light is always red or green, never dark. */
export function lightStates(t: GameTimer, s: TimerState): ("green" | "red")[] {
	let n = 1;
	for (const p of t.phases) n = Math.max(n, p.steps ?? 1);
	if (n <= 1) return [];
	const done = s.steps > 1 ? Math.round(((s.step - 1) / s.steps) * n) : 0;
	return Array.from({ length: n }, (_, i) => (s.steps <= 1 ? (s.isOpen ? "green" : "red") : s.isOpen ? (i < done ? "red" : "green") : i < done ? "green" : "red"));
}

/** The next `count` open windows that have not ended yet, soonest first. */
export function upcomingWindows(t: GameTimer, now: number, count: number): { opensAt: number; closesAt: number }[] {
	const s = stateAt(t, now);
	if (!s) return [];
	const cycle = cycleMs(t);
	const off = offsets(t);
	const n = t.phases.length;
	if (!t.phases.some((p) => p.state === "open") || !t.phases.some((p) => p.state === "closed")) return [];
	const first = t.phases.findIndex((p) => p.state === "closed");
	const runs: { from: number; to: number }[] = [];
	let k = 0;
	while (k < n) {
		const idx = (first + k) % n;
		if (t.phases[idx].state !== "open") {
			k++;
			continue;
		}
		let len = 0;
		let j = k;
		while (j < n && t.phases[(first + j) % n].state === "open") {
			const pi = (first + j) % n;
			len += pi === n - 1 ? cycle - off[pi] : t.phases[pi].seconds * 1000;
			j++;
		}
		runs.push({ from: off[idx], to: off[idx] + len });
		k = j;
	}
	const out: { opensAt: number; closesAt: number }[] = [];
	for (let c = -1; out.length < count && c < count + 2; c++) {
		for (const r of runs) {
			const opensAt = s.cycleStartAt + c * cycle + r.from;
			const closesAt = s.cycleStartAt + c * cycle + r.to;
			if (closesAt > now && out.length < count) out.push({ opensAt, closesAt });
		}
	}
	return out.sort((a, b) => a.opensAt - b.opensAt);
}

// ------------------------------------------------------------ the keys

export const HANGAR = "exec-hangar";
const RED: [string, string, string] = ["#3A1210", "#E2483F", "#FFD9D5"];
const GREEN: [string, string, string] = ["#0F2E1E", "#2FBF71", "#D6F7E4"];

/** The hangar's timer: the one with that key, else the first timer that has lights. */
export function hangar(p: TimersPayload | null | undefined): GameTimer | null {
	const list = p?.timers ?? [];
	return list.find((t) => t.key === HANGAR) ?? list.find((t) => t.phases.some((ph) => (ph.steps ?? 1) > 1)) ?? null;
}
/** 7Net's clock now: this PC's clock plus the offset 7Hills Link measured. */
export const timerNow = (p: TimersPayload | null | undefined): number => (p?.now ?? Date.now()) + (p?.clock_offset_ms ?? 0);

/** "1:23:45" over an hour, "23:45" under it. */
export function countdown(ms: number): string {
	const s = Math.max(0, Math.ceil(ms / 1000));
	const h = Math.floor(s / 3600);
	const m = Math.floor((s % 3600) / 60);
	const ss = String(s % 60).padStart(2, "0");
	return h ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}
/** "2 h 14 m", "14 m", "under 1 m". */
export function span(ms: number): string {
	const m = Math.max(0, Math.round(ms / 60000));
	if (m < 1) return "under 1 m";
	return m >= 60 ? (m % 60 ? `${Math.floor(m / 60)} h ${m % 60} m` : `${Math.floor(m / 60)} h`) : `${m} m`;
}
/** A moment on 7Net's clock as this PC's local time of day. `tz` is for tests. */
export function clock(at: number, p: TimersPayload | null | undefined, tz?: string): string {
	return new Date(at - (p?.clock_offset_ms ?? 0)).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: tz });
}
/** TODAY, TOMORROW or the weekday, in this PC's local time. */
export function dayOf(at: number, p: TimersPayload | null | undefined, tz?: string): string {
	const off = p?.clock_offset_ms ?? 0;
	const day = (ms: number) => new Date(ms).toLocaleDateString("en-CA", { timeZone: tz });
	const local = at - off;
	const today = timerNow(p) - off;
	if (day(local) === day(today)) return "TODAY";
	if (day(local) === day(today + 86400000)) return "TOMORROW";
	return new Date(local).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", timeZone: tz }).toUpperCase();
}

/** What every hangar key says when there is nothing to show; null when the timer can be read. */
function problem(p: TimersPayload | null | undefined, label: string): { view: KeyView } | { t: GameTimer; s: TimerState; now: number } {
	if (!p) return { view: { label, value: "NO TIMER", sub: "7Hills Link 0.26.0", tone: "off" } };
	const t = hangar(p);
	if (!t) return { view: { label, value: "TIMER OFF", sub: "off on 7Net", tone: "off" } };
	const now = timerNow(p);
	const s = stateAt(t, now);
	if (!s) return { view: { label, value: "NOT SET", sub: "no anchor on 7Net", tone: "off" } };
	return { t, s, now };
}

export type TimerItem = "state" | "opens" | "closes" | "phase" | "nextlight" | "status" | `light.${number}` | `next.${number}`;

/** One hangar key. `tz` is for tests; the keys use this PC's time zone. */
export function timerView(item: string, p: TimersPayload | null | undefined, tz?: string): KeyView {
	const r = problem(p, "HANGAR");
	if ("view" in r) return r.view;
	const { t, s, now } = r;
	const unsure = t.status !== "confirmed";
	if (item === "state") {
		return s.isOpen
			? { label: "HANGAR", value: "OPEN", sub: `closes in ${countdown((s.nextCloseAt ?? now) - now)}`, tone: "on", colors: GREEN }
			: { label: "HANGAR", value: "CLOSED", sub: `opens in ${countdown((s.nextOpenAt ?? now) - now)}`, tone: "alarm", colors: RED };
	}
	if (item === "opens") {
		const w = upcomingWindows(t, now, 2);
		const next = s.isOpen ? w[1] : w[0];
		if (!next) return { label: "OPENS", value: "–", tone: "off" };
		return { label: s.isOpen ? "OPENS AGAIN" : "OPENS", value: clock(next.opensAt, p, tz), sub: `${dayOf(next.opensAt, p, tz)} · in ${span(next.opensAt - now)}`, tone: "info" };
	}
	if (item === "closes") {
		const w = upcomingWindows(t, now, 1)[0];
		if (!w) return { label: "CLOSES", value: "–", tone: "off" };
		return { label: "CLOSES", value: clock(w.closesAt, p, tz), sub: s.isOpen ? `in ${span(w.closesAt - now)}` : `${dayOf(w.closesAt, p, tz)} · open ${span(w.closesAt - w.opensAt)}`.slice(0, 19), tone: s.isOpen ? "warn" : "info" };
	}
	if (item === "phase") {
		const name = String(s.phase.label || s.phase.key || "PHASE").toUpperCase().slice(0, 12);
		return { label: "PHASE", value: name, sub: s.steps > 1 ? `light ${s.step} of ${s.steps}` : `${countdown(s.msToPhaseEnd)} left`, tone: "info" };
	}
	if (item === "nextlight") {
		// The next moment a light changes: a step inside the phase, or the phase ending.
		const lights = lightStates(t, s);
		if (!lights.length) return { label: "NEXT LIGHT", value: "–", tone: "off" };
		const what = s.steps > 1 && s.step < s.steps ? (s.isOpen ? "a light goes red" : "a light goes green") : s.isOpen ? "all red: closes" : s.steps > 1 ? "all green: opens" : "lights reset";
		return { label: "NEXT LIGHT", value: countdown(s.msToNextStep), sub: what, tone: "info" };
	}
	if (item === "status") {
		if (!unsure) return { label: "TIMER", value: "CONFIRMED", sub: "checked in game", tone: "ok" };
		return { label: "TIMER", value: "UNSURE", sub: String(t.status_reason || "not confirmed in game").slice(0, 19), tone: "warn" };
	}
	const light = /^light\.(\d+)$/.exec(item);
	if (light) {
		const lights = lightStates(t, s);
		const i = Number(light[1]) - 1;
		if (i < 0 || i >= lights.length) return { label: "", value: "", tone: "none" };
		const green = lights[i] === "green";
		return { label: `LIGHT ${i + 1}`, value: green ? "GREEN" : "RED", tone: green ? "on" : "alarm", colors: green ? GREEN : RED };
	}
	const next = /^next\.(\d+)$/.exec(item);
	if (next) {
		const n = Number(next[1]);
		// The window that is open now is not "next": the list starts at the first one still to open.
		const w = upcomingWindows(t, now, n + 1).filter((x) => x.opensAt > now)[n - 1];
		if (!w) return { label: `NEXT ${n}`, value: "–", tone: "off" };
		return { label: dayOf(w.opensAt, p, tz), value: clock(w.opensAt, p, tz), sub: `in ${span(w.opensAt - now)}`, tone: unsure ? "off" : "info" };
	}
	return { label: "HANGAR", value: "?", tone: "none" };
}

/** For the page tile on every page: the hangar is open now, and for how long. */
export function hangarOpen(p: TimersPayload | null | undefined): string | null {
	const t = hangar(p);
	const now = timerNow(p);
	const s = t ? stateAt(t, now) : null;
	return s?.isOpen ? `HANGAR OPEN ${span((s.nextCloseAt ?? now) - now)}` : null;
}
