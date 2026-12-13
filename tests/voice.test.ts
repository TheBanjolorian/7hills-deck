import assert from "node:assert/strict";
import { test } from "node:test";
import { STATUS } from "../src/catalog.js";
import type { VoiceNet, VoicePayload } from "../src/link/feed.js";
import { assignVoice, inspectorInfo, netItem, ordered, voiceView } from "../src/voice.js";
import { crewOf } from "../src/state/crew.js";
import { demoState } from "../scripts/preview.js";

const net = (id: string, type: string, extra: Partial<VoiceNet> = {}): VoiceNet => ({ id, type, label: id, can_talk: true, on: true, talking: [], state: "connected", ...extra });
const payload = (nets: VoiceNet[], extra: Partial<VoicePayload> = {}): VoicePayload => ({ on: true, deaf: false, nets, ...extra });
const kindOf = (m: Map<string, any>, item: string) => {
	const s = m.get(item);
	return s?.kind === "net" ? s.net.id : s?.kind;
};

test("fixed keys show their net type; slots take the rest in order, home squadron first", () => {
	const v = payload([net("org", "org"), net("sq:b", "squadron"), net("party:1", "party"), net("g:1", "group"), net("sq:a", "squadron", { home: true }), net("leads", "squadron_leads")]);
	assert.deepEqual(ordered(v.nets).map((n) => n.id), ["party:1", "org", "sq:a", "sq:b", "leads", "g:1"]);
	const m = assignVoice(["voice.org", "voice.party", "voice.squad", "voice.slot.1", "voice.slot.2", "voice.slot.3", "voice.slot.4", "voice.slot.5"], v);
	assert.equal(kindOf(m, "voice.org"), "org");
	assert.equal(kindOf(m, "voice.party"), "party:1");
	assert.equal(kindOf(m, "voice.squad"), "none"); // no event squad now: the key stays, dimmed
	assert.deepEqual(["voice.slot.1", "voice.slot.2", "voice.slot.3", "voice.slot.4", "voice.slot.5"].map((i) => kindOf(m, i)), ["sq:a", "sq:b", "leads", "g:1", "empty"]);
});

test("the Ship net: a fixed key on the XL, first among the slots on a deck without one", () => {
	const v = payload([net("org", "org"), net("g:1", "group"), net("ship:1", "ship")]);
	const xl = assignVoice(["voice.ship", "voice.slot.1", "voice.slot.2"], v);
	assert.deepEqual(["voice.ship", "voice.slot.1", "voice.slot.2"].map((i) => kindOf(xl, i)), ["ship:1", "org", "g:1"]);
	const side = assignVoice(["voice.org", "voice.slot.1", "voice.slot.2"], v);
	assert.deepEqual(["voice.org", "voice.slot.1", "voice.slot.2"].map((i) => kindOf(side, i)), ["org", "ship:1", "g:1"]);
	assert.equal(voiceView({ kind: "none", type: "ship" }, v).sub, "not in a ship");
});

test("a deck with only slots shows every net; a new group fills the next free slot", () => {
	const slots = ["voice.slot.1", "voice.slot.2", "voice.slot.3", "voice.slot.4"];
	const before = assignVoice(slots, payload([net("org", "org"), net("g:1", "group")]));
	assert.deepEqual(slots.map((i) => kindOf(before, i)), ["org", "g:1", "empty", "empty"]);
	const after = assignVoice(slots, payload([net("org", "org"), net("g:1", "group"), net("g:2", "group")]));
	assert.deepEqual(slots.map((i) => kindOf(after, i)), ["org", "g:1", "g:2", "empty"]);
});

test("more nets than slots: the last slot turns into MORE and pages through", () => {
	const nets = Array.from({ length: 7 }, (_, i) => net(`g:${i}`, "group"));
	const slots = ["voice.slot.1", "voice.slot.2", "voice.slot.3"];
	const p0 = assignVoice(slots, payload(nets), 0);
	assert.deepEqual(slots.map((i) => kindOf(p0, i)), ["g:0", "g:1", "more"]);
	assert.deepEqual(p0.get("voice.slot.3"), { kind: "more", page: 0, pages: 4, hidden: 5 });
	const p3 = assignVoice(slots, payload(nets), 3);
	assert.deepEqual(slots.map((i) => kindOf(p3, i)), ["g:6", "empty", "more"]);
	const wrap = assignVoice(slots, payload(nets), 4);
	assert.equal(kindOf(wrap, "voice.slot.1"), "g:0");
});

