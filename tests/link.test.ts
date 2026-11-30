import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { GameLink } from "../src/game/client.js";
import { ACTIONS_KEY, readCfg } from "../src/game/install.js";
import { fakeExe, fakeGame } from "./helpers.js";

process.env.LOCALAPPDATA = fs.mkdtempSync(path.join(os.tmpdir(), "deck-appdata-"));

const until = async (ok: () => boolean, ms = 5000) => {
	const end = Date.now() + ms;
	while (!ok()) {
		if (Date.now() > end) throw new Error("timed out");
		await new Promise((r) => setTimeout(r, 20));
	}
};

const stops: (() => void)[] = [];
after(() => stops.forEach((s) => s()));

test("connects to the game, reads frames and sends an action", async () => {
	const game = await fakeGame(() => "OK");
	const exe = fakeExe();
	const link = new GameLink(async () => exe, () => [1, game.port]); // port 1 refuses: falls through to the real one
	stops.push(game.stop, () => link.stop());
	link.start();
	await until(() => link.live);
	assert.equal(link.status.channel, "PTU");
	assert.equal(link.status.port, game.port);
	assert.equal(link.frame?.vehicle?.state?.class_name, "AEGS_Gladius");
	assert.ok(link.hasHull);
	await until(() => link.status.actions === "available");
	assert.ok(link.available.has("v_deploy_landing_system"));
	assert.equal(await link.trigger("v_deploy_landing_system"), "OK");
	assert.equal(await link.trigger("v_invoke_ping", 800), "OK");
	assert.deepEqual(game.triggered.map((x) => x.action_name), ["v_deploy_landing_system", "v_invoke_ping"]);
	assert.equal(game.triggered[1].hold_ms, 800);
});

test("a game that refuses actions says so and the plugin writes nothing", async () => {
	const game = await fakeGame(() => "FILTERED");
	const exe = fakeExe();
	const userCfg = path.join(path.dirname(path.dirname(exe)), "user.cfg");
	fs.writeFileSync(userCfg, "r_displayinfo = 3\r\n");
	const link = new GameLink(async () => exe, () => [game.port], false);
	stops.push(game.stop, () => link.stop());
	link.start();
	await until(() => link.status.game === "ready");
	assert.equal(await link.trigger("v_lights_on"), "FILTERED");
	assert.equal(readCfg(userCfg)[ACTIONS_KEY], undefined);
});

test("no game running: says so, does not throw", async () => {
	const link = new GameLink(async () => null, () => []);
	stops.push(() => link.stop());
	link.start();
	await until(() => link.status.game === "not_running");
	assert.equal(await link.trigger("v_lights_on"), "NOT_IN_GAME");
});

test("LIVE 4.x without actions: actions-only mode says not supported and does not throw", async () => {
	const exe = fakeExe(true);
	const link = new GameLink(async () => exe, () => [1], false);
	stops.push(() => link.stop());
	link.start();
	await until(() => link.status.actions === "not_supported" && link.status.game === "ready");
	assert.equal(await link.trigger("v_lights_on"), "NOT_SUPPORTED");
});
