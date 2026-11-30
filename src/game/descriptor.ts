/**
 * Read the telemetry API's protobuf schema straight out of StarCitizen.exe.
 *
 * The game embeds its FileDescriptorProtos (sc/game/telemetry/v1/*.proto). Reading them
 * from the installed exe means the plugin always matches the installed build, also after
 * a patch. Same method as 7Hills Link (protoset.py); we reuse its cache when it has one.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import protobuf from "protobufjs";
import descriptor from "protobufjs/ext/descriptor/index.js";

export const SERVICE = "sc.game.telemetry.v1.GameTelemetryService";
const NEEDLE = Buffer.from("sc/game/telemetry");
const WALK_LIMIT = 4 << 20;
const CHUNK = 64 << 20;

// FileDescriptorProto field number → wire type (0 varint, 2 length-delimited)
const FDP_FIELDS: Record<number, number> = { 1: 2, 2: 2, 3: 2, 4: 2, 5: 2, 6: 2, 7: 2, 8: 2, 9: 2, 10: 0, 11: 0, 12: 2, 14: 0 };

type FDS = { file: Record<string, unknown>[] };
const FileDescriptorSet = (descriptor as unknown as { FileDescriptorSet: protobuf.Type }).FileDescriptorSet;
const FileDescriptorProto = (descriptor as unknown as { FileDescriptorProto: protobuf.Type }).FileDescriptorProto;

function varint(b: Buffer, i: number): [number, number] {
	let shift = 0;
	let result = 0;
	while (i < b.length) {
		const c = b[i++];
		result += (c & 0x7f) * 2 ** shift;
		if (!(c & 0x80)) return [result, i];
		shift += 7;
		if (shift > 63) break;
	}
	throw new Error("bad varint");
}

/** Follow fields from start while they look like a FileDescriptorProto. */
function walk(b: Buffer, start: number): Buffer {
	const end = Math.min(b.length, start + WALK_LIMIT);
	let i = start;
	let seenName = false;
	while (i < end) {
		let tag: number, j: number;
		try {
			[tag, j] = varint(b, i);
		} catch {
			break;
		}
		const field = Math.floor(tag / 8);
		const wt = tag & 7;
		if (FDP_FIELDS[field] !== wt || (field === 1 && seenName)) break;
		try {
			if (wt === 0) [, j] = varint(b, j);
			else {
				let ln: number;
				[ln, j] = varint(b, j);
				j += ln;
			}
		} catch {
			break;
		}
		if (j > end) break;
		seenName ||= field === 1;
		i = j;
	}
	return b.subarray(start, i);
}

type Fdp = { name: string; dependency?: string[]; service?: { name: string }[]; package?: string };

/** Find every embedded telemetry FileDescriptorProto in a buffer (keeps the biggest copy per file). */
export function extractFromBuffer(data: Buffer, found = new Map<string, { fdp: Fdp; size: number }>()) {
	let at = data.indexOf(NEEDLE);
	while (at !== -1) {
		for (const back of [2, 3]) {
			const s = at - back;
			if (s < 0 || data[s] !== 0x0a) continue;
			let ln: number, j: number;
			try {
				[ln, j] = varint(data, s + 1);
			} catch {
				continue;
			}
			if (j !== at || !data.subarray(at, at + ln).toString("latin1").endsWith(".proto")) continue;
			const bytes = walk(data, s);
			try {
				const fdp = FileDescriptorProto.toObject(FileDescriptorProto.decode(bytes)) as Fdp;
				const prev = found.get(fdp.name);
				if (!prev || bytes.length > prev.size) found.set(fdp.name, { fdp, size: bytes.length });
			} catch {
				/* not a descriptor */
			}
		}
		at = data.indexOf(NEEDLE, at + 1);
	}
	return found;
}

/** Order files so dependencies come first. */
function ordered(found: Map<string, { fdp: Fdp }>): Fdp[] {
	const out: Fdp[] = [];
	const pending = new Map([...found].map(([k, v]) => [k, v.fdp]));
	while (pending.size) {
		let progressed = false;
		for (const [name, fdp] of pending) {
			if ((fdp.dependency ?? []).every((d) => out.some((o) => o.name === d) || !found.has(d))) {
				out.push(fdp);
				pending.delete(name);
				progressed = true;
			}
		}
		if (!progressed) {
			out.push(...pending.values());
			break;
		}
	}
	return out;
}

export function hasService(fds: FDS): boolean {
	return (fds.file as Fdp[]).some((f) => (f.service ?? []).some((s) => `${f.package}.${s.name}` === SERVICE));
}

/** Scan a whole exe in chunks (the game exe is several hundred MB). */
export function extractFromExe(exe: string): FDS {
	const fd = fs.openSync(exe, "r");
	const found = new Map<string, { fdp: Fdp; size: number }>();
	try {
		const size = fs.fstatSync(fd).size;
		const buf = Buffer.allocUnsafe(CHUNK + WALK_LIMIT);
		for (let pos = 0; pos < size; pos += CHUNK) {
			const n = fs.readSync(fd, buf, 0, Math.min(CHUNK + WALK_LIMIT, size - pos), pos);
			extractFromBuffer(buf.subarray(0, n), found);
		}
	} finally {
		fs.closeSync(fd);
	}
	return { file: ordered(found) as Record<string, unknown>[] };
}

export function encodeSet(fds: FDS): Uint8Array {
	return FileDescriptorSet.encode(FileDescriptorSet.fromObject(fds)).finish();
}

export function decodeSet(bytes: Uint8Array): FDS {
	return FileDescriptorSet.toObject(FileDescriptorSet.decode(bytes)) as FDS;
}

export function rootFromSet(fds: FDS): protobuf.Root {
	// keepCase: field names stay as in the game's schema (class_name, not className).
	return (protobuf.Root as unknown as { fromDescriptor(d: unknown, o: object): protobuf.Root }).fromDescriptor(
		FileDescriptorSet.fromObject(fds),
		{ keepCase: true },
	);
}

function localData(): string {
	return process.env.LOCALAPPDATA ?? path.join(os.homedir(), ".local", "share");
}

/** Schema for an exe: our cache, then 7Hills Link's cache, then a scan of the exe. */
export function loadSchema(exe: string, cacheDir = path.join(localData(), "7HillsDeck")): FDS {
	const st = fs.statSync(exe);
	const key = `protoset-${st.size}-${Math.floor(st.mtimeMs / 1000)}.bin`;
	for (const dir of [cacheDir, path.join(localData(), "7HillsLink")]) {
		try {
			const fds = decodeSet(fs.readFileSync(path.join(dir, key)));
			if (hasService(fds)) return fds;
		} catch {
			/* no cache there */
		}
	}
	const fds = extractFromExe(exe);
	if (!hasService(fds)) throw new Error("This Star Citizen build has no telemetry service");
	try {
		fs.mkdirSync(cacheDir, { recursive: true });
		fs.writeFileSync(path.join(cacheDir, key), encodeSet(fds));
	} catch {
		/* cache is optional */
	}
	return fds;
}
