import streamDeck from "@elgato/streamdeck";
import { ActionKey, StatusKey, SwitchKey } from "./actions/keys.js";
import { hub } from "./hub.js";

streamDeck.logger.setLevel("info");

streamDeck.actions.registerAction(new StatusKey());
streamDeck.actions.registerAction(new SwitchKey());
streamDeck.actions.registerAction(new ActionKey());

hub.link.on("status", (s) => streamDeck.logger.info(`game: ${JSON.stringify(s)}`));
hub.start();

streamDeck.connect();
