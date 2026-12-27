/**
 * Shared state for all keys.
 *
 * What the keys show comes from 7Hills Link (link/feed.ts): the member's own telemetry and,
 * in a party, the ship as 7Net shows it to the party, so a crew sees the same thing as on
 * 7hills.space. Ship actions go straight to the game (game/client.ts, actions only):
 * 7Hills Link never sends actions.
 */
import path from "node:path";
import type { KeyAction } from "@elgato/streamdeck";
import type { JsonObject } from "@elgato/utils";
import { GameLink, type ActionResult } from "./game/client.js";
import { knownGameExes, runningGameExe } from "./game/install.js";
import { LinkFeed, linkDir } from "./link/feed.js";
import { renderKey, svgDataUrl, type KeyView } from "./render/key.js";
import { Tracker, type GameState } from "./state/model.js";
import { ACTIVE_NET, assignVoice, inspectorInfo, NET, netItem, voiceView, type VoiceSlot } from "./voice.js";
import { askedView, type MyShip, type ShipAnswer, type ShipAsk } from "./ship.js";
import { navState } from "./catalog.js";
import { pickCellView, pickerLayout, pickerTargets, talkToView, TALK_HOLD, whoView, WHO, type PickCell, type Target } from "./talk.js";

export type KeySettings = JsonObject & { item?: string; custom?: string };
type Drawable = KeyAction<KeySettings>;

const RENDER_MS = 150;
const FLASH_MS = 500;
/** A held talk key is told to Link again this often; Link lets go when the repeats stop. */
const PTT_REPEAT_MS = 1000;
/** Talk to…: a press shorter than this is a tap; two taps this close open the picker again. */
const TAP_MS = 300;
const DOUBLE_TAP_MS = 450;
/** The picker closes by itself after this long without a press. */
const PICKER_IDLE_MS = 10_000;
/** People picked or shown on Talk to… are told to Link again this often (Link keeps them 2 min). */
const PREPARE_MS = 60_000;
type Stored = { net: string; name: string; kind: "group" | "person"; id: string };
const parseStored = (custom: unknown): Stored | null => {
	try {
		const v = JSON.parse(String(custom ?? ""));
		return v && typeof v.net === "string" && typeof v.name === "string" ? v : null;
	} catch {
		return null;
	}
};

/** Short texts shown on a key for a moment after a press that did not work. */
export const RESULT_TEXT: Partial<Record<ActionResult, [string, string]>> = {
	NOT_IN_GAME: ["NO GAME", "start Star Citizen"],
	NO_LINK: ["START LINK", "open 7Hills Link"],
	NOT_SUPPORTED: ["5.0 ONLY", "LIVE 4.x has no actions"],
	RESTART_GAME: ["RESTART", "game, actions now on"],
	CFG_DENIED: ["NO ACCESS", "can't write user.cfg"],
	MAP_INACTIVE: ["NOT HERE", "not in this seat"],
	UNKNOWN_ACTION: ["UNKNOWN", "action not in build"],
	FILTERED: ["ACTIONS OFF", "7Hills Link › Settings"],
	FAILED: ["FAILED", ""],
	HOLD_NOT_ALLOWED: ["NO HOLD", ""],
	PASSPHRASE_NEEDED: ["PASSPHRASE", "none from Link"],
	PASSPHRASE_REFUSED: ["PASSPHRASE", "refused by game"],
	RATE_LIMITED: ["TOO FAST", "press again"],
	ERROR: ["ERROR", "see plugin log"],
};

export class Hub {
	readonly feed = new LinkFeed();
	/** Actions only: frames come from 7Hills Link. */
	readonly game = new GameLink(
		() => runningGameExe(() => knownGameExes(path.join(linkDir(), "game.json"), this.feed.status.channel ?? null)),
		undefined,
		false,
		() => this.feed.gamePassphrase,
	);
	readonly tracker = new Tracker();
	state: GameState = Tracker.empty(null);

