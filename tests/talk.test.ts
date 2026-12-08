import assert from "node:assert/strict";
import { test } from "node:test";
import type { VoiceNet, VoicePayload } from "../src/link/feed.js";
import { pickCellView, pickerLayout, pickerTargets, talkToView, whoView } from "../src/talk.js";

const net = (id: string, type: string, extra: Partial<VoiceNet> = {}): VoiceNet => ({ id, type, label: id, can_talk: true, on: true, talking: [], state: "connected", ...extra });
const voice = (extra: Partial<VoicePayload> = {}): VoicePayload => ({
	on: true, deaf: false, can_send: true, me: false, talkers: [],
	nets: [net("org", "org"), net("group:g1", "group", { label: "online lovers" })],
	contacts: [
		{ id: "z", name: "Zedian", online: true, reachable: false, dnd: true, talking: false },
		{ id: "c", name: "Cennyr", online: false, reachable: true, dnd: false, talking: false },
		{ id: "v", name: "Vexa", online: true, reachable: true, dnd: false, talking: true },
	],
	...extra,
});

test("the picker lists groups first, then friends who can be reached and are online", () => {
	const t = pickerTargets(voice());
	assert.deepEqual(t.map((x) => x.net), ["group:g1", "to:v", "to:c", "to:z"]);
	assert.equal(t[3].ok, false);
	assert.equal(t[3].why, "do not disturb");
	assert.deepEqual(pickerTargets(null), []);
});

test("picker layout: names, then the page key, then ◀ ▶ Back; pages step round", () => {
	const keys = ["k1", "k2", "k3", "k4", "k5", "k6"];
	const targets = pickerTargets(voice());
	const one = pickerLayout(keys, targets, 0);
	assert.equal(one.pages, 2);
	assert.deepEqual(keys.map((k) => one.cells.get(k)!.kind), ["target", "target", "page", "prev", "next", "back"]);
	const two = pickerLayout(keys, targets, 1);
	assert.deepEqual(two.shown.map((t) => t.net), ["to:c", "to:z"]);
	assert.equal(pickerLayout(keys, targets, -1).page, 1);
	const small = pickerLayout(["a", "b"], targets, 0);
	assert.deepEqual(["a", "b"].map((k) => small.cells.get(k)!.kind), ["target", "back"]);
});

test("picker keys: talking in green, can't-send dimmed, sending red", () => {
	const [g, v, , z] = pickerTargets(voice());
	assert.equal(pickCellView({ kind: "target", t: v }, false, "hold").sub, "talking");
	assert.equal(pickCellView({ kind: "target", t: z }, false, "hold").tone, "off");
	assert.equal(pickCellView({ kind: "target", t: g }, true, "hold").tone, "alarm");
	assert.equal(pickCellView({ kind: "target", t: g }, false, "pick").sub, "press to pick");
});

test("Talk to… shows what it talks to and asks for Link 0.19.0", () => {
	const t = pickerTargets(voice())[1];
	assert.equal(talkToView("pick", t, voice(), false, false).value, "→ VEXA");
	assert.equal(talkToView("pick", t, voice(), true, false).tone, "alarm");
	assert.equal(talkToView("pick", null, voice(), false, false).sub, "press to pick");
	assert.equal(talkToView("pick", null, { on: true, deaf: false, nets: [] }, false, false).sub, "Link 0.19.0");
});

test("Who's talking: quiet, the newest talker in the net's color, you sending", () => {
	assert.equal(whoView(voice()).value, "QUIET");
	const v = voice({ talkers: [{ name: "Smilex", net: "org", label: "Org", type: "org" }, { name: "Vexa", net: "party:1", label: "Party", type: "party", color: "#5EC8E0" }] });
	const w = whoView(v);
	assert.equal(w.value, "VEXA");
	assert.equal(w.label, "PARTY +1");
	assert.deepEqual(w.colors?.[1], "#5EC8E0");
	assert.equal(whoView(voice({ me: true })).tone, "alarm");
	assert.equal(whoView(voice({ talkers: [{ name: "Vexa", net: "direct", label: "Direct", type: "direct", from: "v" }] })).label, "TO YOU");
});
