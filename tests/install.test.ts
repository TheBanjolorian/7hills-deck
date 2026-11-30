import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { knownGameExes } from "../src/game/install.js";

test("Link's picked game paths are used when the running game's path is hidden", () => {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), "deck-gj-"));
	const live = path.join(dir, "LIVE", "Bin64", "StarCitizen.exe");
	const ptu = path.join(dir, "PTU", "Bin64", "StarCitizen.exe");
	for (const f of [live, ptu]) {
		fs.mkdirSync(path.dirname(f), { recursive: true });
		fs.writeFileSync(f, "");
	}
	const gj = path.join(dir, "game.json");
	fs.writeFileSync(gj, JSON.stringify({ paths: { LIVE: live, PTU: ptu } }));
	assert.equal(knownGameExes(gj, "PTU")[0], ptu);
	assert.equal(knownGameExes(gj, "LIVE")[0], live);
});