	private views = new Map<string, (s: GameState) => KeyView>();
	private targets = new Map<string, Drawable>();
	private drawn = new Map<string, string>();
	private overlays = new Map<string, { view: KeyView; until: number }>();
	private phase = 0;
	private asking = new Set<string>();
	/** Voice keys on screen: which deck they are on and what they show (voice.ts). */
	private voiceKeys = new Map<string, { device: string; item: string; label?: string }>();
	/** The MORE key's page, per deck. */
	private voicePage = new Map<string, number>();
	/** Talk keys held down: the net they talk on, and the repeat. */
	private held = new Map<string, { net: string; repeat: NodeJS.Timeout; ai?: boolean }>();
	/** Talk to… and Who's talking keys (talk.ts). */
	private talkKeys = new Map<string, { device: string; item: string; target: Stored | null; key: Drawable; downAt: number; lastTap: number }>();
	/** The picker open on a deck: whose Talk to… key opened it, its mode and page, the last press. */
	private picker = new Map<string, { owner: string; mode: "pick" | "hold"; page: number; at: number }>();

	start(): void {
		this.feed.on("change", () => this.refresh());
		this.feed.start();
		this.game.start();
		setInterval(() => this.draw(), RENDER_MS);
		setInterval(() => (this.phase += 1), FLASH_MS);
		setInterval(() => this.closeIdlePickers(), 1000);
		setInterval(() => this.prepareTargets(), PREPARE_MS);
	}

	/**
	 * Link is there and the game sends telemetry. Link sends a frame only when it changes
	 * (standing still sends nothing), so its status says whether the game still streams.
	 */
	get live(): boolean {
		return this.feed.state === "connected" && Boolean(this.feed.status.telemetry) && this.feed.frame != null;
	}

	refresh(): void {
		const s = this.tracker.update(this.feed.frame, Date.now(), this.live, this.feed.status.channel ?? null, this.feed.view);
		s.link = this.feed.state;
		s.pcLinked = this.feed.state !== "connected" || Boolean(this.feed.status.linked);
		s.nav = { targets: this.feed.view?.nav ?? [], where: this.feed.where };
		s.bars = this.feed.view?.power ?? null;
		s.voice = this.feed.voice;
		s.timers = this.feed.timers;
		const mine = this.feed.view?.my_ship;
		s.myShip = mine?.ships ? mine : null; // without the list it is a 7Net from before NEXT SHIP
		this.state = s;
	}

	/** Send a ship action to the game. */
	async trigger(action: string, holdMs = 0): Promise<ActionResult> {
		const res = await this.game.trigger(action, holdMs);
		// The game wants a passphrase and Link gave none: say why.
		if (res !== "PASSPHRASE_NEEDED") return res;
		if (this.feed.state !== "connected") return "NO_LINK";
		return this.feed.status.ship_actions ? res : "FILTERED";
	}

	/** MARK MY SHIP or BACK TO MY SHIP went down: 7Hills Link asks 7Net, and the key says how it went. */
	async askShip(id: string, ask: ShipAsk): Promise<void> {
		if (this.asking.has(id)) return; // one press, one question
		this.asking.add(id);
		const { do: what } = ask;
		this.flashMessage(id, { label: what === "mark" ? "MY SHIP" : "BACK TO", value: "…", tone: "off" }, 12_000);
		const res = await this.feed.ask<ShipAnswer>("/v1/ship", ask);
		this.asking.delete(id);
		if (res?.json?.ok && this.feed.view) {
			// The new state comes with the answer: the other keys do not wait for the next view.
			if (res.json.ship) this.feed.view.my_ship = res.json.ship satisfies MyShip;
			if (what === "back") navState.followShip();
			else if (what === "stop") navState.ship = false;
			this.refresh();
		}
		this.flashMessage(id, askedView(what, res?.status ?? null, res?.json ?? null), res?.json?.ok ? 1500 : 3000);
		this.redraw();
	}

	show(key: Drawable, view: (s: GameState) => KeyView): void {
		this.targets.set(key.id, key);
		this.views.set(key.id, view);
		this.drawn.delete(key.id);
	}

	/** Draw every key again now (after a press changed what they show). */
	redraw(): void {
		this.drawn.clear();
		this.draw();
	}

