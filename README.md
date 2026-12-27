# 7Hills Deck

Stream Deck plugin for Star Citizen. It reads [7Hills Link](https://github.com/TheBanjolorian/7hills-link)
on the same PC and turns it into keys: your own ship and body, and, in a party, the ship your
crew is in, the same as the party page on 7hills.space. Ship switches always show what the
game really has.

## Install

1. Install and run **7Hills Link** (0.12.0 or later) with **Feed my Stream Deck** on (the
   default). It switches the game's telemetry on and links the PC to 7Net.
2. Double-click `space.7hills.deck.streamDeckPlugin` (Stream Deck 7.1 or later, Windows).
3. Drag **Status**, **Ship switch**, **Game action** or **Voice** from the "7Hills Deck" category
   onto a key and pick what it shows or does. Or take one of the ready profiles below.

For keys that act in the game (5.0), turn on **Ship actions** in 7Hills Link → Settings →
Stream Deck and restart the game once. Until then those keys say **ACTIONS OFF**.
When the game requires a telemetry passphrase, 7Hills Link hands it to the plugin while Ship
actions are on (0.7.2); there is nothing to paste in Stream Deck.

## Keys

| Key | What it does |
|---|---|
| Status | One live value: ship and role, NAV/SCM, shields (total, 4 faces, shield cross, side taking fire), hull, missile, hit, master caution, chaff and flares, damage per system, power per system (OFFLINE when knocked out by a hit), each gun (READY / INOP / LOST), fuel, boost, speed, gear, body (health, oxygen, thirst, hunger, heart, temperature, air, radiation, gravity). |
| Ship switch | NAV/SCM, gear, decoupled, VTOL, G-safe, prox assist, power, shields, weapons, thrusters, lights, doors locked/open, ports, night vision. Shows the game's state; a press sends the opposite as an absolute command, never a blind toggle. |
| Game action | Quantum, ATC, docking, ping (hold), hail, seat modes (scan, mining, salvage…), remote turrets, mobiGlas, starmap, flashlight, visor wipe, emotes, eject / emergency exit / self destruct (hold to confirm), or any action name the game lists. |
| Voice | Hold to talk on a 7Hills Link voice net (0.4.0). A fixed key always shows its net: Org, Party, Ship, Event squad, Command (dimmed while there is no such net). A **net slot** takes the next net Link is in that no fixed key on the same deck shows (your send keys from People in Link, squadrons with the home one first, Squadron Leads, your groups): a new net or group shows up in the next free slot within a second, one that goes away frees it, and the last slot turns into **MORE** when there are more nets than slots. Green with a name: someone talks; red: you send; gray: listen only, off, or muted. **Mute comms** (Mute all before Link 0.30.0) is the same as in Link: what other players say goes silent, red while muted. **Comms −** and **Comms +** (0.7.1, Link 0.30.0) move the comms level 10 at a time and show it. Needs 7Hills Link 0.18.0. A send key lights up when one of its people talks to you (Link 0.19.0). |
| Voice: Talk to… | (0.5.0, Link 0.19.0) Press to show your groups and friends on the deck: the picker takes over every 7Hills Deck key on that deck, the last three become ◀ ▶ Back. Two modes, picked as the key's item: **pick, then talk** (press a name; the key then talks to them while held, shows → NAME, and a double tap picks again) and **hold on the list** (hold a name to talk, Back or 10 seconds idle closes). Green: they talk to you; red: you send; gray: do not disturb or can't reach. |
| Voice: Who's talking | (0.5.0, Link 0.19.0) Who talks now and in which net, in the net's color, +n for more; TO YOU for your Direct; red while you send; gray when quiet. |
| Voice: All squads | (0.6.0, Link 0.24.0) For the lead and co-hosts of an event: hold to be heard in every squad of it at once. Sending only. Set its button once in 7Hills Link (Voice › All squads); the key is dimmed until then and takes no net slot. |
| Voice: Active channel | (0.6.0, Link 0.25.0) **Active: talk** talks in the active channel, the one picked in 7Hills Link, and shows its name and who talks there; **Previous** and **Next** step through the nets you may talk in. On a small deck this reaches every squadron and group without a key each. |
| Voice: 7Net AI | (0.6.0, Link 0.25.0) Hold, ask, let go: 7Hills Link sends the question to the 7Net AI and reads the answer in your headphones. Shows LISTENING, THINKING, SPEAKING and how many questions are left in the 24 hours. Works with Voice off in Link. |
| Voice: Squadron Leads | (0.6.1) The Squadron Leads net in a spot of its own, dimmed while you are not in it. The event's squad leads are on **Command** (event lead, co-hosts, squad leads and co-leads), which already has its key. |
| Voice: a net by name | (0.6.1) With 7Hills Link running, a voice key's settings list your squadrons, Squadron Leads, groups, send keys and Org **by name**; pick one and the key stays on that net (dimmed with its name while you are not in it), and it takes no net slot. The same list says what each net slot holds now: "NET SLOT 1 · now: HELLCATS". Party, Ship, Event squad and Command change with every party and event and stay as their own keys. |
| Executive Hangar | (0.7.0, Link 0.26.0) Status keys for the hangar's timer, which 7Net keeps: **open / closed** with the countdown (green or red), **opens at** and **closes at** in this PC's local time, the **phase**, the **next light change**, the five **lights** (red or green, never dark), the six **coming openings** with their day, and whether the timer is **confirmed** in the game (UNSURE: the times may be off). The keys count down by themselves; 7Hills Link fetches the timer every five minutes. While the hangar is open the page tile on every other page says so in green. |
| Your ship | (0.8.0, Link 0.56.0) Four status keys for the way back to a ship you left. **Mark my ship** marks the ship you last flew where it stands, or shows why it can't (SHIP IS MOVING, IN A HANGAR…); 7Net also marks it by itself when you leave the pilot seat. **Next ship** goes through the ships you left, with where each one stands and when you left it; two of the same model are kept apart. **Back to my ship** starts the way to the one shown and says which step you are on; press again to stop. **Next jump** says where to jump now and how far, **CLIMB FIRST** when you are too low to jump, **WRONG TARGET** in red when the starmap is set to another place, and then the bearing and distance for the last leg. Mark and Back press through 7Hills Link to 7Net; nothing is pressed in the game. A mark counts for a day. A ship that was destroyed, stands on another server or is flown by somebody else shows as probably gone, and leaves the keys after an hour. |

Since 0.3.0 a state key carries the part's name as its big text and its state as its color:
green good, amber damaged or low, red critical, knocked out or alarm, gray off. Info keys (ship,
crew, speed, waypoints) are dark blue.

## The 7Hills XL 32 keys profile

Nine pages for a Stream Deck XL, offered by Stream Deck when the plugin is installed (or
double-click `7Hills XL 32 keys.streamDeckProfile` from the release). Each page starts with a
page tile that names it, shows which page it is, and turns red when something on another page
needs you (a system knocked out, a missile inbound).

| Page | What is on it |
|---|---|
| Engineering | Ship health, systems summary, ship, crew, hull, prox, boost, the seven damage lights, G-meter, guns 1–4, countermeasures, fuel, doors; bottom row: Comms −, Comms + and Mute comms (0.7.1) |
| Power | Power x/9, NAV/SCM, power switches, the nine power groups, the four shield sides, weapon preset, gimbals, cruise |
| Combat | Threat, last hit (side and seconds ago), shield cross, shields, hull, missile, countermeasures, guns 1–6, preset, prox, ping, guns and scan mode, NAV/SCM, eject |
| Power bars | Supply and demand in bars, each power plant, the most bars each group can take, lit when the group is on. From the ship's stock fit in 7Net's game data: the game does not report where the pips are set. |
| Shields | Total, hull, last hit, NAV/SCM, generators and emitters, and the four sides as a cross around the ship |
| Waypoint | Eight arrows around the distance: the one to turn to lights (green on course, amber turn, red behind you), all green within 200 m. Name, previous / next, distance, ETA at your speed, heading against the target's bearing, QT point, height, follow on/off; bottom row: Mark my ship, Next ship, Back to my ship and Next jump (0.8.0) |
| Waypoints | Every waypoint and bookmark as a key, colored by kind (operation, squad and party, personal and shared, bookmark), with distance and arrow; press one to follow it. Filter, sort, pages |
| Voice | Row 1: Org, Party, Ship, Event squad, Command, All squads, Mute comms. Row 2: Active talk, Previous and Next channel, the 7Net AI, Talk to…, Squadron Leads, then net slots. Rows 3 and 4: 14 more net slots (16 in all) that fill with every other net 7Hills Link is in; the last turns into MORE. The page tile shows who talks |
| Hangar | The Executive Hangar: open or closed with the countdown, opens at, closes at, phase, next light change, confirmed or not; the five lights in a row; the six coming openings |

## The 7Hills 15 keys profile

Five pages for a 15-key Stream Deck (MK.2, Scissor Keys, the first Stream Deck), offered by
Stream Deck when the plugin is installed (or double-click `7Hills 15 keys.streamDeckProfile`). On its
side or upside down: set Stream Deck › Preferences › Devices › Device Orientation; the keys turn
with it.

| Page | What is on it |
|---|---|
| Flight | Ship, NAV/SCM, shield cross, hull, threat, last hit, countermeasures, waypoint arrow (one key: the way to turn and the distance; press for the next waypoint), QT fuel, crew, speed, heart |
| On foot | State, health, oxygen, heart, body temperature, air, outside temperature, radiation, gravity, thirst, hunger, waypoint arrow |
| Crew | Crew, ship, NAV/SCM, ship health, and up to eight crewmates aboard: seat, name and their guns ready |
| Voice | Row 1: Party, Ship, Event squad, Command. Row 2: Active talk, Previous and Next channel, All squads, Org. Row 3: Squadron Leads, the 7Net AI, Mute comms. No net slots: squadrons and groups are reached with the active channel |
| Hangar | Open or closed with the countdown, opens at, next light change, confirmed or not; the five lights; the three coming openings |

Waypoint guidance needs 7Hills Link 0.12.3 or later with **Share exact position** on: Link reads
your position off the screen and hands it to the plugin on this PC only. The waypoints and
bookmarks come from 7Net. Which shield face is front, rear, left and right is still to be
checked in game.

A profile you already use keeps its keys when the plugin updates: drag the four ship keys (7Hills Deck ›
Status › Your ship) to it, or add the new profile from the release.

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
  `TriggerGameAction` on the user.cfg port or 2942. When the game
  requires a passphrase, every call carries the one 7Hills Link's feed gives, sent as
  `authorization: Bearer <passphrase>`. Link gives it only while Ship actions are on; the plugin
  never looks for it elsewhere, stores it or logs it.
- **Voice** goes through 7Hills Link: its feed sends the nets whenever one changes (`voice`), and a
  held voice key posts `/v1/voice/ptt` with the same key, repeated every second. Link lets go of
  a key whose repeats stop, so a closed plugin never leaves the microphone open.
- **The ship keys** post `/v1/ship` with `mark`, `back` (and which ship) or `stop` to 7Hills Link, which passes it on to
  7Net. 7Net keeps the mark, works out the way and knows which jump you are on; the keys show what the
  feed's `view.my_ship` says, the same as 7Net's /live and Cockpit.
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
