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

/** Path of the running StarCitizen.exe, or null. Windows only. */
export function runningGameExe(): Promise<string | null> {
	const forced = process.env.SEVENHILLS_SC_EXE; // testing, or a game the process lookup misses
	if (forced && fs.existsSync(forced)) return Promise.resolve(forced);
	if (process.platform !== "win32") return Promise.resolve(null);
	const cmd = "(Get-Process -Name StarCitizen -ErrorAction SilentlyContinue | Select-Object -First 1).Path";
	return new Promise((resolve) => {
		execFile("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", cmd], { windowsHide: true, timeout: 8000 }, (err, out) => {
			const p = String(out ?? "").trim();
			resolve(!err && p.toLowerCase().endsWith("starcitizen.exe") ? p : null);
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
