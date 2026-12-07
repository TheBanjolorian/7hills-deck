/**
 * Voice keys: the nets 7Hills Link is in, as talk keys that follow Link by themselves.
 *
 * A plugin cannot add keys to a Stream Deck, so a page holds places instead:
 *  - fixed keys (Org, Party, Ship, Event squad, Command, Direct) always show that net, so the
 *    talk key for it is always in the same spot, dimmed while there is no such net;
 *  - net slots 1, 2, 3… take every other net in a fixed order (squadrons with the home one
 *    first, Squadron Leads, own groups), and the nets a fixed key on the same deck already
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
	"voice.direct": "direct",
};
export const SLOTS = 24;
export const MUTE = "voice.mute";

/** The order slots are filled in; Link's own order within a type. */
const ORDER = ["party", "ship", "event_squad", "command", "org", "direct", "squadron", "squadron_leads", "group"];

const TYPE_LABEL: Record<string, string> = {
	org: "ORG", party: "PARTY", ship: "SHIP", event_squad: "SQUAD", command: "COMMAND", squadron: "SQUADRON",
	squadron_leads: "SQN LEADS", group: "GROUP", direct: "DIRECT",
};
/** What a fixed key says while there is no such net. */
const NONE_TEXT: Record<string, [string, string]> = {
	org: ["ORG", "not in it"],
	party: ["PARTY", "no party"],
	ship: ["SHIP", "not in a ship"],
	event_squad: ["SQUAD", "no event squad"],
	command: ["COMMAND", "not in command"],
	direct: ["DIRECT", "not on 7Net"],
};

export type VoiceSlot =
	| { kind: "net"; net: VoiceNet }
	| { kind: "none"; type: string }
	| { kind: "empty" }
	| { kind: "more"; page: number; pages: number; hidden: number }
	| { kind: "mute" };

export const slotNumber = (item: string): number | null => {
	const m = /^voice\.slot\.(\d+)$/.exec(item);
	return m ? Number(m[1]) : null;
};
export const isVoiceItem = (item: string | undefined): boolean => Boolean(item && (item in FIXED || item === MUTE || slotNumber(item) != null));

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
	for (const item of items) {
		if (item === MUTE) out.set(item, { kind: "mute" });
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
		if (!voice) return { label: "VOICE", value: "MUTE ALL", sub: "update 7Hills Link", tone: "off" };
		return voice.deaf
			? { label: "VOICE", value: "MUTED", sub: "press to hear", tone: "alarm" }
			: { label: "VOICE", value: "MUTE ALL", sub: "hear nothing", tone: "off" };
	}
	if (!voice) return { label: "VOICE", value: "NO VOICE", sub: "update 7Hills Link", tone: "off" };
	if (!voice.on) return { label: "VOICE", value: "VOICE OFF", sub: "7Hills Link › Voice", tone: "off" };
	if (slot.kind === "more") return { label: "NETS", value: "MORE ›", sub: `${slot.page + 1} / ${slot.pages} · ${slot.hidden} more`, tone: "info" };
	if (slot.kind === "none") {
		const [value, sub] = NONE_TEXT[slot.type] ?? [slot.type.toUpperCase(), "none now"];
		return { label: "", value, sub, tone: "off" };
	}
	const n = slot.net;
	const type = TYPE_LABEL[n.type] ?? n.type.toUpperCase();
	const pan = PAN[n.pan ?? ""] ?? "";
	const base = n.type === "squadron" ? `SQN${n.tag ? ` · ${String(n.tag).toUpperCase().slice(0, 4)}` : ""}${n.home ? " ★" : ""}` : type;
	const label = base + pan;
	const value = n.type === "direct" ? "DIRECT" : short(String(n.label || type).toUpperCase(), 18);
	const talking = (n.talking ?? []).filter(Boolean);
	const color = okColor(n.color);
	if (n.on === false) return { label, value, sub: "off in Link", tone: "off" };
	if (voice.deaf && !(n.me || held)) return { label, value, sub: "muted", tone: "off" };
	if (n.me || (held && n.can_talk)) return { label, value, sub: "● SENDING", tone: "alarm" };
	if (talking.length) return { label, value, sub: talking.length > 1 ? `${short(talking[0], 14)} +${talking.length - 1}` : short(talking[0], 18), tone: "ok", bar: 1 };
	if (n.state && !["connected", "waiting"].includes(n.state)) return { label, value, sub: n.state === "failed" ? "can't connect" : "connecting…", tone: "off" };
	if (n.type === "direct") return { label, value, sub: short(n.sub || (n.can_talk ? "hold to send" : "not allowed"), 19), tone: n.can_talk ? "info" : "off" };
	if (!n.can_talk) return { label, value, sub: "listen only", tone: "off" };
	return { label, value, sub: "hold to talk", tone: "info", colors: color ? ["#0F1A24", color, "#9FD8FF"] : undefined };
}
