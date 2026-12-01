import assert from "node:assert/strict";
import { test } from "node:test";
import { ACTIONS, byId, STATUS, SWITCHES } from "../src/catalog.js";
import { renderKey } from "../src/render/key.js";
import { gunName, shipName, Tracker } from "../src/state/model.js";

const PFX = "ANNUNCIATOR_STATE_";
function frame(over: { vehicle?: any; weapons?: any; actor?: any } = {}) {
	return {
		actor: { state: { locomotion: "SEATED", crew_role: "PILOT", seat_name: "AEGS_Idris_P_Seat_Pilot" }, vitals: { health: { current: 80, max: 100 } }, environment: { breathable_atmosphere: true }, ...over.actor },
		vehicle: {
			state: {
				name: "AEGS_Idris_P_878450981843", class_name: "AEGS_Idris_P",
				master_mode: { mode: "VEHICLE_MASTER_MODE_SCM", spooled: true },
				shields: { level: 0.54, faces: [0.72, 0.15, 0.4, 0.88] }, health: 0.62,
				power: { powerplants: true, engines: true, weapons: true, coolers: true, shield_generators: true, shield_emitters: true },
				annunciators: {}, flight: { state: { gear: "RETRACTED" }, settings: { ifcs_coupled: { enabled: true, active: true } }, instruments: { hydrogen_fuel: 0.64, quantum_fuel: 0.31 } },
				...over.vehicle,
			},
		},
		weapons: over.weapons ?? {
			weapons: [
				{ name: "KLWE_LaserRepeater_S3_111", is_powered: true, ready_to_fire: true },
				{ name: "BEHR_BallisticGatling_S3_222", is_powered: true, ready_to_fire: true },
			],
			countermeasures: [{ type: "NOISE", amount: 18 }, { type: "DECOY", amount: 2 }],
		},
	};
}
const view = (t: Tracker, id: string) => byId(STATUS, id)!.view(t.state);

test("names: ship and gun class names become readable", () => {
	assert.deepEqual(shipName("AEGS_Idris_P"), { maker: "AEGS", display: "IDRIS P" });
	assert.deepEqual(gunName("KLWE_LaserRepeater_S3_1234567"), { maker: "KLWE", size: "S3", label: "LASER REPEATER", key: "KLWE_LaserRepeater_S3" });
});

test("ship key shows ship, mode and role", () => {
	const t = new Tracker();
	t.update(frame(), 0, true, "PTU");
	const v = view(t, "ship");
	assert.equal(v.value, "IDRIS P");
	assert.equal(v.sub, "SCM · PILOT");
});

test("NAV and SCM", () => {
	const t = new Tracker();
	t.update(frame({ vehicle: { master_mode: { mode: "VEHICLE_MASTER_MODE_NAVIGATION" } } }), 0, true, "PTU");
	assert.equal(view(t, "mode").value, "NAV");
	assert.equal(view(t, "shield.total").value, "NAV", "shield keys go quiet in NAV");
	t.update(frame(), 100, true, "PTU");
	assert.equal(view(t, "mode").value, "SCM");
	assert.equal(view(t, "shield.total").value, "54%");
});

test("four shield faces, and the side taking fire", () => {
	const t = new Tracker();
	t.update(frame(), 0, true, "PTU");
	t.update(frame({ vehicle: { shields: { level: 0.4, faces: [0.72, 0.02, 0.4, 0.88] } } }), 1000, true, "PTU");
	assert.equal(view(t, "shield.face2").value, "2%");
	assert.equal(view(t, "shield.face2").tone, "alarm");
	assert.equal(t.state.hitFace, 1);
	assert.equal(view(t, "shield.hitside").value, "#2");
});

test("a system that loses power right after a hit is OFFLINE, one switched off is OFF", () => {
	const t = new Tracker();
	t.update(frame(), 0, true, "PTU");
	// Hit, and the shield generator drops.
	const hit = frame({ vehicle: { annunciators: { hit: `${PFX}MAJOR_ON`, shld: `${PFX}MAJOR_FLASHING` }, power: { powerplants: true, engines: true, weapons: true, coolers: true, shield_emitters: true } } });
	t.update(hit, 1000, true, "PTU");
	assert.match(view(t, "power.shield_generators").sub ?? "", /^OFFLINE/);
	assert.match(view(t, "system.shld").sub ?? "", /^CRITICAL/);
	// Much later, the pilot switches weapons off by hand: just OFF.
	const calm = frame({ vehicle: { power: { powerplants: true, engines: true, coolers: true, shield_emitters: true } } });
	t.update(calm, 20000, true, "PTU");
	assert.match(view(t, "power.weapons").sub ?? "", /^OFF$/);
	assert.match(view(t, "power.shield_generators").sub ?? "", /^OFFLINE/, "stays offline until it comes back");
});

