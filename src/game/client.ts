/**
 * Connection to the game's local telemetry service (gRPC on 127.0.0.1).
 *
 * Finds the running game, loads its schema, keeps the newest telemetry frame and sends
 * actions. Reconnects by itself; the Stream Deck keys only ever see `GameLink` events.
 */
import { EventEmitter } from "node:events";
import grpc from "@grpc/grpc-js";
import type protobuf from "protobufjs";
import { loadSchema, rootFromSet, SERVICE } from "./descriptor.js";
import { installFromExe, portsFor, runningGameExe, type GameInstall } from "./install.js";

export type Frame = Record<string, any>;
export type ActionResult = "OK" | "UNKNOWN_ACTION" | "MAP_INACTIVE" | "RATE_LIMITED" | "FAILED" | "HOLD_NOT_ALLOWED" | "FILTERED" | "NOT_IN_GAME" | "NO_LINK" | "NOT_SUPPORTED" | "RESTART_GAME" | "CFG_DENIED" | "PASSPHRASE_NEEDED" | "PASSPHRASE_REFUSED" | "ERROR";

export type LinkStatus = {
	/** streaming: telemetry frames come in; ready: actions only (frames come from 7Hills Link). */
	game: "not_running" | "connecting" | "streaming" | "ready" | "error";
	channel?: string;
	port?: number;
	actions: "unknown" | "available" | "not_supported";
	error?: string;
};

const TO_OBJECT: protobuf.IConversionOptions = { enums: String, longs: Number, defaults: false, arrays: true };
const ACTION_GAP_MS = 120;
const STALE_MS = 3000;

type ListDone = (e: grpc.ServiceError | null, r?: Frame) => void;

type Methods = {
	TelemetryStream(req: object, md: grpc.Metadata): grpc.ClientReadableStream<Frame>;
	TriggerGameAction(req: object, md: grpc.Metadata, cb: (e: grpc.ServiceError | null, r?: Frame) => void): void;
	ListTriggerableActions(req: object, md: grpc.Metadata, opts: grpc.CallOptions, cb: ListDone): void;
	close(): void;
};

export function makeClient(root: protobuf.Root, address: string): Methods {
	const t = (n: string) => root.lookupType(`sc.game.telemetry.v1.${n}`);
	const ser = (type: protobuf.Type) => (v: object) => Buffer.from(type.encode(type.fromObject(v)).finish());
	const de = (type: protobuf.Type) => (b: Buffer) => type.toObject(type.decode(b), TO_OBJECT);
	const path = (m: string) => `/${SERVICE}/${m}`;
	const Ctor = grpc.makeGenericClientConstructor(
		{
			TelemetryStream: { path: path("TelemetryStream"), requestStream: false, responseStream: true, requestSerialize: ser(t("TelemetryStreamRequest")), requestDeserialize: de(t("TelemetryStreamRequest")), responseSerialize: ser(t("TelemetryStreamResponse")), responseDeserialize: de(t("TelemetryStreamResponse")) },
			TriggerGameAction: { path: path("TriggerGameAction"), requestStream: false, responseStream: false, requestSerialize: ser(t("TriggerGameActionRequest")), requestDeserialize: de(t("TriggerGameActionRequest")), responseSerialize: ser(t("TriggerGameActionResponse")), responseDeserialize: de(t("TriggerGameActionResponse")) },
			ListTriggerableActions: { path: path("ListTriggerableActions"), requestStream: false, responseStream: false, requestSerialize: ser(t("ListTriggerableActionsRequest")), requestDeserialize: de(t("ListTriggerableActionsRequest")), responseSerialize: ser(t("ListTriggerableActionsResponse")), responseDeserialize: de(t("ListTriggerableActionsResponse")) },
		},
		"GameTelemetryService",
	);
	return new Ctor(address, grpc.credentials.createInsecure()) as unknown as Methods;
}

/** What the game wants on every call when it requires a passphrase: "authorization: Bearer <passphrase>". */
export function passphraseMetadata(passphrase: string | null): grpc.Metadata {
	const md = new grpc.Metadata();
	if (!passphrase) return md;
	try {
		md.set("authorization", `Bearer ${passphrase}`);
	} catch {
		/* characters a header can't carry: the game never uses them, so it refuses the call */
	}
	return md;
}

const refusedPassphrase = (e: grpc.ServiceError) => e.code === grpc.status.UNAUTHENTICATED || e.code === grpc.status.PERMISSION_DENIED;