	hide(id: string): void {
		this.releaseVoice(id);
		const t = this.talkKeys.get(id);
		if (t && this.picker.get(t.device)?.owner === id) this.closePicker(t.device);
		this.talkKeys.delete(id);
		this.voiceKeys.delete(id);
		this.targets.delete(id);
		this.views.delete(id);
		this.drawn.delete(id);
		this.overlays.delete(id);
	}

	// ------------------------------------------------------------ voice keys

	/** A voice key appeared or got a new setting: it follows the nets in 7Hills Link. */
	showVoice(key: Drawable, device: string, item: string, custom?: unknown): void {
		let label: string | undefined;
		if (item === NET) {
			// A net picked by name in the key's settings: {"id": "<net id>", "label": "<its name then>"}.
			let picked: { id?: unknown; label?: unknown } = {};
			try {
				picked = typeof custom === "string" && custom ? JSON.parse(custom) : {};
			} catch {
				picked = {};
			}
			item = netItem(typeof picked.id === "string" ? picked.id : null);
			label = typeof picked.label === "string" ? picked.label : undefined;
		}
		this.voiceKeys.set(key.id, { device, item, label });
		this.show(key, (s) => voiceView(this.voiceSlot(key.id, s), s.voice, this.held.has(key.id)));
		this.drawn.clear(); // every voice key on that deck may move along
	}

	/** What one voice key shows now: the nets are shared out over every voice key on its deck. */
	voiceSlot(id: string, s: GameState = this.state): VoiceSlot | undefined {
		const me = this.voiceKeys.get(id);
		if (!me) return undefined;
		const items = [...this.voiceKeys.values()].filter((k) => k.device === me.device).map((k) => k.item);
		const slot = assignVoice(items, s.voice, this.voicePage.get(me.device) ?? 0).get(me.item);
		return slot?.kind === "gone" ? { ...slot, label: me.label } : slot;
	}

	/** For a voice key's settings in the Stream Deck app: the nets that can be picked by name, and what the slots on its deck hold. */
	voiceInspector(device: string) {
		const items = [...this.voiceKeys.values()].filter((k) => k.device === device).map((k) => k.item);
		return inspectorInfo(items, this.state.voice, this.voicePage.get(device) ?? 0);
	}

	/** A voice key went down: talk, step the MORE page, Mute comms, or Comms − / +. */
	async pressVoice(id: string): Promise<void> {
		const me = this.voiceKeys.get(id);
		const slot = this.voiceSlot(id);
		if (!me || !slot) return;
		const v = this.state.voice;
		if (slot.kind === "mute") {
			if (!v) return this.flashMessage(id, { label: "VOICE", value: "UPDATE", sub: "7Hills Link 0.18.0", tone: "warn" });
			const ok = await this.feed.post("/v1/voice/deafen", { on: !v.deaf });
			if (!ok) this.flashMessage(id, { label: "VOICE", value: "UPDATE", sub: "7Hills Link 0.18.0", tone: "warn" });
			return;
		}
		if (slot.kind === "comms") {
			if (!v || typeof v.voices !== "number") return this.flashMessage(id, { label: "COMMS", value: "UPDATE", sub: "7Hills Link 0.30.0", tone: "warn" });
			const ok = await this.feed.post("/v1/voice/comms", { step: slot.step });
			if (!ok) this.flashMessage(id, { label: "COMMS", value: "UPDATE", sub: "7Hills Link 0.30.0", tone: "warn" });
			return;
		}
		if (slot.kind === "more") {
			this.voicePage.set(me.device, slot.page + 1);
			return this.redraw();
		}
		if (slot.kind === "ai") return this.pressAi(id);
		if (slot.kind === "active") {
			const a = v?.active;
			if (!v?.on) return;
			if (!a) return this.flashMessage(id, { label: "ACTIVE", value: "UPDATE", sub: "7Hills Link 0.25.0", tone: "warn" });
			if (!a.on || !a.net) return this.flashMessage(id, { label: "ACTIVE", value: a.on ? "NO CHANNEL" : "OFF", sub: a.on ? "none to talk in" : "on in Link › Voice", tone: "off" }, 1500);
			if (slot.what === "talk") return this.talk(id, ACTIVE_NET);
			const ok = await this.feed.post("/v1/voice/active", { step: slot.what === "next" ? 1 : -1 });
			if (!ok) this.flashMessage(id, { label: "ACTIVE", value: "UPDATE", sub: "7Hills Link 0.25.0", tone: "warn" });
			return;
		}
		if (slot.kind !== "net") return;
		const net = slot.net;
		if (!v?.on) return;
		if (!net.can_talk) return this.flashMessage(id, { label: "VOICE", value: "LISTEN ONLY", sub: "your rank listens here", tone: "off" }, 1500);
		if (net.on === false) return this.flashMessage(id, { label: "VOICE", value: "NET OFF", sub: "switch it on in Link", tone: "off" }, 1500);
		this.releaseVoice(id);
		const send = () => void this.feed.post("/v1/voice/ptt", { net: net.id, down: true });
		this.held.set(id, { net: net.id, repeat: setInterval(send, PTT_REPEAT_MS) });
		this.drawn.delete(id);
		const ok = await this.feed.post("/v1/voice/ptt", { net: net.id, down: true });
		if (!ok && this.held.has(id)) {
			this.releaseVoice(id);
			this.flashMessage(id, { label: "VOICE", value: "NOT SENT", sub: "7Hills Link?", tone: "warn" });
		}
	}

