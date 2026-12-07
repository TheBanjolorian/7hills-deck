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
 * The XL pages without the Voice page: voice talks through 7Hills Link on the PC, which the
 * web page has no way to. The page tiles are numbered again to match.
 */
const kept = DECK_PAGES.filter((p) => !p.cells.some((c) => c?.a === "voice"));
export const PAGES: Page[] = kept.map((p, i) => ({
	...p,
	cells: p.cells.map((c) => (c && c.a === "status" && c.item === "page" ? { ...c, custom: `${p.name} ${i + 1}/${kept.length}` } : c)),
}));
