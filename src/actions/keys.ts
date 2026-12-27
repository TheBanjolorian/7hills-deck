import streamDeck, {
	action,
	SingletonAction,
	type DidReceiveSettingsEvent,
	type KeyAction,
	type KeyDownEvent,
	type KeyUpEvent,
	type SendToPluginEvent,
	type WillAppearEvent,
	type WillDisappearEvent,
} from "@elgato/streamdeck";
import type { JsonValue } from "@elgato/utils";
import { ACTIONS, byId, linkProblem, STATUS, SWITCHES, VOICE, type ActionItem } from "../catalog.js";
import type { ActionResult } from "../game/client.js";
import { hub, RESULT_TEXT, type KeySettings } from "../hub.js";
import type { KeyView } from "../render/key.js";
import { isVoiceItem } from "../voice.js";
import { isTalkItem } from "../talk.js";

const unset = (label: string): KeyView => ({ label, value: "PICK", sub: "choose in settings", tone: "none" });

async function report(id: string, label: string, res: ActionResult, retry?: () => Promise<ActionResult>): Promise<void> {
	if (res === "RATE_LIMITED" && retry) {
		await new Promise((r) => setTimeout(r, 300));
		return report(id, label, await retry());
	}
	if (res === "OK") return;
	const t = RESULT_TEXT[res] ?? [res, ""];
	hub.flashMessage(id, { label, value: t[0], sub: t[1], tone: res === "RESTART_GAME" ? "warn" : "alarm" }, res === "RESTART_GAME" ? 6000 : 2500);
	streamDeck.logger.info(`action on ${label}: ${res}`);
}

/** Last settings seen per key, from Stream Deck or straight from the property inspector. */
const known = new Map<string, KeySettings>();

/**
 * Shared plumbing: settings arrive on appear, on didReceiveSettings and (as a fallback that
 * does not depend on Stream Deck storing them) via sendToPlugin from the property inspector.
 */
abstract class DeckKey extends SingletonAction<KeySettings> {
	protected abstract kind: string;
	protected abstract draw(key: KeyAction<KeySettings>, settings: KeySettings): void;

	protected settings(ev: { action: { id: string }; payload: { settings: KeySettings } }): KeySettings {
		return known.get(ev.action.id) ?? ev.payload.settings ?? {};
	}
	private apply(key: KeyAction<KeySettings>, settings: KeySettings, from: string): void {
		known.set(key.id, settings);
		streamDeck.logger.info(`${this.kind} ${key.id.slice(0, 8)} ${from}: ${JSON.stringify(settings)}`);
		this.draw(key, settings);
	}
	override onWillAppear(ev: WillAppearEvent<KeySettings>): void {
		if (ev.action.isKey()) this.apply(ev.action, ev.payload.settings ?? {}, "appear");
	}
	override onDidReceiveSettings(ev: DidReceiveSettingsEvent<KeySettings>): void {
		if (ev.action.isKey()) this.apply(ev.action, ev.payload.settings ?? {}, "settings");
	}
	override async onSendToPlugin(ev: SendToPluginEvent<JsonValue, KeySettings>): Promise<void> {
		const p = ev.payload as { setSettings?: KeySettings; hello?: string } | null;
		if (p && typeof p === "object" && p.hello) {
			streamDeck.logger.info(`${this.kind} ${ev.action.id.slice(0, 8)} inspector connected: ${p.hello}`);
			// A voice key's settings list the nets by name and what each net slot holds now (0.6.1).
			if (this.kind === "voice" && ev.action.isKey()) await streamDeck.ui.sendToPropertyInspector({ voice: hub.voiceInspector(ev.action.device.id) }).catch(() => undefined);
		}
		if (!p || typeof p !== "object" || !p.setSettings || !ev.action.isKey()) return;
		this.apply(ev.action, p.setSettings, "inspector");
		await ev.action.setSettings(p.setSettings).catch(() => undefined);
	}
	override onWillDisappear(ev: WillDisappearEvent<KeySettings>): void {
		hub.hide(ev.action.id);
	}
}

/** Shows one value from the game. */
@action({ UUID: "space.7hills.deck.status" })
export class StatusKey extends DeckKey {
	protected kind = "status";
	protected draw(key: KeyAction<KeySettings>, settings: KeySettings): void {
		const item = byId(STATUS, settings.item) ?? byId(STATUS, "ship")!;
		const opts = { custom: typeof settings.custom === "string" ? settings.custom : undefined };
		hub.show(key, (s) => (item.id === "page" ? null : linkProblem(s, item.label)) ?? item.view(s, opts));
	}
	/** Waypoint keys act on a press (follow, next, list); the others show only. */
	override async onKeyDown(ev: KeyDownEvent<KeySettings>): Promise<void> {
		if (await hub.pickerDown(ev.action.id)) return;
		const item = byId(STATUS, this.settings(ev).item);
		const what = item?.ask?.(hub.state);
		if (what) return hub.askShip(ev.action.id, what);
		if (!item?.press) return;
		item.press(hub.state);
		hub.redraw();
	}
}

/** On/off that always shows the game's real state; a press sets the opposite, never toggles blind. */
@action({ UUID: "space.7hills.deck.switch" })
export class SwitchKey extends DeckKey {
	protected kind = "switch";
	/** For switches the game does not report (ports, HUD): what we sent last. */
	private sent = new Map<string, boolean>();

