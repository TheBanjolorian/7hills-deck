import assert from "node:assert/strict";
import { test } from "node:test";
import { byId, linkProblem, STATUS } from "../src/catalog.js";
import type { PartyView } from "../src/link/feed.js";
import { Tracker } from "../src/state/model.js";

const NOW = Date.parse("2026-11-30T21:00:00Z");

/** A party view as 7Net sends it (lib/party-view.ts + device/view route). */
function view(over: Partial<PartyView["ships"] extends (infer S)[] | undefined ? S : never> = {}): PartyView {
	return {
		party: { id: "p1", name: "Nightfall", share_vitals: true },
		me: "me",
		my_ship_id: "AEGS_Idris_P_1",
		players: [
			{ user_id: "me", name: "TheBanjolorian" },
			{ user_id: "pilot", name: "Banjo2" },
			{ user_id: "gun1", name: "Crimson" },
			{ user_id: "gun2", name: "Zedian" },
		],
		ships: [{
			vehicle_id: "AEGS_Idris_P_1", label: "AEGS Idris P", class_name: "AEGS_Idris_P", reported_by: "pilot", parked: false,
			crew_seated: ["pilot", "gun1", "gun2"], crew_aboard: ["me"], updated_at: new Date(NOW - 1000).toISOString(),
			ship: {
				class_name: "AEGS_Idris_P", health: 0.62, master_mode: "scm", spooled: true, gear: "retracted", lights: true,
				shields: { level: 0.54, faces: [0.72, 0.15, 0.4, 0.88] },
				power: { powerplants: true, engines: true, weapons: true, coolers: true, shield_generators: true },
				annunciators: { thr: "major_on", hit: "major_flashing", misl: "nominal" },
				ifcs: { coupled: { enabled: true, active: true } }, hydrogen: 0.64, quantum: 0.31, boost: { reserves: 0.6 },
				weapons: { items: [{ name: "BEHR_LaserCannon_S7_1", powered: true, ready: true }], countermeasures: [{ type: "noise", amount: 18 }, { type: "decoy", amount: 2 }] },
			},
			stations: [
				{ user_id: "pilot", seat_name: "Pilot seat", crew_role: "pilot", weapons: [{ name: "BEHR_LaserCannon_S7_1", powered: true, ready: true }], updated_at: "" },
				{ user_id: "gun1", seat_name: "Turret Left", crew_role: "gunner", weapons: [{ name: "KLWE_LaserRepeater_S4_2", powered: true, ready: true }], updated_at: "" },
				{ user_id: "gun2", seat_name: "Turret Right", crew_role: "gunner", weapons: [{ name: "KLWE_LaserRepeater_S4_3", powered: true, ready: false }, { name: "KLWE_LaserRepeater_S4_4", powered: true, ready: true }], updated_at: "" },
			],
			...over,
		}],
	};
}
const onFoot = { actor: { state: { locomotion: "ACTOR_LOCOMOTION_STATE_ON_FOOT", crew_role: "ACTOR_CREW_ROLE_UNSPECIFIED", seat_name: "" }, vitals: { health: { current: 90, max: 100 } }, environment: { breathable_atmosphere: true } }, weapons: { weapons: [], countermeasures: [] } };
const v = (t: Tracker, id: string) => byId(STATUS, id)!.view(t.state);

test("on foot aboard a party ship: the keys show the ship the pilot reports", () => {
	const t = new Tracker();
	t.update(onFoot, NOW, true, "PTU", view());
	assert.equal(v(t, "ship").value, "IDRIS P");
	assert.equal(v(t, "ship").sub, "SCM · 4 aboard");
	assert.equal(v(t, "hull").value, "62%");
	assert.equal(v(t, "hull").sub, "via Banjo2");
	assert.equal(v(t, "shield.face2").value, "15%");
	assert.match(v(t, "system.thr").sub ?? "", /^CRITICAL/);
	assert.equal(v(t, "chaff").value, "18");
	assert.equal(v(t, "crew").value, "4 ABOARD");
	assert.equal(v(t, "crew").sub, "Nightfall");
});

