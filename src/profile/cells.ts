/**
 * What one cell of the profile shows, for a given state: the same views the plugin's keys
 * draw. Used for the preview images and by 7Net's full-screen deck page.
 */
import { ACTIONS, byId, STATUS, SWITCHES } from "../catalog.js";
import type { KeyView } from "../render/key.js";
import type { GameState } from "../state/model.js";
import { assignVoice, voiceView, type VoiceSlot } from "../voice.js";
import { isTalkItem, talkToView, TALK_HOLD, WHO, whoView } from "../talk.js";
import type { Cell, Page } from "./layout.js";

export function cellView(c: Cell, s: GameState, actionsReady: boolean, voice?: Map<string, VoiceSlot>): KeyView {
	if (!c) return { label: "", value: "", tone: "none" };
	if (c.a === "voice" && isTalkItem(c.item)) return c.item === WHO ? whoView(s.voice) : talkToView(c.item === TALK_HOLD ? "hold" : "pick", null, s.voice, false, false);
	if (c.a === "voice") return voiceView((voice ?? assignVoice([c.item], s.voice)).get(c.item), s.voice);
	if (c.a === "next") return { label: "", value: "PAGE ›", tone: "off" };
	if (c.a === "prev") return { label: "", value: "‹ PAGE", tone: "off" };
	if (c.a === "status") {
		const it = byId(STATUS, c.item);
		return it ? it.view(s, { custom: c.custom }) : { label: "", value: c.item, sub: "unknown", tone: "off" };
	}
	if (c.a === "switch") {
		const it = byId(SWITCHES, c.item);
		if (!it) return { label: "", value: c.item, tone: "off" };
		if (!s.ship) return { label: "", value: it.label, sub: "NO SHIP", tone: "off" };
		const on = it.read(s);
		if (on == null) return { label: "", value: it.label, sub: "press", tone: "off" };
		return { label: "", value: it.label, sub: on ? it.onText : it.offText, tone: on ? "on" : "off" };
	}
	const it = byId(ACTIONS, c.item);
	if (!it) return { label: "", value: c.item, tone: "off" };
	if (!actionsReady) return { label: "", value: it.label, sub: "5.0 ONLY", tone: "off" };
	const hold = it.confirmMs ? `hold ${it.confirmMs / 1000}s` : it.holdable ? "hold" : undefined;
	return { label: it.group.toUpperCase().slice(0, 12), value: it.label, sub: hold, tone: it.group === "Emergency" ? "warn" : "info" };
}

/** Every key of a page: voice keys share the nets out over the whole page, as on a deck. */
export function pageViews(page: Page, s: GameState, actionsReady: boolean): KeyView[] {
	const items = page.cells.flatMap((c) => (c && c.a === "voice" ? [c.item] : []));
	const voice = assignVoice(items, s.voice);
	return page.cells.map((c) => cellView(c, s, actionsReady, voice));
}
