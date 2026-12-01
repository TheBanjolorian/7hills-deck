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

export type KeySettings = JsonObject & { item?: string; custom?: string };
type Drawable = KeyAction<KeySettings>;

const RENDER_MS = 150;
const FLASH_MS = 500;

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
		this.targets.delete(id);
		this.views.delete(id);
		this.drawn.delete(id);
		this.overlays.delete(id);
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
