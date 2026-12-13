/**
 * Voice keys: the nets 7Hills Link is in, as talk keys that follow Link by themselves.
 *
 * A plugin cannot add keys to a Stream Deck, so a page holds places instead:
 *  - fixed keys (Org, Party, Ship, Event squad, Command) always show that net, so the
 *    talk key for it is always in the same spot, dimmed while there is no such net;
 *  - net slots 1, 2, 3… take every other net in a fixed order (send keys from People in
 *    7Hills Link, squadrons with the home one first, Squadron Leads, own groups), and the nets a fixed key on the same deck already
 *    shows are left out. A new net or group in Link shows up in the next free slot within a
 *    second, and one that goes away frees its slot.
 *  - when there are more nets than slots, the last slot turns into MORE and steps through.
 *
 * Holding a key talks on that net through Link (POST /v1/voice/ptt); the hub repeats the
 * press every second while held, and Link lets go by itself if the repeats stop.
 */
import type { VoiceNet, VoicePayload } from "./link/feed.js";
import type { KeyView } from "./render/key.js";

/** Fixed keys and the net type each one shows. */
export const FIXED: Record<string, string> = {
	"voice.org": "org",
	"voice.party": "party",
	"voice.ship": "ship",
	"voice.squad": "event_squad",
	"voice.command": "command",
	// 0.6.1: the Squadron Leads net keeps a spot of its own too.
	"voice.sqnleads": "squadron_leads",
};
/**
 * 0.6.1: a net picked by name in the key's settings ("voice.net", the net in `custom`). The key
 * stays on that net; while the member is not in it the name stays, dimmed. Inside the plugin the
 * key's item is "voice.net:<net id>".
 */
export const NET = "voice.net";
export const netItem = (id: string | null | undefined): string => (id ? `${NET}:${id}` : NET);
const netIdOf = (item: string): string | null => (item.startsWith(NET + ":") ? item.slice(NET.length + 1) : null);
export const SLOTS = 24;
/** Mute comms (7Hills Link 0.30.0, earlier Mute all): what other players say goes silent, a toggle. */
export const MUTE = "voice.mute";
/** 0.7.0 (7Hills Link 0.30.0): Comms − and Comms +, the Voices level 10 at a time. */
export const COMMS_DOWN = "voice.comms.down";
export const COMMS_UP = "voice.comms.up";
const COMMS: Record<string, -1 | 1> = { [COMMS_DOWN]: -1, [COMMS_UP]: 1 };
/**
 * 0.6.0 (7Hills Link 0.25.0):
 *  - All squads: the event lead's send to every squad, always in the same spot (Link lists it as
 *    the net "event:all" once its button is set there);
 *  - Active: talk in whichever net is the active channel in Link, and step Previous / Next;
 *  - AI: hold to ask the 7Net AI, as the AI talk key in Link.
 */
export const ALL_SQUADS = "voice.allsquads";
export const ALL_SQUADS_NET = "event:all";
export const ACTIVE_TALK = "voice.active.talk";
export const ACTIVE_PREV = "voice.active.prev";
export const ACTIVE_NEXT = "voice.active.next";
export const AI = "voice.ai";
/** The net id Link takes for "the active channel" in /v1/voice/ptt. */
export const ACTIVE_NET = "active";
const ACTIVE: Record<string, "talk" | "prev" | "next"> = { [ACTIVE_TALK]: "talk", [ACTIVE_PREV]: "prev", [ACTIVE_NEXT]: "next" };

/** The order slots are filled in; Link's own order within a type. */
const ORDER = ["party", "ship", "event_squad", "command", "send", "org", "squadron", "squadron_leads", "group"];

const TYPE_LABEL: Record<string, string> = {
	org: "ORG", party: "PARTY", ship: "SHIP", event_squad: "SQUAD", command: "COMMAND", squadron: "SQUADRON",
	squadron_leads: "SQN LEADS", group: "GROUP", send: "SEND",
};
/** What a fixed key says while there is no such net. */
const NONE_TEXT: Record<string, [string, string]> = {
	org: ["ORG", "not in it"],
	party: ["PARTY", "no party"],
	ship: ["SHIP", "not in a ship"],
	event_squad: ["SQUAD", "no event squad"],
	command: ["COMMAND", "not in command"],
	event_all: ["ALL SQUADS", "set it in Link"],
	squadron_leads: ["SQN LEADS", "not a lead"],
};

