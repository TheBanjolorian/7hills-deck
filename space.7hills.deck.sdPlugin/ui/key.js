// Property inspector for all three key types. Talks to Stream Deck over its WebSocket
// (connectElgatoStreamDeckSocket), no UI library needed.
(function () {
	const kindOf = (uuid) => (uuid.endsWith(".switch") ? "switch" : uuid.endsWith(".action") ? "action" : "status");
	let socket, context, uuid, settings = {}, list = [];

	const sel = document.getElementById("item");
	const custom = document.getElementById("custom");
	const customRow = document.getElementById("customRow");
	const hint = document.getElementById("hint");

	function save() {
		settings.item = sel.value;
		settings.custom = custom.value.trim();
		if (socket && socket.readyState === 1) socket.send(JSON.stringify({ event: "setSettings", context, action: uuid, payload: settings }));
		show();
	}

	function show() {
		const it = list.find((x) => x.id === sel.value);
		hint.textContent = (it && it.hint) || "";
		customRow.classList.toggle("hidden", sel.value !== "custom");
	}

	function fill(kind) {
		list = (window.DECK_CATALOG && window.DECK_CATALOG[kind]) || [];
		sel.innerHTML = "";
		const groups = {};
		for (const it of list) (groups[it.group] = groups[it.group] || []).push(it);
		if (kind !== "status") sel.appendChild(new Option("— pick —", ""));
		for (const g of Object.keys(groups)) {
			const og = document.createElement("optgroup");
			og.label = g;
			for (const it of groups[g]) og.appendChild(new Option(it.label, it.id));
			sel.appendChild(og);
		}
		sel.value = settings.item || (kind === "status" ? "ship" : "");
		custom.value = settings.custom || "";
		show();
	}

	sel.addEventListener("change", save);
	custom.addEventListener("change", save);

	window.connectElgatoStreamDeckSocket = (port, piUuid, registerEvent, info, actionInfo) => {
		const a = JSON.parse(actionInfo);
		context = a.context || piUuid;
		uuid = a.action;
		settings = (a.payload && a.payload.settings) || {};
		fill(kindOf(uuid));
		socket = new WebSocket("ws://127.0.0.1:" + port);
		socket.onopen = () => socket.send(JSON.stringify({ event: registerEvent, uuid: piUuid }));
		socket.onmessage = (m) => {
			const msg = JSON.parse(m.data);
			if (msg.event === "didReceiveSettings" && msg.payload && msg.payload.settings) {
				settings = msg.payload.settings;
				fill(kindOf(uuid));
			}
		};
	};
})();