	/** A talk key went up, or off the screen while held: stop talking on its net. */
	releaseVoice(id: string): void {
		const h = this.held.get(id);
		if (!h) return;
		clearInterval(h.repeat);
		this.held.delete(id);
		this.drawn.delete(id);
		if (h.ai) void this.feed.post("/v1/ai/key", { down: false });
		else void this.feed.post("/v1/voice/ptt", { net: h.net, down: false });
	}

	/** The AI key went down: 7Hills Link listens while it is held, and asks when it is let go. */
	private async pressAi(id: string): Promise<void> {
		const ai = this.state.voice?.ai;
		if (!ai) return this.flashMessage(id, { label: "7NET AI", value: "UPDATE", sub: "7Hills Link 0.25.0", tone: "warn" });
		if (!ai.allowed || !ai.can_listen || ai.left === 0) return; // the key itself says why
		this.releaseVoice(id);
		const send = () => void this.feed.post("/v1/ai/key", { down: true });
		this.held.set(id, { net: "ai", repeat: setInterval(send, PTT_REPEAT_MS), ai: true });
		this.drawn.delete(id);
		const ok = await this.feed.post("/v1/ai/key", { down: true });
		if (!ok && this.held.has(id)) {
			clearInterval(this.held.get(id)!.repeat);
			this.held.delete(id);
			this.flashMessage(id, { label: "7NET AI", value: "NOT SENT", sub: "7Hills Link 0.25.0?", tone: "warn" });
		}
	}

	// ------------------------------------------------------------ Talk to… and Who's talking

	/** A Talk to… or Who's talking key appeared or got new settings (`custom`: the picked target, JSON). */
	showTalk(key: Drawable, device: string, item: string, custom: unknown): void {
		const had = this.talkKeys.get(key.id);
		this.talkKeys.set(key.id, { device, item, key, target: parseStored(custom) ?? had?.target ?? null, downAt: 0, lastTap: 0 });
		this.show(key, (s) => {
			const me = this.talkKeys.get(key.id);
			if (!me) return { label: "", value: "", tone: "none" };
			if (item === WHO) return whoView(s.voice);
			const mode = item === TALK_HOLD ? "hold" : "pick";
			return talkToView(mode, this.resolve(me.target, s), s.voice, this.held.has(key.id), this.picker.get(device)?.owner === key.id);
		});
		if (item !== WHO && item !== TALK_HOLD) this.prepareTargets();
	}

