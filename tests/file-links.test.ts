import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

// No download links to packed or executable files (from 28 December 2026). GitHub asked us to take such links
// out of 7hills-link, those to our own releases included, so the build stops when a tracked file here links
// straight to a zip, an exe, an installer, a Stream Deck plugin or an iCUE widget, on any host. Link to a page
// instead: https://www.7hills.space/7hills-link, or the release's own page. Release notes written by hand, pull
// requests, comments and the repository's description are not files here, so the same rule has to be kept there
// by people. The same test as in 7hills-link (tests/test_file_links.py).

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const PACKED =
	/\.(zip|7z|rar|tar|gz|tgz|bz2|xz|exe|msi|msix|appx|dmg|pkg|iso|jar|apk|scr|icuewidget|streamdeckplugin|streamdeckprofile)(?![\w-])/i;
const URLS = /https?:\/\/[^\s"'`<>\\]+/gi;

/** What is wrong with this address in this file, or null. */
function whyNot(url: string, file = ""): string | null {
	let host = "";
	let rest = url;
	try {
		const u = new URL(url);
		host = u.hostname.toLowerCase();
		rest = u.pathname + u.search + u.hash;
		rest = decodeURIComponent(rest);
	} catch {
		// Not a whole address, such as one with ${…} in it: its text is looked at as it stands.
	}
	if (!PACKED.test(rest)) return null;
	// npm writes where each package came from in its lock file.
	if (file === "package-lock.json" && host === "registry.npmjs.org") return null;
	return "links straight to a packed or executable file";
}

test("no tracked file links straight to a packed or executable file", () => {
	const files = execFileSync("git", ["ls-files", "-z"], { cwd: ROOT, encoding: "utf8" }).split("\0").filter((f) => f && existsSync(join(ROOT, f)));
	assert.ok(files.length > 30, "git listed too few files, so nothing was checked");
	const bad: string[] = [];
	for (const file of files) {
		const data = readFileSync(join(ROOT, file));
		if (data.includes(0)) continue; // a picture or a font
		data.toString("utf8").split("\n").forEach((line, i) => {
			for (const url of line.match(URLS) ?? []) {
				const why = whyNot(url, file);
				if (why) bad.push(`${file}:${i + 1} ${why}: ${url}`);
			}
		});
	}
	assert.deepEqual(bad, []);
});

test("the rule itself", () => {
	// Put together here, so that this file does not hold the links it stops.
	const OURS = "TheBanjolorian/7hills-deck/releases";
	const cases: [host: string, path: string, ok: boolean][] = [
		["www.7hills.space", "/files/plugin.zip", false],
		["www.7hills.space", "/files/7HillsLink.EXE", false],
		["www.7hills.space", "/get?file=setup.msi&v=1", false],
		["cdn.discordapp.com", "/a/b/link%2Ezip?ex=1", false],
		["example.com", "/space.7hills.deck.streamDeckPlugin).", false],
		["github.com.evil.com", "/7HillsLink.exe", false],
		["notgithub.com", "/7HillsLink.exe", false],
		["registry.npmjs.org", "/ws/-/ws-8.0.0.tgz", false],
		["github.com", "/" + OURS + "/latest/download/" + "space.7hills.deck.streamDeckPlugin", false],
		["github.com", "/" + OURS + "/latest", true],
		["github.com", "/" + OURS + "/tag/v0.8.0", true],
		["evil.example", "/7HillsLink.exe", false],
		["www.7hills.space", "/apps", true],
	];
	for (const [host, path, ok] of cases) assert.equal(whyNot("https://" + host + path) === null, ok, host + path);
	assert.equal(whyNot("https://" + "registry.npmjs.org" + "/ws/-/ws-8.0.0.tgz", "package-lock.json"), null);
});
