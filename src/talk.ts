/**
 * Talk to… and Who's talking (7Hills Link 0.19.0, decided 2026-12-08).
 *
 * Talk to… opens a picker on the deck: your own groups first, then your friends (online and
 * reachable first). The picker takes over every 7Hills Deck key on that deck for as long as it
 * is open (keys of other plugins stay as they are); the last three become ◀ ▶ and Back.
 * Two modes, chosen per key in its settings:
 *  - pick, then talk: a press on a name picks it and closes the picker; the Talk to… key then
 *    talks to that one while held, and a double tap opens the picker again;
 *  - hold on the picker: hold a name to talk to it, let go to stop; Back or 10 s idle closes.
 * Who's talking shows who talks now, in the net's color, red while you send.
 * Everything here is pure: the hub (hub.ts) keeps the state and does the talking.
 */
import type { VoicePayload } from "./link/feed.js";
import type { KeyView } from "./render/key.js";

export const TALK_PICK = "voice.talkto.pick";
export const TALK_HOLD = "voice.talkto.hold";
export const WHO = "voice.who";
export const isTalkItem = (item: string | undefined): boolean => item === TALK_PICK || item === TALK_HOLD || item === WHO;

/** Someone or a group the picker offers. `net` is what /v1/voice/ptt is sent: "group:…" or "to:<profile id>". */
export type Target = { kind: "group" | "person"; id: string; net: string; name: string; ok: boolean; why?: string; online?: boolean; talking: boolean };

export function pickerTargets(voice: VoicePayload | null): Target[] {
	if (!voice) return [];
	const groups: Target[] = (voice.nets ?? []).filter((n) => n.type === "group").map((n) => ({
		kind: "group", id: n.id, net: n.id, name: String(n.label || "Group"), ok: n.on !== false && n.can_talk !== false,
		why: n.on === false ? "off in Link" : undefined, talking: (n.talking ?? []).length > 0,
	}));
	const people: Target[] = (voice.contacts ?? []).map((c) => ({
		kind: "person", id: c.id, net: "to:" + c.id, name: c.name, online: c.online, talking: c.talking,
		ok: c.reachable && voice.can_send !== false, why: c.dnd ? "do not disturb" : !c.reachable ? "can't reach" : voice.can_send === false ? "not open to you" : undefined,
	}));
	people.sort((a, b) => Number(b.ok) - Number(a.ok) || Number(b.online) - Number(a.online) || a.name.localeCompare(b.name));
	return [...groups, ...people];
}

/** A place on the picker. */
export type PickCell = { kind: "target"; t: Target } | { kind: "prev" } | { kind: "next" } | { kind: "back" } | { kind: "page"; page: number; pages: number } | { kind: "empty" };

/**
 * What each key shows while the picker is open. `keys` are this deck's 7Hills Deck keys in
 * reading order (row by row). With four keys or more the last three are ◀ ▶ Back and the one
 * before them the page number when there is more than one page.
 */
export function pickerLayout(keys: string[], targets: Target[], page: number): { cells: Map<string, PickCell>; page: number; pages: number; shown: Target[] } {
	const cells = new Map<string, PickCell>();
	if (!keys.length) return { cells, page: 0, pages: 1, shown: [] };
	const nav = keys.length >= 4;
	let room = nav ? keys.length - 3 : keys.length - 1;
	let pages = Math.max(1, Math.ceil(targets.length / Math.max(1, room)));
	if (nav && pages > 1) {
		room -= 1; // a key for the page number
		pages = Math.max(1, Math.ceil(targets.length / Math.max(1, room)));
	}
	const p = ((page % pages) + pages) % pages;
	const shown = targets.slice(p * room, p * room + room);
	keys.forEach((k, i) => cells.set(k, i < shown.length ? { kind: "target", t: shown[i] } : { kind: "empty" }));
	const last = keys.length - 1;
	if (nav) {
		cells.set(keys[last - 2], { kind: "prev" });
		cells.set(keys[last - 1], { kind: "next" });
		cells.set(keys[last], { kind: "back" });
		if (pages > 1) cells.set(keys[last - 3], { kind: "page", page: p, pages });
	} else cells.set(keys[last], { kind: "back" });
	return { cells, page: p, pages, shown };
}

