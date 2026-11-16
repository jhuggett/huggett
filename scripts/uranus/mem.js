// Runs before Uranus on fart.huggett.ca. Uranus served over HTTP reads and
// writes its project through a small JSON API (api/list, api/file, ...);
// this answers that API from memory, so the editor works with no server.
// Edits last until the page is reloaded.
(() => {
	const files = new Map([["rock.fart", ROCK_FART], ["gem.fart", GEM_FART]]);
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
