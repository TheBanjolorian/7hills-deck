import streamDeck, {
	action,
	SingletonAction,
	type DidReceiveSettingsEvent,
	type KeyDownEvent,
	type KeyUpEvent,
	type WillAppearEvent,
	type WillDisappearEvent,
} from "@elgato/streamdeck";
import { ACTIONS, byId, linkProblem, STATUS, SWITCHES, type ActionItem } from "../catalog.js";
import type { ActionResult } from "../game/client.js";
import { hub, RESULT_TEXT, type KeySettings } from "../hub.js";
import type { KeyView } from "../render/key.js";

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

/** Shows one value from the game. */
@action({ UUID: "space.7hills.deck.status" })
export class StatusKey extends SingletonAction<KeySettings> {
	private bind(ev: WillAppearEvent<KeySettings> | DidReceiveSettingsEvent<KeySettings>): void {
		if (!ev.action.isKey()) return;
		const item = byId(STATUS, ev.payload.settings.item) ?? byId(STATUS, "ship")!;
		hub.show(ev.action, (s) => linkProblem(s, item.label) ?? item.view(s));
	}
	override onWillAppear(ev: WillAppearEvent<KeySettings>): void {
		this.bind(ev);
	}
	override onDidReceiveSettings(ev: DidReceiveSettingsEvent<KeySettings>): void {
		this.bind(ev);
	}
	override onWillDisappear(ev: WillDisappearEvent<KeySettings>): void {
		hub.hide(ev.action.id);
	}
}

/** On/off that always shows the game's real state; a press sets the opposite, never toggles blind. */
@action({ UUID: "space.7hills.deck.switch" })
export class SwitchKey extends SingletonAction<KeySettings> {
	/** For switches the game does not report (ports, HUD): what we sent last. */
	private sent = new Map<string, boolean>();

	private bind(ev: WillAppearEvent<KeySettings> | DidReceiveSettingsEvent<KeySettings>): void {
		if (!ev.action.isKey()) return;
		const id = ev.action.id;
		const item = byId(SWITCHES, ev.payload.settings.item);
		if (!item) return hub.show(ev.action, () => unset("SWITCH"));
		hub.show(ev.action, (s) => {
			const lp = linkProblem(s, item.label);
			if (lp) return lp;
			if (!s.live) return { label: item.label, value: "NO GAME", tone: "off" };
			if (item.needsShip && !s.ship) return { label: item.label, value: "NO SHIP", tone: "off" };
			const on = item.read(s) ?? this.sent.get(id) ?? null;
			if (on == null) return { label: item.label, value: "PRESS", sub: "state not sent", tone: "off" };
			return { label: item.label, value: on ? item.onText : item.offText, tone: on ? "on" : "off", sub: item.read(s) == null ? "last sent" : undefined };
		});
	}
	override onWillAppear(ev: WillAppearEvent<KeySettings>): void {
		this.bind(ev);
	}
	override onDidReceiveSettings(ev: DidReceiveSettingsEvent<KeySettings>): void {
		this.bind(ev);
	}
	override onWillDisappear(ev: WillDisappearEvent<KeySettings>): void {
		hub.hide(ev.action.id);
	}
	override async onKeyDown(ev: KeyDownEvent<KeySettings>): Promise<void> {
		const item = byId(SWITCHES, ev.payload.settings.item);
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
export class ActionKey extends SingletonAction<KeySettings> {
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

	private bind(ev: WillAppearEvent<KeySettings> | DidReceiveSettingsEvent<KeySettings>): void {
		if (!ev.action.isKey()) return;
		const item = this.item(ev.payload.settings);
		if (!item) return hub.show(ev.action, () => unset("ACTION"));
		hub.show(ev.action, (s) => {
			// Actions go straight to the game, so these keys work without 7Hills Link.
			const g = hub.game.status.game;
			if (g !== "ready" && g !== "streaming") return { label: item.label, value: "NO GAME", tone: "off" };
			if (hub.game.status.actions === "not_supported") return { label: item.label, value: "5.0 ONLY", tone: "off" };
			const hold = item.confirmMs ? `hold ${item.confirmMs / 1000}s` : item.holdable ? "hold" : undefined;
			return { label: item.group.toUpperCase().slice(0, 12), value: item.label, sub: hold, tone: item.group === "Emergency" ? "warn" : "on" };
		});
	}
	override onWillAppear(ev: WillAppearEvent<KeySettings>): void {
		this.bind(ev);
	}
	override onDidReceiveSettings(ev: DidReceiveSettingsEvent<KeySettings>): void {
		this.bind(ev);
	}
	override onWillDisappear(ev: WillDisappearEvent<KeySettings>): void {
		hub.hide(ev.action.id);
	}
	override async onKeyDown(ev: KeyDownEvent<KeySettings>): Promise<void> {
		const item = this.item(ev.payload.settings);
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
		const item = this.item(ev.payload.settings);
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