test("guns: INOP after 3 s not ready, LOST when gone", () => {
	const t = new Tracker();
	t.update(frame(), 0, true, "PTU");
	const notReady = { weapons: [{ name: "KLWE_LaserRepeater_S3_111", is_powered: true, ready_to_fire: false }, { name: "BEHR_BallisticGatling_S3_222", is_powered: true, ready_to_fire: true }] };
	t.update(frame({ weapons: notReady }), 1000, true, "PTU");
	assert.match(view(t, "gun.1").sub ?? "", /^READY/, "short recharge is not INOP");
	t.update(frame({ weapons: notReady }), 4500, true, "PTU");
	assert.match(view(t, "gun.1").sub ?? "", /^INOP/);
	t.update(frame({ weapons: { weapons: [{ name: "KLWE_LaserRepeater_S3_111", is_powered: true, ready_to_fire: true }] } }), 5000, true, "PTU");
	assert.match(view(t, "gun.2").sub ?? "", /^LOST/);
	assert.equal(view(t, "gun.2").label, "S3 GATLING");
});

test("countermeasures: noise is chaff, decoys are flares", () => {
	const t = new Tracker();
	t.update(frame(), 0, true, "PTU");
	assert.equal(view(t, "chaff").value, "18");
	assert.equal(view(t, "flares").sub, "BINGO");
});

test("a new ship forgets the old one's guns and offline systems", () => {
	const t = new Tracker();
	t.update(frame(), 0, true, "PTU");
	t.update(frame({ vehicle: { name: "AEGS_Gladius_1", class_name: "AEGS_Gladius" }, weapons: { weapons: [{ name: "KLWE_LaserRepeater_S3_9", is_powered: true, ready_to_fire: true }] } }), 100, true, "PTU");
	assert.equal(t.state.guns.length, 1);
});

test("4.x without hull and shield fields shows 5.0 ONLY, not 0%", () => {
	const t = new Tracker({ hasHull: false });
	const f = frame();
	delete (f.vehicle.state as any).shields;
	delete (f.vehicle.state as any).health;
	delete (f.vehicle.state as any).master_mode;
	t.update(f, 0, true, "LIVE");
	assert.equal(view(t, "hull").sub, "5.0 ONLY");
	assert.equal(view(t, "mode").sub, "5.0 ONLY");
});

test("on foot: body keys, no ship", () => {
	const t = new Tracker();
	const f: any = frame({ actor: { state: { locomotion: "ON_FOOT" }, environment: { breathable_atmosphere: false, external_temperature: -41 } } });
	delete f.vehicle;
	f.weapons = undefined;
	t.update(f, 0, true, "PTU");
	assert.equal(view(t, "ship").value, "ON FOOT");
	assert.equal(view(t, "env.air").value, "NO AIR");
	assert.equal(view(t, "body.health").value, "80%");
});

test("no game: every key says so", () => {
	const t = new Tracker();
	t.update(null, 0, false, null);
	assert.equal(view(t, "ship").value, "NO GAME");
});

test("switches read the game's state; every key draws", () => {
	const t = new Tracker();
	t.update(frame(), 0, true, "PTU");
	assert.equal(byId(SWITCHES, "mode")!.read(t.state), true);
	assert.equal(byId(SWITCHES, "gear")!.read(t.state), false);
	assert.equal(byId(SWITCHES, "decoupled")!.read(t.state), false);
	for (const s of STATUS) assert.ok(renderKey(s.view(t.state)).startsWith("<svg"), s.id);
	assert.ok(renderKey({ label: "SHIELDS", value: "54%", tone: "warn", cross: { values: [0.7, 0.1, 0.4, 0.9], hit: 1 } }).includes('stroke="#FF6B6E"'));
	assert.ok(renderKey({ label: "WEAPONS", value: "ON", tone: "on", segs: { n: 3, max: 4 } }).match(/<rect/g)!.length >= 5);
	assert.equal(new Set(ACTIONS.map((a) => a.id)).size, ACTIONS.length);
});