	/** The picked target as Link shows it now (reachable, talking), else as stored. */
	private resolve(stored: Stored | null, s: GameState = this.state): Target | null {
		if (!stored) return null;
		const now = pickerTargets(s.voice).find((t) => t.net === stored.net);
		return now ?? { kind: stored.kind, id: stored.id, net: stored.net, name: stored.name, ok: stored.kind === "group" ? false : true, why: stored.kind === "group" ? "group gone" : undefined, talking: false };
	}

	/** This deck's 7Hills Deck keys in reading order, for the picker. */
	private deckKeys(device: string): string[] {
		const keys: { id: string; row: number; col: number }[] = [];
		for (const [id, key] of this.targets) {
			if (key.device?.id !== device) continue;
			const c = key.coordinates;
			keys.push({ id, row: c?.row ?? 99, col: c?.column ?? 99 });
		}
		return keys.sort((a, b) => a.row - b.row || a.col - b.col).map((k) => k.id);
	}

	private pickerCells(device: string): { cells: Map<string, PickCell>; shown: Target[]; page: number } | null {
		const p = this.picker.get(device);
		if (!p) return null;
		const keys = this.deckKeys(device).filter((k) => k !== p.owner);
		const lay = pickerLayout(keys, pickerTargets(this.state.voice), p.page);
		p.page = lay.page;
		lay.cells.set(p.owner, { kind: "back" });
		return lay;
	}

	private openPicker(device: string, owner: string, mode: "pick" | "hold"): void {
		this.picker.set(device, { owner, mode, page: 0, at: Date.now() });
		this.redraw();
		this.prepareShown(device);
	}

	private closePicker(device: string): void {
		for (const [id, h] of this.held) if (this.targets.get(id)?.device?.id === device && h.net !== this.talkKeys.get(id)?.target?.net) this.releaseVoice(id);
		this.picker.delete(device);
		this.redraw();
	}

	private closeIdlePickers(): void {
		const now = Date.now();
		for (const [device, p] of this.picker) {
			const holding = [...this.held.keys()].some((id) => this.targets.get(id)?.device?.id === device);
			if (!holding && now - p.at > PICKER_IDLE_MS) this.closePicker(device);
		}
	}

	/** Join the inboxes of the people the picker shows (hold mode), so a press talks at once. */
	private prepareShown(device: string): void {
		const lay = this.pickerCells(device);
		const ids = (lay?.shown ?? []).filter((t) => t.kind === "person" && t.ok).map((t) => t.id);
		if (ids.length && this.picker.get(device)?.mode === "hold") void this.feed.post("/v1/voice/prepare", { ids });
	}

	/** Keep the people picked on Talk to… keys joined in Link. */
	private prepareTargets(): void {
		const ids = [...this.talkKeys.values()].map((k) => k.target).filter((t): t is Stored => !!t && t.kind === "person").map((t) => t.id);
		if (ids.length) void this.feed.post("/v1/voice/prepare", { ids: [...new Set(ids)] });
	}

	/** The picker is open on this key's deck: the press is for the picker. True when handled. */
	async pickerDown(id: string): Promise<boolean> {
		const key = this.targets.get(id);
		const device = key?.device?.id;
		const p = device ? this.picker.get(device) : undefined;
		if (!device || !p) return false;
		p.at = Date.now();
		const lay = this.pickerCells(device)!;
		const c = lay.cells.get(id);
		if (!c || c.kind === "empty" || c.kind === "page") return true;
		if (c.kind === "back") { this.closePicker(device); return true; }
		if (c.kind === "prev" || c.kind === "next") {
			p.page += c.kind === "next" ? 1 : -1;
			this.redraw();
			this.prepareShown(device);
			return true;
		}
		const t = c.t;
		if (!t.ok) { this.flashMessage(id, { label: t.kind === "group" ? "GROUP" : "FRIEND", value: t.name.toUpperCase().slice(0, 14), sub: t.why ?? "can't send", tone: "off" }, 1500); return true; }
		if (p.mode === "pick") {
			const owner = this.talkKeys.get(p.owner);
			if (owner) {
				owner.target = { net: t.net, name: t.name, kind: t.kind, id: t.id };
				void owner.key.setSettings({ item: owner.item, custom: JSON.stringify(owner.target) }).catch(() => undefined);
				if (t.kind === "person") void this.feed.post("/v1/voice/prepare", { ids: [t.id] });
			}
			this.closePicker(device);
			return true;
		}
		await this.talk(id, t.net);
		return true;
	}

