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
import { assignVoice, MUTE, voiceView, type VoiceSlot } from "./voice.js";

export type KeySettings = JsonObject & { item?: string; custom?: string };
type Drawable = KeyAction<KeySettings>;

const RENDER_MS = 150;
const FLASH_MS = 500;
/** A held talk key is told to Link again this often; Link lets go when the repeats stop. */
const PTT_REPEAT_MS = 1000;

/** Short texts shown on a key for a moment after a press that did not work. */
export const RESULT_TEXT: Partial<Record<ActionResult, [string, string]>> = {
	NOT_IN_GAME: ["NO GAME", "start Star Citizen"],
	NOT_SUPPORTED: ["5.0 ONLY", "LIVE 4.x has no actions"],
	RESTART_GAME: ["RESTART", "game, actions now on"],
	CFG_DENIED: ["NO ACCESS", "can't write user.cfg"],
	MAP_INACTIVE: ["NOT HERE", "not in this seat"],
	UNKNOWN_ACTION: ["UNKNOWN", "action not in build"],
	FILTERED: ["ACTIONS OFF", "7Hills Link › Settings"],
	FAILED: ["FAILED", ""],
	HOLD_NOT_ALLOWED: ["NO HOLD", ""],
	ERROR: ["ERROR", "see plugin log"],
};

export class Hub {
	readonly feed = new LinkFeed();
	/** Actions only: frames come from 7Hills Link. */
	readonly game = new GameLink(
		() => runningGameExe(() => knownGameExes(path.join(linkDir(), "game.json"), this.feed.status.channel ?? null)),
		undefined,
		false,
	);
	readonly tracker = new Tracker();
	state: GameState = Tracker.empty(null);

	private views = new Map<string, (s: GameState) => KeyView>();
	private targets = new Map<string, Drawable>();
	private drawn = new Map<string, string>();
	private overlays = new Map<string, { view: KeyView; until: number }>();
	private phase = 0;
	/** Voice keys on screen: which deck they are on and what they show (voice.ts). */
	private voiceKeys = new Map<string, { device: string; item: string }>();
	/** The MORE key's page, per deck. */
	private voicePage = new Map<string, number>();
	/** Talk keys held down: the net they talk on, and the repeat. */
	private held = new Map<string, { net: string; repeat: NodeJS.Timeout }>();

	start(): void {
		this.feed.on("change", () => this.refresh());
		this.feed.start();
		this.game.start();
		setInterval(() => this.draw(), RENDER_MS);
		setInterval(() => (this.phase += 1), FLASH_MS);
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
		this.state = s;
	}

	/** Send a ship action to the game. */
	trigger(action: string, holdMs = 0): Promise<ActionResult> {
		return this.game.trigger(action, holdMs);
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
		this.voiceKeys.delete(id);
		this.targets.delete(id);
		this.views.delete(id);
		this.drawn.delete(id);
		this.overlays.delete(id);
	}

	// ------------------------------------------------------------ voice keys

	/** A voice key appeared or got a new setting: it follows the nets in 7Hills Link. */
	showVoice(key: Drawable, device: string, item: string): void {
		this.voiceKeys.set(key.id, { device, item });
		this.show(key, (s) => voiceView(this.voiceSlot(key.id, s), s.voice, this.held.has(key.id)));
		this.drawn.clear(); // every voice key on that deck may move along
	}

	/** What one voice key shows now: the nets are shared out over every voice key on its deck. */
	voiceSlot(id: string, s: GameState = this.state): VoiceSlot | undefined {
		const me = this.voiceKeys.get(id);
		if (!me) return undefined;
		const items = [...this.voiceKeys.values()].filter((k) => k.device === me.device).map((k) => k.item);
		return assignVoice(items, s.voice, this.voicePage.get(me.device) ?? 0).get(me.item);
	}

	/** A voice key went down: talk, step the MORE page, or mute all. */
	async pressVoice(id: string): Promise<void> {
		const me = this.voiceKeys.get(id);
		const slot = this.voiceSlot(id);
		if (!me || !slot) return;
		const v = this.state.voice;
		if (slot.kind === "mute") {
			if (!v) return this.flashMessage(id, { label: "VOICE", value: "UPDATE", sub: "7Hills Link 0.17.2", tone: "warn" });
			const ok = await this.feed.post("/v1/voice/deafen", { on: !v.deaf });
			if (!ok) this.flashMessage(id, { label: "VOICE", value: "UPDATE", sub: "7Hills Link 0.17.2", tone: "warn" });
			return;
		}
		if (slot.kind === "more") {
			this.voicePage.set(me.device, slot.page + 1);
			return this.redraw();
		}
		if (slot.kind !== "net") return;
		const net = slot.net;
		if (!v?.on) return;
		if (!net.can_talk) return this.flashMessage(id, { label: "VOICE", value: "LISTEN ONLY", sub: net.type === "direct" ? "nobody ticked" : "your rank listens here", tone: "off" }, 1500);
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
		void this.feed.post("/v1/voice/ptt", { net: h.net, down: false });
	}

	flashMessage(id: string, view: KeyView, ms = 2500): void {
		this.overlays.set(id, { view, until: Date.now() + ms });
	}

	private draw(): void {
		if (!this.live && this.state.live) this.refresh(); // frames stopped
		const now = Date.now();
		for (const [id, key] of this.targets) {
			const ov = this.overlays.get(id);
			if (ov && ov.until < now) this.overlays.delete(id);
			const view = ov && ov.until >= now ? ov.view : this.views.get(id)?.(this.state);
			if (!view) continue;
			const svg = renderKey(view, this.phase);
			if (this.drawn.get(id) === svg) continue;
			this.drawn.set(id, svg);
			void key.setImage(svgDataUrl(svg)).catch(() => this.drawn.delete(id));
		}
	}
}

export const hub = new Hub();
