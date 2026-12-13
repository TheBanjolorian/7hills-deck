/**
 * The plugin's keys for the web: 7Net's full-screen deck page draws the same pages with the
 * same code. Bundled into one file (npm run web) that 7Net keeps as lib/deck/deck-core.mjs.
 */
import { PAGES as DECK_PAGES, type Page } from "./profile/layout.js";

export { ACTIONS, navState, STATUS, SWITCHES } from "./catalog.js";
export { cellView } from "./profile/cells.js";
export { COLS, ROWS } from "./profile/layout.js";
export { renderKey } from "./render/key.js";
export { frameFromLive } from "./state/crew.js";
export { Tracker } from "./state/model.js";

/**
 * The XL pages without the Voice and Hangar pages: voice talks through 7Hills Link on the PC, which the
 * web page has no way to. The page tiles are numbered again to match.
 */
// The Hangar page is left out too: the timers reach the keys through 7Hills Link (7Net has its own /timers page).
// 0.7.1: a page that only has a few voice keys (the comms keys on Engineering) stays, with those keys left empty.
const voiceOnly = (p: Page) => p.name === "VOICE";
const kept = DECK_PAGES.filter((p) => !voiceOnly(p) && !p.cells.some((c) => c?.a === "status" && c.item.startsWith("timer.")));
export const PAGES: Page[] = kept.map((p, i) => ({
	...p,
	cells: p.cells.map((c) => (c && c.a === "voice" ? null : c && c.a === "status" && c.item === "page" ? { ...c, custom: `${p.name} ${i + 1}/${kept.length}` } : c)),
}));
