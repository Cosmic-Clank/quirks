// app.js: ties everything together. It builds the windows, reads your keys, pedals and
// gamepad, sends them to the simulation, and hands what comes back to the drawings.
//
// The simulation runs in two background workers. One is the car you drive. The other
// only measures power curves, so the live engine never has to wait for it.
(function () {
	"use strict";
	const ES = window.ES;
	const $ = selector => document.querySelector(selector);
	const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
	// Remainder that is never negative, for angles that wrap around.
	const mod = (a, b) => ((a % b) + b) % b;

	// Remembers your settings between visits. Private windows may refuse, and that is fine.
	const store = {
		get(k, d) {
			try {
				const v = localStorage.getItem("pel." + k);
				return v == null ? d : JSON.parse(v);
			} catch (e) {
				return d;
			}
		},

		set(k, v) {
			try {
				localStorage.setItem("pel." + k, JSON.stringify(v));
			} catch (e) {
				// nothing to do
			}
		},
	};

	// Make a page element: el("button", { textContent: "Hi", on: { click: wave } }, ...children)
	const el = (tag, settings, ...children) => {
		const element = document.createElement(tag);
		for (const name in settings) {
			if (name === "on") {
				for (const event in settings.on) {
					element.addEventListener(event, settings.on[event]);
				}
			} else if (name in element && name !== "list") {
				element[name] = settings[name];
			} else {
				element.setAttribute(name, settings[name]);
			}
		}
		element.append(...children);
		return element;
	};
	const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;

	// Phones get smaller pixels, so that more of each window fits on the screen. The size
	// is rounded so that one of our pixels always covers a whole number of real ones.
	const isPhone = matchMedia("(max-width: 760px)").matches;
	const dpr = window.devicePixelRatio || 1;
	const PIXEL_SIZE = isPhone && dpr > 1 ? Math.round(1.5 * dpr) / dpr : 2;

	// --- The simulation ------------------------------------------------------------
	const simWorker = new Worker("sim/worker.js");
	const dynoWorker = new Worker("sim/worker.js");
	const send = message => (message.t === "dyno" ? dynoWorker : simWorker).postMessage(message);
	const audio = new window.AudioOut(simWorker);

	// --- State ---------------------------------------------------------------------
	let cfg = null; // the settings of the car, as listed in sim/config.js
	let built = null; // what the worker told us about the car it built from them
	let snapshot = null; // the latest news from the simulation
	const cycleData = {}; // recordings of the last engine cycle, for the drawings
	const CYCLE_DATA = [
		"pressureMap",
		"tempMap",
		"burntMap",
		"intakeSpeedMap",
		"exhaustSpeedMap",
		"waves",
	];
	let presetId = store.get("preset", "muscle");
	let waiting = false; // asked for a snapshot that hasn't arrived yet
	let lastFull = 0;
	let shownAngle = 0; // crank angle in the picture, which runs slower than the real one
	let lastFrameAt = performance.now();
	let strobe = 25; // how many times slower. 1 is real speed, 0 is turning by hand
	let scale = 1; // speed of time itself
	let selected = 0; // the cylinder you clicked
	let frames = 0;
	let fps = 60;
	const state = {
		speed: 0,
		rpm: 0,
		topSpeed: 0,
		timeTo100: 0,
		runTimer: null,
		frame: 0,
		distance: 0,
		carSpeed: 0,
		acceleration: 0,
		brake: 0,
		P: [],
		timeScale: 1,
		meanPressure: [],
	};
	// Each pedal goes from 0 (up) to 1 (floored). The strongest of the three wins.
	const pedalsNow = { gas: 0, brake: 0, clutch: 0 };
	const fromKeys = { gas: 0, brake: 0, clutch: 0 };
	const fromTouch = { gas: 0, brake: 0, clutch: 0 };
	let fromGamepad = { gas: 0, brake: 0, clutch: 0 };
	const options = Object.assign(
		{ assist: true, auto: true, tc: true, damage: true, calm: reduced, gasKey: 0.4, rumble: 0.8, leftPedal: "clutch" },
		store.get("opts", {}),
	);
	if (!(options.gasKey >= 0.1 && options.gasKey <= 1)) {
		options.gasKey = 0.4;
	}

	// --- Windows -------------------------------------------------------------------
	const WINDOWS = [
		[
			"engine",
			"Engine",
			"The cutaway is drawn from the simulation. Colour shows how hot the gas is: blue is cool air, then purple, red, orange, yellow and white for burning. Solid colour means high pressure, specks mean low.\n\nEach piston does four strokes: SUCK air and fuel in, SQUEEZE it, BANG (a spark lights it and the push turns the crankshaft), BLOW the burnt gas out. One full cycle takes two turns.\n\nAt real speed it is a blur, so the view works like a strobe light: the engine really is running at full speed, you just see it slowed down. Click a cylinder to follow it in the other windows.",
		],
		[
			"road",
			"Road",
			"The car is a real mass being pushed by its tyres. Wheelspin, nose lift under power, hills and top speed come from the forces, not from a script.\n\nTyres can only push so hard. Ask for more and they spin. That is what the GRIP lamp shows.",
		],
		[
			"gear",
			"Clutch and gearbox",
			"An engine makes little twist at low speed and can't stop without dying, so a car needs two things.\n\nThe clutch is two plates pressed together. Press the pedal and they part, so the engine can spin while the car stands still. Let it up gently and they rub until both turn at the same speed.\n\nGears trade speed for twist. In first, the engine turns many times for each turn of the wheels, so it pulls hard but runs out of revs soon. Orange shows the path the power is taking right now.",
		],
		[
			"wave",
			"Exhaust pressure waves",
			"Every time an exhaust valve opens, a pulse of squeezed gas runs down the pipe at about 600 metres a second. Where pipes join or end, part of it bounces back.\n\nIf a suction wave (blue) gets back to the valve at the right moment, it pulls the last burnt gas out and the engine makes more power. That is what tuned headers are for.\n\nThe wave leaving the tailpipe on the right is exactly what you are hearing.",
		],
		[
			"dyno",
			"Power graph",
			"A dyno is a machine that holds the engine at one speed and measures how hard it twists. This one runs your engine through its whole range in the background each time you change a part.\n\nGreen is twist, yellow is power (twist times speed). Dotted lines are the engine before you changed it. Crosses are the published figures for the real engine it follows. The white dot is you, now.",
		],
		[
			"cycle",
			"Cylinder pressure",
			"Each row is one cylinder, in the order they fire. Left to right is one full cycle of the engine. Each hill is a bang. The spacing of the hills is the rhythm you hear: even spacing sounds smooth, uneven spacing burbles.",
		],
		[
			"pv",
			"Push against space",
			"Left to right is how much room there is above the piston, bottom to top is the pressure there. The engine goes round this loop each cycle. The shaded area is the work you get out.\n\nClose the throttle and a second small loop opens at the bottom: that is effort wasted sucking air past a nearly shut door.",
		],
		[
			"flow",
			"Where the fuel goes",
			"Most of the energy in fuel never reaches the wheels. It leaves as heat in the coolant and the exhaust. A good petrol engine turns about a third into motion, a diesel a bit more.\n\nEvery joule is counted in the simulation, so these always add up.",
		],
		[
			"spec",
			"Sound",
			"Time falls down the screen, low notes are on the left. Bright lines are the notes the engine makes. The strongest usually sit at the number of bangs per second and its multiples. Uneven engines fill in the gaps, which is why they sound rough.",
		],
		["learn", "Driving lessons", ""],
		[
			"pad",
			"Controller",
			"This is your controller, live. Everything you feel comes from the simulation: the beat at idle is the real firing order of this engine, so try the Harley, then a V12.\n\nThe bars on the sides are the triggers. Their color shows how stiff each part of the travel is. A DualSense really pushes back: the gas hammers at the rev limiter and shivers when the tyres spin, and the clutch is stiff in the middle, where the plates bite. In a car without a clutch pedal, that trigger is limp. When the anti-lock works, you feel it in the grips. With a USB cable, the car can also play from the speaker in the controller.\n\nTurn off Clutch help to use the clutch yourself. Then you can slow down for a corner like a real driver: brake with the left stick, press the clutch, blip the gas and change down, all at the same time.",
		],
	];
	const views = {};

	function buildWindows() {
		const grid = $("#grid");
		for (const [id, title, text] of WINDOWS) {
			const scr = el("div", { className: "scr" });
			const head = el(
				"header",
				{},
				el("h2", { textContent: title }),
				el("span", { className: "tools", id: "tools-" + id }),
			);
			const w = el("section", { className: "win", id: "w-" + id }, head, scr);
			if (text) {
				const info = el("div", { className: "info", hidden: true });
				text.split("\n\n").forEach(t => info.append(el("p", { textContent: t })));
				info.append(
					el("button", {
						className: "btn",
						textContent: "Got it",
						on: {
							click: () => {
								info.hidden = true;
								q.setAttribute("aria-pressed", "false");
							},
						},
					}),
				);
				scr.append(info);
				const q = el("button", {
					className: "tb",
					textContent: "?",
					title: "What am I looking at?",
					"aria-label": "Explain " + title,
					"aria-pressed": "false",
					on: {
						click: () => {
							info.hidden = !info.hidden;
							q.setAttribute("aria-pressed", String(!info.hidden));
						},
					},
				});
				head.lastChild.append(q);
			}
			if (id !== "learn") {
				const b = el("button", {
					className: "tb",
					textContent: "□",
					title: "Bigger",
					"aria-label": "Resize " + title,
					on: {
						click: () => {
							const on = w.classList.toggle("max");
							b.textContent = on ? "–" : "□";
							setTimeout(
								() => w.scrollIntoView({ block: "nearest", behavior: reduced ? "auto" : "smooth" }),
								30,
							);
						},
					},
				});
				head.lastChild.append(b);
				const c = el("canvas", { id: "c-" + id });
				c.setAttribute("role", "img");
				c.setAttribute("aria-label", title + " display");
				scr.prepend(c);
			}
			grid.append(w);
		}
		const mk = (id, C) => {
			const p = new window.Pix($("#c-" + id), PIXEL_SIZE);
			views[id] = new C(p);
		};
		mk("engine", window.EngineView);
		mk("gear", window.GearView);
		mk("wave", window.WaveView);
		mk("dyno", window.DynoView);
		mk("cycle", window.CycleView);
		mk("pv", window.PVView);
		mk("flow", window.FlowView);
		mk("spec", window.SpecView);
		mk("road", window.RoadView);
		views.dials = new window.Dials(new window.Pix($("#c-dials"), PIXEL_SIZE));
		views.shift = new window.Shifter(new window.Pix($("#c-shift"), PIXEL_SIZE), g => {
			send(Object.assign({ t: "gear" }, g));
		});

		// engine window tools
		const t = $("#tools-engine");
		const vs = el("select", {
			id: "viewspeed",
			title: "How fast the engine picture moves",
			"aria-label": "Engine picture speed",
		});
		[
			["1", "Real speed"],
			["8", "Strobe ÷8"],
			["25", "Strobe ÷25"],
			["100", "Strobe ÷100"],
			["0", "Turn by hand"],
		].forEach(([v, n]) => vs.append(el("option", { value: v, textContent: n })));
		vs.value = "25";
		vs.onchange = () => {
			strobe = +vs.value;
			$("#hand").hidden = strobe !== 0;
		};
		const z = el("button", {
			className: "tb w",
			textContent: "Zoom in",
			on: {
				click: () => {
					const v = views.engine;
					v.zoom = !v.zoom;
					z.textContent = v.zoom ? "See all" : "Zoom in";
				},
			},
		});
		t.prepend(vs, z);
		$("#w-engine .scr").append(
			el("input", {
				type: "range",
				id: "hand",
				min: 0,
				max: 1000,
				step: 1,
				value: 0,
				hidden: true,
				"aria-label": "Turn the crankshaft by hand",
				on: {
					input: e => {
						shownAngle = ((e.target.value / 1000) * built.lay.cycle * Math.PI) / 180;
					},
				},
			}),
			el("p", { className: "strip", id: "eninfo" }),
		);
		$("#c-engine").addEventListener("click", e => {
			const r = e.target.getBoundingClientRect();
			const x = (e.clientX - r.left) / PIXEL_SIZE;
			const y = (e.clientY - r.top) / PIXEL_SIZE;
			let b = null;
			let bd = 1e9;
			for (const h of views.engine.hits) {
				const d = Math.hypot(h[0] - x, h[1] - y);
				if (d < bd) {
					bd = d;
					b = h;
				}
			}
			if (b && bd < b[2] * 1.5 + 12) {
				selected = b[3];
			}
		});
		const pl = el("button", {
			className: "tb w",
			textContent: "Log scale",
			on: {
				click: () => {
					views.pv.log = !views.pv.log;
					pl.textContent = views.pv.log ? "Log scale" : "Plain scale";
				},
			},
		});
		$("#tools-pv").prepend(pl);
		// sound tools
		const mic = el("select", { id: "mic", "aria-label": "Where you listen from" });
		[
			["behind", "Behind the car"],
			["bay", "Under the bonnet"],
			["cabin", "Driver's seat"],
			["track", "Trackside fly-by"],
		].forEach(([v, n]) => mic.append(el("option", { value: v, textContent: n })));
		mic.onchange = () => {
			send({ t: "mic", k: mic.value });
			store.set("mic", mic.value);
		};
		mic.value = store.get("mic", "behind");
		const room = el("select", { id: "room", "aria-label": "Place" });
		[
			["open", "Open air"],
			["garage", "Garage"],
			["tunnel", "Tunnel"],
		].forEach(([v, n]) => room.append(el("option", { value: v, textContent: n })));
		room.onchange = () => audio.setRoom(room.value);
		$("#tools-spec").prepend(mic, room);
		const mx = el("div", { className: "mix" });
		for (const [k, n] of [
			["exhaust", "Exhaust"],
			["intake", "Intake"],
			["block", "Metal"],
			["turbo", "Boost"],
			["gears", "Gears"],
			["road", "Road"],
		]) {
			const i = el("input", {
				type: "range",
				min: 0,
				max: 2,
				step: 0.05,
				value: 1,
				id: "mix-" + k,
				on: { input: () => send({ t: "mix", v: { [k]: +i.value } }) },
			});
			mx.append(el("label", {}, n, i));
		}
		$("#w-spec .scr").append(mx);
	}

	// --- Garage --------------------------------------------------------------------
	// These can change while driving. Anything else means building a new engine.
	const LIVE = new Set([
		"octane",
		"lambda",
		"sparkTrim",
		"overrun",
		"limiter",
		"mu",
		"cda",
		"mass",
		"grade",
	]);
	let tab = "Block";
	let rebuildTimer = 0;
	let dynoId = 0;
	const stockCurves = {};

	// Call this after changing a setting.
	function changed(key) {
		if (LIVE.has(key)) {
			send({ t: "live", v: { [key]: cfg[key] } });
		} else {
			clearTimeout(rebuildTimer);
			rebuildTimer = setTimeout(() => {
				cfg = ES.fixCfg(cfg);
				send({ t: "cfg", cfg, soft: true });
			}, 180);
		}
		if (
			key !== "mass" &&
			key !== "mu" &&
			key !== "cda" &&
			key !== "grade" &&
			key !== "ratios" &&
			key !== "final"
		) {
			queueDyno();
		}
		store.set("cfg", cfg);
		title();
	}
	let dynoTimer = 0;
	function queueDyno() {
		clearTimeout(dynoTimer);
		dynoTimer = setTimeout(() => {
			send({ t: "dyno", cfg, id: ++dynoId });
		}, 500);
	}

	// The line under the title: what engine this is and how it fires.
	function title() {
		const manual = cfg.box === "manual" || cfg.box === "dogbox";
		$("#o-auto").disabled = manual;
		$("#o-auto").parentNode.title = manual
			? "This gearbox only changes when you do. Fit an automated manual, twin-clutch, automatic or CVT to let it shift."
			: "";
		const layout = ES.buildLayout(cfg.layout, cfg.bank);
		const litres = ES.displacement(cfg, layout) * 1000;
		const stock = ES.PRESETS[presetId];
		const modified =
			stock &&
			Object.keys(stock).some(
				k => k !== "id" && JSON.stringify(ES.fixCfg(stock)[k]) !== JSON.stringify(cfg[k]),
			);
		$("#spec").textContent =
			litres.toFixed(1) +
			" litre " +
			layout.name +
			(cfg.boost === "turbo" ? ", turbo" : cfg.boost === "super" ? ", supercharged" : "") +
			(modified ? " (modified)" : "");
		$("#blurb").textContent = ES.LAYOUTS[cfg.layout].note;
		const gaps = ES.firingGaps(layout);
		$("#gaps").textContent =
			"Gaps between bangs: " +
			(new Set(gaps).size === 1 ? "every " + gaps[0] + "°" : gaps.join("° ") + "°");
	}

	// Build the garage's tabs and the controls on the open one, from the list in config.js.
	function drawTabs() {
		const tabs = [...new Set(ES.SCHEMA.map(s => s.t))];
		const T = $("#tabs");
		T.replaceChildren(
			...tabs.map(t =>
				el("button", {
					className: "tab",
					role: "tab",
					textContent: t,
					"aria-selected": String(t === tab),
					on: {
						click: () => {
							tab = t;
							drawTabs();
						},
					},
				}),
			),
		);
		const lay = ES.buildLayout(cfg.layout, cfg.bank);
		const F = $("#fields");
		F.replaceChildren();
		for (const s of ES.SCHEMA) {
			if (s.t !== tab || (s.show && !s.show(cfg, lay))) {
				continue;
			}
			const id = "f-" + (s.id || s.k);
			const row = el("div", { className: "field" });
			const lab = el("label", { htmlFor: id, textContent: s.label });
			row.append(lab);
			if (s.type === "num") {
				const num = el("input", {
					type: "number",
					id,
					min: s.min,
					max: s.max,
					step: s.step,
					value: cfg[s.k],
				});
				const rng = el("input", {
					type: "range",
					min: s.min,
					max: s.max,
					step: s.step,
					value: cfg[s.k],
					"aria-label": s.label,
				});
				const set = v => {
					v = clamp(+v || 0, s.min, s.max);
					cfg[s.k] = v;
					num.value = v;
					rng.value = v;
					changed(s.k);
				};
				rng.oninput = () => set(rng.value);
				num.onchange = () => set(num.value);
				row.append(
					el("span", { className: "val" }, num, el("small", { textContent: s.unit || "" })),
					rng,
				);
			} else if (s.type === "pick") {
				const sl = el("select", { id });
				s.opts.forEach(([v, n]) => sl.append(el("option", { value: v, textContent: n })));
				sl.value = String(cfg[s.k]);
				sl.onchange = () => {
					const o = s.opts.find(q => String(q[0]) === sl.value);
					cfg[s.k] = o[0];
					if (s.pair) {
						cfg[s.pair] = o[0];
					}
					if (s.k === "layout") {
						const d = ES.LAYOUTS[o[0]];
						if (d.defBank) {
							cfg.bank = d.defBank;
						}
					}
					if (s.k === "kind") {
						cfg.cr = o[0] === "diesel" ? 16.5 : 10.5;
						cfg.lambda = o[0] === "diesel" ? 1.35 : 0.88;
						if (o[0] === "diesel") {
							cfg.redline = Math.min(cfg.redline, 5000);
						}
					}
					if (s.k === "header" && o[0] === "stacks") {
						cfg.muffler = "straight";
						cfg.cross = "none";
						cfg.pipeL = Math.min(cfg.pipeL, 0.5);
					}
					if (s.k === "boost" && o[0] !== "na") {
						if (cfg.kind !== "diesel") {
							cfg.cr = Math.min(cfg.cr, 9.5);
						}
						if (cfg.header === "stacks" && o[0] === "turbo") {
							cfg.header = "4-1";
						}
					}
					cfg = ES.fixCfg(cfg);
					changed(s.k);
					drawTabs();
				};
				row.append(sl);
			} else if (s.type === "ratios") {
				const box = el("div", { className: "ratios" });
				cfg.ratios.forEach((r, i) => {
					const n = el("input", {
						type: "number",
						min: 0.4,
						max: 8,
						step: 0.01,
						value: r,
						"aria-label": "Gear " + (i + 1),
					});
					n.onchange = () => {
						cfg.ratios[i] = clamp(+n.value || 1, 0.4, 8);
						changed("ratios");
					};
					box.append(el("span", {}, String(i + 1), n));
				});
				box.append(
					el("button", {
						className: "btn",
						textContent: "Add gear",
						disabled: cfg.ratios.length > 8,
						on: {
							click: () => {
								cfg.ratios.push(Math.round(cfg.ratios[cfg.ratios.length - 1] * 82) / 100);
								changed("ratios");
								drawTabs();
							},
						},
					}),
					el("button", {
						className: "btn",
						textContent: "Remove",
						disabled: cfg.ratios.length < 2,
						on: {
							click: () => {
								cfg.ratios.pop();
								changed("ratios");
								drawTabs();
							},
						},
					}),
				);
				row.append(box);
			}
			row.append(el("p", { className: "hint", textContent: s.hint }));
			F.append(row);
		}
	}

	// Switch to another engine. keepCfg is a changed version of it, if there is one.
	function load(presetName, keepCfg) {
		presetId = presetName;
		store.set("preset", presetName);
		cfg = keepCfg || ES.fixCfg(ES.PRESETS[presetName]);
		selected = 0;
		send({ t: "cfg", cfg, soft: true });
		store.set("cfg", cfg);
		$("#preset").value = presetName;
		$("#pblurb").textContent = ES.PRESETS[presetName].blurb;
		drawTabs();
		title();
		if (stockCurves[presetName]) {
			views.dyno.ghost = stockCurves[presetName];
		} else {
			views.dyno.ghost = null;
		}
		views.dyno.cur = null;
		if (keepCfg) {
			queueDyno();
		} else {
			send({ t: "dyno", cfg, id: ++dynoId });
		}
		state.topSpeed = 0;
		state.timeTo100 = 0;
		state.runTimer = null;
		before = {};
		for (const k in saidAt) {
			delete saidAt[k];
		}
		$("#log").textContent = "";
	}

	// A build code is the preset's name plus everything you changed, packed into text.
	function shareCode() {
		const stock = ES.fixCfg(ES.PRESETS[presetId]);
		const changes = {};
		for (const k in cfg) {
			if (
				k !== "ref" &&
				k !== "name" &&
				k !== "blurb" &&
				JSON.stringify(cfg[k]) !== JSON.stringify(stock[k])
			) {
				changes[k] = cfg[k];
			}
		}
		return "PEL1." + presetId + "." + btoa(JSON.stringify(changes));
	}

	// The other way around. Codes can come from strangers, so only known settings with
	// sensible values are let through.
	function readCode(text) {
		const match = /^PEL1\.([a-z0-9]+)\.([A-Za-z0-9+/=]*)$/.exec(text.trim());
		if (!match || !ES.PRESETS[match[1]]) {
			return false;
		}
		let changes;
		try {
			changes = JSON.parse(atob(match[2]));
		} catch (e) {
			return false;
		}
		const cfg = ES.fixCfg(ES.PRESETS[match[1]]);
		for (const setting of ES.SCHEMA) {
			if (setting.k in changes) {
				const value = changes[setting.k];
				if (setting.type === "num" && typeof value === "number") {
					cfg[setting.k] = clamp(value, setting.min, setting.max);
				} else if (setting.type === "pick" && setting.opts.some(o => o[0] === value)) {
					cfg[setting.k] = value;
				} else if (setting.type === "ratios" && Array.isArray(value)) {
					cfg[setting.k] = value.slice(0, 9).map(q => clamp(+q || 1, 0.4, 8));
				}
			}
		}
		if (changes.nIn) {
			cfg.nEx = cfg.nIn;
		}
		load(match[1], ES.fixCfg(cfg));
		return true;
	}

	// --- Story: what just happened, in plain words ---------------------------------
	// Each entry: [what to say, how many seconds before saying it again].
	const MESSAGES = {
		nostart: [
			"It won't catch. This build may be too extreme to run. Try milder valve timing or more compression, or press Back to stock in the garage.",
			1,
		],
		shift: null,
		pad: [
			"Controller found. Scroll down to the Controller window to see what every button does, and to set how it feels.",
			60,
		],
		grind: [
			"That crunch is gear teeth hitting each other. The two shafts were turning at different speeds. Press the clutch fully before you change.",
			6,
		],
		missed: ["Missed it. The teeth could not line up, so the box fell into neutral.", 4],
		blown: [
			"You spun it so fast that the pistons tore the rods apart. Press Rebuild for a new engine.",
			1,
		],
		revlock: ["You can't pick reverse while rolling forward. Stop first.", 3],
		overrev: ["The gearbox computer refused: that gear would spin the engine past its limit.", 4],
		stall: [
			"Stalled. The engine had to turn the wheels from standstill and ran out of push. Clutch in, start it, more gas, let the pedal up slower.",
			3,
		],
		limit: [
			"That stutter is the rev limiter: the computer cuts the fuel so the engine doesn't fling itself apart. Change up.",
			9,
		],
		knock: [
			"Hear a ping? The last of the fuel exploded by itself instead of burning smoothly. The computer is lighting the spark later to stop it. Try higher octane or less compression.",
			20,
		],
		spin: ["The tyres let go. They can push only so hard, and the engine is asking for more.", 9],
		drag: [
			"The tyres are skidding: the engine is holding the wheels back harder than the road can turn them.",
			9,
		],
		lockup: [
			"The tyres are skidding under braking. Past the limit of grip, pressing harder does not stop you sooner.",
			9,
		],
		pop: ["Bang in the exhaust: unburnt fuel met hot air in the pipe and went off there.", 12],
		hotc: [
			"Smell that? The clutch is slipping and turning power into heat. Let it all the way up, or press it all the way down.",
			9,
		],
		boost: [
			"The turbo has woken up: exhaust gas is spinning it fast enough to cram in extra air.",
			15,
		],
		cam: ["The wild cam lobes just took over: the valves now open further and for longer.", 15],
		surge: [
			"That flutter is surge: squeezed air has nowhere to go, so it chops back through the turbo.",
			10,
		],
		overrun: [
			"Foot off: the computer shut the fuel off completely. The car is now turning the engine.",
			25,
		],
	};
	const saidAt = {};
	let before = {};
	function say(name) {
		const message = MESSAGES[name];
		if (!message) {
			return;
		}
		const now = performance.now() / 1000;
		if (saidAt[name] && now - saidAt[name] < message[1]) {
			return;
		}
		saidAt[name] = now;
		const line = $("#log");
		line.textContent = message[0];
		line.classList.remove("new");
		void line.offsetWidth;
		line.classList.add("new");
		clearTimeout(say.t);
		say.t = setTimeout(() => {
			line.textContent = "";
		}, 14000);
	}
	const LESSONS = [
		[
			"Start it",
			"Press START (or the I key). The electric starter turns the crank until the engine can feed itself. Listen: it slows down each time a cylinder squeezes its air.",
			s => s.running && !lesson.cold,
		],
		[
			"Blip the gas",
			"Press W or drag the GAS pedal. Watch the throttle let air in, and listen: pitch is the number of bangs per second.",
			s => s.rpm > cfg.redline * 0.5,
		],
		[
			"Pull away",
			"Pick first gear: press 1, or drag the lever. Then give it gas. The helper works the clutch for you. Watch the plates rub, then lock.",
			s => s.carSpeed > 4,
		],
		[
			"Change up",
			"Near the red, press E. In second the same engine speed moves the car faster, but it pulls less hard.",
			s => Math.max(s.gear, 0) >= 2 && s.carSpeed > 6,
		],
		[
			"Engine braking",
			"Let go of the gas in gear. The fuel shuts off and the car drags the engine round. Look at the fuel window: nothing goes in.",
			s => s.overrun && s.carSpeed > 5 && s.gear > 0,
		],
		[
			"Work the clutch yourself",
			'Turn off "Clutch help" below the lever. Stop, press the clutch (Shift), pick 1, add a little gas, and let the clutch up slowly.',
			s => !options.assist && s.carSpeed > 3 && s.gear === 1,
		],
		[
			"Stall it on purpose",
			"Clutch help off, in first, standing still: let the clutch up with no gas. Everybody does this once.",
			s => s.ignitionOn && !s.running && !s.starter && s.gear !== 0 && !options.assist,
		],
		[
			"Freeze time",
			"Set time to 1/20 and hold F to floor it. You can hear each bang on its own, because the sound slows down with everything else.",
			s => s.timeScale < 0.1 && s.pedal > 0.5,
		],
		[
			"Change the sound",
			"Open the garage, go to Exhaust and try a different muffler or open stacks. Then lean a V engine over with V angle and hear the beat go uneven.",
			() => changedSound,
		],
	];
	const lesson = { i: store.get("lesson", 0), cold: false, done: 0 };
	let changedSound = false;
	function drawLessons() {
		const box = $("#w-learn .scr");
		box.replaceChildren(
			el(
				"ol",
				{ className: "lessons" },
				...LESSONS.map((l, i) =>
					el(
						"li",
						{ className: i < lesson.i ? "done" : i === lesson.i ? "now" : "" },
						el("b", { textContent: l[0] }),
						el("span", { textContent: l[1] }),
					),
				),
			),
			el(
				"div",
				{ className: "row" },
				el("button", {
					className: "btn",
					textContent: "Skip this one",
					on: { click: () => stepLesson() },
				}),
				el("button", {
					className: "btn",
					textContent: "Start over",
					on: {
						click: () => {
							lesson.i = 0;
							store.set("lesson", 0);
							drawLessons();
						},
					},
				}),
			),
		);
		const l = LESSONS[lesson.i];
		$("#next").textContent = l ? l[0] + ". " + l[1] : "All lessons done. Build something silly.";
	}
	function stepLesson() {
		lesson.i = Math.min(LESSONS.length, lesson.i + 1);
		store.set("lesson", lesson.i);
		drawLessons();
	}

	// --- Hands and feet ------------------------------------------------------------
	const KEYS = {
		KeyW: "gas",
		ArrowUp: "gas",
		KeyF: "gas",
		KeyS: "brake",
		ArrowDown: "brake",
		Space: "brake",
		ShiftLeft: "clutch",
		ShiftRight: "clutch",
		KeyC: "clutch",
	};
	const keysDown = new Set();
	function typing(e) {
		const t = e.target;
		return (
			t &&
			((t.tagName === "INPUT" && t.type !== "range" && t.type !== "checkbox") ||
				t.tagName === "TEXTAREA" ||
				t.tagName === "SELECT")
		);
	}
	addEventListener("keydown", e => {
		if (typing(e) || e.ctrlKey || e.metaKey || e.altKey) {
			return;
		}
		const k = KEYS[e.code];
		if (k) {
			if (e.code === "Space" && e.target.tagName === "BUTTON") {
				e.target.blur();
			}
			keysDown.add(e.code);
			e.preventDefault();
			return;
		}
		if (e.repeat) {
			return;
		}
		if (/^Digit[0-9]$/.test(e.code)) {
			send({ t: "gear", g: +e.code[5] });
		} else if (e.code === "KeyN") {
			send({ t: "gear", g: 0 });
		} else if (e.code === "KeyR") {
			send({ t: "gear", g: -1 });
		} else if (e.code === "KeyE") {
			shiftUp();
		} else if (e.code === "KeyQ") {
			send({ t: "gear", down: 1 });
		} else if (e.code === "KeyI") {
			keyOn(true);
		} else if (e.code === "Comma") {
			gasKey(options.gasKey - 0.1);
		} else if (e.code === "Period") {
			gasKey(options.gasKey + 0.1);
		} else if (e.code === "KeyT") {
			setScale(scale === 1 ? 0.05 : 1);
		} else if (e.code === "KeyZ") {
			$("#tools-engine .w").click();
		}
	});
	const gasKey = v => {
		options.gasKey = clamp(Math.round(v * 10) / 10, 0.1, 1);
		store.set("opts", options);
		$("#o-gaskey").value = String(Math.round(options.gasKey * 100));
	};
	const shiftUp = () => send({ t: "gear", up: 1 });
	addEventListener("keyup", e => {
		keysDown.delete(e.code);
	});
	addEventListener("blur", () => keysDown.clear());
	// how long the pedal takes to come up after you let go: a careful foot when pulling away, a quick one between gears
	const clutchUp = () =>
		(state.gear !== 0 || state.wantedGear !== 0) && Math.abs(state.carSpeed) < 4 ? 1.8 : 0.9;

	// Work out how far down each pedal is. Keys are on or off, so they move the pedal
	// gradually, like a foot would.
	function pedals(dt) {
		const isDown = k => (Object.keys(KEYS).some(c => KEYS[c] === k && keysDown.has(c)) ? 1 : 0);
		const move = (k, up, dn) => {
			const t = k === "gas" && !keysDown.has("KeyF") ? isDown(k) * options.gasKey : isDown(k); // W gives a steady part-gas, F floors it
			fromKeys[k] += clamp(t - fromKeys[k], -dt / dn, dt / up);
		};
		move("gas", keysDown.has("KeyF") ? 0.16 : 0.4, 0.12);
		move("brake", 0.22, 0.1);
		move("clutch", 0.07, clutchUp());
		fromGamepad = controller.update(dt, cfg, clutchUp());
		let changed = false;
		for (const k of ["gas", "brake", "clutch"]) {
			const v = clamp(Math.max(fromKeys[k], fromTouch[k], fromGamepad[k]), 0, 1);
			if (Math.abs(v - pedalsNow[k]) > 0.002 || (v === 0 && pedalsNow[k] !== 0)) {
				pedalsNow[k] = v;
				changed = true;
			}
			const e = pedalElements[k];
			if (e && e._v !== v) {
				e._v = v;
				e.style.setProperty("--v", v);
			}
		}
		if (changed) {
			send({
				t: "inp",
				v: { pedal: pedalsNow.gas, brake: pedalsNow.brake, clutch: pedalsNow.clutch },
			});
		}
	}
	const pedalElements = {};

	// --- Controller ------------------------------------------------------------------
	// What its buttons can do.
	const changeCar = step => {
		const i = ES.PRESET_ORDER.indexOf(presetId);
		load(ES.PRESET_ORDER[mod(i + step, ES.PRESET_ORDER.length)]);
	};
	const controller = new window.Controller(options, {
		gearUp: () => shiftUp(),
		gearDown: () => send({ t: "gear", down: 1 }),
		pickGear: g => send({ t: "gear", g }),
		neutral: () => send({ t: "gear", g: 0 }),
		startStop: () => keyOn(true),
		slowMotion: () => setScale(scale === 1 ? 0.05 : 1),
		zoom: () => $("#tools-engine .w").click(),
		nextCar: () => changeCar(1),
		previousCar: () => changeCar(-1),
		nextMic: () => {
			const mic = $("#mic");
			mic.selectedIndex = (mic.selectedIndex + 1) % mic.options.length;
			mic.onchange();
		},
		showControls: () =>
			$("#w-pad").scrollIntoView({ block: "center", behavior: reduced ? "auto" : "smooth" }),
		dualsenseChanged: () => {
			if (!controller.dualsense.connected && audio.place !== "computer") {
				playSoundFrom("computer"); // unplugged
			}
			showControllerState();
		},
		changed: connected => {
			document.body.classList.toggle("has-pad", connected);
			$("#keys").hidden = connected;
			$("#padkeys").hidden = !connected;
			if (connected) {
				say("pad");
			}
			showControllerState();
		},
	});
	// Stop shaking when you look away.
	document.addEventListener("visibilitychange", () => document.hidden && controller.quiet());
	addEventListener("pagehide", () => controller.quiet());

	// Settings under the picture of the controller.
	function buildControllerWindow() {
		views.pad = new window.ControllerView(new window.Pix($("#c-pad"), PIXEL_SIZE));
		const rumble = el("input", {
			type: "range",
			id: "pad-rumble",
			min: 0,
			max: 1,
			step: 0.05,
			value: options.rumble,
			on: {
				input: () => {
					options.rumble = +rumble.value;
					store.set("opts", options);
				},
			},
		});
		const trigger = el("select", { id: "pad-trigger" });
		[
			["clutch", "Clutch"],
			["brake", "Brake"],
		].forEach(([v, n]) => trigger.append(el("option", { value: v, textContent: n })));
		trigger.value = controller.clutchOnTrigger ? "clutch" : "brake";
		trigger.onchange = () => {
			options.leftPedal = trigger.value;
			store.set("opts", options);
			showControllerState();
			trigger.blur();
		};
		const connect = el("button", {
			className: "btn",
			id: "pad-connect",
			textContent: "Turn on adaptive triggers",
			on: {
				click: async () => {
					try {
						await controller.dualsense.connect(true);
					} catch (e) {
						$("#pad-note").textContent =
							"Your browser could not open it. Close other programs that use the controller, such as Steam, and try again.";
						return;
					}
					showControllerState();
				},
			},
		});
		const sound = el("select", { id: "pad-sound" });
		[
			["computer", "Computer"],
			["controller", "Controller"],
			["both", "Both"],
		].forEach(([v, n]) => sound.append(el("option", { value: v, textContent: n })));
		sound.onchange = () => {
			sound.blur();
			playSoundFrom(sound.value);
		};
		$("#w-pad .scr").append(
			el(
				"div",
				{ className: "padset" },
				el("label", {}, "Rumble", rumble),
				el("label", {}, "Left trigger", trigger),
				el("label", { id: "pad-sound-row" }, "Sound from", sound),
				connect,
				el("p", { id: "pad-note" }),
				el("div", { className: "padhelp" }),
			),
		);
	}

	// Play the car from the computer, the controller's own speaker, or both.
	async function playSoundFrom(place) {
		let problem = "";
		if (place !== "computer") {
			$("#pad-note").textContent =
				"Your browser may ask for the microphone. It only needs that to find the controller's speaker. Nothing is recorded.";
		}
		try {
			if (!audio.ctx) {
				await soundOn();
			}
			if (audio.ctx && !(await audio.playFrom(place))) {
				problem = "The controller's speaker was not found. Is it connected with a cable?";
			}
		} catch (e) {
			problem =
				e.name === "NotAllowedError"
					? "Without that permission the browser hides the controller's speaker."
					: "The controller's speaker could not be opened.";
		}
		if (problem && audio.ctx && audio.place !== "computer") {
			await audio.playFrom("computer");
		}
		controller.dualsense.setSpeaker(audio.place !== "computer");
		$("#pad-sound").value = audio.place;
		showControllerState();
		if (problem) {
			$("#pad-note").textContent = problem;
		}
	}

	// Keep the button names, the hints and the DualSense button up to date.
	function showControllerState() {
		const n = controller.names;
		const clutch = controller.clutchOnTrigger;
		const hints = [
			[n.rightTrigger, "gas", n.leftTrigger, clutch ? "clutch" : "brake"],
			[n.rightBumper, "gear up", n.leftBumper, "down"],
			["Left stick", clutch ? "brake" : "clutch"],
			["Right stick", "gears"],
			[n.south, clutch ? "brake" : "clutch", n.north, "start"],
		];
		$("#padkeys").replaceChildren(
			...hints.flatMap(([a, does, b, does2]) => [
				el("b", { textContent: a }),
				" " + does + (b ? "  " : ""),
				...(b ? [el("b", { textContent: b }), " " + does2] : []),
				el("br"),
			]),
		);
		// On small screens there is no room for that, so the list goes in the controller window.
		const more = [
			["Arrows left, right", "change car"],
			["Arrow up", "zoom"],
			["Arrow down", "slow motion"],
			[n.east, "neutral"],
			[n.west, "listen elsewhere"],
		];
		const pairs = [...hints, ...more].flatMap(([a, does, b, does2]) => (b ? [[a, does], [b, does2]] : [[a, does]]));
		$(".padhelp").replaceChildren(
			...pairs.map(([button, does]) => el("span", {}, el("b", { textContent: button }), " " + does)),
		);
		const isOn = controller.dualsense.connected;
		const canTurnOn = controller.isDualSense && window.DualSense.supported && !isOn;
		$("#pad-connect").hidden = !canTurnOn;
		const canPlay = isOn && !controller.dualsense.wireless && window.AudioOut.canChoosePlace;
		$("#pad-sound-row").hidden = !canPlay;
		$("#pad-note").textContent = isOn
			? "Adaptive triggers and shift lights are on." +
				(controller.dualsense.wireless ? " To hear the car from the controller, use a USB cable." : "")
			: canTurnOn
				? "Your browser will ask you to pick the controller."
				: controller.isDualSense
					? "Adaptive triggers need Chrome or Edge on a computer."
					: "";
	}

	// The pedals on screen: the lower you drag, the harder you press.
	function buildPedals() {
		for (const k of ["clutch", "brake", "gas"]) {
			const e = $("#p-" + k);
			pedalElements[k] = e;
			const set = ev => {
				const r = e.getBoundingClientRect();
				fromTouch[k] = clamp(((ev.clientY - r.top) / r.height) * 1.25 - 0.05, 0.08, 1);
			};
			e.addEventListener("pointerdown", ev => {
				ev.preventDefault();
				e.setPointerCapture(ev.pointerId);
				e._on = true;
				set(ev);
			});
			e.addEventListener("pointermove", ev => {
				if (e._on) {
					set(ev);
				}
			});
			const up = () => {
				e._on = false;
				if (k === "clutch") {
					let t0 = performance.now();
					const f = () => {
						if (e._on) {
							return;
						}
						const t1 = performance.now();
						fromTouch[k] = Math.max(0, fromTouch[k] - (t1 - t0) / 1000 / (clutchUp() - 0.3));
						t0 = t1;
						if (fromTouch[k] > 0) {
							requestAnimationFrame(f);
						}
					};
					f();
				} else {
					fromTouch[k] = 0;
				}
			};
			e.addEventListener("pointerup", up);
			e.addEventListener("pointercancel", up);
			e.addEventListener("contextmenu", ev => ev.preventDefault());
		}
	}

	// --- Key, sound, time ----------------------------------------------------------
	async function soundOn() {
		const b = $("#sound");
		if (audio.on || soundOn.busy) {
			return;
		}
		soundOn.busy = true;
		try {
			await audio.start();
			b.textContent = "Sound on";
			b.setAttribute("aria-pressed", "true");
			$("#hear").hidden = true;
		} catch (e) {
			b.textContent = "No sound here";
			$("#hear").textContent = "This browser would not start the sound.";
		}
		soundOn.busy = false;
	}

	// The big button: start, stop, or rebuild a broken engine.
	function keyOn(on) {
		if (!state.running && state.ignitionOn && state.blown) {
			rebuild();
			return;
		}
		if (on) {
			if (state.running) {
				send({ t: "key", on: false });
				return;
			}
			if (state.starter) {
				send({ t: "start", on: false });
				return;
			}
			send({ t: "start", on: true });
			clearTimeout(keyOn.t);
			keyOn.t = setTimeout(() => {
				send({ t: "start", on: false });
				if (!state.running) {
					say("nostart");
				}
			}, 5000 / scale);
		} else {
			send({ t: "start", on: false });
		}
	}
	function rebuild() {
		send({ t: "cfg", cfg, soft: false });
		setTimeout(() => send({ t: "start", on: true }), 300);
	}
	function setScale(value) {
		scale = value;
		send({ t: "scale", v: value });
		document
			.querySelectorAll("#time button")
			.forEach(b => b.setAttribute("aria-pressed", String(+b.dataset.v === value)));
		document.body.classList.toggle("slow", value < 1);
	}

	// --- The loop ------------------------------------------------------------------
	dynoWorker.onmessage = simWorker.onmessage = ev => {
		const m = ev.data;
		if (m.t === "a") {
			audio.block(m);
		} else if (m.t === "s") {
			waiting = false;
			take(m);
		} else if (m.t === "built") {
			built = m;
			built.at = performance.now();
			built.lay = m.lay;
			for (const k in views) {
				if (views[k].set) {
					views[k].set(m);
				}
			}
			for (const k of CYCLE_DATA) {
				cycleData[k] = null;
			}
			if (selected >= m.lay.n) {
				selected = 0;
			}
			if (boot) {
				boot = false;
				send({
					t: "opt",
					assist: options.assist,
					auto: options.auto,
					tc: options.tc,
					noDamage: !options.damage,
				});
				send({ t: "mic", k: $("#mic").value });
				send({ t: "start", on: true });
			}
		} else if (m.t === "dyno") {
			if (m.id !== dynoId) {
				return;
			}
			views.dyno.cur = m.pts;
			if (m.done) {
				const st =
					JSON.stringify(ES.fixCfg(ES.PRESETS[presetId])) === JSON.stringify(ES.fixCfg(cfg));
				if (st || !stockCurves[presetId]) {
					if (st) {
						stockCurves[presetId] = m.pts;
					}
				}
				views.dyno.ghost = stockCurves[presetId] || null;
			}
		}
	};
	let boot = true;
	new ResizeObserver(() =>
		document.documentElement.style.setProperty("--top", $("#top").offsetHeight + "px"),
	).observe($("#top"));

	// News from the simulation: remember it, and say something if it is worth saying.
	function take(message) {
		const now = performance.now();
		snapshot = message;
		snapshot.at = now;
		Object.assign(state, message);
		controller.news(message, built);
		if (message.pressureMap) {
			for (const k of CYCLE_DATA) {
				cycleData[k] = message[k];
			}
		}
		state.brake = pedalsNow.brake;
		for (const e of message.events) {
			if (e === "blown") {
				document.body.classList.add("blown");
			}
			say(e);
		}
		if (!message.blown) {
			document.body.classList.remove("blown");
		}
		if (before.running && !message.running && message.ignitionOn && !message.blown) {
			say("stall");
		}
		if (message.limiting && !before.limiting) {
			say("limit");
		}
		if (message.knockLevel > 0.4 && message.pedal > 0.3) {
			say("knock");
		}
		if (now - (built.at || 0) > 1500 && (message.squeal > 0.35 || message.tractionCut > 0.45)) {
			say(
				message.tyreSlip < -0.05 && pedalsNow.brake < 0.1
					? "drag"
					: message.tyreSlip < -0.05
						? "lockup"
						: "spin",
			);
		}
		if (message.afterfireCount > (before.afterfireCount || 0) + 0 && message.flame > 0.5) {
			say("pop");
		}
		if (message.clutchTemp > 560) {
			say("hotc");
		}
		if (
			cfg.boost === "turbo" &&
			message.boost > cfg.boostBar * 7e4 &&
			before.boost < cfg.boostBar * 7e4
		) {
			say("boost");
		}
		if (message.wildCamOn && !before.wildCamOn) {
			say("cam");
		}
		if (message.surge > 0.06 && message.running) {
			say("surge");
		}
		if (message.overrun && message.carSpeed > 6 && message.gear) {
			say("overrun");
		}
		const kmh = message.carSpeed * 3.6;
		state.topSpeed = Math.max(state.topSpeed, kmh);
		if (kmh < 1) {
			state.armed = true;
			state.runTimer = null;
		}
		if (state.armed && kmh > 1) {
			state.armed = false;
			state.t0 = message.simT;
			state.runTimer = 0;
			state.timeTo100 = 0;
			state.x0 = message.distance;
		}
		if (state.runTimer != null) {
			state.runTimer = message.simT - state.t0;
			if (kmh >= 100) {
				state.timeTo100 = state.runTimer;
				state.runTimer = null;
			}
			if (state.runTimer > 60) {
				state.runTimer = null;
			}
		}
		const current = LESSONS[lesson.i];
		if (current && current[2](message)) {
			if (!lesson.t) {
				lesson.t = now;
			}
			if (now - lesson.t > (lesson.i ? 900 : 2500)) {
				lesson.t = 0;
				stepLesson();
			}
		}
		const startButton = $("#start");
		const label = message.blown
			? "REBUILD"
			: message.running
				? "STOP"
				: message.starter
					? "CRANKING"
					: "START";
		if (startButton._l !== label) {
			startButton._l = label;
			startButton.textContent = label;
			startButton.classList.toggle("run", message.running);
		}
		before = message;
	}

	// Windows scrolled out of sight are not drawn.
	function inView(e) {
		const r = e.getBoundingClientRect();
		return r.bottom > 0 && r.top < innerHeight;
	}

	// Runs for every screen refresh.
	function frame(now) {
		requestAnimationFrame(frame);
		const dt = Math.min(0.05, (now - lastFrameAt) / 1000);
		lastFrameAt = now;
		frames++;
		fps += (1 / Math.max(dt, 0.001) - fps) * 0.03;
		pedals(dt);
		if (!built) {
			return;
		}
		if (!waiting || now - lastFull > 1500) {
			waiting = true;
			const wantAll = now - lastFull > 30;
			if (wantAll) {
				lastFull = now;
			}
			send({ t: "snap", full: wantAll });
		}
		if (!snapshot) {
			return;
		}
		const cycle = (built.lay.cycle * Math.PI) / 180;
		const speed = state.speed * scale;
		if (strobe === 1) {
			shownAngle = mod(snapshot.crankAngle + (speed * (now - snapshot.at)) / 1000, cycle);
		} else if (strobe) {
			shownAngle = mod(
				shownAngle + (speed / (scale < 1 ? Math.max(1, strobe * scale) : strobe)) * dt,
				cycle,
			);
		}
		// The slowed-down picture stops somewhere else than the real crank. So once the engine
		// stands still, let it glide to the right place, the short way round.
		const stopped = Math.abs(state.speed) < 1;
		if (stopped && strobe) {
			const away = mod(state.crankAngle - shownAngle + cycle / 2, cycle) - cycle / 2;
			shownAngle = mod(shownAngle + away * (1 - Math.exp(-dt / 0.2)), cycle);
		}
		const view = Object.assign({}, state, cycleData, {
			crankAngle: shownAngle,
			gasIsStill: stopped && !strobe, // turning a stopped engine by hand
			selected: selected,
			frame: frames,
			timeScale: scale,
			viewSpeed: strobe
				? scale / (strobe === 1 ? 1 : scale < 1 ? Math.max(1, strobe * scale) : strobe)
				: 0,
			calm: options.calm,
			sampleRate: 48000,
			sparksOn: state.running && !state.sparkCut && !(state.fuelCut && cfg.kind === "diesel"),
			fired: state.running && !state.fuelCut && !state.sparkCut,
		});
		views.engine.sel = selected;
		if (selected >= built.lay.n) {
			selected = 0;
		}
		view.spectrum = audio.fft();
		if (audio.ctx) {
			view.sampleRate = audio.ctx.sampleRate;
		}
		const order = ["engine", "gear", "road", "wave", "dyno", "cycle", "pv", "flow", "spec"];
		const heavy = fps < 40;
		for (let i = 0; i < order.length; i++) {
			const k = order[i];
			const v = views[k];
			if (!inView(v.p.c)) {
				continue;
			}
			if (i > 2 && (frames + i) % (heavy ? 4 : 2)) {
				continue;
			}
			v.p.fit();
			v.draw(view, dt);
			v.p.show();
		}
		controller.play(dt, cfg);
		if (controller.pad && inView(views.pad.p.c)) {
			views.pad.p.fit();
			views.pad.draw(controller, cfg);
			views.pad.p.show();
		}
		for (const k of ["dials", "shift"]) {
			views[k].p.fit();
			views[k].draw(view);
			views[k].p.show();
		}
		if (frames % 8 === 0) {
			info();
		}
	}

	// The lines of text that change as you drive.
	function info() {
		const picked = views.engine.info;
		if (picked && picked.T) {
			const stroke = ["BANG", "BLOW", "SUCK", "SQUEEZE"][Math.min(3, picked.k)];
			const name =
				built.lay.family === "wankel"
					? "Rotor " +
						(built.lay.cyl[selected].rotor + 1) +
						" side " +
						"ABC"[built.lay.cyl[selected].face]
					: "Cylinder " + (selected + 1);
			$("#eninfo").textContent =
				name +
				": " +
				stroke +
				". " +
				(picked.P / 1e5).toFixed(picked.P > 1e6 ? 0 : 1) +
				" bar, " +
				Math.round(picked.T - 273) +
				"°C. " +
				(cfg.kind === "diesel" ? "Fuel sprayed " : "Spark ") +
				Math.abs(Math.round(picked.adv)) +
				"° " +
				(picked.adv >= 0 ? "before" : "after") +
				" the top." +
				(views.engine.force > 400
					? " Shaking force " + (views.engine.force / 1000).toFixed(1) + " kN."
					: " Nearly vibration free.");
		}
		const peak = views.dyno.peak;
		const measured = views.dyno.cur && views.dyno.cur.length >= 14;
		if (!measured) {
			$("#peak").textContent = "Measuring power";
		} else if (peak) {
			const t =
				Math.round(peak[0].hp) +
				" hp at " +
				Math.round(peak[0].rpm / 50) * 50 +
				", " +
				Math.round(peak[1].nm) +
				" N·m at " +
				Math.round(peak[1].rpm / 50) * 50;
			$("#peak").textContent = t;
		}
		const load = state.load || 0;
		const line = $("#perf");
		line.textContent =
			load > 0.9
				? "Your computer is struggling to keep up with this engine (" +
					Math.round(load * 100) +
					"%)"
				: "Physics: " + Math.round(load * 100) + "% of one core, " + Math.round(fps) + " fps";
		line.classList.toggle("bad", load > 0.9);
	}

	// --- Start up ------------------------------------------------------------------
	buildWindows();
	buildPedals();
	buildControllerWindow();
	const ps = $("#preset");
	for (const [heading, ids] of ES.PRESET_GROUPS) {
		const options = ids.map(id => el("option", { value: id, textContent: ES.PRESETS[id].name }));
		ps.append(el("optgroup", { label: heading }, ...options));
	}
	ps.onchange = () => {
		load(ps.value);
		ps.blur();
	};
	$("#garage").onclick = () => {
		const o = document.body.classList.toggle("open");
		$("#garage").setAttribute("aria-expanded", String(o));
		$("#drawer").inert = !o;
	};
	$("#drawer").inert = true;
	$("#closeg").onclick = () => $("#garage").click();
	$("#stock").onclick = () => load(presetId);
	$("#copy").onclick = () => {
		const t = shareCode();
		$("#code").value = t;
		const ok = () => {
			$("#copy").textContent = "Copied";
			setTimeout(() => {
				$("#copy").textContent = "Copy build code";
			}, 1500);
		};
		try {
			navigator.clipboard.writeText(t).then(ok, () => $("#code").select());
		} catch (e) {
			$("#code").select();
		}
	};
	$("#loadc").onclick = () => {
		if (!readCode($("#code").value)) {
			$("#code").value = "";
			$("#code").placeholder = "That is not a build code";
		}
	};
	const st = $("#start");
	st.addEventListener("pointerdown", e => {
		soundOn();
		keyOn(true);
		e.preventDefault();
	});
	st.addEventListener("keydown", e => {
		if ((e.key === "Enter" || e.key === " ") && !e.repeat) {
			soundOn();
			keyOn(true);
			e.preventDefault();
		}
	});
	[
		["1", 1],
		["1/5", 0.2],
		["1/20", 0.05],
		["1/100", 0.01],
	].forEach(([n, v]) =>
		$("#time").append(
			el("button", {
				className: "btn",
				textContent: n,
				"aria-pressed": String(v === 1),
				"data-v": v,
				on: { click: () => setScale(v) },
			}),
		),
	);
	document.querySelectorAll("#time button").forEach((b, i) => {
		b.dataset.v = [1, 0.2, 0.05, 0.01][i];
	});
	$("#sound").onclick = async () => {
		if (audio.on) {
			await audio.stop();
			$("#sound").textContent = "Sound off";
			$("#sound").setAttribute("aria-pressed", "false");
		} else {
			soundOn();
		}
	};
	$("#vol").value = store.get("vol", 0.8);
	audio.vol = +$("#vol").value;
	$("#vol").oninput = () => {
		audio.volume(+$("#vol").value);
		store.set("vol", +$("#vol").value);
	};
	const first = e => {
		if (e.target.closest && e.target.closest("#sound")) {
			return;
		}
		soundOn();
		removeEventListener("pointerdown", first, true);
		removeEventListener("keydown", first, true);
	};
	addEventListener("pointerdown", first, true);
	addEventListener("keydown", first, true);
	for (const [id, k] of [
		["o-assist", "assist"],
		["o-auto", "auto"],
		["o-tc", "tc"],
		["o-damage", "damage"],
		["o-calm", "calm"],
	]) {
		const b = $("#" + id);
		b.checked = options[k];
		b.onchange = () => {
			options[k] = b.checked;
			store.set("opts", options);
			send({
				t: "opt",
				[k === "damage" ? "noDamage" : k]: k === "damage" ? !b.checked : b.checked,
			});
			b.blur();
		};
	}
	for (let i = 10; i <= 100; i += 10) {
		$("#o-gaskey").append(el("option", { value: String(i), textContent: i + "%" }));
	}
	gasKey(options.gasKey);
	$("#o-gaskey").onchange = e => {
		gasKey(+e.target.value / 100);
		e.target.blur();
	};
	const old = store.get("cfg", null);
	document.querySelector("#fields").addEventListener("change", () => {
		if (tab === "Exhaust" || cfg.bank !== ES.PRESETS[presetId].bank) {
			changedSound = true;
		}
	});
	drawLessons();
	if (!ES.PRESETS[presetId]) {
		presetId = "muscle";
	}
	if (old && old.layout && ES.LAYOUTS[old.layout]) {
		load(presetId, ES.fixCfg(old));
	} else {
		load(presetId);
	}
	// For playing around in the browser console, for example lab.load("thumper").
	window.lab = {
		state,
		send,
		views,
		audio,
		controller,
		load,
		setScale,
		get cfg() {
			return cfg;
		},
	};
	requestAnimationFrame(frame);
})();
