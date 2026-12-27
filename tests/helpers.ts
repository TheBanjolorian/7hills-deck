import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import grpc from "@grpc/grpc-js";
import protobuf from "protobufjs";
import descriptor from "protobufjs/ext/descriptor/index.js";

const here = path.dirname(fileURLToPath(import.meta.url));

export function fixtureRoot(live4 = false): protobuf.Root {
	const file = path.join(here, "fixtures", "telemetry.proto");
	if (!live4) return new protobuf.Root().loadSync(file, { keepCase: true });
	// LIVE 4.x: no ship actions in the schema.
	const text = fs
		.readFileSync(file, "utf8")
		.split("\n")
		.filter((l) => !/TriggerGameAction|Triggerable/.test(l))
		.join("\n");
	return protobuf.parse(text, new protobuf.Root(), { keepCase: true }).root;
}

/** A fake StarCitizen.exe: junk bytes with the schema's FileDescriptorProtos embedded, like the real one. */
export function fakeExe(live4 = false): string {
	const root = fixtureRoot(live4);
	const set = (root as unknown as { toDescriptor(e: string): { file: unknown[] } }).toDescriptor("proto3");
	const FDP = (descriptor as unknown as { FileDescriptorProto: protobuf.Type }).FileDescriptorProto;
	const parts: Buffer[] = [Buffer.alloc(5000, 0x41)];
	for (const f of set.file) {
		const obj = FDP.toObject(f as protobuf.Message) as { name?: string };
		obj.name = "sc/game/telemetry/v1/telemetry.proto";
		parts.push(Buffer.from(FDP.encode(FDP.fromObject(obj)).finish()));
		parts.push(Buffer.from([0xff, 0xff, 0x00, 0x13, 0x37]), Buffer.alloc(3000, 0x90));
	}
	const bin = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "deck-")), "PTU", "Bin64");
	fs.mkdirSync(bin, { recursive: true });
	const file = path.join(bin, "StarCitizen.exe");
	fs.writeFileSync(file, Buffer.concat(parts));
	return file;
}

type Answer = "OK" | "FILTERED";

/** A stand-in for the game's telemetry server, built from the same schema. */
export async function fakeGame(answer: () => Answer, frame?: () => object, passphrase: () => string | null = () => null) {
	const root = fixtureRoot();
	const t = (n: string) => root.lookupType(`sc.game.telemetry.v1.${n}`);
	const ser = (type: protobuf.Type) => (v: object) => Buffer.from(type.encode(type.fromObject(v)).finish());
	const de = (type: protobuf.Type) => (b: Buffer) => type.toObject(type.decode(b));
	const def = (name: string, req: string, res: string, stream = false) => ({
		path: `/sc.game.telemetry.v1.GameTelemetryService/${name}`, requestStream: false, responseStream: stream,
		requestSerialize: ser(t(req)), requestDeserialize: de(t(req)), responseSerialize: ser(t(res)), responseDeserialize: de(t(res)),
	});
	/** Like the game: without the right "authorization: Bearer <passphrase>", UNAUTHENTICATED. */
	const refused = (md: grpc.Metadata) => {
		const want = passphrase();
		return want != null && md.get("authorization")[0] !== `Bearer ${want}` ? { code: grpc.status.UNAUTHENTICATED, details: "authorization: Bearer <passphrase>" } : null;
	};
	const triggered: { action_name: string; hold_ms?: number }[] = [];
	const server = new grpc.Server();
	server.addService(
		{
			TelemetryStream: def("TelemetryStream", "TelemetryStreamRequest", "TelemetryStreamResponse", true),
			TriggerGameAction: def("TriggerGameAction", "TriggerGameActionRequest", "TriggerGameActionResponse"),
			ListTriggerableActions: def("ListTriggerableActions", "ListTriggerableActionsRequest", "ListTriggerableActionsResponse"),
		} as grpc.ServiceDefinition,
		{
			TelemetryStream(call: grpc.ServerWritableStream<object, object>) {
				const no = refused(call.metadata);
				if (no) return void call.emit("error", no);
				const send = () =>
					call.write(frame ? frame() : {
						vehicle: { state: { name: "AEGS_Gladius_1", class_name: "AEGS_Gladius", master_mode: { mode: "VEHICLE_MASTER_MODE_SCM" }, shields: { level: 0.8, faces: [0.8] }, health: 1 } },
						actor: { state: { locomotion: "SEATED", crew_role: "PILOT" } },
					});
				send();
				const iv = setInterval(send, 50);
				call.on("cancelled", () => clearInterval(iv));
			},
			TriggerGameAction(call: grpc.ServerUnaryCall<any, object>, cb: grpc.sendUnaryData<object>) {
				const no = refused(call.metadata);
				if (no) return cb(no);
				triggered.push(call.request);
				cb(null, { status: answer() });
			},
			ListTriggerableActions(call: grpc.ServerUnaryCall<any, object>, cb: grpc.sendUnaryData<object>) {
				const no = refused(call.metadata);
				if (no) return cb(no);
				cb(null, { actions: [{ action_name: "v_deploy_landing_system", category: "spaceship_movement" }] });
			},
		},
	);
	const port = await new Promise<number>((res, rej) => server.bindAsync("127.0.0.1:0", grpc.ServerCredentials.createInsecure(), (e, p) => (e ? rej(e) : res(p))));
	return { port, triggered, stop: () => server.forceShutdown() };
}

