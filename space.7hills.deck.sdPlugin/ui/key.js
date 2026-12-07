// Property inspector for all three key types. Talks to Stream Deck over its WebSocket
// (connectElgatoStreamDeckSocket), no UI library needed.
//
// A choice is sent two ways: setSettings (Stream Deck stores it and tells the plugin) and
// sendToPlugin (the plugin stores it itself). Either one is enough for the key to change.
(function () {
	const kindOf = (uuid) => (uuid && uuid.endsWith(".switch") ? "switch" : uuid && uuid.endsWith(".action") ? "action" : uuid && uuid.endsWith(".voice") ? "voice" : "status");
	let socket, piUuid, context, uuid, settings = {}, list = [];

	const sel = document.getElementById("item");
	const custom = document.getElementById("custom");
	const customRow = document.getElementById("customRow");
	const customLabel = document.getElementById("customLabel");
	const hint = document.getElementById("hint");
	const saved = document.getElementById("saved");
	const conn = document.getElementById("conn");
	const setConn = (text, ok) => {
		conn.textContent = text;
		conn.className = ok ? "conn ok" : "conn bad";
	};

	const parse = (v) => {
		if (v && typeof v === "object") return v;
		try {
			return JSON.parse(v || "{}");
		} catch (e) {
			return {};
		}
	};

	let lastSendFailed = false;
	function send(msg) {
		if (socket && socket.readyState === 1) {
			socket.send(JSON.stringify(msg));
			return true;
		}
		return false;
	}

	function save() {
		settings = Object.assign({}, settings, { item: sel.value, custom: custom.value.trim() });
		// Stream Deck wants the inspector's own UUID as context; older notes say the action's.
		// Send to both when they differ: a message for an unknown context is dropped.
		let ok = false;
		for (const ctx of contexts()) {
			ok = send({ event: "setSettings", context: ctx, action: uuid, payload: settings }) || ok;
			ok = send({ event: "sendToPlugin", context: ctx, action: uuid, payload: { setSettings: settings } }) || ok;
		}
		lastSendFailed = !ok;
		show();
	}

	function contexts() {
		return context && context !== piUuid ? [piUuid, context] : [piUuid];
	}

	function labelOf(id) {
		const it = list.find((x) => x.id === id);
		return it ? it.label : id;
	}

	function show() {
		const it = list.find((x) => x.id === sel.value);
		hint.textContent = (it && it.hint) || "";
		const isPage = sel.value === "page";
		customRow.classList.toggle("hidden", sel.value !== "custom" && !isPage);
		customLabel.textContent = isPage ? "Page name and number" : "Game action name";
		custom.placeholder = isPage ? "ENGINEERING 1/7" : "v_lights_on";
		saved.textContent = lastSendFailed ? "NOT sent: no connection to Stream Deck" : settings.item ? "Saved: " + labelOf(settings.item) : "Nothing saved yet";
	}

	function fill(kind) {
		list = (window.DECK_CATALOG && window.DECK_CATALOG[kind]) || [];
		sel.innerHTML = "";
		const groups = {};
		for (const it of list) (groups[it.group] = groups[it.group] || []).push(it);
		sel.appendChild(new Option("— pick —", ""));
		for (const g of Object.keys(groups)) {
			const og = document.createElement("optgroup");
			og.label = g;
			for (const it of groups[g]) og.appendChild(new Option(it.label, it.id));
			sel.appendChild(og);
		}
		sel.value = settings.item || "";
		custom.value = settings.custom || "";
		show();
	}

	sel.addEventListener("change", save);
	custom.addEventListener("change", save);

	window.connectElgatoStreamDeckSocket = (port, inUuid, registerEvent, info, actionInfo) => {
		const a = parse(actionInfo);
		piUuid = inUuid;
		context = a.context || inUuid;
		uuid = a.action;
		settings = (a.payload && a.payload.settings) || {};
		fill(kindOf(uuid));
		setConn("Connecting to Stream Deck…", false);
		try {
			socket = new WebSocket("ws://127.0.0.1:" + port);
		} catch (e) {
			setConn("Can't connect to Stream Deck: " + e, false);
			return;
		}
		socket.onopen = () => {
			send({ event: registerEvent, uuid: piUuid });
			for (const ctx of contexts()) {
				send({ event: "getSettings", context: ctx });
				send({ event: "sendToPlugin", context: ctx, action: uuid, payload: { hello: "via=" + String(ctx).slice(0, 8) + " pi=" + String(piUuid).slice(0, 8) + " ctx=" + String(context).slice(0, 8) } });
			}
			setConn("Connected to Stream Deck", true);
		};
		socket.onerror = () => setConn("Connection to Stream Deck failed", false);
		socket.onclose = (e) => setConn("Stream Deck closed the connection (" + e.code + ")", false);
		socket.onmessage = (m) => {
			const msg = parse(m.data);
			if (msg.event === "didReceiveSettings" && msg.payload && msg.payload.settings) {
				settings = msg.payload.settings;
				fill(kindOf(uuid));
			}
		};
	};
})();
