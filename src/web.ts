/**
 * The plugin's keys for the web: 7Net's full-screen deck page draws the same pages with the
 * same code. Bundled into one file (npm run web) that 7Net keeps as lib/deck/deck-core.mjs.
 */
export { ACTIONS, navState, STATUS, SWITCHES } from "./catalog.js";
export { cellView } from "./profile/cells.js";
export { COLS, PAGES, ROWS } from "./profile/layout.js";
export { renderKey } from "./render/key.js";
export { frameFromLive } from "./state/crew.js";
export { Tracker } from "./state/model.js";
