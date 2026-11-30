import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { extractFromExe, hasService, loadSchema, rootFromSet, SERVICE } from "../src/game/descriptor.js";
import { fakeExe } from "./helpers.js";

test("finds the telemetry schema embedded in the exe", () => {
	const fds = extractFromExe(fakeExe());
	assert.equal(fds.file.length, 1);
	assert.ok(hasService(fds));
	const root = rootFromSet(fds);
	assert.ok(root.lookupService(SERVICE));
	assert.ok(root.lookupType("sc.game.telemetry.v1.VehicleShields").fields.faces.repeated);
});

test("caches the schema and reads the cache next time", () => {
	const exe = fakeExe();
	const cache = fs.mkdtempSync(path.join(os.tmpdir(), "deck-cache-"));
	loadSchema(exe, cache);
	assert.equal(fs.readdirSync(cache).length, 1);
	fs.writeFileSync(exe, "no schema here any more");
	// Same size and time would hit the cache; a rewritten exe does not, so this throws.
	assert.throws(() => loadSchema(exe, cache));
});
