# 7Hills Deck

Stream Deck plugin for Star Citizen. It reads [7Hills Link](https://github.com/TheBanjolorian/7hills-link)
on the same PC and turns it into keys: your own ship and body, and, in a party, the ship your
crew is in, the same as the party page on 7hills.space. Ship switches always show what the
game really has.

## Install

1. Install and run **7Hills Link** (0.12.0 or later) with **Feed my Stream Deck** on (the
   default). It switches the game's telemetry on and links the PC to 7Net.
2. Double-click `space.7hills.deck.streamDeckPlugin` (Stream Deck 7.1 or later, Windows).
3. Drag **Status**, **Ship switch** or **Game action** from the "7Hills Deck" category onto a key
   and pick what it shows or does.

For keys that act in the game (5.0), turn on **Ship actions** in 7Hills Link → Settings →
Stream Deck and restart the game once. Until then those keys say **ACTIONS OFF**.

## Keys

| Key | What it does |
|---|---|
| Status | One live value: ship and role, NAV/SCM, shields (total, 4 faces, shield cross, side taking fire), hull, missile, hit, master caution, chaff and flares, damage per system, power per system (OFFLINE when knocked out by a hit), each gun (READY / INOP / LOST), fuel, boost, speed, gear, body (health, oxygen, thirst, hunger, heart, temperature, air, radiation, gravity). |
| Ship switch | NAV/SCM, gear, decoupled, VTOL, G-safe, prox assist, power, shields, weapons, thrusters, lights, doors locked/open, ports, night vision. Shows the game's state; a press sends the opposite as an absolute command, never a blind toggle. |
| Game action | Quantum, ATC, docking, ping (hold), hail, seat modes (scan, mining, salvage…), remote turrets, mobiGlas, starmap, flashlight, visor wipe, emotes, eject / emergency exit / self destruct (hold to confirm), or any action name the game lists. |

Since 0.3.0 a state key carries the part's name as its big text and its state as its color:
green good, amber damaged or low, red critical, knocked out or alarm, gray off. Info keys (ship,
crew, speed, waypoints) are dark blue.

## The 7Hills Engineering profile

Seven pages for a Stream Deck XL, offered by Stream Deck when the plugin is installed (or
double-click `7Hills Engineering.streamDeckProfile` from the release). Each page starts with a
page tile that names it, shows which page of seven it is, and turns red when something on
another page needs you (a system knocked out, a missile inbound).

| Page | What is on it |
|---|---|
| Engineering | Ship health, systems summary, ship, crew, hull, prox, boost, the seven damage lights, G-meter, guns 1–4, countermeasures, fuel, doors |
| Power | Power x/9, NAV/SCM, power switches, the nine power groups, the four shield sides, weapon preset, gimbals, cruise |
| Combat | Threat, last hit (side and seconds ago), shield cross, shields, hull, missile, countermeasures, guns 1–6, preset, prox, ping, guns and scan mode, NAV/SCM, eject |
| Power bars | Supply and demand in bars, each power plant, the most bars each group can take, lit when the group is on. From the ship's stock fit in 7Net's game data: the game does not report where the pips are set. |
| Shields | Total, hull, last hit, NAV/SCM, generators and emitters, and the four sides as a cross around the ship |
| Waypoint | Eight arrows around the distance: the one to turn to lights (green on course, amber turn, red behind you), all green within 200 m. Name, previous / next, distance, ETA at your speed, heading against the target's bearing, QT point, height, follow on/off |
| Waypoints | Every waypoint and bookmark as a key, colored by kind (operation, squad and party, personal and shared, bookmark), with distance and arrow; press one to follow it. Filter, sort, pages |

Waypoint guidance needs 7Hills Link 0.12.3 or later with **Share exact position** on: Link reads
your position off the screen and hands it to the plugin on this PC only. The waypoints and
bookmarks come from 7Net. Which shield face is front, rear, left and right is still to be
checked in game.

## LIVE 4.x and 5.0

- 4.x: status keys work, without hull, shields and NAV/SCM (the build does not send them).
  Switch and action keys show **5.0 ONLY**.
- No Link running: every key says **START LINK**.
- 5.0: everything.

## How it works

- **What keys show** comes from 7Hills Link: Link writes `%LOCALAPPDATA%\7HillsLink\deck.json`
  (port and a fresh key) and serves `GET /v1/stream` on 127.0.0.1 with its status, your own
  telemetry frame, and, while you are in a party, the party view from 7Net
  (`/api/telemetry/device/view`, the same as `/api/party/:id/view`). On foot inside a crewed
  ship, the ship values come from the crewmate whose game reports it (**via Banjo**), and
  every turret from its own gunner. Not in a party: your own data only.
- **Ship actions** go straight to the game: the plugin finds the running `StarCitizen.exe`,
  reads the telemetry schema embedded in it (or 7Hills Link's cached copy) and calls
  `TriggerGameAction` on the user.cfg port or 2942. 7Hills Link itself never sends actions.
- Some states are worked out: a power flag that drops within 5 s of a hit is OFFLINE; a gun
  powered but not ready for 3 s is INOP, one that leaves the list is LOST; the shield face that
  dropped most in 5 s is the side taking fire.
- The game does not send pips, damage per single component, missiles or targets.

## Develop

```bash
npm install
npm test          # model, schema reader, and a fake game server over gRPC
npm run build     # bundle to space.7hills.deck.sdPlugin/bin
npx tsx scripts/smoke.ts /tmp/keys   # built plugin + Link's real deckfeed.py (fake core) + fake game + pretend Stream Deck app
npm run pack      # installable .streamDeckPlugin in dist/
```

`SEVENHILLS_SC_EXE` points the plugin at a specific `StarCitizen.exe` (tests, or a game the
process lookup misses); `SEVENHILLS_LINK_DIR` at another folder holding Link's `deck.json`.
