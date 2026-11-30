/**
 * Shared state for all keys: the game link, the derived state, and drawing keys only when
 * their picture changes.
 */
import type { KeyAction } from "@elgato/streamdeck";
import type { JsonObject } from "@elgato/utils";
import { GameLink, type ActionResult } from "./game/client.js";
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
	FILTERED: ["BLOCKED", "game refused"],
	FAILED: ["FAILED", ""],
	HOLD_NOT_ALLOWED: ["NO HOLD", ""],
	ERROR: ["ERROR", "see plugin log"],
};

export class Hub {
	readonly link = new GameLink();
	readonly tracker = new Tracker();
	state: GameState = Tracker.empty(null);

	private views = new Map<string, (s: GameState) => KeyView>();
	private targets = new Map<string, Drawable>();
	private drawn = new Map<string, string>();
	private overlays = new Map<string, { view: KeyView; until: number }>();
	private phase = 0;

	start(): void {
		this.link.on("frame", () => this.refresh());
		this.link.on("status", () => this.refresh());
		this.link.start();
		setInterval(() => this.draw(), RENDER_MS);
		setInterval(() => (this.phase += 1), FLASH_MS);
	}

	private refresh(): void {
		this.tracker.setOptions({ hasHull: this.link.hasHull });
		this.state = this.tracker.update(this.link.frame, Date.now(), this.link.live, this.link.install?.channel ?? null);
	}

	/** Register what a visible key shows. */
	show(key: Drawable, view: (s: GameState) => KeyView): void {
		this.targets.set(key.id, key);
		this.views.set(key.id, view);
		this.drawn.delete(key.id);
	}

	hide(id: string): void {
		this.targets.delete(id);
		this.views.delete(id);
		this.drawn.delete(id);
		this.overlays.delete(id);
	}

	/** Show a message on one key for a while (press results). */
	flashMessage(id: string, view: KeyView, ms = 2500): void {
		this.overlays.set(id, { view, until: Date.now() + ms });
	}

	private draw(): void {
		if (!this.link.live && this.state.live) this.refresh(); // frames stopped: go to "no game"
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
