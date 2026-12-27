"""Runs the real deckfeed.py from 7Hills Link with a fake core and a fake 7Net party view."""
import json, os, sys, time
from pathlib import Path
# Path to a 7Hills Link checkout's src folder (default: next to this repo).
sys.path.insert(0, os.environ.get("LINK_SRC", os.path.join(os.path.dirname(__file__), "..", "..", "7hills-link", "src")))
from sevenhills_link import deckfeed

folder = Path(sys.argv[1])
A = "ANNUNCIATOR_STATE_"

class Stream:
    connected = True
    port = 50051
    def peek(self):
        # The member walks around the Idris: no ship in their own frame (Link prints defaults).
        return {"actor": {"state": {"locomotion": "ACTOR_LOCOMOTION_STATE_ON_FOOT", "crew_role": "ACTOR_CREW_ROLE_UNSPECIFIED", "seat_name": ""},
                          "vitals": {"health": {"current": 90.0, "max": 100.0}}, "environment": {"breathable_atmosphere": True}},
                "weapons": {"weapons": [], "countermeasures": []}}

class Prefs:
    def get(self, k): return k == "ship_actions"

class Core:
    stream = Stream(); channel = "PTU"; linked = True; last_upload = time.time(); upload_error = None
    place_only = False; prefs = Prefs(); member = {"handle": "TheBanjolorian"}; token = "7hl_x"
    passphrase = os.environ.get("SMOKE_PASSPHRASE")

VIEW = {
    "party": {"id": "p1", "name": "Nightfall", "share_vitals": True}, "me": "me", "my_ship_id": "AEGS_Idris_P_1",
    "players": [{"user_id": "me", "name": "TheBanjolorian"}, {"user_id": "pilot", "name": "Banjo2"}, {"user_id": "gun1", "name": "Crimson"}, {"user_id": "gun2", "name": "Zedian"}],
    "ships": [{"vehicle_id": "AEGS_Idris_P_1", "label": "AEGS Idris P", "class_name": "AEGS_Idris_P", "reported_by": "pilot", "parked": False,
               "crew_seated": ["pilot", "gun1", "gun2"], "crew_aboard": ["me"], "updated_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
               "ship": {"class_name": "AEGS_Idris_P", "health": 0.62, "master_mode": "scm", "spooled": True, "gear": "retracted", "lights": True,
                        "shields": {"level": 0.54, "faces": [0.72, 0.15, 0.4, 0.88]},
                        "power": {"powerplants": True, "engines": True, "weapons": True, "coolers": True, "shield_generators": True, "shield_emitters": True},
                        "annunciators": {"thr": "major_on", "cool": "minor_on", "hit": "nominal", "misl": "nominal"},
                        "ifcs": {"coupled": {"enabled": True, "active": True}}, "hydrogen": 0.64, "quantum": 0.31, "boost": {"reserves": 0.6},
                        "weapons": {"items": [{"name": "BEHR_LaserCannon_S7_1", "powered": True, "ready": True}], "countermeasures": [{"type": "noise", "amount": 18}, {"type": "decoy", "amount": 2}]}},
               "stations": [
                   {"user_id": "pilot", "seat_name": "Pilot seat", "crew_role": "pilot", "weapons": [{"name": "BEHR_LaserCannon_S7_1", "powered": True, "ready": True}], "updated_at": ""},
                   {"user_id": "gun1", "seat_name": "Turret Left", "crew_role": "gunner", "weapons": [{"name": "KLWE_LaserRepeater_S4_2", "powered": True, "ready": True}], "updated_at": ""},
                   {"user_id": "gun2", "seat_name": "Turret Right", "crew_role": "gunner", "weapons": [{"name": "KLWE_LaserRepeater_S4_3", "powered": True, "ready": False}], "updated_at": ""}]}],
}

f = deckfeed.DeckFeed(Core(), folder=folder, port=0, get_view=lambda token: VIEW)
f.start()
print(json.dumps({"port": f.port}), flush=True)
time.sleep(float(sys.argv[2]) if len(sys.argv) > 2 else 8)
print(json.dumps(f.status()), flush=True)
f.stop()
