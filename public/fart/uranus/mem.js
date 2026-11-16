// Runs before Uranus on fart.huggett.ca. Uranus served over HTTP reads and
// writes its project through a small JSON API (api/list, api/file, ...);
// this answers that API from memory, so the editor works with no server.
// Edits last until the page is reloaded.
(() => {
	const files = new Map([["rock.fart", "{\n  \"version\": 1,\n  \"name\": \"rock\",\n  \"palette\": [\n    { \"name\": \"edge\", \"rgb\": [52, 74, 22, 255] },\n    { \"name\": \"rock\", \"rgb\": [185, 255, 102, 255] },\n    { \"name\": \"light\", \"rgb\": [224, 255, 184, 255] }\n  ],\n  \"parts\": [\n    {\n      \"name\": \"body\",\n      \"pivot\": [0, 0],\n      \"shapes\": [\n        { \"kind\": \"poly\", \"color\": \"edge\", \"points\": [[-6.9, -4.6], [3.45, -6.9], [9.2, -1.15], [5.75, 6.9], [-5.75, 5.75], [-9.2, 0]] },\n        { \"kind\": \"poly\", \"color\": \"rock\", \"points\": [[-6, -4], [3, -6], [8, -1], [5, 6], [-5, 5], [-8, 0]] },\n        { \"kind\": \"poly\", \"color\": \"light\", \"points\": [[-4, -2.5], [2.5, -4.2], [4, -1.5], [-1, 0]] }\n      ]\n    }\n  ],\n  \"states\": [\n    { \"name\": \"rest\", \"parts\": [{ \"part\": \"body\" }] },\n    { \"name\": \"up\", \"parts\": [{ \"part\": \"body\", \"offset\": [0, -1.5], \"rotate\": 0.12 }] }\n  ],\n  \"clips\": [\n    {\n      \"name\": \"bob\",\n      \"loop\": true,\n      \"keys\": [\n        { \"t\": 0, \"state\": \"rest\" },\n        { \"t\": 0.8, \"state\": \"up\", \"ease\": \"in-out\" },\n        { \"t\": 1.6, \"state\": \"rest\", \"ease\": \"in-out\" }\n      ]\n    }\n  ]\n}\n"], ["gem.fart", "{\n  \"version\": 1,\n  \"space\": \"3d\",\n  \"name\": \"gem\",\n  \"palette\": [\n    {\n      \"name\": \"gem\",\n      \"rgb\": [185, 255, 102, 255]\n    }\n  ],\n  \"parts\": [\n    {\n      \"name\": \"gem\",\n      \"pivot\": [0, 0, 0],\n      \"shapes\": [\n        {\n          \"kind\": \"mesh\",\n          \"color\": \"gem\",\n          \"points\": [[3.2, -3, 0], [1.6, -3, 2.771], [-1.6, -3, 2.771], [-3.2, -3, 0], [-1.6, -3, -2.771], [1.6, -3, -2.771], [6, 0, 0], [3, 0, 5.196], [-3, 0, 5.196], [-6, 0, 0], [-3, 0, -5.196], [3, 0, -5.196], [0, 7, 0]],\n          \"faces\": [[0, 1, 2, 3, 4, 5], [6, 7, 1, 0], [12, 7, 6], [7, 8, 2, 1], [12, 8, 7], [8, 9, 3, 2], [12, 9, 8], [9, 10, 4, 3], [12, 10, 9], [10, 11, 5, 4], [12, 11, 10], [11, 6, 0, 5], [12, 6, 11]]\n        }\n      ]\n    }\n  ],\n  \"states\": [\n    {\n      \"name\": \"rest\",\n      \"parts\": [\n        {\n          \"part\": \"gem\"\n        }\n      ]\n    },\n    {\n      \"name\": \"turned\",\n      \"parts\": [\n        {\n          \"part\": \"gem\",\n          \"rotate\": [0, 3.142, 0]\n        }\n      ]\n    }\n  ],\n  \"clips\": [\n    {\n      \"name\": \"spin\",\n      \"loop\": true,\n      \"keys\": [\n        {\n          \"t\": 0,\n          \"state\": \"rest\"\n        },\n        {\n          \"t\": 2,\n          \"state\": \"turned\"\n        },\n        {\n          \"t\": 4,\n          \"state\": \"rest\"\n        }\n      ]\n    }\n  ]\n}\n"]]);
	const mtimes = new Map([...files.keys()].map((k) => [k, Date.now()]));
	let stamp = 1;
	const touch = (p) => {
		mtimes.set(p, Date.now());
		stamp++;
	};
	const kindOf = (text) => {
		try {
			const d = JSON.parse(text);
			if (d.space === "3d") return "3D";
			return d.parts?.length ? "2D" : "palette";
		} catch {
			return "2D";
		}
	};
	const json = (v) => new Response(JSON.stringify(v), { headers: { "content-type": "application/json" } });
	const text = (s, status = 200) => new Response(s, { status });

	async function api(path, q, method, body) {
		const p = q.get("path");
		switch (path) {
			case "info":
				return json({ name: "fastart", trash: false });
			case "list":
				return json([...files.keys()]);
			case "stamp":
				return json(String(stamp));
			case "kinds":
				return json(Object.fromEntries([...files].map(([k, v]) => [k, { kind: kindOf(v), refs: [] }])));
			case "file":
				if (method === "PUT") {
					files.set(p, await body());
					touch(p);
					return text("");
				}
				if (method === "DELETE") {
					files.delete(p);
					stamp++;
					return json("deleted");
				}
				return files.has(p) ? text(files.get(p)) : text("not found", 404);
			case "stat":
				return json({ found: files.has(p), text: String(mtimes.get(p) ?? 0) });
			case "rename": {
				const from = q.get("from");
				files.set(q.get("to"), files.get(from));
				files.delete(from);
				touch(q.get("to"));
				return text("");
			}
			case "duplicate": {
				const copy = p.replace(/\.fart$/, " copy.fart");
				files.set(copy, files.get(p));
				touch(copy);
				return json(copy);
			}
			case "sidecar":
				return method === "PUT" ? text("") : new Response(null, { status: 204 });
			case "sidecar/ignore":
				return json("none");
			case "chat/status":
				return json({ found: false, path: "", busy: false });
			default:
				return text("not here", 404);
		}
	}

	const realFetch = window.fetch.bind(window);
	window.fetch = (input, init = {}) => {
		const url = new URL(typeof input === "string" ? input : input.url, location.href);
		const at = url.pathname.indexOf("/api/");
		if (url.origin !== location.origin || at < 0) return realFetch(input, init);
		const method = (init.method || "GET").toUpperCase();
		const body = async () => (typeof init.body === "string" ? init.body : new Response(init.body).text());
		return api(url.pathname.slice(at + 5), url.searchParams, method, body);
	};

	// embedded, the editor focusing its canvas must not scroll the page around it
	const focus = HTMLElement.prototype.focus;
	HTMLElement.prototype.focus = function (opts) {
		focus.call(this, { ...opts, preventScroll: true });
	};

	// the landing page's 2D / 3D toggle: checkpoint the open file (so leaving it
	// does not ask), then open the other one
	window.openSample = async (rel) => {
		const f = window.fastart;
		if (!f) return;
		if (f.ed.path.value) await f.editor.save();
		if (f.md.path.value) await f.model.save();
		await f.openDoc(rel);
		// a model reads as 3D from above and to the side, not head on
		if (f.md.path.value) f.md.turn.value = [-0.45, 0.6, 0];
	};

	// match the landing page, and open the rock instead of the file browser
	if (!localStorage.getItem("fastart.theme")) localStorage.setItem("fastart.theme", "dark");
	// on a phone, start with just the canvas; the panels open from the toolbar
	if (innerWidth < 700)
		for (const k of ["fastart.sidebar", "fastart.inspector"]) if (!localStorage.getItem(k)) localStorage.setItem(k, "closed");
	const open = setInterval(() => {
		const f = window.fastart;
		if (!f || f.project.screen.value !== "browse") return;
		clearInterval(open);
		f.openDoc("rock.fart");
	}, 50);
})();
