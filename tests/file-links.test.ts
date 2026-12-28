import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

// No download links to packed or executable files outside GitHub (from 28 December 2026). GitHub closed
// the account over such a link in 7hills-link, so the build stops when a tracked file here links to a zip,
// an exe, an installer, a Stream Deck plugin or an iCUE widget on any other host. An iCUE widget is stopped
// on GitHub too. Release notes written by hand, pull requests, comments and the repository's description are
// not files here, so the same rule has to be kept there by people. The same test as in 7hills-link
// (tests/test_file_links.py).

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const PACKED =
	/\.(zip|7z|rar|tar|gz|tgz|bz2|xz|exe|msi|msix|appx|dmg|pkg|iso|jar|apk|scr|icuewidget|streamdeckplugin|streamdeckprofile)(?![\w-])/i;
const URLS = /https?:\/\/[^\s"'`<>\\]+/gi;

const onGitHub = (host: string) => host === "github.com" || host.endsWith(".github.com") || host.endsWith(".githubusercontent.com");
/** Names that nobody can own (RFC 2606), and this PC. */
const madeUp = (host: string) => /\.(example|invalid|test)$/.test(host) || host === "localhost" || host === "127.0.0.1";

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
	const found = PACKED.exec(rest);
	if (!found || madeUp(host)) return null;
	// npm writes where each package came from in its lock file.
	if (file === "package-lock.json" && host === "registry.npmjs.org") return null;
	if (found[1].toLowerCase() === "icuewidget") return "links to the iCUE widget file; link to https://www.7hills.space/apps instead";
	return onGitHub(host) ? null : "links to a packed or executable file outside GitHub";
}

test("no tracked file links to a packed or executable file outside GitHub", () => {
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
	const cases: [host: string, path: string, ok: boolean][] = [
		["www.7hills.space", "/files/plugin.zip", false],
		["www.7hills.space", "/files/7HillsLink.EXE", false],
		["www.7hills.space", "/get?file=setup.msi&v=1", false],
		["cdn.discordapp.com", "/a/b/link%2Ezip?ex=1", false],
		["example.com", "/space.7hills.deck.streamDeckPlugin).", false],
		["github.com.evil.com", "/7HillsLink.exe", false],
		["notgithub.com", "/7HillsLink.exe", false],
		["registry.npmjs.org", "/ws/-/ws-8.0.0.tgz", false],
		["github.com", "/TheBanjolorian/7hills-link/releases/latest/download/7HillsLink.icuewidget", false],
		["github.com", "/TheBanjolorian/7hills-link/releases/latest/download/7HillsLink.exe", true],
		["github.com", "/TheBanjolorian/7hills-deck/releases/latest/download/space.7hills.deck.streamDeckPlugin", true],
		["evil.example", "/7HillsLink.exe", true],
		["www.7hills.space", "/apps", true],
	];
	for (const [host, path, ok] of cases) assert.equal(whyNot("https://" + host + path) === null, ok, host + path);
	assert.equal(whyNot("https://" + "registry.npmjs.org" + "/ws/-/ws-8.0.0.tgz", "package-lock.json"), null);
});