/** Last word of an enum name: "TRIGGER_GAME_ACTION_STATUS_OK" → "OK", for whatever prefix the game uses. */
function statusName(s: unknown): string {
	const v = String(s ?? "");
	for (const k of ["HOLD_NOT_ALLOWED", "UNKNOWN_ACTION", "MAP_INACTIVE", "RATE_LIMITED", "FILTERED", "FAILED", "OK"]) if (v.endsWith(k)) return k;
	return v || "OK"; // proto3: a missing status is the first value
}

export class GameLink extends EventEmitter {
	status: LinkStatus = { game: "not_running", actions: "unknown" };
	frame: Frame | null = null;
	frameAt = 0;
	available = new Set<string>();
	install: GameInstall | null = null;
	/** The build sends hull and shields (5.0 and later). */
	hasHull = false;

	private client: Methods | null = null;
	private stream: grpc.ClientReadableStream<Frame> | null = null;
	private timer: NodeJS.Timeout | null = null;
	private queue: Promise<unknown> = Promise.resolve();
	private stopped = false;
	private watch: NodeJS.Timeout | null = null;
	/** The game build has TriggerGameAction (5.0 and later). */
	private schemaHasActions = false;

	constructor(
		private readonly findExe: () => Promise<string | null> = runningGameExe,
		private readonly ports: (inst: GameInstall) => number[] = (i) => portsFor(i.userCfg),
		/** false: only a connection for actions, no telemetry stream (the plugin reads frames from 7Hills Link). */
		private readonly frames = true,
		/** The game's telemetry passphrase, asked for on every call so a new one works at once. Never logged. */
		private readonly passphrase: () => string | null = () => null,
	) {
		super();
	}

	start(): void {
		this.stopped = false;
		this.safeTick();
	}

	stop(): void {
		this.stopped = true;
		if (this.timer) clearTimeout(this.timer);
		this.drop();
	}

	/** True while frames keep coming. */
	get live(): boolean {
		return this.status.game === "streaming" && Date.now() - this.frameAt < STALE_MS;
	}

	private setStatus(s: Partial<LinkStatus>): void {
		this.status = { ...this.status, ...s };
		this.emit("status", this.status);
	}

	private later(ms: number): void {
		if (this.stopped) return;
		if (this.timer) clearTimeout(this.timer);
		this.timer = setTimeout(() => this.safeTick(), ms);
	}

	private drop(): void {
		if (this.watch) clearInterval(this.watch);
		this.watch = null;
		this.stream?.cancel();
		this.stream = null;
		this.client?.close();
		this.client = null;
	}

	/** A failed lookup or connect must never take the plugin down; try again later. */
	private safeTick(): void {
		this.tick().catch((e) => {
			this.setStatus({ game: "error", error: String((e as Error)?.message ?? e) });
			this.later(15000);
		});
	}

	private async tick(): Promise<void> {
		if (this.stopped || this.stream || (!this.frames && this.client)) return;
		const exe = await this.findExe();
		if (!exe) {
			this.install = null;
			this.setStatus({ game: "not_running", channel: undefined, port: undefined, actions: "unknown" });
			return this.later(5000);
		}
		this.install = installFromExe(exe);
		let root: protobuf.Root;
		try {
			root = rootFromSet(loadSchema(exe));
		} catch (e) {
			this.setStatus({ game: "error", channel: this.install.channel, error: String((e as Error).message ?? e) });
			return this.later(15000);
		}
		this.schemaHasActions = Boolean(root.lookupService(SERVICE).methods.TriggerGameAction);
		this.hasHull = Boolean(root.lookupType("sc.game.telemetry.v1.VehicleState").fields.health);
		if (!this.frames && !this.schemaHasActions) {
			// Actions only, and this build has none (LIVE 4.x): nothing to connect to. Look again
			// later, a patch or a switch to PTU can bring them.
			this.setStatus({ game: "ready", channel: this.install.channel, error: undefined, actions: "not_supported" });
			return this.later(30000);
		}
		this.setStatus({ game: "connecting", channel: this.install.channel, error: undefined, actions: this.schemaHasActions ? "unknown" : "not_supported" });
		for (const port of this.ports(this.install)) {
			try {
				if (this.frames ? await this.tryPort(root, port) : await this.tryActionsPort(root, port)) return;
			} catch (e) {
				this.setStatus({ game: "error", error: String((e as Error).message ?? e) });
				return this.later(15000);
			}
		}
		this.later(4000);
	}