export type VoiceSlot =
	| { kind: "net"; net: VoiceNet }
	| { kind: "none"; type: string }
	| { kind: "empty" }
	| { kind: "more"; page: number; pages: number; hidden: number }
	| { kind: "mute" }
	| { kind: "comms"; step: -1 | 1 }
	| { kind: "active"; what: "talk" | "prev" | "next" }
	| { kind: "ai" }
	/** A net picked by name that the member is not in now, and a "net by name" key with no net picked yet. */
	| { kind: "gone"; id: string; label?: string }
	| { kind: "pick" };

export const slotNumber = (item: string): number | null => {
	const m = /^voice\.slot\.(\d+)$/.exec(item);
	return m ? Number(m[1]) : null;
};
export const isVoiceItem = (item: string | undefined): boolean =>
	Boolean(item && (item in FIXED || item === MUTE || item in COMMS || item === ALL_SQUADS || item === AI || item === NET || netIdOf(item) != null || item in ACTIVE || slotNumber(item) != null));

/** Nets in slot order: by type, the home squadron first, else as Link lists them. */
export function ordered(nets: VoiceNet[]): VoiceNet[] {
	const rank = (n: VoiceNet) => {
		const i = ORDER.indexOf(n.type);
		return (i < 0 ? ORDER.length : i) * 2 + (n.type === "squadron" && n.home ? 0 : 1);
	};
	return nets.map((n, i) => ({ n, i })).sort((a, b) => rank(a.n) - rank(b.n) || a.i - b.i).map((x) => x.n);
}

/**
 * What each voice key on one deck shows. `items` are the voice items of every voice key on
 * that deck right now (one page); `page` is the MORE key's page for that deck.
 */
export function assignVoice(items: string[], voice: VoicePayload | null, page = 0): Map<string, VoiceSlot> {
	const out = new Map<string, VoiceSlot>();
	const nets = ordered(voice?.nets ?? []);
	const taken = new Set<string>();
	// All squads has a key of its own on this deck: it keeps that spot and takes no net slot.
	if (items.includes(ALL_SQUADS)) {
		const all = nets.find((n) => n.id === ALL_SQUADS_NET);
		if (all) taken.add(all.id);
		out.set(ALL_SQUADS, all ? { kind: "net", net: all } : { kind: "none", type: "event_all" });
	}
	// Nets picked by name keep their key and take no fixed key or net slot on this deck.
	for (const item of items) {
		if (item === NET) out.set(item, { kind: "pick" });
		const id = netIdOf(item);
		if (id == null) continue;
		const net = nets.find((n) => n.id === id);
		if (net) taken.add(net.id);
		out.set(item, net ? { kind: "net", net } : { kind: "gone", id });
	}
	for (const item of items) {
		if (item === MUTE) out.set(item, { kind: "mute" });
		if (item in COMMS) out.set(item, { kind: "comms", step: COMMS[item] });
		if (item === AI) out.set(item, { kind: "ai" });
		if (item in ACTIVE) out.set(item, { kind: "active", what: ACTIVE[item] });
		const type = FIXED[item];
		if (!type) continue;
		const net = nets.find((n) => n.type === type && !taken.has(n.id));
		if (net) {
			taken.add(net.id);
			out.set(item, { kind: "net", net });
		} else out.set(item, { kind: "none", type });
	}
	const slots = [...new Set(items.filter((i) => slotNumber(i) != null))].sort((a, b) => slotNumber(a)! - slotNumber(b)!);
	const rest = nets.filter((n) => !taken.has(n.id));
	if (rest.length <= slots.length || slots.length < 2) {
		slots.forEach((item, i) => out.set(item, rest[i] ? { kind: "net", net: rest[i] } : { kind: "empty" }));
		return out;
	}
	const per = slots.length - 1;
	const pages = Math.ceil(rest.length / per);
	const p = ((page % pages) + pages) % pages;
	slots.slice(0, per).forEach((item, i) => {
		const n = rest[p * per + i];
		out.set(item, n ? { kind: "net", net: n } : { kind: "empty" });
	});
	out.set(slots[per], { kind: "more", page: p, pages, hidden: rest.length - per });
	return out;
}

