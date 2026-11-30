# 7Hills Deck

Stream Deck plugin for Star Citizen. It reads the game's own local telemetry (the same data
[7Hills Link](https://github.com/TheBanjolorian/7hills-link) uses) and turns it into keys:
live status, and ship switches that always show what the game really has.

## Install

1. Install and run **7Hills Link** once. It switches the game's telemetry on (user.cfg and the
   `GRPC_CLIENT_SERVER_ENABLED` variable).
2. Double-click `space.7hills.deck.streamDeckPlugin` (Stream Deck 7.1 or later, Windows).
3. Drag **Status**, **Ship switch** or **Game action** from the "7Hills Deck" category onto a key
   and pick what it shows or does.

The first time you press a key that acts in the game, the plugin adds
`server.game.telemetry.trigger.actions.enabled = 1` to the channel's user.cfg if it is missing,
and the key says **RESTART**. Restart the game once.

## Keys

| Key | What it does |
|---|---|
| Status | One live value: ship and role, NAV/SCM, shields (total, 4 faces, shield cross, side taking fire), hull, missile, hit, master caution, chaff and flares, damage per system, power per system (OFFLINE when knocked out by a hit), each gun (READY / INOP / LOST), fuel, boost, speed, gear, body (health, oxygen, thirst, hunger, heart, temperature, air, radiation, gravity). |
| Ship switch | NAV/SCM, gear, decoupled, VTOL, G-safe, prox assist, power, shields, weapons, thrusters, lights, doors locked/open, ports, night vision. Shows the game's state; a press sends the opposite as an absolute command, never a blind toggle. |
| Game action | Quantum, ATC, docking, ping (hold), hail, seat modes (scan, mining, salvage…), remote turrets, mobiGlas, starmap, flashlight, visor wipe, emotes, eject / emergency exit / self destruct (hold to confirm), or any action name the game lists. |

## LIVE 4.x and 5.0

- 4.x: status keys work, without hull, shields and NAV/SCM (the build does not send them).
  Switch and action keys show **5.0 ONLY**.
- 5.0: everything.

## How it works

- Finds the running `StarCitizen.exe`, reads the telemetry schema embedded in it (or 7Hills
  Link's cached copy), and opens the game's gRPC stream on the user.cfg port or 2942.
- Some states are worked out: a power flag that drops within 5 s of a hit is OFFLINE; a gun
  powered but not ready for 3 s is INOP, one that leaves the list is LOST; the shield face that
  dropped most in 5 s is the side taking fire.
- The game does not send pips, damage per single component, missiles or targets.

## Develop

```bash
npm install
npm test          # model, schema reader, and a fake game server over gRPC
npm run build     # bundle to space.7hills.deck.sdPlugin/bin
npx tsx scripts/smoke.ts /tmp/keys   # built plugin + fake game + pretend Stream Deck app
npm run pack      # installable .streamDeckPlugin in dist/
```

`SEVENHILLS_SC_EXE` points the plugin at a specific `StarCitizen.exe` (tests, or a game the
process lookup misses).