	protected draw(key: KeyAction<KeySettings>, settings: KeySettings): void {
		const id = key.id;
		const item = byId(SWITCHES, settings.item);
		if (!item) return hub.show(key, () => unset("SWITCH"));
		hub.show(key, (s) => {
			const lp = linkProblem(s, item.label);
			if (lp) return lp;
			if (!s.live) return { label: item.label, value: "NO GAME", tone: "off" };
			if (item.needsShip && !s.ship) return { label: item.label, value: "NO SHIP", tone: "off" };
			const on = item.read(s) ?? this.sent.get(id) ?? null;
			if (on == null) return { label: item.label, value: "PRESS", sub: "state not sent", tone: "off" };
			return { label: "", value: item.label, tone: on ? "on" : "off", sub: `${on ? item.onText : item.offText}${item.read(s) == null ? " · last sent" : ""}` };
		});
	}
	override async onKeyDown(ev: KeyDownEvent<KeySettings>): Promise<void> {
		if (await hub.pickerDown(ev.action.id)) return;
		const item = byId(SWITCHES, this.settings(ev).item);
		if (!item) return;
		const id = ev.action.id;
		const now = item.read(hub.state) ?? this.sent.get(id) ?? false;
		const want = !now;
		const send = () => hub.trigger(want ? item.on : item.off);
		const res = await send();
		if (res === "OK") this.sent.set(id, want);
		await report(id, item.label, res, send);
	}
}

/** One game action: press, hold (ping), or hold-to-confirm (eject, self destruct). */
@action({ UUID: "space.7hills.deck.action" })
export class ActionKey extends DeckKey {
	protected kind = "action";
	private downAt = new Map<string, number>();
	private confirm = new Map<string, NodeJS.Timeout>();

	private item(s: KeySettings): ActionItem | undefined {
		const it = byId(ACTIONS, s.item);
		if (it?.id === "custom") {
			const name = String(s.custom ?? "").trim();
			return name ? { ...it, action: name, label: name.replace(/^v_/, "").replace(/_/g, " ").toUpperCase().slice(0, 14) } : undefined;
		}
		return it;
	}

	protected draw(key: KeyAction<KeySettings>, settings: KeySettings): void {
		const item = this.item(settings);
		if (!item) return hub.show(key, () => unset("ACTION"));
		hub.show(key, (s) => {
			// Actions go straight to the game, so these keys show without 7Hills Link
			// (a game that requires a passphrase still needs Link for the press).
			const g = hub.game.status.game;
			if (g !== "ready" && g !== "streaming") return { label: item.label, value: "NO GAME", tone: "off" };
			if (hub.game.status.actions === "not_supported") return { label: item.label, value: "5.0 ONLY", tone: "off" };
			const hold = item.confirmMs ? `hold ${item.confirmMs / 1000}s` : item.holdable ? "hold" : undefined;
			return { label: item.group.toUpperCase().slice(0, 12), value: item.label, sub: hold, tone: item.group === "Emergency" ? "warn" : "info" };
		});
	}
	override async onKeyDown(ev: KeyDownEvent<KeySettings>): Promise<void> {
		if (await hub.pickerDown(ev.action.id)) return;
		const item = this.item(this.settings(ev));
		if (!item) return;
		const id = ev.action.id;
		this.downAt.set(id, Date.now());
		if (item.confirmMs) {
			hub.flashMessage(id, { label: item.label, value: "HOLD…", sub: `${item.confirmMs / 1000}s to confirm`, tone: "warn" }, item.confirmMs);
			this.confirm.set(
				id,
				setTimeout(async () => {
					this.confirm.delete(id);
					await report(id, item.label, await hub.trigger(item.action));
				}, item.confirmMs),
			);
			return;
		}
		if (!item.holdable) await report(id, item.label, await hub.trigger(item.action), () => hub.trigger(item.action));
	}
	override async onKeyUp(ev: KeyUpEvent<KeySettings>): Promise<void> {
		if (hub.pickerUp(ev.action.id)) return;
		const item = this.item(this.settings(ev));
		const id = ev.action.id;
		const t = this.confirm.get(id);
		if (t) {
			clearTimeout(t);
			this.confirm.delete(id);
			hub.flashMessage(id, { label: item?.label ?? "", value: "CANCELLED", tone: "off" }, 1200);
		}
		if (item?.holdable) {
			const held = Math.min(5000, Date.now() - (this.downAt.get(id) ?? Date.now()));
			await report(id, item.label, await hub.trigger(item.action, Math.max(100, held)));
		}
		this.downAt.delete(id);
	}
}

/**
 * A voice key: a fixed net, a net slot that follows 7Hills Link, or Mute all (voice.ts).
 * Hold to talk on the net it shows.
 */
@action({ UUID: "space.7hills.deck.voice" })
export class VoiceKey extends DeckKey {
	protected kind = "voice";
	protected draw(key: KeyAction<KeySettings>, settings: KeySettings): void {
		const item = byId(VOICE, settings.item);
		if (item && isTalkItem(item.id)) return hub.showTalk(key, key.device.id, item.id, settings.custom);
		if (!item || !isVoiceItem(item.id)) return hub.show(key, () => unset("VOICE"));
		hub.showVoice(key, key.device.id, item.id, settings.custom);
	}
	override async onKeyDown(ev: KeyDownEvent<KeySettings>): Promise<void> {
		if (isTalkItem(this.settings(ev).item)) return hub.pressTalk(ev.action.id);
		if (await hub.pickerDown(ev.action.id)) return;
		await hub.pressVoice(ev.action.id);
	}
	override onKeyUp(ev: KeyUpEvent<KeySettings>): void {
		if (isTalkItem(this.settings(ev).item)) return hub.releaseTalk(ev.action.id);
		if (hub.pickerUp(ev.action.id)) return;
		hub.releaseVoice(ev.action.id);
	}
}
