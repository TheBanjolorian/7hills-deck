import streamDeck from "@elgato/streamdeck";
import { ActionKey, StatusKey, SwitchKey } from "./actions/keys.js";
import { hub } from "./hub.js";

streamDeck.logger.setLevel("info");
let lastFeed = "";

streamDeck.actions.registerAction(new StatusKey());
streamDeck.actions.registerAction(new SwitchKey());
streamDeck.actions.registerAction(new ActionKey());

hub.game.on("status", (s) => streamDeck.logger.info(`game (actions): ${JSON.stringify(s)}`));
hub.feed.on("change", () => {
	if (hub.feed.state !== lastFeed) streamDeck.logger.info(`7Hills Link: ${(lastFeed = hub.feed.state)}`);
});
hub.start();

streamDeck.connect();