	/**
	 * Actions only: keep a client to the first port the game answers on. ListTriggerableActions
	 * tells a live server apart from a closed port; any answer but UNAVAILABLE means it is there.
	 * Checked again every 10 s, so a closed game is noticed.
	 */
	private tryActionsPort(root: protobuf.Root, port: number): Promise<boolean> {
		return new Promise((resolve) => {
			const client = makeClient(root, `127.0.0.1:${port}`);
			const list = (done: ListDone) => client.ListTriggerableActions({}, passphraseMetadata(this.passphrase()), { deadline: new Date(Date.now() + 1500) }, done);
			list((err, res) => {
				if (err && (err.code === grpc.status.UNAVAILABLE || err.code === grpc.status.DEADLINE_EXCEEDED)) {
					client.close();
					return resolve(false);
				}
				this.client = client;
				if (!err) {
					this.setAvailable(res);
					this.setStatus({ game: "ready", port, actions: "available" });
				} else this.setStatus({ game: "ready", port });
				if (this.watch) clearInterval(this.watch);
				const watch = setInterval(() => {
					list((e, r) => {
						if (this.client !== client) return;
						if (e && (e.code === grpc.status.UNAVAILABLE || e.code === grpc.status.DEADLINE_EXCEEDED)) {
							clearInterval(watch);
							this.drop();
							this.setStatus({ game: "connecting" });
							this.later(2000);
						} else if (!e && this.status.actions !== "available") {
							// Refused at first: 7Hills Link had not handed over the passphrase yet.
							this.setAvailable(r);
							this.setStatus({ actions: "available" });
						}
					});
				}, 10000);
				this.watch = watch;
				resolve(true);
			});
		});
	}

	/** Open the stream on one port; resolves true once the first frame arrives. */
	private tryPort(root: protobuf.Root, port: number): Promise<boolean> {
		return new Promise((resolve) => {
			const client = makeClient(root, `127.0.0.1:${port}`);
			const stream = client.TelemetryStream({}, passphraseMetadata(this.passphrase()));
			let first = true;
			const fail = setTimeout(() => {
				if (!first) return;
				first = false;
				stream.cancel();
				client.close();
				resolve(false);
			}, 3000);
			stream.on("data", (f: Frame) => {
				this.frame = f;
				this.frameAt = Date.now();
				if (first) {
					first = false;
					clearTimeout(fail);
					this.client = client;
					this.stream = stream;
					this.setStatus({ game: "streaming", port });
					this.probeActions();
					resolve(true);
				}
				this.emit("frame", f);
			});
			const end = () => {
				if (first) {
					first = false;
					clearTimeout(fail);
					client.close();
					resolve(false);
					return;
				}
				if (this.stream === stream) {
					this.drop();
					this.setStatus({ game: "connecting" });
					this.later(2000);
				}
			};
			stream.on("error", end);
			stream.on("end", end);
		});
	}

	private setAvailable(res?: Frame): void {
		this.available = new Set(((res?.actions ?? []) as { action_name: string }[]).map((a) => a.action_name));
	}

	private probeActions(): void {
		if (!this.schemaHasActions) return;
		this.client?.ListTriggerableActions({}, passphraseMetadata(this.passphrase()), {}, (err, res) => {
			if (err) return; // 5.0 with the actions switch off in user.cfg: the first press sets it

			this.setAvailable(res);
			this.setStatus({ actions: "available" });
		});
	}

	/** Send one action. Actions are spaced out so the game does not answer RATE_LIMITED. */
	trigger(action: string, holdMs = 0): Promise<ActionResult> {
		const run = async (): Promise<ActionResult> => {
			if (this.install && this.status.actions === "not_supported") return "NOT_SUPPORTED";
			if (!this.client || !this.install) return "NOT_IN_GAME";
			const passphrase = this.passphrase();
			const res = await new Promise<ActionResult>((resolve) => {
				this.client!.TriggerGameAction({ action_name: action, hold_ms: holdMs }, passphraseMetadata(passphrase), (err, r) => {
					// A 5.0 build without the actions line in user.cfg: the member turns on
					// Ship actions in 7Hills Link (Settings → Stream Deck). The plugin never writes user.cfg.
					if (err?.code === grpc.status.UNIMPLEMENTED) resolve("FILTERED");
					else if (err && refusedPassphrase(err)) resolve(passphrase ? "PASSPHRASE_REFUSED" : "PASSPHRASE_NEEDED");
					// The game answers this to every call for up to a second after several wrong passphrases.
					else if (err?.code === grpc.status.RESOURCE_EXHAUSTED) resolve("RATE_LIMITED");
					else if (err) resolve("ERROR");
					else resolve(statusName(r?.status) as ActionResult);
				});
			});
			await new Promise((r) => setTimeout(r, ACTION_GAP_MS));
			return res;
		};
		const p = this.queue.then(run, run);
		this.queue = p.catch(() => undefined);
		return p;
	}
}
