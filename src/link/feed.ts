/**
 * Reads 7Hills Link's local feed (deckfeed.py in the client).
 *
 * Link writes %LOCALAPPDATA%\7HillsLink\deck.json with a port and a key at every start;
 * this reads the file, opens GET /v1/stream with the key and keeps the newest status, own
 * telemetry frame and party view. Reconnects by itself and re-reads the file each time,
 * so a restarted Link or a new key is picked up within a couple of seconds.
 */
import { EventEmitter } from "node:events";
import fs from "node:fs";
import os from "node:os";
import type { MyShip } from "../ship.js";
import type { TimersPayload } from "../timers.js";
import path from "node:path";

export const API = 1;
export const USER_AGENT = "7HillsDeck/0.8.0";

export type LinkStatus = {
	version?: string;
	channel?: string | null;
	game?: boolean;
	telemetry?: boolean;
	linked?: boolean;
	sending?: boolean;
	/** Ship actions are on in Link and allowed from the seat the member sits in. */
	ship_actions?: boolean;
	/** The game's telemetry passphrase, only while Ship actions are on in Link. Never log it. */
	game_passphrase?: string | null;
	member?: string | null;
};

export type FeedState = "no_link" | "connecting" | "connected" | "refused" | "old_link";

export type PartyView = {
	party: { id: string; name: string; share_vitals?: boolean } | null;
	me?: string;
	my_ship_id?: string | null;
	players?: { user_id: string; name: string; crew_role?: string | null; seat_name?: string | null }[];
	ships?: {
		vehicle_id: string;
		label: string;
		class_name: string | null;
		reported_by: string;
		ship: Record<string, any> | null;
		parked: boolean;
		crew_seated: string[];
		crew_aboard: string[];
		updated_at: string;
		stations?: { user_id: string; seat_name: string | null; crew_role: string | null; weapons: { name: string | null; powered: boolean | null; ready: boolean | null }[]; updated_at: string }[];
	}[];
	/** Waypoints and bookmarks the member can be guided to (7Net lib/deck-nav.ts). */
	nav?: NavTarget[];
	/** Power bars of the ship the member is in (7Net lib/deck-power.ts). */
	power?: DeckPower | null;
	/** The ship they left and the way back to it (7Net lib/ship-mark-server.ts); missing from an older 7Net. */
	my_ship?: MyShip | null;
	fetched_at?: number;
};

export type NavTarget = {
	id: string;
	kind: "operation" | "squad" | "party" | "personal" | "shared" | "bookmark";
	name: string;
	from: string | null;
	body: string | null;
	body_name: string | null;
	lat: number | null;
	lon: number | null;
	space: { x: number; y: number; z: number } | null;
	place_id: string | null;
	qt_name: string | null;
	at: string | null;
	/** The way back to a ship they left (0.8.0). */
	ship?: boolean;
};

export type DeckPower = { class_name: string; supply: number | null; plants: { size: number | null; bars: number | null; name: string }[]; max: Record<string, number> };

/** Where the member is (7Hills Link 0.12.3, local only): the place and the exact position. */
export type Where = {
	place_id?: string;
	pos?: { body: string; lat: number; lon: number; alt?: number | null; hdg?: number | null; r?: number | null; seen_s?: number };
	space?: { sys: string; x: number; y: number; z: number; seen_s?: number };
};

/** One voice net as 7Hills Link lists it for the deck (voicenet.py deck_payload). */
export type VoiceNet = {
	id: string;
	/** org, party, ship, event_squad, command, squadron, squadron_leads, group, direct. */
	type: string;
	label: string;
	tag?: string | null;
	color?: string | null;
	/** The member's home squadron. */
	home?: boolean | null;
	can_talk?: boolean | null;
	/** The member is sending on it now. */
	me?: boolean | null;
	talking?: string[] | null;
	/** Switched on in Link (Org, squadrons and Squadron Leads can be switched off). */
	on?: boolean | null;
	/** Link 0.18.0: which earcup, the connection, how many are in it, the line under the name. */
	pan?: "left" | "both" | "right" | null;
	state?: string | null;
	people?: number | null;
	sub?: string | null;
};

/** Voice in 7Hills Link (0.16.0 and later): on, everything muted, and the nets. */
/** A friend as 7Hills Link 0.19.0 lists them for Talk to…: whether they can be sent to, and whether they talk to you now. */
export type VoiceContact = { id: string; name: string; online: boolean; reachable: boolean; dnd: boolean; talking: boolean };
/** Someone talking now: in a net, or to you (type "direct", `from` their profile id). */
export type VoiceTalker = { name: string; net: string; label?: string | null; type?: string | null; color?: string | null; from?: string };

export type VoicePayload = {
	on: boolean;
	/** Mute comms (Link 0.30.0; Mute all before): what other players say is silent. */
	deaf: boolean;
	/** Link 0.30.0: the comms level (Voices), 0 to 1.5. */
	voices?: number;
	nets: VoiceNet[];
	/** Link 0.19.0: you are sending now; you may send to people; your friends; who talks now. */
	me?: boolean;
	can_send?: boolean;
	contacts?: VoiceContact[];
	talkers?: VoiceTalker[];
	/** Link 0.25.0: the active channel (the net Active talk talks in), and the 7Net AI's talk key. */
	active?: { on: boolean; net: string | null; label: string | null };
	ai?: { allowed: boolean; can_listen: boolean; phase: string; left: number | null; total: number | null; error: string | null };
};

export function linkDir(): string {
	if (process.env.SEVENHILLS_LINK_DIR) return process.env.SEVENHILLS_LINK_DIR;
	const base = process.env.LOCALAPPDATA;
	return base ? path.join(base, "7HillsLink") : path.join(os.homedir(), ".7hills-link");
}