test("every crewmate's turret, with who reports it; a gun that leaves the list is LOST", () => {
	const t = new Tracker();
	t.update(onFoot, NOW, true, "PTU", view());
	const guns = t.state.guns.filter((g) => g.via);
	assert.deepEqual(guns.map((g) => `${g.via}:${g.state}`), ["Banjo2:ready", "Crimson:ready", "Zedian:inop", "Zedian:ready"]);
	const fewer = view();
	fewer.ships![0].stations![2].weapons = [{ name: "KLWE_LaserRepeater_S4_3", powered: true, ready: true }];
	t.update(onFoot, NOW + 1000, true, "PTU", fewer);
	const zedian = t.state.guns.filter((g) => g.via === "Zedian");
	assert.deepEqual(zedian.map((g) => g.state), ["ready", "lost"]);
	const key = STATUS.find((x) => x.id === `gun.${t.state.guns.indexOf(zedian[1]) + 1}`)!.view(t.state);
	assert.match(key.sub ?? "", /^LOST/);
	assert.equal(key.sub, "LOST · Zedian");
});

test("seated: own values, crew still counted, no 'via'", () => {
	const t = new Tracker();
	const seated = {
		actor: { state: { locomotion: "SEATED", crew_role: "GUNNER", seat_name: "Turret Top" } },
		vehicle: { state: { name: "AEGS_Idris_P_1", class_name: "AEGS_Idris_P", health: 0.6, shields: { level: 0.5, faces: [0.5] }, master_mode: { mode: "VEHICLE_MASTER_MODE_SCM" } } },
		weapons: { weapons: [{ name: "KLWE_LaserRepeater_S4_9", is_powered: true, ready_to_fire: true }], countermeasures: [] },
	};
	t.update(seated, NOW, true, "PTU", view());
	assert.equal(v(t, "hull").sub, undefined);
	assert.equal(v(t, "crew").value, "4 ABOARD");
	assert.equal(t.state.guns[0].via, undefined, "own seat first, from the own frame");
});

test("parked ship: greyed with its age", () => {
	const t = new Tracker();
	t.update(onFoot, NOW, true, "PTU", view({ parked: true, updated_at: new Date(NOW - 120000).toISOString() }));
	assert.equal(v(t, "hull").sub, "parked · 2 min");
	assert.equal(v(t, "hull").tone, "off");
});

test("no party: solo, own data only", () => {
	const t = new Tracker();
	t.update(onFoot, NOW, true, "PTU", { party: null });
	assert.equal(v(t, "crew").value, "SOLO");
	assert.equal(v(t, "ship").value, "ON FOOT");
});

test("7Hills Link missing or refusing: keys say what to do", () => {
	const t = new Tracker();
	t.update(null, NOW, false, null);
	t.state.link = "no_link";
	assert.equal(linkProblem(t.state, "X")!.value, "START LINK");
	t.state.link = "old_link";
	assert.equal(linkProblem(t.state, "X")!.value, "UPDATE");
	t.state.link = "connected";
	assert.equal(linkProblem(t.state, "X"), null);
});

test("frameFromLive: 7Net's stored row reads like a frame from the game", async () => {
	const { frameFromLive } = await import("../src/state/crew.js");
	const row = {
		locomotion: "seated", crew_role: "pilot", seat_name: "Pilot", vehicle_id: "AEGS_Gladius_1",
		vitals: { health: { current: 80, max: 100 } }, environment: { temperature: 21, breathable: true, radiation: 0 },
		ship: { class_name: "AEGS_Gladius", health: 0.9, master_mode: "scm", shields: { level: 0.5, faces: [] }, power: { weapons: true }, annunciators: { cool: "minor_on" }, heading: 90, weapons: { preset_index: 1, preset_name: "All", gimbals_locked: true, items: [], countermeasures: [] } },
	};
	const t = new Tracker();
	t.update(frameFromLive(row) as never, NOW, true, "PTU");
	assert.equal(t.state.ship?.display, "GLADIUS");
	assert.equal(t.state.master, "SCM");
	assert.equal(t.state.systems.cool, "damaged");
	assert.equal(t.state.flight.heading, 90);
	assert.equal(t.state.preset?.name, "All");
	assert.equal(t.state.body?.health, 0.8);
});