const okColor = (c: unknown): string | null => (typeof c === "string" && /^#[0-9a-fA-F]{6}$/.test(c) ? c : null);
/** Which earcup the net is in, after the type: "PARTY · L". */
const PAN: Record<string, string> = { left: " · L", right: " · R" };
const short = (t: string, n: number) => (t.length <= n ? t : t.slice(0, n - 1) + "…");

/**
 * How a voice key looks. `held`: the key is down on this deck (shown as sending before Link
 * reports it, so the press feels instant).
 */
export function voiceView(slot: VoiceSlot | undefined, voice: VoicePayload | null, held = false): KeyView {
	if (!slot || slot.kind === "empty") return { label: "", value: "", tone: "none" };
	if (slot.kind === "mute") {
		if (!voice) return { label: "COMMS", value: "MUTE", sub: "update 7Hills Link", tone: "off" };
		return voice.deaf
			? { label: "COMMS", value: "MUTED", sub: "press to hear", tone: "alarm" }
			: { label: "COMMS", value: "MUTE", sub: "silence others", tone: "off" };
	}
	if (slot.kind === "comms") {
		const sign = slot.step < 0 ? "−" : "+";
		if (!voice || typeof voice.voices !== "number") return { label: "COMMS", value: `COMMS ${sign}`, sub: "7Hills Link 0.30.0", tone: "off" };
		const lv = Math.round(voice.voices * 100);
		return { label: "COMMS", value: `COMMS ${sign}`, sub: `level ${lv}${voice.deaf ? " · muted" : ""}`, tone: voice.on ? "info" : "off", bar: Math.max(0, Math.min(1, voice.voices / 1.5)) };
	}
	if (slot.kind === "ai") return aiView(voice, held);
	if (slot.kind === "pick") return { label: "VOICE", value: "PICK A NET", sub: "in the key's settings", tone: "none" };
	if (!voice) return { label: "VOICE", value: "NO VOICE", sub: "update 7Hills Link", tone: "off" };
	if (!voice.on) return { label: "VOICE", value: "VOICE OFF", sub: "7Hills Link › Voice", tone: "off" };
	if (slot.kind === "active") return activeView(slot.what, voice, held);
	if (slot.kind === "gone") return { label: "NET", value: short(String(slot.label || "NET").toUpperCase(), 18), sub: "not in it now", tone: "off" };
	if (slot.kind === "more") return { label: "NETS", value: "MORE ›", sub: `${slot.page + 1} / ${slot.pages} · ${slot.hidden} more`, tone: "info" };
	if (slot.kind === "none") {
		const [value, sub] = NONE_TEXT[slot.type] ?? [slot.type.toUpperCase(), "none now"];
		return { label: "", value, sub, tone: "off" };
	}
	const n = slot.net;
	if (n.id === ALL_SQUADS_NET) {
		// Sending only: nobody is heard here. `people` is how many squads it reaches.
		if (n.me || held) return { label: "EVENT", value: "ALL SQUADS", sub: "● SENDING", tone: "alarm" };
		return { label: "EVENT", value: "ALL SQUADS", sub: n.people ? `${n.people} ${n.people === 1 ? "squad" : "squads"} · hold` : "hold to talk", tone: "info", colors: ["#241A08", "#F0B443", "#FFD98A"] };
	}
	const type = TYPE_LABEL[n.type] ?? n.type.toUpperCase();
	const pan = PAN[n.pan ?? ""] ?? "";
	const base = n.type === "squadron" ? `SQN${n.tag ? ` · ${String(n.tag).toUpperCase().slice(0, 4)}` : ""}${n.home ? " ★" : ""}` : type;
	const label = base + pan;
	const value = short(String(n.label || type).toUpperCase(), 18);
	const talking = (n.talking ?? []).filter(Boolean);
	const color = okColor(n.color);
	if (n.on === false) return { label, value, sub: "off in Link", tone: "off" };
	if (voice.deaf && !(n.me || held)) return { label, value, sub: "muted", tone: "off" };
	if (n.me || (held && n.can_talk)) return { label, value, sub: "● SENDING", tone: "alarm" };
	if (talking.length) return { label, value, sub: talking.length > 1 ? `${short(talking[0], 14)} +${talking.length - 1}` : short(talking[0], 18), tone: "ok", bar: 1 };
	if (n.state && !["connected", "waiting"].includes(n.state)) return { label, value, sub: n.state === "failed" ? "can't connect" : "connecting…", tone: "off" };
	if (!n.can_talk) return { label, value, sub: "listen only", tone: "off" };
	return { label, value, sub: "hold to talk", tone: "info", colors: color ? ["#0F1A24", color, "#9FD8FF"] : undefined };
}

/** The Active keys: talk in the active channel, or step to the previous / next one. */
function activeView(what: "talk" | "prev" | "next", voice: VoicePayload, held: boolean): KeyView {
	const a = voice.active;
	if (!a) return { label: "ACTIVE", value: "UPDATE", sub: "7Hills Link 0.25.0", tone: "off" };
	if (!a.on) return { label: "ACTIVE", value: "OFF", sub: "on in Link › Voice", tone: "off" };
	const name = a.label ? short(String(a.label).toUpperCase(), 18) : "NO CHANNEL";
	if (what !== "talk") return { label: "CHANNEL", value: what === "prev" ? "‹ PREV" : "NEXT ›", sub: name, tone: a.net ? "info" : "off" };
	if (!a.net) return { label: "ACTIVE", value: "NO CHANNEL", sub: "none to talk in", tone: "off" };
	const net = voice.nets.find((n) => n.id === a.net);
	if (held || net?.me) return { label: "ACTIVE", value: name, sub: "● SENDING", tone: "alarm" };
	if (voice.deaf) return { label: "ACTIVE", value: name, sub: "muted", tone: "off" };
	const talking = (net?.talking ?? []).filter(Boolean);
	if (talking.length) return { label: "ACTIVE", value: name, sub: short(talking[0], 18), tone: "ok", bar: 1 };
	return { label: "ACTIVE", value: name, sub: "hold to talk", tone: "info", colors: ["#241A08", "#F0B443", "#FFD98A"] };
}

/** The AI key: hold to ask the 7Net AI through 7Hills Link. Works with Voice off in Link. */
function aiView(voice: VoicePayload | null, held: boolean): KeyView {
	const ai = voice?.ai;
	if (!ai) return { label: "7NET AI", value: "UPDATE", sub: "7Hills Link 0.25.0", tone: "off" };
	if (!ai.allowed) return { label: "7NET AI", value: "NOT HERE", sub: short(ai.error || "not for your rank", 18), tone: "off" };
	if (!ai.can_listen) return { label: "7NET AI", value: "NO MIC", sub: "Windows only", tone: "off" };
	if (held || ai.phase === "listening") return { label: "7NET AI", value: "LISTENING", sub: "let go to ask", tone: "alarm" };
	if (ai.phase === "hearing" || ai.phase === "thinking") return { label: "7NET AI", value: "THINKING", sub: "looking it up", tone: "warn" };
	if (ai.phase === "speaking") return { label: "7NET AI", value: "SPEAKING", sub: "hold to ask again", tone: "ok" };
	if (ai.left === 0) return { label: "7NET AI", value: "NONE LEFT", sub: "24 h limit", tone: "off" };
	const left = typeof ai.left === "number" && typeof ai.total === "number" ? `${ai.left} of ${ai.total} left` : "hold to ask";
	return { label: "7NET AI", value: "ASK", sub: left, tone: "info" };
}

/** Net types a key can be set to by name: the ones that keep their id (party, ship and event nets change with each party and event). */
const BY_NAME = ["squadron", "squadron_leads", "group", "send", "org"];

/**
 * For the key's settings in the Stream Deck app (0.6.1): the nets 7Hills Link is in now that can be
 * picked by name, and what each net slot on this deck holds now ("NET SLOT 1 · now: HELLCATS").
 */
export function inspectorInfo(items: string[], voice: VoicePayload | null, page = 0): { nets: { id: string; label: string; kind: string }[]; slots: Record<string, string> } {
	const nets = ordered(voice?.nets ?? [])
		.filter((n) => BY_NAME.includes(n.type) && n.id !== ALL_SQUADS_NET)
		.map((n) => ({ id: n.id, label: String(n.label || n.type), kind: (TYPE_LABEL[n.type] ?? n.type).toLowerCase() }));
	const slots: Record<string, string> = {};
	for (const [item, slot] of assignVoice(items, voice, page)) {
		if (slotNumber(item) == null) continue;
		slots[item] = slot.kind === "net" ? String(slot.net.label || slot.net.type) : slot.kind === "more" ? "MORE" : "";
	}
	return { nets, slots };
}