type DeckFile = { api: number; port: number; key: string };

function readDeckFile(): DeckFile | null {
	try {
		const d = JSON.parse(fs.readFileSync(path.join(linkDir(), "deck.json"), "utf8"));
		return typeof d.port === "number" && typeof d.key === "string" ? d : null;
	} catch {
		return null;
	}
}

/** Split an SSE byte stream into events. */
export class SseParser {
	private buf = "";
	constructor(private readonly onEvent: (event: string, data: string) => void) {}
	push(chunk: string): void {
		this.buf += chunk.replace(/\r\n/g, "\n");
		let i: number;
		while ((i = this.buf.indexOf("\n\n")) >= 0) {
			const block = this.buf.slice(0, i);
			this.buf = this.buf.slice(i + 2);
			let event = "message";
			const data: string[] = [];
			for (const line of block.split("\n")) {
				if (line.startsWith(":")) continue;
				if (line.startsWith("event:")) event = line.slice(6).trim();
				else if (line.startsWith("data:")) data.push(line.slice(5).replace(/^ /, ""));
			}
			if (data.length) this.onEvent(event, data.join("\n"));
		}
	}
}

export class LinkFeed extends EventEmitter {
	state: FeedState = "connecting";
	status: LinkStatus = {};
	frame: Record<string, any> | null = null;
	frameAt = 0;
	view: PartyView | null = null;
	where: Where | null = null;
	/** Voice nets from Link; null when Link has no voice (older than 0.16.0). */
	voice: VoicePayload | null = null;
	/** Game timers from 7Net through Link (0.26.0): null from an older Link or before the first answer. */
	timers: TimersPayload | null = null;
	private file: DeckFile | null = null;
	private abort: AbortController | null = null;
	private timer: NodeJS.Timeout | null = null;
	private stopped = false;

	start(): void {
		this.stopped = false;
		void this.connect();
	}

	stop(): void {
		this.stopped = true;
		if (this.timer) clearTimeout(this.timer);
		this.abort?.abort();
	}

	/**
	 * Tells Link something from a key (a voice talk key held or let go). Same key as the feed;
	 * false when Link is not there or said no.
	 */
	async post(route: string, body: Record<string, unknown>): Promise<boolean> {
		return (await this.send(route, body, 2000))?.ok ?? false;
	}

	/** The same, for a press 7Net answers: the status and what it said; null when Link is not there. */
	async ask<T>(route: string, body: Record<string, unknown>): Promise<{ status: number; json: T | null } | null> {
		const res = await this.send(route, body, 10_000);
		return res ? { status: res.status, json: (await res.json().catch(() => null)) as T | null } : null;
	}

	private async send(route: string, body: Record<string, unknown>, ms: number): Promise<Response | null> {
		const file = this.file ?? readDeckFile();
		if (!file || this.state !== "connected") return null;
		try {
			return await fetch(`http://127.0.0.1:${file.port}${route}`, {
				method: "POST",
				headers: { Authorization: `Bearer ${file.key}`, "User-Agent": USER_AGENT, "Content-Type": "application/json" },
				body: JSON.stringify(body),
				signal: AbortSignal.timeout(ms),
			});
		} catch {
			return null;
		}
	}

	/**
	 * The passphrase ship actions are sent with. Link decides whether the plugin gets one: null while
	 * Ship actions are off there or Link is away. The plugin never looks for it anywhere else.
	 */
	get gamePassphrase(): string | null {
		return this.state === "connected" && this.status.ship_actions === true ? this.status.game_passphrase || null : null;
	}

	private set(state: FeedState): void {
		if (this.state === state) return;
		this.state = state;
		this.emit("change");
	}

	private retry(ms: number): void {
		if (this.stopped) return;
		if (this.timer) clearTimeout(this.timer);
		this.timer = setTimeout(() => void this.connect(), ms);
	}

	private async connect(): Promise<void> {
		if (this.stopped) return;
		const file = readDeckFile();
		if (!file) {
			this.clear("no_link");
			return this.retry(2000);
		}
		if (file.api > API) {
			this.clear("old_link");
			return this.retry(10000);
		}
		this.file = file;
		this.abort = new AbortController();
		try {
			const res = await fetch(`http://127.0.0.1:${file.port}/v1/stream`, {
				headers: { Authorization: `Bearer ${file.key}`, "User-Agent": USER_AGENT, Accept: "text/event-stream" },
				signal: this.abort.signal,
			});
			if (res.status === 401) {
				this.clear("refused");
				return this.retry(1000); // a new key: read the file again
			}
			if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
			this.set("connected");
			const parser = new SseParser((ev, data) => this.onEvent(ev, data));
			const dec = new TextDecoder();
			for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) parser.push(dec.decode(chunk, { stream: true }));
		} catch {
			/* Link closed, restarted or not there */
		}
		this.clear("no_link");
		this.retry(1500);
	}

	private clear(state: FeedState): void {
		this.frame = null;
		this.view = null;
		this.where = null;
		this.voice = null;
		this.status = {};
		this.set(state);
		this.emit("change");
	}

	private onEvent(event: string, data: string): void {
		let v: any;
		try {
			v = JSON.parse(data);
		} catch {
			return;
		}
		if (event === "status") this.status = v ?? {};
		else if (event === "frame") {
			this.frame = v;
			this.frameAt = Date.now();
		} else if (event === "view") this.view = v;
		else if (event === "where") this.where = v;
		else if (event === "voice") this.voice = v && Array.isArray(v.nets) ? v : null;
		else if (event === "timers") this.timers = v && Array.isArray(v.timers) ? v : null;
		else if (event === "hello" && typeof v?.api === "number" && v.api > API) this.set("old_link");
		this.emit("change");
	}
}
