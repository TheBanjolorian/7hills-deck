// End-to-end check: the real 7Hills Link feed (deckfeed.py, fake core and party view),
// a fake game for actions (gRPC), the built plugin, and a pretend Stream Deck app.
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { WebSocketServer } from "ws";
import { fakeExe, fakeGame } from "../tests/helpers.js";

const outDir = process.argv[2] ?? "/tmp/deck-smoke";
fs.mkdirSync(outDir, { recursive: true });
const A = "ANNUNCIATOR_STATE_";
let t = 0;
/** The fake game requires it; the plugin only gets it through Link's real deckfeed.py. */
const PASSPHRASE = "smoke-passphrase";
const game = await fakeGame(() => "OK", () => {
	t++;
	return {
		vehicle: { state: {
			name: "AEGS_Idris_P_878450981843", class_name: "AEGS_Idris_P",
			master_mode: { mode: "VEHICLE_MASTER_MODE_SCM", spooled: true },
			shields: { level: 0.54, faces: [0.72, t > 10 ? 0.15 : 0.6, 0.4, 0.88] }, health: 0.62,
			power: { powerplants: true, engines: true, weapons: true, coolers: true, life_support: true, shield_emitters: true, shield_generators: t < 10 },
			annunciators: { thr: `${A}MAJOR_ON`, cool: `${A}MINOR_ON`, hit: t > 8 ? `${A}MAJOR_FLASHING` : `${A}NOMINAL`, misl: `${A}MINOR_FLASHING` },
			flight: { state: { gear: "RETRACTED" }, settings: { ifcs_coupled: { enabled: true, active: true } }, instruments: { hydrogen_fuel: 0.64, quantum_fuel: 0.31, boost: { reserves: 0.6 } } },
		} },
		weapons: { weapons: [{ name: "KLWE_LaserRepeater_S3_1", is_powered: true, ready_to_fire: true }, { name: "BEHR_BallisticGatling_S3_2", is_powered: true, ready_to_fire: true }], countermeasures: [{ type: "NOISE", amount: 18 }, { type: "DECOY", amount: 2 }] },
		actor: { state: { locomotion: "SEATED", crew_role: "PILOT" }, vitals: { health: { current: 78, max: 100 } }, environment: { breathable_atmosphere: true } },
	};
}, () => PASSPHRASE);
const exe = fakeExe();
const linkDir = fs.mkdtempSync(path.join(os.tmpdir(), "deck-linkdir-"));
const stub = spawn("python3", [path.resolve("scripts/link_stub.py"), linkDir, "9"], { env: { ...process.env, SMOKE_PASSPHRASE: PASSPHRASE }, stdio: ["ignore", "pipe", "inherit"] });
let stubOut = "";
stub.stdout.on("data", (d) => (stubOut += d));
while (!fs.existsSync(path.join(linkDir, "deck.json"))) await new Promise((r) => setTimeout(r, 50));
fs.writeFileSync(path.join(path.dirname(path.dirname(exe)), "user.cfg"), `grpc.client.server.port = ${game.port}\r\n`);

const keys: [string, string, object][] = [
	["space.7hills.deck.status", "ship", { item: "ship" }],
	["space.7hills.deck.status", "crew", { item: "crew" }],
	["space.7hills.deck.status", "gun2", { item: "gun.2" }],
	["space.7hills.deck.status", "gun3", { item: "gun.3" }],
	["space.7hills.deck.status", "mode", { item: "mode" }],
	["space.7hills.deck.status", "cross", { item: "shield.cross" }],
	["space.7hills.deck.status", "face2", { item: "shield.face2" }],
	["space.7hills.deck.status", "hull", { item: "hull" }],
	["space.7hills.deck.status", "shieldgen", { item: "power.shield_generators" }],
	["space.7hills.deck.status", "thr", { item: "system.thr" }],
	["space.7hills.deck.status", "missile", { item: "missile" }],
	["space.7hills.deck.status", "caution", { item: "caution" }],
	["space.7hills.deck.status", "gun1", { item: "gun.1" }],
	["space.7hills.deck.status", "flares", { item: "flares" }],
	["space.7hills.deck.switch", "gear", { item: "gear" }],
	["space.7hills.deck.switch", "modesw", { item: "mode" }],
	["space.7hills.deck.action", "eject", { item: "eject" }],
];
const wss = new WebSocketServer({ port: 0 });
const port = (wss.address() as { port: number }).port;
const got: any[] = [];
wss.on("connection", (ws) => {
	ws.on("message", (raw) => {
		const m = JSON.parse(String(raw));
		got.push(m);
		if (m.event !== "registerPlugin") return;
		keys.forEach(([action, ctx, settings], i) => ws.send(JSON.stringify({ event: "willAppear", action, context: ctx, device: "d", payload: { controller: "Keypad", coordinates: { column: i % 8, row: Math.floor(i / 8) }, isInMultiAction: false, settings } })));
		setTimeout(() => ws.send(JSON.stringify({ event: "keyDown", action: "space.7hills.deck.switch", context: "gear", device: "d", payload: { controller: "Keypad", coordinates: { column: 3, row: 1 }, isInMultiAction: false, settings: { item: "gear" } } })), 2500);
	});
});
const info = { application: { font: "x", language: "en", platform: "windows", platformVersion: "10", version: "7.1.0" }, colors: {}, devicePixelRatio: 2, devices: [{ id: "d", name: "XL", size: { columns: 8, rows: 4 }, type: 2 }], plugin: { uuid: "space.7hills.deck", version: "0.1.0.0" } };
const child = spawn(process.execPath, ["bin/plugin.js", "-port", String(port), "-pluginUUID", "space.7hills.deck", "-registerEvent", "registerPlugin", "-info", JSON.stringify(info)], {
	cwd: path.resolve("space.7hills.deck.sdPlugin"),
	env: { ...process.env, SEVENHILLS_SC_EXE: exe, SEVENHILLS_LINK_DIR: linkDir, LOCALAPPDATA: fs.mkdtempSync(path.join(os.tmpdir(), "deck-la-")) },
	stdio: "inherit",
});
await new Promise((r) => setTimeout(r, 5000));
child.kill();
await new Promise((r) => stub.on("exit", r));
console.log("link said:", stubOut.trim().split("\n").pop());
wss.close();
game.stop();
for (const [, ctx] of keys) {
	const last = got.filter((m) => m.event === "setImage" && m.context === ctx).pop();
	const svg = last ? decodeURIComponent(last.payload.image.split(",")[1]) : "";
	fs.writeFileSync(path.join(outDir, `${ctx}.svg`), svg);
	console.log(ctx.padEnd(10), (svg.match(/>([^<]+)<\/text>/g) ?? []).map((x) => x.slice(1, -7)).join(" | "));
}
console.log("game got:", game.triggered.map((x) => x.action_name).join(", ") || "(nothing)");
process.exit(0);
