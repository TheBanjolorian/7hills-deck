/**
 * Where the running game is and which port it serves on, for ship actions.
 *
 * Setting the game up (user.cfg, the GRPC_CLIENT_SERVER_ENABLED variable, and the ship
 * actions line) is 7Hills Link's job; the plugin never writes user.cfg.
 */
import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

export const DEFAULT_PORT = 50051;
export const LIVE_PORT = 2942; // 4.x LIVE ignores grpc.client.server.port and always listens here
export const ACTIONS_KEY = "server.game.telemetry.trigger.actions.enabled";

const LINE = /^\s*([A-Za-z0-9_.\-]+)\s*=?\s*(.*?)\s*$/;

export type GameInstall = { exe: string; folder: string; channel: string; userCfg: string };

export function installFromExe(exe: string): GameInstall {
	const folder = path.dirname(path.dirname(exe)); // ...\StarCitizen\PTU\Bin64\StarCitizen.exe → ...\PTU
	return { exe, folder, channel: path.basename(folder).toUpperCase(), userCfg: path.join(folder, "user.cfg") };
}

/** Last detection result, for the log: "path", "no_path" (running but path hidden), "none", or an error. */
export let lastDetect = "";

const CHANNELS = ["LIVE", "PTU", "EPTU", "TECH-PREVIEW", "HOTFIX"];
const ROOTS = ["Program Files\\Roberts Space Industries\\StarCitizen", "Roberts Space Industries\\StarCitizen", "Games\\Roberts Space Industries\\StarCitizen"];

/**
 * StarCitizen.exe candidates when the game runs but Windows hides its path (the game runs
 * with higher rights than Stream Deck): the paths picked in 7Hills Link first, then the usual
 * install folders on every drive. Newest exe first, so the channel just started wins.
 */
export function knownGameExes(linkGameJson?: string, preferChannel?: string | null): string[] {
	const out: string[] = [];
	const add = (p: string) => {
		if (p && !out.includes(p) && fs.existsSync(p)) out.push(p);
	};
	if (linkGameJson) {
		try {
			const paths = (JSON.parse(fs.readFileSync(linkGameJson, "utf8")).paths ?? {}) as Record<string, string>;
			for (const v of Object.values(paths)) add(String(v));
		} catch {
			/* no picks */
		}
	}
	for (const d of "CDEFGHIJ") for (const r of ROOTS) for (const ch of CHANNELS) add(`${d}:\\${r}\\${ch}\\Bin64\\StarCitizen.exe`);
	const mtime = (p: string) => {
		try {
			return fs.statSync(p).mtimeMs;
		} catch {
			return 0;
		}
	};
	const pref = (p: string) => (preferChannel && installFromExe(p).channel === preferChannel.toUpperCase() ? 1 : 0);
	return out.sort((a, b) => pref(b) - pref(a) || mtime(b) - mtime(a));
}

/** Path of the running StarCitizen.exe, or null. Windows only. */
export function runningGameExe(fallback: () => string[] = () => []): Promise<string | null> {
	const forced = process.env.SEVENHILLS_SC_EXE; // testing, or a game the process lookup misses
	if (forced && fs.existsSync(forced)) return Promise.resolve(forced);
	if (process.platform !== "win32") return Promise.resolve(null);
	const cmd = "$p = Get-Process -Name StarCitizen -ErrorAction SilentlyContinue | Select-Object -First 1; if ($p) { if ($p.Path) { 'PATH|' + $p.Path } else { 'RUNNING' } }";
	return new Promise((resolve) => {
		execFile("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", cmd], { windowsHide: true, timeout: 8000 }, (err, out) => {
			const text = String(out ?? "").trim();
			if (err && !text) {
				lastDetect = `error: ${err.message.split("\n")[0]}`;
				return resolve(null);
			}
			if (text.startsWith("PATH|") && text.toLowerCase().endsWith("starcitizen.exe")) {
				lastDetect = "path";
				return resolve(text.slice(5));
			}
			if (text === "RUNNING") {
				const guess = fallback()[0] ?? null;
				lastDetect = guess ? "no_path" : "no_path_unknown_folder";
				return resolve(guess);
			}
			lastDetect = "none";
			resolve(null);
		});
	});
}

export function readCfg(file: string): Record<string, string> {
	const out: Record<string, string> = {};
	let text = "";
	try {
		text = fs.readFileSync(file, "utf8");
	} catch {
		return out;
	}
	for (const raw of text.split(/\r?\n/)) {
		const s = raw.trim();
		if (!s || s.startsWith("--") || s.startsWith(";") || s.startsWith("#") || s.startsWith("//")) continue;
		const m = LINE.exec(s);
		if (m) out[m[1].toLowerCase()] = m[2];
	}
	return out;
}

/** Ports to try: the user.cfg port (or 50051), then 2942 for 4.x LIVE. */
export function portsFor(userCfg: string): number[] {
	const v = Number.parseInt(readCfg(userCfg)["grpc.client.server.port"] ?? "", 10);
	const first = v >= 1 && v <= 65535 ? v : DEFAULT_PORT;
	return first === LIVE_PORT ? [first] : [first, LIVE_PORT];
}
