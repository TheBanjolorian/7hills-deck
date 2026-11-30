import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { JSDOM } from "jsdom";

const dir = new URL("../space.7hills.deck.sdPlugin/ui/", import.meta.url);

function open() {
	const html = readFileSync(new URL("key.html", dir), "utf8").replace(/<script src="[^"]+"><\/script>/g, "");
	const dom = new JSDOM(html, { runScripts: "outside-only" });
	const sent: Record<string, unknown>[] = [];
	class FakeSocket {
		readyState = 0;
		onopen?: () => void;
		onmessage?: (m: { data: string }) => void;
		constructor() {
			setTimeout(() => {
				this.readyState = 1;
				this.onopen?.();
			}, 0);
		}
		send(s: string) {
			sent.push(JSON.parse(s));
		}
	}
	(dom.window as unknown as { WebSocket: unknown }).WebSocket = FakeSocket;
	dom.window.eval(readFileSync(new URL("catalog.js", dir), "utf8"));
	dom.window.eval(readFileSync(new URL("key.js", dir), "utf8"));
	return { dom, sent };
}

for (const asString of [true, false]) {
	test(`inspector saves a choice (actionInfo as ${asString ? "string" : "object"})`, async () => {
		const { dom, sent } = open();
		const info = { action: "space.7hills.deck.status", context: "CTX1", payload: { settings: {} } };
		(dom.window as unknown as { connectElgatoStreamDeckSocket: Function }).connectElgatoStreamDeckSocket("1", "PI1", "registerPropertyInspector", "{}", asString ? JSON.stringify(info) : info);
		await new Promise((r) => setTimeout(r, 5));
		const sel = dom.window.document.getElementById("item") as HTMLSelectElement;
		assert.ok(sel.options.length > 10, "list is filled");
		sel.value = "system.cool";
		sel.dispatchEvent(new dom.window.Event("change"));
		const set = sent.find((m) => m.event === "setSettings") as { context: string; payload: { item: string } };
		assert.ok(sent.some((m) => m.event === "setSettings" && m.context === "PI1"), "sent with the inspector UUID");
		assert.equal(set.context, "PI1");
		assert.equal(set.payload.item, "system.cool");
		const direct = sent.find((m) => m.event === "sendToPlugin" && (m.payload as { setSettings?: unknown }).setSettings) as { payload: { setSettings: { item: string } } };
		assert.equal(direct.payload.setSettings.item, "system.cool");
		assert.equal(dom.window.document.getElementById("saved")!.textContent, "Saved: COOLERS");
	});
}

test("inspector says so when the choice could not be sent", async () => {
	const { dom } = open();
	const info = { action: "space.7hills.deck.action", context: "CTX2", payload: { settings: {} } };
	(dom.window as unknown as { connectElgatoStreamDeckSocket: Function }).connectElgatoStreamDeckSocket("1", "PI2", "registerPropertyInspector", "{}", JSON.stringify(info));
	const sel = dom.window.document.getElementById("item") as HTMLSelectElement;
	// Before the socket opens nothing can be sent.
	(dom.window as unknown as { __sock?: unknown }).__sock = undefined;
	sel.value = sel.options[2].value;
	sel.dispatchEvent(new dom.window.Event("change"));
	assert.match(dom.window.document.getElementById("saved")!.textContent!, /NOT sent/);
});