test("how a voice key looks: sending, talking, listen only, off, muted, no voice", () => {
	const v = payload([]);
	assert.equal(voiceView({ kind: "net", net: net("org", "org", { me: true }) }, v).tone, "alarm");
	const talk = voiceView({ kind: "net", net: net("party:1", "party", { talking: ["Vexa", "Zedian"], pan: "left" }) }, v);
	assert.equal(talk.tone, "ok");
	assert.equal(talk.sub, "Vexa +1");
	assert.equal(talk.label, "PARTY · L");
	assert.equal(voiceView({ kind: "net", net: net("sq", "squadron", { can_talk: false }) }, v).sub, "listen only");
	assert.equal(voiceView({ kind: "net", net: net("sq", "squadron", { on: false }) }, v).sub, "off in Link");
	assert.equal(voiceView({ kind: "net", net: net("org", "org") }, v, true).sub, "● SENDING"); // held: instant
	assert.equal(voiceView({ kind: "net", net: net("org", "org") }, payload([], { deaf: true })).sub, "muted");
	assert.equal(voiceView({ kind: "mute" }, payload([], { deaf: true })).value, "MUTED");
	assert.equal(voiceView({ kind: "net", net: net("org", "org") }, null).value, "NO VOICE");
	assert.equal(voiceView({ kind: "net", net: net("org", "org") }, payload([], { on: false })).value, "VOICE OFF");
	assert.equal(voiceView({ kind: "none", type: "party" }, v).sub, "no party");
	const sq = voiceView({ kind: "net", net: net("sq", "squadron", { home: true, label: "Hellcats", color: "#E24B4A" }) }, v);
	assert.equal(sq.label, "SQN ★");
	assert.equal(sq.colors?.[1], "#E24B4A");
});

test("crew keys: everyone aboard but me, seated first, with their guns", () => {
	const got = crewOf({
		party: { id: "p", name: "Nightfall" }, me: "me", my_ship_id: "v1",
		players: [{ user_id: "me", name: "Banjo" }, { user_id: "a", name: "Zedian", seat_name: "turret_left" }, { user_id: "b", name: "Alpha" }],
		ships: [{ vehicle_id: "v1", label: "Carrack", class_name: null, reported_by: "me", ship: null, parked: false, crew_seated: ["me", "a"], crew_aboard: ["b"], updated_at: new Date().toISOString(),
			stations: [{ user_id: "a", seat_name: "turret_left", crew_role: "gunner", weapons: [{ name: "x", powered: true, ready: true }, { name: "y", powered: true, ready: false }], updated_at: "" }] }],
	}, Date.now());
	assert.deepEqual(got?.info.people.map((p) => [p.name, p.seat, p.ready, p.guns]), [["Zedian", "turret_left", 1, 2], ["Alpha", null, 0, 0]]);
	const s = demoState();
	s.crew = got!.info;
	const v = STATUS.find((x) => x.id === "crew.1")!.view(s);
	assert.equal(v.value, "ZEDIAN");
	assert.equal(v.label, "TURRET LEFT");
	assert.equal(v.sub, "1/2 guns ready");
});

test("waypoint arrow: one key that points the way", () => {
	const s = demoState();
	const v = STATUS.find((x) => x.id === "wp.arrow")!.view(s);
	assert.ok(v.glyph && "↑↗→↘↓↙←↖".includes(v.glyph), JSON.stringify(v));
});

test("send keys from People in Link fill the first slots, labelled SEND; there is no Direct key", () => {
	const v = payload([net("sq:a", "squadron", { home: true }), net("send:a1", "send", { label: "Vexa, Zedian" }), net("org", "org")]);
	const m = assignVoice(["voice.org", "voice.slot.1", "voice.slot.2"], v);
	assert.equal(kindOf(m, "voice.slot.1"), "send:a1");
	assert.equal(kindOf(m, "voice.slot.2"), "sq:a");
	const look = voiceView({ kind: "net", net: v.nets[1] }, v, false);
	assert.equal(look.label, "SEND");
	assert.equal(look.value, "VEXA, ZEDIAN");
	assert.ok(!STATUS.some((s: { id: string }) => s.id === "voice.direct"));
});

