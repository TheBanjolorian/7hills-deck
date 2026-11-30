import assert from "node:assert/strict";
import { test } from "node:test";
import { renderKey, wrap } from "../src/render/key.js";

test("long names with a space wrap onto two lines", () => {
	assert.deepEqual(wrap("SABRE FIREBIRD"), ["SABRE", "FIREBIRD"]);
	assert.deepEqual(wrap("GLADIUS PIRATE"), ["GLADIUS", "PIRATE"]);
	assert.deepEqual(wrap("CRITICAL"), ["CRITICAL"]);
	assert.deepEqual(wrap("NO GAME"), ["NO GAME"]);
	const svg = renderKey({ label: "AEGS", value: "SABRE FIREBIRD", sub: "PILOT", tone: "on" });
	assert.match(svg, />SABRE</);
	assert.match(svg, />FIREBIRD</);
});
