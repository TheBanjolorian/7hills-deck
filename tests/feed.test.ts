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
	const seen: { auth?: string; ua?: string; path?: string; body?: string }[] = [];
	const server = http.createServer((req, res) => {
		const hit: (typeof seen)[number] = { auth: req.headers.authorization, ua: req.headers["user-agent"], path: req.url };
		seen.push(hit);
		if (req.headers.authorization !== `Bearer ${key}`) {
			res.writeHead(401).end();
			return;
		}
		if (req.method === "POST") {
			let body = "";
			req.on("data", (c) => (body += c));
			req.on("end", () => {
				hit.body = body;
				res.writeHead(204).end();
			});
			return;
		}
		res.writeHead(200, { "Content-Type": "text/event-stream" });
		const send = (ev: string, data: unknown) => res.write(`event: ${ev}\ndata: ${JSON.stringify(data)}\n\n`);
		send("hello", { api: 1, version: "0.12.0" });
		send("status", { channel: "PTU", telemetry: true, linked: true });
		send("frame", { actor: { state: { locomotion: "ON_FOOT" } } });
		send("view", { party: { id: "p", name: "Nightfall" }, my_ship_id: null });
		send("voice", { on: true, deaf: false, nets: [{ id: "org", type: "org", label: "Org", can_talk: true, on: true, talking: ["Vexa"] }] });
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
	assert.equal(link.seen[0].ua, "7HillsDeck/0.5.0");
	await until(() => f.voice != null);
	assert.deepEqual(f.voice?.nets[0].talking, ["Vexa"]);
	// A talk key: posted to Link with the same key.
	assert.equal(await f.post("/v1/voice/ptt", { net: "org", down: true }), true);
	const ptt = link.seen.find((x) => x.path === "/v1/voice/ptt");
	assert.equal(ptt?.auth, "Bearer k1");
	assert.deepEqual(JSON.parse(ptt?.body ?? "{}"), { net: "org", down: true });
});

test("a newer Link API: old_link", async () => {
	fs.writeFileSync(path.join(dir, "deck.json"), JSON.stringify({ api: 99, port: 1, key: "x" }));
	const f = new LinkFeed();
	stops.push(() => f.stop());
	f.start();
	await until(() => f.state === "old_link");
});