	/** A key went up while the picker is open: stop talking from it. True when handled. */
	pickerUp(id: string): boolean {
		const device = this.targets.get(id)?.device?.id;
		if (!device || !this.picker.has(device)) return false;
		if (this.talkKeys.has(id) && this.picker.get(device)!.owner === id) return true;
		this.releaseVoice(id);
		const p = this.picker.get(device);
		if (p) p.at = Date.now();
		return true;
	}

	/** Talk to… key down. */
	async pressTalk(id: string): Promise<void> {
		const me = this.talkKeys.get(id);
		if (!me || me.item === WHO) return;
		const v = this.state.voice;
		const open = this.picker.get(me.device);
		if (open) { this.closePicker(me.device); return; }
		if (!v?.on || !v.contacts) return this.flashMessage(id, { label: "VOICE", value: "UPDATE", sub: "7Hills Link 0.19.0", tone: "warn" });
		if (me.item === TALK_HOLD || !me.target) return this.openPicker(me.device, id, me.item === TALK_HOLD ? "hold" : "pick");
		// Pick mode with a target: a second tap right after a tap opens the picker instead.
		if (Date.now() - me.lastTap < DOUBLE_TAP_MS) { me.lastTap = 0; return this.openPicker(me.device, id, "pick"); }
		me.downAt = Date.now();
		const t = this.resolve(me.target);
		if (!t?.ok) return this.flashMessage(id, { label: "TALK TO", value: "→ " + me.target.name.toUpperCase().slice(0, 12), sub: t?.why ?? "can't send", tone: "off" }, 1500);
		await this.talk(id, t.net);
	}

	/** Talk to… key up. */
	releaseTalk(id: string): void {
		const me = this.talkKeys.get(id);
		if (!me) return;
		if (me.downAt) {
			if (Date.now() - me.downAt < TAP_MS) me.lastTap = Date.now();
			me.downAt = 0;
		}
		this.releaseVoice(id);
	}

	/** Start talking from a key on a net ("group:…", "to:<profile id>", or any net), repeated while held. */
	private async talk(id: string, net: string): Promise<void> {
		this.releaseVoice(id);
		const send = () => void this.feed.post("/v1/voice/ptt", { net, down: true });
		this.held.set(id, { net, repeat: setInterval(send, PTT_REPEAT_MS) });
		this.drawn.delete(id);
		const ok = await this.feed.post("/v1/voice/ptt", { net, down: true });
		if (!ok && this.held.has(id)) {
			this.releaseVoice(id);
			this.flashMessage(id, { label: "VOICE", value: "NOT SENT", sub: "7Hills Link?", tone: "warn" });
		}
	}

	flashMessage(id: string, view: KeyView, ms = 2500): void {
		this.overlays.set(id, { view, until: Date.now() + ms });
	}

	private draw(): void {
		if (!this.live && this.state.live) this.refresh(); // frames stopped
		const now = Date.now();
		const pickers = new Map<string, Map<string, PickCell>>();
		for (const device of this.picker.keys()) pickers.set(device, this.pickerCells(device)?.cells ?? new Map());
		for (const [id, key] of this.targets) {
			const ov = this.overlays.get(id);
			if (ov && ov.until < now) this.overlays.delete(id);
			const pick = key.device?.id ? pickers.get(key.device.id) : undefined;
			const view = ov && ov.until >= now ? ov.view
				: pick ? pickCellView(pick.get(id), this.held.has(id), this.picker.get(key.device.id)!.mode)
					: this.views.get(id)?.(this.state);
			if (!view) continue;
			const svg = renderKey(view, this.phase);
			if (this.drawn.get(id) === svg) continue;
			this.drawn.set(id, svg);
			void key.setImage(svgDataUrl(svg)).catch(() => this.drawn.delete(id));
		}
	}
}

export const hub = new Hub();