const short = (t: string, n: number) => (t.length <= n ? t : t.slice(0, n - 1) + "…");
const GREEN: [string, string, string] = ["#123322", "#4ADE80", "#D9F8E5"];

export function pickCellView(c: PickCell | undefined, held: boolean, mode: "pick" | "hold"): KeyView {
	if (!c || c.kind === "empty") return { label: "", value: "", tone: "none" };
	if (c.kind === "prev") return { label: "", value: "", glyph: "◀", tone: "off" };
	if (c.kind === "next") return { label: "", value: "", glyph: "▶", tone: "off" };
	if (c.kind === "back") return { label: "TALK TO", value: "✕ BACK", tone: "info" };
	if (c.kind === "page") return { label: "PAGE", value: `${c.page + 1} / ${c.pages}`, tone: "off" };
	const t = c.t;
	const label = t.kind === "group" ? "GROUP" : t.online ? "● FRIEND" : "FRIEND";
	const value = short(t.name.toUpperCase(), 16);
	if (!t.ok) return { label, value, sub: t.why ?? "can't send", tone: "off" };
	if (held) return { label, value, sub: "● SENDING", tone: "alarm" };
	if (t.talking) return { label, value, sub: "talking", tone: "ok", colors: GREEN };
	return { label, value, sub: mode === "hold" ? "hold to talk" : "press to pick", tone: "info" };
}

/** The Talk to… key. `target`: what it talks to in pick mode (null: nothing picked yet). */
export function talkToView(mode: "pick" | "hold", target: Target | null, voice: VoicePayload | null, held: boolean, open: boolean): KeyView {
	if (!voice) return { label: "VOICE", value: "TALK TO…", sub: "update 7Hills Link", tone: "off" };
	if (!voice.on) return { label: "VOICE", value: "TALK TO…", sub: "voice off in Link", tone: "off" };
	if (!voice.contacts) return { label: "VOICE", value: "TALK TO…", sub: "Link 0.19.0", tone: "off" };
	if (open) return { label: "TALK TO", value: "PICKING…", sub: "press to close", tone: "info", selected: true };
	if (mode === "hold" || !target) return { label: "VOICE", value: "TALK TO…", sub: mode === "hold" ? "press for the list" : "press to pick", tone: "info" };
	const value = "→ " + short(target.name.toUpperCase(), 14);
	if (held) return { label: "TALK TO", value, sub: "● SENDING", tone: "alarm" };
	if (!target.ok) return { label: "TALK TO", value, sub: target.why ?? "can't send", tone: "off" };
	if (target.talking) return { label: "TALK TO", value, sub: "talking", tone: "ok", colors: GREEN };
	return { label: "TALK TO", value, sub: "hold · 2× tap: pick", tone: "info" };
}

const okColor = (c: unknown): string | null => (typeof c === "string" && /^#[0-9a-fA-F]{6}$/.test(c) ? c : null);

/** Who's talking: the newest talker, the net, "+n" for more; red while you send; gray when quiet. */
export function whoView(voice: VoicePayload | null): KeyView {
	if (!voice) return { label: "VOICE", value: "WHO TALKS", sub: "update 7Hills Link", tone: "off" };
	if (!voice.on) return { label: "VOICE", value: "WHO TALKS", sub: "voice off in Link", tone: "off" };
	const talkers = voice.talkers ?? [];
	if (voice.me && !talkers.length) return { label: "VOICE", value: "YOU", sub: "● SENDING", tone: "alarm" };
	if (!talkers.length) return { label: "VOICE", value: "QUIET", sub: voice.talkers ? "nobody talks" : "Link 0.19.0", tone: "off" };
	const t = talkers[talkers.length - 1];
	const net = t.type === "direct" ? "TO YOU" : short(String(t.label || t.type || "").toUpperCase(), 12);
	const more = talkers.length > 1 ? ` +${talkers.length - 1}` : "";
	const color = okColor(t.color);
	return {
		label: net + more, value: short(String(t.name).toUpperCase(), 14), sub: voice.me ? "● you send too" : "talking",
		tone: "ok", colors: color ? ["#14181E", color, "#FFFFFF"] : t.type === "direct" ? GREEN : undefined,
	};
}
