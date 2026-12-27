import assert from "node:assert/strict";
import { after, test } from "node:test";
import { Hub } from "../src/hub.js";
import { fakeExe, fakeGame } from "./helpers.js";

const stops: (() => void)[] = [];
after(() => stops.forEach((s) => s()));

test("ship actions use the passphrase from 7Hills Link, only while Ship actions are on there", async () => {
	const game = await fakeGame(() => "OK", undefined, () => "right");
	const exe = fakeExe();
	const hub = new Hub();
	Object.assign(hub.game, { findExe: async () => exe, ports: () => [game.port] });
	stops.push(game.stop, () => hub.game.stop());
	hub.game.start();
	const end = Date.now() + 5000;
	while (hub.game.status.game !== "ready") {
		if (Date.now() > end) throw new Error("timed out");
		await new Promise((r) => setTimeout(r, 20));
	}

	hub.feed.state = "no_link";
	assert.equal(await hub.trigger("v_lights_on"), "NO_LINK");

	// Off in Link's settings: Link gives no passphrase.
	hub.feed.state = "connected";
	hub.feed.status = { ship_actions: false, game_passphrase: null };
	assert.equal(await hub.trigger("v_lights_on"), "FILTERED");
	// On, but not from this seat: Link still lists the passphrase, the plugin leaves it alone.
	hub.feed.status = { ship_actions: false, game_passphrase: "right" };
	assert.equal(await hub.trigger("v_lights_on"), "FILTERED");
	// On in a Link that hands over no passphrase.
	hub.feed.status = { ship_actions: true };
	assert.equal(await hub.trigger("v_lights_on"), "PASSPHRASE_NEEDED");
	assert.equal(game.triggered.length, 0);

	hub.feed.status = { ship_actions: true, game_passphrase: "right" };
	assert.equal(await hub.trigger("v_lights_on"), "OK");
	assert.equal(game.triggered.length, 1);
});
