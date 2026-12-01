/**
 * Writes the 7Hills Engineering profile (seven pages for a Stream Deck XL) from
 * src/profile/layout.ts, in the format Stream Deck 7 exports (checked against a profile
 * exported from 7.6.1): a zip with package.json and
 * Profiles/<profile>.sdProfile/{manifest.json, Profiles/<page>/manifest.json}.
 * Keys are addressed "column,row".
 *
 *   npx tsx scripts/gen-profile.ts
 */
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { strToU8, zipSync } from "fflate";
import { COLS, PAGES, type Cell } from "../src/profile/layout.js";

const manifest = JSON.parse(fs.readFileSync("space.7hills.deck.sdPlugin/manifest.json", "utf8"));
const VERSION: string = manifest.Version;
const XL = "20GAT9901";

const state = [{ FontFamily: "", FontSize: 12, FontStyle: "", FontUnderline: false, OutlineThickness: 2, ShowTitle: false, TitleAlignment: "bottom", TitleColor: "#ffffff" }];

function action(c: NonNullable<Cell>) {
	if (c.a === "next" || c.a === "prev") {
		const next = c.a === "next";
		return {
			ActionID: randomUUID(), LinkedTitle: true, Name: next ? "Next Page" : "Previous Page",
			Plugin: { Name: "Pages", UUID: "com.elgato.streamdeck.page", Version: "1.0" }, Resources: null, Settings: {}, State: 0, States: [{}],
			UUID: next ? "com.elgato.streamdeck.page.next" : "com.elgato.streamdeck.page.previous",
		};
	}
	const names = { status: "Status", switch: "Ship switch", action: "Game action" } as const;
	const settings: Record<string, string> = { item: c.item, custom: c.a === "status" ? c.custom ?? "" : "" };
	return {
		ActionID: randomUUID(), LinkedTitle: true, Name: names[c.a],
		Plugin: { Name: "7Hills Deck", UUID: "space.7hills.deck", Version: VERSION }, Resources: null, Settings: settings, State: 0, States: state,
		UUID: `space.7hills.deck.${c.a}`,
	};
}

export function buildProfile(): Uint8Array {
	const profileId = randomUUID().toUpperCase();
	const pageIds = PAGES.map(() => randomUUID().toUpperCase());
	const root = `Profiles/${profileId}.sdProfile`;
	const files: Record<string, Uint8Array> = {};
	files["package.json"] = strToU8(JSON.stringify({
		AppVersion: "7.1.0.0", DeviceModel: XL, DeviceSettings: null, FormatVersion: 1, OSType: "Windows", OSVersion: "10.0",
		RequiredPlugins: ["com.elgato.streamdeck.page", "space.7hills.deck"],
	}));
	files[`${root}/manifest.json`] = strToU8(JSON.stringify({
		AppIdentifier: "*", Device: { Model: XL, UUID: "" }, Name: "7Hills Engineering",
		// As Stream Deck 7.6 writes it: the first page is "Default", the others are listed under "Pages".
		Pages: { Current: "00000000-0000-0000-0000-000000000000", Default: pageIds[0].toLowerCase(), Pages: pageIds.slice(1).map((p) => p.toLowerCase()) },
		Version: "3.0",
	}));
	PAGES.forEach((page, i) => {
		const actions: Record<string, unknown> = {};
		page.cells.forEach((c, n) => {
			if (c) actions[`${n % COLS},${Math.floor(n / COLS)}`] = action(c);
		});
		files[`${root}/Profiles/${pageIds[i]}/manifest.json`] = strToU8(JSON.stringify({ Controllers: [{ Actions: actions, Type: "Keypad" }], Icon: "", Name: page.name }));
	});
	return zipSync(files);
}

if (process.argv[1] && process.argv[1].endsWith("gen-profile.ts")) {
	const out = path.join("space.7hills.deck.sdPlugin", "profiles");
	fs.mkdirSync(out, { recursive: true });
	const file = path.join(out, "7Hills Engineering.streamDeckProfile");
	fs.writeFileSync(file, buildProfile());
	console.log(file);
}
