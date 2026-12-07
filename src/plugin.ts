import streamDeck from "@elgato/streamdeck";
import { ActionKey, StatusKey, SwitchKey, VoiceKey } from "./actions/keys.js";
import { lastDetect } from "./game/install.js";
import { hub } from "./hub.js";

streamDeck.logger.setLevel("info");
let lastFeed = "";

streamDeck.actions.registerAction(new StatusKey());
streamDeck.actions.registerAction(new SwitchKey());
streamDeck.actions.registerAction(new ActionKey());
streamDeck.actions.registerAction(new VoiceKey());

// Which decks are plugged in, so a log shows which profile fits which deck.
streamDeck.devices.onDeviceDidConnect((ev) => streamDeck.logger.info(`deck: ${ev.device.name} type=${ev.device.type} ${ev.device.size.columns}x${ev.device.size.rows}`));

let lastLine = "";
hub.game.on("status", (s) => {
	// Only log changes; the game lookup runs every few seconds.
	const line = `game (actions): ${JSON.stringify(s)} lookup=${lastDetect}`;
	if (line !== lastLine) streamDeck.logger.info((lastLine = line));
});
hub.feed.on("change", () => {
	if (hub.feed.state !== lastFeed) streamDeck.logger.info(`7Hills Link: ${(lastFeed = hub.feed.state)}`);
});
hub.start();

streamDeck.connect();
