import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { LinkFeed, SseParser } from "../src/link/feed.js";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "deck-link-"));
process.env.SEVENHILLS_LINK_DIR = dir;

const until = async (ok: () => boolean, ms = 5000) => {
	const end = Date.now() + ms;
	while (!ok()) {
		if (Date.now() > end) throw new Error("timed out");
		await new Promise((r) => setTimeout(r, 20));
	}
};

/** Stand-in for 7Hills Link's deckfeed.py. */
function fakeLink(key: string) {
	const seen: { auth?: string; ua?: string }[] = [];
	const server = http.createServer((req, res) => {
		seen.push({ auth: req.headers.authorization, ua: req.headers["user-agent"] });
		if (req.headers.authorization !== `Bearer ${key}`) {
			res.writeHead(401).end();
			return;
		}
		res.writeHead(200, { "Content-Type": "text/event-stream" });
		const send = (ev: string, data: unknown) => res.write(`event: ${ev}\ndata: ${JSON.stringify(data)}\n\n`);
		send("hello", { api: 1, version: "0.12.0" });
		send("status", { channel: "PTU", telemetry: true, linked: true });
		send("frame", { actor: { state: { locomotion: "ON_FOOT" } } });
		send("view", { party: { id: "p", name: "Nightfall" }, my_ship_id: null });
	});
	return new Promise<{ port: number; seen: typeof seen; close: () => void }>((resolve) =>
		server.listen(0, "127.0.0.1", () => resolve({ port: (server.address() as any).port, seen, close: () => server.closeAllConnections?.() ?? server.close() })),
	);
}

const stops: (() => void)[] = [];
after(() => stops.forEach((s) => s()));

test("parses server-sent events across chunks", () => {
	const got: [string, string][] = [];
	const p = new SseParser((e, d) => got.push([e, d]));
	p.push("event: status\ndata: {\"a\"");
	p.push(":1}\n\n: keepalive\n\nevent: frame\r\ndata: null\r\n\r\n");
	assert.deepEqual(got, [["status", '{"a":1}'], ["frame", "null"]]);
});

test("no deck.json: no_link", async () => {
	const f = new LinkFeed();
	stops.push(() => f.stop());
	f.start();
	await until(() => f.state === "no_link");
});

test("reads deck.json, sends the key, gets status, frame and view", async () => {
	const link = await fakeLink("k1");
	stops.push(link.close);
	fs.writeFileSync(path.join(dir, "deck.json"), JSON.stringify({ api: 1, port: link.port, key: "k1" }));
	const f = new LinkFeed();
	stops.push(() => f.stop());
	f.start();
	await until(() => f.state === "connected" && f.view != null && f.frame != null);
	assert.equal(f.status.channel, "PTU");
	assert.equal(f.view?.party?.name, "Nightfall");
	assert.equal(link.seen[0].ua, "7HillsDeck/0.2.4");
});

test("a newer Link API: old_link", async () => {
	fs.writeFileSync(path.join(dir, "deck.json"), JSON.stringify({ api: 99, port: 1, key: "x" }));
	const f = new LinkFeed();
	stops.push(() => f.stop());
	f.start();
	await until(() => f.state === "old_link");
});