test("0.6.0: All squads keeps its own key, the active channel and the AI key", () => {
	const all = net("event:all", "send", { label: "All squads", people: 3 });
	const v = payload([net("org", "org"), all, net("sq:a", "squadron")], {
		active: { on: true, net: "sq:a", label: "Hellcats" },
		ai: { allowed: true, can_listen: true, phase: "idle", left: 12, total: 30, error: null },
	});
	const items = ["voice.org", "voice.allsquads", "voice.active.talk", "voice.active.prev", "voice.active.next", "voice.ai", "voice.slot.1", "voice.slot.2"];
	const m = assignVoice(items, v);
	// All squads has its key and takes no net slot.
	assert.equal(kindOf(m, "voice.allsquads"), "event:all");
	assert.deepEqual(["voice.slot.1", "voice.slot.2"].map((i) => kindOf(m, i)), ["sq:a", "empty"]);
	assert.equal(voiceView(m.get("voice.allsquads"), v).sub, "3 squads · hold");
	assert.equal(voiceView(m.get("voice.allsquads"), v, true).sub, "● SENDING");
	// Without All squads set in Link the key stays, dimmed.
	const none = assignVoice(items, payload([net("org", "org")]));
	assert.equal(voiceView(none.get("voice.allsquads"), v).sub, "set it in Link");
	// A deck without the fixed key still gets it in a slot.
	assert.equal(kindOf(assignVoice(["voice.slot.1"], payload([all])), "voice.slot.1"), "event:all");
	// The active channel.
	assert.deepEqual(m.get("voice.active.talk"), { kind: "active", what: "talk" });
	assert.equal(voiceView(m.get("voice.active.talk"), v).value, "HELLCATS");
	assert.equal(voiceView(m.get("voice.active.talk"), v, true).tone, "alarm");
	assert.equal(voiceView(m.get("voice.active.next"), v).value, "NEXT ›");
	assert.equal(voiceView(m.get("voice.active.prev"), v).sub, "HELLCATS");
	assert.equal(voiceView(m.get("voice.active.talk"), payload([], { active: { on: false, net: null, label: null } })).value, "OFF");
	assert.equal(voiceView(m.get("voice.active.talk"), payload([])).sub, "7Hills Link 0.25.0"); // an older Link
	// The AI key: also with Voice off in Link.
	assert.equal(voiceView(m.get("voice.ai"), v).sub, "12 of 30 left");
	assert.equal(voiceView(m.get("voice.ai"), v, true).value, "LISTENING");
	const off = payload([], { on: false, ai: { allowed: true, can_listen: true, phase: "thinking", left: 3, total: 30, error: null } });
	assert.equal(voiceView(m.get("voice.ai"), off).value, "THINKING");
	assert.equal(voiceView(m.get("voice.ai"), payload([], { ai: { allowed: false, can_listen: true, phase: "idle", left: null, total: null, error: "Member and up" } })).sub, "Member and up");
	assert.equal(voiceView(m.get("voice.ai"), payload([])).value, "UPDATE");
});

test("0.6.1: Squadron Leads has a key of its own, and a net picked by name keeps its key", () => {
	const v = payload([net("org", "org"), net("squadron_leads", "squadron_leads", { label: "Squadron Leads" }), net("sq:a", "squadron", { label: "Hellcats" }), net("g:1", "group", { label: "Miners" }), net("party:1", "party")]);
	const items = ["voice.sqnleads", netItem("g:1"), netItem("g:9"), "voice.net", "voice.slot.1", "voice.slot.2", "voice.slot.3"];
	const m = assignVoice(items, v);
	assert.equal(kindOf(m, "voice.sqnleads"), "squadron_leads");
	assert.equal(kindOf(m, netItem("g:1")), "g:1");
	// Neither takes a net slot.
	assert.deepEqual(["voice.slot.1", "voice.slot.2", "voice.slot.3"].map((i) => kindOf(m, i)), ["party:1", "org", "sq:a"]);
	// A picked net the member is not in now: the name stays, dimmed.
	assert.deepEqual(m.get(netItem("g:9")), { kind: "gone", id: "g:9" });
	assert.equal(voiceView({ kind: "gone", id: "g:9", label: "Salvage crew" }, v).value, "SALVAGE CREW");
	assert.equal(voiceView({ kind: "gone", id: "g:9", label: "Salvage crew" }, v).sub, "not in it now");
	assert.equal(voiceView(m.get("voice.net"), v).value, "PICK A NET");
	assert.equal(voiceView({ kind: "none", type: "squadron_leads" }, v).sub, "not a lead");
	// The key's settings: nets that keep their id, by name; and what each slot holds.
	const info = inspectorInfo(items, v);
	assert.deepEqual(info.nets.map((n) => n.id).sort(), ["g:1", "org", "sq:a", "squadron_leads"]);
	assert.deepEqual(info.nets.find((n) => n.id === "sq:a"), { id: "sq:a", label: "Hellcats", kind: "squadron" });
	assert.ok(!info.nets.some((n) => n.id === "party:1"), "a party's net changes with each party");
	assert.deepEqual(info.slots, { "voice.slot.1": "party:1", "voice.slot.2": "org", "voice.slot.3": "Hellcats" });
});

test("0.7.1: Comms − and + keys show the comms level; Mute comms goes red while muted", () => {
	const slots = assignVoice(["voice.comms.down", "voice.comms.up", "voice.mute"], payload([], { voices: 0.9 } as Partial<VoicePayload>));
	assert.deepEqual(slots.get("voice.comms.down"), { kind: "comms", step: -1 });
	assert.deepEqual(slots.get("voice.comms.up"), { kind: "comms", step: 1 });
	const up = voiceView(slots.get("voice.comms.up"), payload([], { voices: 0.9 } as Partial<VoicePayload>));
	assert.equal(up.value, "COMMS +");
	assert.equal(up.sub, "level 90");
	assert.equal(voiceView({ kind: "comms", step: -1 }, payload([])).sub, "7Hills Link 0.30.0");   // an older Link has no level
	assert.equal(voiceView({ kind: "mute" }, payload([], { deaf: true })).tone, "alarm");
	assert.equal(voiceView({ kind: "mute" }, payload([])).label, "COMMS");
});
