// config.js: the engine layouts, the ready-made engines, and the list of everything you
// can change.
//
// This file is loaded twice: by the page, to build the menus, and by the simulation
// worker, to build the engine. That is why it is wrapped in a function that puts its
// results on "root", which is window in one and self in the other.
(function (root) {
	"use strict";
	const ES = (root.ES = root.ES || {});
	const mod = (a, b) => ((a % b) + b) % b;

	// --- Layouts: how the cylinders are arranged ------------------------------------
	// Every layout is a list of cylinders. Angles are in degrees, clockwise, seen from the
	// front of the engine.
	//   bank:  which way the cylinder points (0 = straight up)
	//   pin:   where its crank throw sits
	//   slice: position along the crankshaft
	//   side:  left (0) or right (1) exhaust
	// A piston is at the top when crank angle + pin = bank. So when each cylinder fires is
	// worked out from the shape of the engine, not typed in. Lean the two rows of a V
	// engine over, and the rhythm (and the sound) changes by itself.
	const layouts = {};

	// Cylinders in a row: a name, the pin angles, the firing order and a note.
	const inline = (name, pins, order, note, grp) => ({
		name,
		note,
		family: "inline",
		order,
		groups: grp,
		cyl: () => pins.map((p, i) => ({ bank: 0, pin: p, slice: i, side: 0 })),
	});
	// Two rows in a V, with two cylinders on every crank throw.
	const vee = (name, bank, throws, order, note, o = {}) => ({
		name,
		note,
		family: o.flat ? "flat" : "vee",
		order,
		defBank: bank,
		flip: o.flip,
		cyl: b => {
			const out = [];
			const s = o.flip ? -1 : 1;
			throws.forEach((t, i) => {
				out.push({ bank: (-s * b) / 2, pin: t, slice: i, side: 0 });
				out.push({
					bank: (s * b) / 2,
					pin: o.split ? mod(t + b - o.split, 360) : t,
					slice: i,
					side: 1,
				});
			});
			return out;
		},
	});

	layouts.I1 = inline(
		"Single",
		[0],
		[1],
		"One cylinder, one bang every two turns. Lumpy and honest.",
	);
	layouts.I2 = inline(
		"Parallel twin 360°",
		[0, 0],
		[1, 2],
		"Both pistons rise together and take turns firing. Even beat, lots of shake.",
	);
	layouts.I2X = inline(
		"Parallel twin 270°",
		[0, 90],
		[1, 2],
		"Crank throws 90° apart, so the bangs are uneven: 270° then 450°. Mimics a V-twin.",
	);
	layouts.I3 = inline(
		"Inline-3",
		[0, 240, 120],
		[1, 3, 2],
		"Fires every 240°. Warbly, half a straight-six.",
	);
	layouts.I4 = inline(
		"Inline-4",
		[0, 180, 180, 0],
		[1, 3, 4, 2],
		"The everyday engine. Fires every 180°, pistons move in pairs.",
	);
	layouts.I4X = inline(
		"Inline-4 cross-plane",
		[0, 270, 90, 180],
		[1, 3, 2, 4],
		"Motorbike trick: throws at 90° steps give a 270-180-90-180 growl.",
	);
	layouts.I5 = inline(
		"Inline-5",
		[0, 216, 144, 72, 288],
		[1, 2, 4, 5, 3],
		"Fires every 144°. The off-beat rally warble.",
	);
	layouts.I6 = inline(
		"Inline-6",
		[0, 240, 120, 120, 240, 0],
		[1, 5, 3, 6, 2, 4],
		"Fires every 120°. Perfectly balanced, turbine smooth.",
		[
			[0, 1, 2],
			[3, 4, 5],
		],
	);
	layouts.V2 = vee(
		"V-twin",
		45,
		[0],
		[1, 2],
		"Two cylinders share one crank pin. The narrower the V, the lumpier the beat.",
	);
	layouts.V4 = vee(
		"V4",
		90,
		[0, 180],
		[1, 3, 2, 4],
		"Compact, with an uneven 180-270-180-90 rhythm.",
	);
	layouts.V6 = vee(
		"V6 (split pins)",
		60,
		[0, 120, 240],
		[1, 2, 3, 4, 5, 6],
		"Each crank pin is split so it fires evenly at any V angle.",
		{ split: 120, seqPins: true },
	);
	layouts.V6O = vee(
		"V6 odd-fire",
		90,
		[0, 120, 240],
		[1, 2, 3, 4, 5, 6],
		"Shared pins. At 90° it fires 90-150-90-150. Uneven and gruff.",
	);
	layouts.V8 = vee(
		"V8 cross-plane",
		90,
		[0, 90, 270, 180],
		[1, 8, 7, 2, 6, 5, 4, 3],
		"The muscle-car V8. Each bank fires unevenly, and that is the burble.",
		{ flip: true },
	);
	layouts.V8F = vee(
		"V8 flat-plane",
		90,
		[0, 180, 180, 0],
		[1, 2, 5, 6, 7, 8, 3, 4],
		"The exotic V8. Banks take strict turns, so it screams like two fours.",
	);
	layouts.V10 = vee(
		"V10",
		72,
		[0, 216, 144, 72, 288],
		[1, 2, 3, 4, 7, 8, 9, 10, 5, 6],
		"At 72° it fires every 72°. Lean it to 90° for the odd-fire V10 snarl.",
	);
	layouts.V12 = vee(
		"V12",
		60,
		[0, 240, 120, 120, 240, 0],
		[1, 2, 9, 10, 5, 6, 11, 12, 3, 4, 7, 8],
		"Two straight-sixes on one crank. A bang every 60°.",
	);
	layouts.F2 = {
		name: "Flat-2 boxer",
		family: "flat",
		note: "Pistons punch outward together. Old aircooled bikes.",
		order: [1, 2],
		cyl: () => [
			{ bank: -90, pin: 0, slice: 0, side: 0 },
			{ bank: 90, pin: 180, slice: 0, side: 1 },
		],
	};
	layouts.F4 = {
		name: "Flat-4 boxer",
		family: "flat",
		note: "Opposed pistons. With unequal headers it makes the famous off-beat rumble.",
		order: [1, 3, 2, 4],
		oneGroup: true,
		cyl: () =>
			[0, 180, 180, 0].map((p, i) => ({
				bank: i % 2 ? -90 : 90,
				pin: p,
				slice: i >> 1,
				side: i % 2,
			})),
	};
	layouts.F6 = {
		name: "Flat-6 boxer",
		family: "flat",
		note: "Three pairs of opposed pistons, a bang every 120°.",
		order: [1, 6, 2, 4, 3, 5],
		cyl: () =>
			[0, 120, 240, 180, 300, 60].map((p, i) => ({
				bank: i < 3 ? -90 : 90,
				pin: p,
				slice: i % 3,
				side: i < 3 ? 0 : 1,
			})),
	};
	const radial = n => ({
		name: `Radial-${n}`,
		family: "radial",
		note: "Aircraft engine: every cylinder on one crank pin, firing every other one around the star.",
		order: Array.from({ length: n }, (_, k) => ((2 * k) % n) + 1),
		oneGroup: true,
		cyl: () =>
			Array.from({ length: n }, (_, i) => ({
				bank: mod((360 * i) / n + 180, 360) - 180,
				pin: 0,
				slice: 0,
				side: 0,
			})),
	});
	layouts.R5 = radial(5);
	layouts.R7 = radial(7);
	layouts.R9 = radial(9);
	const wankel = n => ({
		name: `Rotary (${n} rotor${n > 1 ? "s" : ""})`,
		family: "wankel",
		rotors: n,
		note: "No pistons. A three-sided rotor spins inside a pinched oval and each side does its own intake, squeeze, burn and exhaust.",
	});
	layouts.W1 = wankel(1);
	layouts.W2 = wankel(2);
	layouts.W3 = wankel(3);
	layouts.W4 = wankel(4);
	ES.LAYOUTS = layouts;

	// Work out when each cylinder fires (degrees), from geometry + firing order.
	ES.buildLayout = function (key, bankAngle) {
		const d = layouts[key];
		if (d.family === "wankel") {
			const ch = [];
			const n = d.rotors;
			for (let r = 0; r < n; r++) {
				for (let f = 0; f < 3; f++) {
					ch.push({
						rotor: r,
						face: f,
						slice: r,
						side: 0,
						port: r,
						fire: mod(360 * f + (360 * r) / n, 1080),
					});
				}
			}
			return {
				key,
				family: "wankel",
				cyl: ch,
				cycle: 1080,
				slices: n,
				ports: n,
				order: d.order,
				name: d.name,
				n: ch.length,
				groups:
					n === 4
						? [
								[0, 1],
								[2, 3],
							]
						: [Array.from({ length: n }, (_, i) => i)],
				banks: [0],
			};
		}
		const bank = bankAngle == null ? d.defBank : bankAngle;
		const cyl = d.cyl(bank);
		const n = cyl.length;
		const even = 720 / n;
		if (key === "V6") {
			// split pins: choose each pin so that firing is even at any bank angle
			cyl.forEach((c, i) => {
				c.pin = mod(c.bank - (-bank / 2 + 120 * i), 360);
			});
		}
		let prev = null;
		let first = 0;
		d.order.forEach(num => {
			const c = cyl[num - 1];
			const t = c.bank - c.pin;
			if (prev === null) {
				c.fire = t;
				first = t;
				prev = t;
				return;
			}
			let best = null;
			for (let m = -3; m < 6; m++) {
				const cand = t + 360 * m;
				if (cand <= prev + 1e-6) {
					continue;
				}
				if (best === null || Math.abs(cand - prev - even) < Math.abs(best - prev - even) - 1e-6) {
					best = cand;
				}
			}
			c.fire = best;
			prev = best;
		});
		cyl.forEach((c, i) => {
			c.fire = mod(c.fire - first, 720);
			c.port = i;
		});
		const t0 = first; // crank zero is "cylinder 1 fires"
		const sides = [...new Set(cyl.map(c => c.side))];
		const groups =
			d.groups ||
			(d.oneGroup || sides.length === 1
				? [cyl.map((_, i) => i)]
				: sides.map(s => cyl.map((c, i) => (c.side === s ? i : -1)).filter(i => i >= 0)));
		return {
			key,
			family: d.family,
			cyl,
			cycle: 720,
			slices: Math.max(...cyl.map(c => c.slice)) + 1,
			ports: n,
			order: d.order,
			n,
			crankZero: t0,
			groups,
			name: d.name,
			bank,
			banks: [...new Set(cyl.map(c => c.bank))],
			flatGroups: !d.groups,
		};
	};

	// Degrees between one bang and the next.
	ES.firingGaps = function (lay) {
		const f = lay.cyl.map(c => c.fire).sort((a, b) => a - b);
		return f.map(
			(x, i) => Math.round(((i + 1 < f.length ? f[i + 1] : f[0] + lay.cycle) - x) * 10) / 10,
		);
	};

	// --- The engines you can pick -------------------------------------------------
	// Sizes are in millimetres, except pipeL, tyreR and wb (metres) and plenum (litres).
	//
	//   bore, stroke, rod   width of the cylinder, how far the piston travels, rod length
	//   cr                  compression ratio: how many times smaller the squeezed gas gets
	//   nIn, dIn, liftIn    intake valves per cylinder, their width, how far they open
	//   nEx, dEx, liftEx    the same for the exhaust valves
	//   ivo, ivc, evo, evc  when Intake/Exhaust Valves Open/Close, in degrees of crank turn
	//   vvt                 degrees of automatic cam swing (0 = none)
	//   vtec, camHi         rpm where a second, wilder cam takes over, and its shape (0 = none)
	//   flow                how well air gets through the cylinder head, 1 = good modern head
	//   runnerL, runnerD    length and width of the intake pipes; plenum = the box they start in
	//   primL, primD        length and width of the header pipes; uel = how unequal they are
	//   inertia, recMass    how hard the crank is to spin up; weight (kg) of each piston
	//   lambda, fric        air-fuel mix at full power; friction compared to normal
	//   final, clutchNm     final drive ratio; twist the clutch can hold, in N·m
	//   lash                free play in the driveline, in degrees
	//   cda, crr, mu        air drag, rolling drag, tyre grip
	//   wb, cgh, wdf        wheelbase, height of the centre of gravity, share of weight in front
	//   ref                 published figures of the real car, drawn as crosses on the power graph
	//
	// Every preset starts as a copy of this one and only lists what is different.
	// prettier-ignore
	const base = {
		name: "Custom", blurb: "",
		layout: "I4", bank: 90, kind: "otto", bore: 86, stroke: 86, rod: 145, cr: 10.5,
		nIn: 2, nEx: 2, dIn: 34, dEx: 28.5, liftIn: 9.5, liftEx: 9, ivo: 12, ivc: 52, evo: 50,
		evc: 12, vvt: 0, vtec: 0, camHi: null, flow: 1,
		intake: "plenum", runnerL: 340, runnerD: 42, plenum: 4, throttleD: 62,
		header: "4-1", primL: 650, primD: 42, uel: 0, cross: "merge", pipeD: 60, muffler: "stock",
		pipeL: 3.2,
		boost: "na", boostBar: 0.8, turboSize: 1, bov: "recirc",
		idle: 800, redline: 7000, inertia: 0.14, recMass: 0.5, fric: 1,
		octane: 98, lambda: 0.88, sparkTrim: 0, overrun: "cut", limiter: "fuel",
		box: "manual", ratios: [3.6, 2.1, 1.45, 1.1, 0.9, 0.75], final: 3.9, clutchNm: 320, lash: 1, shiftMs: 150,
		mass: 1300, cda: 0.65, crr: 0.011, tyreR: 0.31, mu: 1, drive: "rwd", wb: 2.55, cgh: 0.48,
		wdf: 0.52, grade: 0,
		ref: null,
	};

	const presets = {};
	const preset = (id, changes) => {
		presets[id] = Object.assign({}, base, changes, { id });
	};

	// prettier-ignore
	preset("roadster", {
		name: "Mazda MX-5",
		blurb: "Modern high-compression four in a car that weighs nothing. Specs follow the Mazda MX-5 (ND2).",
		layout: "I4", bore: 83.5, stroke: 91.2, rod: 155, cr: 13,
		dIn: 33, dEx: 27.5, liftIn: 9.3, liftEx: 8.4, ivo: 3, ivc: 78, evo: 42, evc: 15, vvt: 30,
		flow: 1.13,
		runnerL: 345, runnerD: 41, throttleD: 70,
		header: "4-2-1", primL: 430, primD: 38, pipeD: 57,
		idle: 700, redline: 7500, inertia: 0.15, recMass: 0.42,
		octane: 95,
		ratios: [5.087, 2.991, 2.035, 1.594, 1.286, 1], final: 2.866, clutchNm: 290,
		mass: 1110, cda: 0.62, tyreR: 0.309, mu: 1.08, wb: 2.31, cgh: 0.45,
		ref: { hp: 181, hpRpm: 7000, nm: 205, nmRpm: 4000, t100: 6.5, src: "Mazda MX-5 ND2 2.0" },
	});

	// prettier-ignore
	preset("screamer", {
		name: "Honda S2000",
		blurb: "A four that changes to a wild cam at 5,900 rpm. Specs follow the Honda S2000 (F20C).",
		layout: "I4", bore: 87, stroke: 84, rod: 153, cr: 11,
		dIn: 36, dEx: 31, liftIn: 8.3, liftEx: 7.9, ivo: 0, ivc: 35, evo: 32, evc: 8, vtec: 5900,
		camHi: { liftIn: 12, liftEx: 11.2, ivo: 25, ivc: 64, evo: 75, evc: 20 }, flow: 1.29,
		runnerL: 275, runnerD: 46, plenum: 5.5, throttleD: 66,
		header: "4-2-1", primL: 430, primD: 44, pipeD: 63,
		idle: 850, redline: 9000, inertia: 0.135, recMass: 0.43, fric: 0.95,
		ratios: [3.133, 2.045, 1.481, 1.161, 0.971, 0.811], final: 4.756, clutchNm: 320,
		mass: 1350, cda: 0.66, tyreR: 0.312, mu: 1.1, wb: 2.4, wdf: 0.49,
		ref: { hp: 240, hpRpm: 8300, nm: 208, nmRpm: 7500, t100: 6.2, src: "Honda S2000 F20C" },
	});

	// prettier-ignore
	preset("muscle", {
		name: "Chevrolet Corvette C6",
		blurb: "Big pushrod cross-plane V8. Specs follow the GM LS3 in a C6 Corvette.",
		layout: "V8", bank: 90, bore: 103.25, stroke: 92, rod: 154.9, cr: 10.7,
		nIn: 1, nEx: 1, dIn: 55, dEx: 40.4, liftIn: 14, liftEx: 13.3, ivo: 26, ivc: 85, evo: 62,
		evc: 15, flow: 1.01,
		runnerL: 385, runnerD: 52, plenum: 9, throttleD: 90,
		header: "4-1", primL: 710, primD: 44.5, cross: "X", pipeD: 66, muffler: "chambered",
		pipeL: 3.4,
		idle: 650, redline: 6600, inertia: 0.38, recMass: 0.62,
		octane: 98,
		ratios: [2.97, 2.07, 1.43, 1, 0.71, 0.57], final: 3.42, clutchNm: 800,
		mass: 1540, cda: 0.62, tyreR: 0.335, mu: 1.2, wb: 2.69, cgh: 0.45, wdf: 0.51,
		
		ref: { hp: 430, hpRpm: 5900, nm: 575, nmRpm: 4600, t100: 4.5, src: "GM LS3 / Corvette C6" },
	});

	// prettier-ignore
	preset("sixpack", {
		name: "BMW M3 E46",
		blurb: "Six throttles, six trumpets, one long crank. Specs follow the BMW S54 (E46 M3).",
		layout: "I6", bore: 87, stroke: 91, rod: 139, cr: 11.5,
		dIn: 35, dEx: 30.5, liftIn: 12, liftEx: 12, ivo: 22, ivc: 71, evo: 49, evc: 32, vvt: 35,
		flow: 1.3,
		intake: "itb", runnerL: 255, runnerD: 47, throttleD: 50,
		header: "4-1", primL: 740, primD: 42, cross: "X", pipeD: 57, pipeL: 3.6,
		idle: 850, redline: 8000, inertia: 0.22, recMass: 0.45,
		ratios: [4.23, 2.53, 1.67, 1.23, 1, 0.83], final: 3.62, clutchNm: 480,
		mass: 1570, cda: 0.69, tyreR: 0.325, mu: 1.1, wb: 2.73, wdf: 0.5,
		ref: { hp: 343, hpRpm: 7900, nm: 365, nmRpm: 4900, t100: 5.2, src: "BMW S54 / E46 M3" },
	});

	// prettier-ignore
	preset("boxer6", {
		name: "Porsche 911 GT3",
		blurb: "Big bore, tiny stroke, 9000 rpm. Specs follow the Porsche 911 GT3 (991.2).",
		layout: "F6", bore: 102, stroke: 81.5, rod: 140, cr: 13.3,
		dIn: 41.5, dEx: 33.5, liftIn: 13, liftEx: 12, ivo: 17, ivc: 63, evo: 52, evc: 22, vvt: 30,
		flow: 1.3,
		runnerL: 270, runnerD: 53, plenum: 8, throttleD: 88,
		header: "4-1", primL: 760, primD: 47, cross: "H", pipeD: 64, muffler: "glasspack",
		pipeL: 1.5,
		idle: 850, redline: 9000, inertia: 0.18, recMass: 0.5, fric: 0.95,
		ratios: [3.75, 2.38, 1.72, 1.34, 1.11, 0.96], final: 3.76, clutchNm: 620,
		mass: 1490, cda: 0.68, tyreR: 0.345, mu: 1.35, wb: 2.457, cgh: 0.43, wdf: 0.4,
		
		ref: { hp: 500, hpRpm: 8250, nm: 460, nmRpm: 6000, t100: 3.9, src: "Porsche 911 GT3 991.2" },
	});

	// prettier-ignore
	preset("exotic", {
		name: "Ferrari 458 Italia",
		blurb: "Two screaming fours sharing a crank, seven gears, two clutches. Specs follow the Ferrari 458.",
		layout: "V8F", bank: 90, bore: 94, stroke: 81, rod: 137, cr: 12.5,
		dIn: 38.5, dEx: 32, liftIn: 12, liftEx: 11, ivo: 21, ivc: 64, evo: 54, evc: 29, vvt: 30,
		flow: 1.24,
		runnerL: 250, runnerD: 49, plenum: 8, throttleD: 95,
		header: "4-1", primL: 830, primD: 44, cross: "none", pipeD: 63, muffler: "glasspack",
		pipeL: 1.4,
		idle: 950, redline: 9000, inertia: 0.19, recMass: 0.45, fric: 0.95,
		box: "dct", ratios: [3.08, 2.19, 1.63, 1.29, 1.03, 0.84, 0.69], final: 5.14, clutchNm: 750,
		mass: 1560, cda: 0.67, tyreR: 0.345, mu: 1.28, wb: 2.65, cgh: 0.42, wdf: 0.42,
		ref: { hp: 562, hpRpm: 9000, nm: 540, nmRpm: 6000, t100: 3.4, src: "Ferrari 458 Italia" },
	});

	// prettier-ignore
	preset("v10", {
		name: "Lexus LFA",
		blurb: "Ten cylinders tuned for the sound as much as the speed. Specs follow the Lexus LFA.",
		layout: "V10", bank: 72, bore: 88, stroke: 79, rod: 135, cr: 12,
		dIn: 36.5, dEx: 30, liftIn: 11, liftEx: 10.5, ivo: 12, ivc: 78, evo: 53, evc: 24, vvt: 30,
		flow: 1.14,
		intake: "itb", runnerL: 120, runnerD: 46, throttleD: 47,
		header: "4-1", primL: 740, primD: 41, cross: "merge", pipeD: 68, muffler: "glasspack",
		pipeL: 3,
		idle: 900, redline: 9000, inertia: 0.17, recMass: 0.4, fric: 0.95,
		box: "robot", shiftMs: 200, ratios: [3.23, 2.19, 1.61, 1.23, 0.97, 0.8], final: 3.42, clutchNm: 680,
		mass: 1560, cda: 0.66, tyreR: 0.345, mu: 1.25, wb: 2.605, cgh: 0.45, wdf: 0.48,
		ref: { hp: 552, hpRpm: 8700, nm: 480, nmRpm: 6800, t100: 3.7, src: "Lexus LFA 1LR-GUE" },
	});

	// prettier-ignore
	preset("rally", {
		name: "Subaru WRX STI",
		blurb: "Turbo boxer with lopsided headers and all-wheel drive. Specs follow the Subaru WRX STI (EJ257).",
		layout: "F4", bore: 99.5, stroke: 79, rod: 130.5, cr: 8.2,
		dIn: 36, dEx: 32, liftIn: 9.3, liftEx: 9.2, ivo: 5, flow: 0.98, ivc: 63, evo: 52, evc: 6, vvt: 25,
		runnerL: 240, runnerD: 44, plenum: 4.5, throttleD: 65,
		header: "4-1", primL: 370, primD: 41, uel: 1, pipeD: 73, muffler: "glasspack", pipeL: 3.2,
		boost: "turbo", boostBar: 1, turboSize: 1, bov: "atmo",
		idle: 750, redline: 6700, inertia: 0.2, recMass: 0.58,
		lambda: 0.8,
		ratios: [3.636, 2.235, 1.521, 1.137, 0.971, 0.756], final: 3.9, clutchNm: 520,
		mass: 1590, cda: 0.74, tyreR: 0.317, mu: 1.1, drive: "awd", wb: 2.62, cgh: 0.52, wdf: 0.59,
		
		ref: { hp: 300, hpRpm: 6000, nm: 407, nmRpm: 4000, t100: 5.2, src: "Subaru EJ257 / WRX STI" },
	});

	// prettier-ignore
	preset("cruiser", {
		name: "Harley-Davidson Softail",
		blurb: "Two huge pistons on one crank pin, 45° apart. Specs follow the Harley Milwaukee-Eight 107.",
		layout: "V2", bank: 45, bore: 100, stroke: 111.1, rod: 192, cr: 10,
		dIn: 40, dEx: 32.5, liftIn: 10.5, liftEx: 10, ivo: -1, ivc: 77, evo: 56, evc: 5, flow: 1.09,
		runnerL: 120, runnerD: 46, plenum: 1.2, throttleD: 55,
		header: "stacks", primL: 950, primD: 44, cross: "none", pipeD: 50, muffler: "glasspack",
		pipeL: 0.8,
		idle: 850, redline: 5500, inertia: 0.2, recMass: 0.72,
		lambda: 0.9,
		box: "dogbox", ratios: [3.34, 2.3, 1.72, 1.39, 1.18, 1], final: 3.16, clutchNm: 260,
		mass: 460, cda: 0.62, crr: 0.014, tyreR: 0.325, mu: 1, wb: 1.625, cgh: 0.5, wdf: 0.45,
		ref: { hp: 89, hpRpm: 5020, nm: 150, nmRpm: 3250, src: "Harley Milwaukee-Eight 107" },
	});

	// prettier-ignore
	preset("diesel", {
		name: "VW Golf 2.0 TDI",
		blurb: "No spark plugs, no throttle plate. It squeezes air until the fuel lights itself. Specs follow the VW 2.0 TDI (150 PS).",
		layout: "I4", kind: "diesel", bore: 81, stroke: 95.5, rod: 144, cr: 16.2,
		dIn: 28.5, dEx: 26, liftIn: 8.5, liftEx: 8.5, ivo: 4, flow: 1.02, ivc: 35, evo: 42, evc: 7,
		runnerL: 240, runnerD: 40, plenum: 3, throttleD: 60,
		header: "log", primL: 270, primD: 36, pipeD: 60, muffler: "stock", pipeL: 4,
		boost: "turbo", boostBar: 1.62, turboSize: 0.72, bov: "none",
		idle: 830, redline: 4800, inertia: 0.28, recMass: 0.72,
		lambda: 1.35, torqueCap: 312, powerCap: 101,
		box: "dct", ratios: [3.77, 2.09, 1.47, 1.1, 0.87, 0.72], final: 3.45, clutchNm: 480,
		mass: 1470, cda: 0.64, tyreR: 0.316, mu: 1.05, drive: "fwd", wb: 2.64, cgh: 0.53, wdf: 0.61,
		ref: { hp: 148, hpRpm: 3500, nm: 340, nmRpm: 1750, t100: 8.6, src: "VW EA288 2.0 TDI" },
	});

	// prettier-ignore
	preset("rotary", {
		name: "Mazda RX-8",
		blurb: "The engine with no pistons. Specs follow the Mazda RX-8 (Renesis).",
		layout: "W2", kind: "otto", bore: 105, stroke: 15, rod: 80, cr: 10,
		dIn: 0, dEx: 0, liftIn: 1, liftEx: 1, ivo: -4, flow: 0.77, ivc: 70, evo: 50, evc: 2,
		runnerL: 445, runnerD: 62, plenum: 2.5, throttleD: 75,
		header: "4-1", primL: 530, primD: 52, pipeD: 64, muffler: "glasspack", pipeL: 3,
		idle: 850, redline: 9000, inertia: 0.13, recMass: 0,
		lambda: 0.86,
		ratios: [3.76, 2.269, 1.645, 1.187, 1, 0.843], final: 4.444, clutchNm: 330,
		mass: 1400, cda: 0.64, tyreR: 0.325, mu: 1.1, wb: 2.7, wdf: 0.5,
		ref: { hp: 228, hpRpm: 8200, nm: 211, nmRpm: 5500, t100: 6.4, src: "Mazda RX-8 13B-MSP" },
	});

	// prettier-ignore
	preset("carrera27", {
		starter: "direct", // no gearbox inside, see starter.js
		name: "Porsche 911 Carrera RS 2.7",
		blurb: "The one with the ducktail. Light, air-cooled, and it loves to rev.",
		layout: "F6", bore: 90, stroke: 70.4, rod: 127.8, cr: 8.5,
		nIn: 1, nEx: 1, dIn: 46, dEx: 40, liftIn: 11.6, liftEx: 10.3, ivo: 26, ivc: 63, evo: 58,
		evc: 24, flow: 0.97,
		intake: "itb", runnerL: 215, runnerD: 41, throttleD: 41,
		header: "4-1", primL: 640, primD: 38, cross: "merge", pipeD: 60, muffler: "glasspack",
		pipeL: 1.1,
		idle: 900, redline: 7300, inertia: 0.13, recMass: 0.55,
		octane: 98, overrun: "pops",
		ratios: [3.181, 1.833, 1.261, 0.925, 0.724], final: 4.429, clutchNm: 340,
		mass: 1075, cda: 0.7, tyreR: 0.315, mu: 0.95, wb: 2.271, cgh: 0.46, wdf: 0.41,
		
		ref: { hp: 207, hpRpm: 6300, nm: 255, nmRpm: 5100, t100: 6.3, src: "Porsche 911 Carrera RS 2.7" },
	});

	// prettier-ignore
	preset("carreragt", {
		name: "Porsche Carrera GT",
		blurb: "A racing V10 that ended up in a road car. Light flywheel, famously easy to stall.",
		layout: "V10", bank: 68, bore: 98, stroke: 76, rod: 134, cr: 12,
		dIn: 40, dEx: 33, liftIn: 12, liftEx: 11.5, ivo: 29, ivc: 63, evo: 54, evc: 13, vvt: 30,
		flow: 0.91,
		runnerL: 160, runnerD: 50, plenum: 10, throttleD: 110,
		header: "4-1", primL: 570, primD: 45, cross: "none", pipeD: 68, muffler: "glasspack",
		pipeL: 1.5,
		idle: 950, redline: 8400, inertia: 0.14, recMass: 0.42, fric: 0.95,
		overrun: "pops",
		ratios: [3.2, 1.87, 1.36, 1.07, 0.9, 0.75], final: 4.44, clutchNm: 850,
		mass: 1472, cda: 0.76, tyreR: 0.355, mu: 1.25, wb: 2.73, cgh: 0.42, wdf: 0.42,
		ref: { hp: 603, hpRpm: 8000, nm: 590, nmRpm: 5750, t100: 3.9, src: "Porsche Carrera GT" },
	});

	// prettier-ignore
	preset("turbos", {
		name: "Porsche 911 Turbo S",
		blurb: "Two turbos, all-wheel drive, and a twin-clutch gearbox that never stops pulling.",
		layout: "F6", bore: 102, stroke: 76.4, rod: 140, cr: 8.7,
		dIn: 40, dEx: 34, liftIn: 11, liftEx: 10.5, ivo: 11, ivc: 58, evo: 50, evc: 12, vvt: 30,
		flow: 1.07,
		runnerL: 245, runnerD: 48, plenum: 6, throttleD: 82,
		header: "4-1", primL: 400, primD: 43, pipeD: 80, muffler: "glasspack", pipeL: 1.4,
		boost: "turbo", boostBar: 1.6, turboSize: 0.9, bov: "recirc",
		idle: 750, redline: 7200, inertia: 0.2, recMass: 0.52,
		lambda: 0.86,
		box: "dct", ratios: [4.89, 3.17, 2.15, 1.56, 1.18, 0.94, 0.76, 0.61], final: 3.02,
		clutchNm: 1100,
		mass: 1640, cda: 0.69, tyreR: 0.35, mu: 1.35, drive: "awd", wb: 2.45, cgh: 0.45, wdf: 0.39,
		
		ref: { hp: 641, hpRpm: 6750, nm: 800, nmRpm: 3500, t100: 2.7, src: "Porsche 911 Turbo S (992)" },
	});

	// prettier-ignore
	preset("c63", {
		name: "Mercedes C63 AMG",
		blurb: "A huge V8 with no turbo in a small saloon. All burble.",
		layout: "V8", bank: 90, bore: 102.2, stroke: 94.6, rod: 152, cr: 11.3,
		dIn: 40, dEx: 34, liftIn: 11, liftEx: 11, ivo: 1, ivc: 73, evo: 52, evc: 14, vvt: 35,
		flow: 0.91,
		runnerL: 330, runnerD: 48, plenum: 9, throttleD: 88,
		header: "4-1", primL: 270, primD: 43, cross: "none", pipeD: 66, muffler: "glasspack",
		pipeL: 3.2,
		idle: 650, redline: 7200, inertia: 0.3, recMass: 0.55,
		overrun: "pops",
		box: "auto", ratios: [4.38, 2.86, 1.92, 1.37, 1, 0.82, 0.73], final: 2.82, clutchNm: 800,
		mass: 1730, cda: 0.7, tyreR: 0.325, mu: 1.15, wb: 2.765, cgh: 0.5, wdf: 0.54,
		
		ref: { hp: 451, hpRpm: 6800, nm: 600, nmRpm: 5000, t100: 4.5, src: "Mercedes-Benz C 63 AMG (W204)" },
	});

	// prettier-ignore
	preset("gt350", {
		name: "Ford Shelby GT350",
		blurb: "A Mustang with a flat-plane V8, so it howls where others rumble.",
		layout: "V8F", bank: 90, bore: 94, stroke: 93, rod: 150.7, cr: 12,
		dIn: 38.3, dEx: 32.5, liftIn: 14, liftEx: 14, ivo: 18, ivc: 75, evo: 56, evc: 22, vvt: 30,
		flow: 1.15,
		runnerL: 310, runnerD: 48, plenum: 8, throttleD: 87,
		header: "4-1", primL: 570, primD: 44, cross: "H", pipeD: 72, muffler: "glasspack",
		pipeL: 3.4,
		idle: 850, redline: 8250, inertia: 0.24, recMass: 0.55,
		overrun: "pops",
		ratios: [3.253, 2.233, 1.61, 1.24, 1, 0.629], final: 3.73, clutchNm: 750,
		mass: 1705, cda: 0.8, tyreR: 0.34, mu: 1.25, wb: 2.72, cgh: 0.48, wdf: 0.54,
		ref: { hp: 526, hpRpm: 7500, nm: 582, nmRpm: 4750, t100: 4.5, src: "Ford Shelby GT350" },
	});

	// prettier-ignore
	preset("hellcat", {
		name: "Dodge Challenger Hellcat",
		blurb: "A supercharged V8 in two tonnes of muscle car. Mind the tyres.",
		layout: "V8", bank: 90, bore: 103.9, stroke: 90.9, rod: 157, cr: 9.5,
		nIn: 1, nEx: 1, dIn: 55, dEx: 44, liftIn: 14.5, liftEx: 14.5, ivo: 19, ivc: 58, evo: 68,
		evc: 21, flow: 1.25,
		runnerL: 120, runnerD: 62, plenum: 7, throttleD: 125,
		header: "4-1", primL: 530, primD: 52, cross: "none", pipeD: 82, muffler: "chambered",
		pipeL: 3.8,
		boost: "super", boostBar: 1.25,
		idle: 700, redline: 6200, inertia: 0.38, recMass: 0.72,
		lambda: 0.84, overrun: "pops",
		box: "auto", ratios: [4.71, 3.14, 2.1, 1.67, 1.29, 1, 0.84, 0.67], final: 2.62,
		clutchNm: 1300,
		mass: 2018, cda: 0.88, tyreR: 0.348, mu: 1.2, wb: 2.95, cgh: 0.52, wdf: 0.57,
		
		ref: { hp: 707, hpRpm: 6000, nm: 881, nmRpm: 4800, t100: 3.9, src: "Dodge Challenger SRT Hellcat" },
	});

	// prettier-ignore
	preset("aventador", {
		name: "Lamborghini Aventador",
		blurb: "Twelve cylinders behind your head, and a gearbox that punches every shift.",
		layout: "V12", bank: 60, bore: 95, stroke: 76.4, rod: 136, cr: 11.8,
		dIn: 38.5, dEx: 32, liftIn: 11.5, liftEx: 11, ivo: 24, ivc: 61, evo: 54, evc: 16, vvt: 30,
		flow: 0.93,
		runnerL: 180, runnerD: 48, plenum: 12, throttleD: 125,
		header: "4-1", primL: 850, primD: 43, cross: "merge", pipeD: 74, muffler: "glasspack",
		pipeL: 1,
		idle: 900, redline: 8500, inertia: 0.26, recMass: 0.43, fric: 0.95,
		overrun: "pops",
		box: "robot", shiftMs: 50, ratios: [3.91, 2.44, 1.81, 1.46, 1.19, 0.97, 0.84], final: 3.27,
		clutchNm: 950,
		mass: 1700, cda: 0.72, tyreR: 0.355, mu: 1.35, drive: "awd", wb: 2.7, cgh: 0.42, wdf: 0.43,
		
		ref: { hp: 690, hpRpm: 8250, nm: 690, nmRpm: 5500, t100: 2.9, src: "Lamborghini Aventador LP 700-4" },
	});

	// prettier-ignore
	preset("gtr", {
		name: "Nissan Skyline GT-R R34",
		blurb: "The straight-six with two turbos and all-wheel drive that racing games made famous. Officially 280 PS.",
		layout: "I6", bore: 86, stroke: 73.7, rod: 121.5, cr: 8.5,
		dIn: 34.5, dEx: 30, liftIn: 8.6, liftEx: 8.3, ivo: 9, ivc: 58, evo: 50, evc: 1, flow: 0.73,
		runnerL: 430, runnerD: 45, plenum: 4, throttleD: 70,
		header: "4-1", primL: 470, primD: 38, pipeD: 75, muffler: "glasspack", pipeL: 3.6,
		boost: "turbo", boostBar: 0.83, turboSize: 0.95, bov: "atmo",
		idle: 950, redline: 8000, inertia: 0.2, recMass: 0.5,
		lambda: 0.82, overrun: "pops",
		ratios: [3.827, 2.36, 1.685, 1.312, 1, 0.793], final: 3.545, clutchNm: 560,
		mass: 1560, cda: 0.72, tyreR: 0.328, mu: 1.15, drive: "awd", wb: 2.665, cgh: 0.49, wdf: 0.55,
		
		ref: { hp: 276, hpRpm: 6800, nm: 392, nmRpm: 4400, t100: 5.2, src: "Nissan Skyline GT-R R34" },
	});

	// prettier-ignore
	preset("supra", {
		name: "Toyota Supra Mk4",
		blurb: "The legendary 2JZ straight-six. Stock here. The boost slider is in the garage.",
		layout: "I6", bore: 86, stroke: 86, rod: 142, cr: 8.5,
		dIn: 33.6, dEx: 29, liftIn: 8.3, liftEx: 8.4, ivo: 7, ivc: 61, evo: 50, evc: 5, flow: 0.96,
		runnerL: 295, runnerD: 42, plenum: 4.5, throttleD: 65,
		header: "4-1", primL: 350, primD: 38, pipeD: 75, muffler: "glasspack", pipeL: 3.5,
		boost: "turbo", boostBar: 0.87, turboSize: 0.85, bov: "atmo",
		idle: 700, redline: 6800, inertia: 0.22, recMass: 0.55,
		lambda: 0.82,
		ratios: [3.827, 2.36, 1.685, 1.312, 1, 0.793], final: 3.266, clutchNm: 600,
		mass: 1570, cda: 0.66, tyreR: 0.32, mu: 1.12, wb: 2.55, cgh: 0.47, wdf: 0.53,
		
		ref: { hp: 320, hpRpm: 5600, nm: 427, nmRpm: 4000, t100: 4.9, src: "Toyota Supra Turbo (US)" },
	});



















	// prettier-ignore
	preset("turbo930", {
		starter: "direct", // no gearbox inside, see starter.js
		name: "Porsche 911 Turbo 930",
		blurb: "The Widowmaker. One big turbo, four gears, and a long wait before it all arrives at once.",
		layout: "F6", bore: 97, stroke: 74.4, rod: 127, cr: 7,
		nIn: 1, nEx: 1, dIn: 49, dEx: 41.5, liftIn: 9.7, liftEx: 8.8, ivo: -5, ivc: 65, evo: 48,
		evc: 21, flow: 0.97,
		runnerL: 405, runnerD: 40, plenum: 4, throttleD: 70,
		header: "4-1", primL: 250, primD: 38, pipeD: 70, muffler: "glasspack", pipeL: 1,
		boost: "turbo", boostBar: 0.53, turboSize: 1.25, bov: "none",
		idle: 900, redline: 6800, inertia: 0.18, recMass: 0.6,
		lambda: 0.82, overrun: "pops",
		ratios: [2.25, 1.304, 0.893, 0.625], final: 4.222, clutchNm: 560,
		mass: 1300, cda: 0.74, tyreR: 0.315, mu: 1, wb: 2.272, cgh: 0.47, wdf: 0.38,
		
		ref: { hp: 296, hpRpm: 5500, nm: 412, nmRpm: 4000, t100: 5.4, src: "Porsche 911 Turbo 3.3 (930)" },
	});

	// prettier-ignore
	preset("p959", {
		name: "Porsche 959",
		blurb: "The cleverest car of the 1980s. Two turbos and all-wheel drive, decades early.",
		layout: "F6", bore: 95, stroke: 67, rod: 127, cr: 8.3,
		dIn: 35, dEx: 32, liftIn: 10, liftEx: 9.5, ivo: 10, ivc: 57, evo: 52, evc: 10, flow: 1,
		runnerL: 220, runnerD: 42, plenum: 4.5, throttleD: 74,
		header: "4-1", primL: 500, primD: 38, pipeD: 72, muffler: "glasspack", pipeL: 1.2,
		boost: "turbo", boostBar: 1.14, turboSize: 0.95, bov: "recirc",
		idle: 900, redline: 7600, inertia: 0.17, recMass: 0.5,
		lambda: 0.83, overrun: "pops",
		ratios: [3.5, 2.059, 1.409, 1.036, 0.813, 0.639], final: 4.125, clutchNm: 680,
		mass: 1450, cda: 0.6, tyreR: 0.32, mu: 1.1, drive: "awd", wb: 2.272, cgh: 0.46, wdf: 0.4,
		ref: { hp: 444, hpRpm: 6500, nm: 500, nmRpm: 5000, t100: 3.9, src: "Porsche 959" },
	});

	// prettier-ignore
	preset("f40", {
		name: "Ferrari F40",
		blurb: "No carpets, no radio, no help. Just two turbos on a flat-plane V8.",
		layout: "V8F", bank: 90, bore: 82, stroke: 69.5, rod: 124, cr: 7.7,
		dIn: 31, dEx: 27.5, liftIn: 8.5, liftEx: 8.5, ivo: 10, ivc: 53, evo: 52, evc: 10,
		flow: 0.98,
		runnerL: 360, runnerD: 40, plenum: 5, throttleD: 80,
		header: "4-1", primL: 380, primD: 36, pipeD: 78, muffler: "glasspack", pipeL: 0.9,
		boost: "turbo", boostBar: 1.21, turboSize: 1.1, bov: "atmo",
		idle: 1000, redline: 7750, inertia: 0.15, recMass: 0.4,
		lambda: 0.82, overrun: "pops",
		ratios: [2.769, 1.722, 1.227, 0.963, 0.767], final: 2.727, clutchNm: 780,
		mass: 1254, cda: 0.63, tyreR: 0.33, mu: 1.1, wb: 2.45, cgh: 0.42, wdf: 0.41,
		ref: { hp: 471, hpRpm: 7000, nm: 577, nmRpm: 4000, t100: 4.1, src: "Ferrari F40" },
	});

	// prettier-ignore
	preset("mclarenf1", {
		name: "McLaren F1",
		blurb: "A BMW V12 behind your head, three seats and gold foil in the engine bay. It weighs next to nothing.",
		layout: "V12", bank: 60, bore: 86, stroke: 87, rod: 139, cr: 11,
		dIn: 35.5, dEx: 31, liftIn: 11.5, liftEx: 11, ivo: 15, ivc: 65, evo: 54, evc: 19, vvt: 30,
		flow: 1.28,
		intake: "itb", runnerL: 280, runnerD: 46, throttleD: 46,
		header: "4-1", primL: 780, primD: 41, cross: "merge", pipeD: 74, muffler: "glasspack",
		pipeL: 1.1,
		idle: 850, redline: 7500, inertia: 0.17, recMass: 0.45, fric: 0.95,
		overrun: "pops",
		ratios: [3.23, 2.19, 1.71, 1.39, 1.16, 0.93], final: 2.37, clutchNm: 950,
		mass: 1138, cda: 0.57, tyreR: 0.34, mu: 1.15, wb: 2.718, cgh: 0.41, wdf: 0.42,
		ref: { hp: 618, hpRpm: 7400, nm: 650, nmRpm: 5600, t100: 3.4, src: "McLaren F1" },
	});

	// prettier-ignore
	preset("countach", {
		name: "Lamborghini Countach",
		blurb: "The poster on every bedroom wall. Twelve cylinders, six carburettors, no rear view.",
		layout: "V12", bank: 60, bore: 85.5, stroke: 75, rod: 135, cr: 9.5,
		dIn: 34, dEx: 29, liftIn: 9.5, liftEx: 9, ivo: 20, ivc: 57, evo: 54, evc: 17, flow: 0.95,
		intake: "itb", runnerL: 200, runnerD: 42, throttleD: 42,
		header: "4-1", primL: 660, primD: 38, cross: "none", pipeD: 62, muffler: "glasspack",
		pipeL: 1.1,
		idle: 950, redline: 7500, inertia: 0.24, recMass: 0.46,
		overrun: "pops",
		ratios: [2.232, 1.625, 1.086, 0.858, 0.707], final: 4.09, clutchNm: 700,
		mass: 1490, cda: 0.78, tyreR: 0.335, mu: 1.05, wb: 2.5, cgh: 0.42, wdf: 0.42,
		
		ref: { hp: 449, hpRpm: 7000, nm: 500, nmRpm: 5200, t100: 4.9, src: "Lamborghini Countach LP5000 QV" },
	});

	// prettier-ignore
	preset("m5", {
		name: "BMW M5 E60",
		blurb: "A family saloon with a racing V10. The cylinders fire unevenly, and that is the snarl.",
		layout: "V10", bank: 90, bore: 92, stroke: 75.2, rod: 140.7, cr: 12,
		dIn: 37, dEx: 31, liftIn: 11.7, liftEx: 11.5, ivo: 15, ivc: 66, evo: 52, evc: 13, vvt: 35,
		flow: 1.04,
		intake: "itb", runnerL: 200, runnerD: 48, throttleD: 48,
		header: "4-1", primL: 880, primD: 41, cross: "X", pipeD: 64, muffler: "glasspack",
		pipeL: 3.3,
		idle: 800, redline: 8250, inertia: 0.19, recMass: 0.44, fric: 0.95,
		overrun: "pops",
		box: "robot", shiftMs: 65, ratios: [3.99, 2.65, 1.81, 1.39, 1.16, 1, 0.83], final: 3.62, clutchNm: 760,
		mass: 1755, cda: 0.7, tyreR: 0.34, mu: 1.15, wb: 2.889, cgh: 0.49, wdf: 0.52,
		ref: { hp: 500, hpRpm: 7750, nm: 520, nmRpm: 6100, t100: 4.7, src: "BMW M5 (E60)" },
	});

	// prettier-ignore
	preset("quattro", {
		name: "Audi Sport Quattro",
		blurb: "Five cylinders, a turbo and four driven wheels. It changed rallying, and nothing else warbles like it.",
		layout: "I5", bore: 79.3, stroke: 86.4, rod: 144, cr: 8,
		dIn: 32, dEx: 28, liftIn: 9, liftEx: 9, ivo: 3, ivc: 58, evo: 52, evc: 10, flow: 0.93,
		runnerL: 280, runnerD: 42, plenum: 4, throttleD: 66,
		header: "4-1", primL: 480, primD: 39, pipeD: 76, muffler: "glasspack", pipeL: 2.8,
		boost: "turbo", boostBar: 1.01, turboSize: 1.1, bov: "none",
		idle: 900, redline: 7200, inertia: 0.17, recMass: 0.5,
		lambda: 0.82, overrun: "pops",
		ratios: [3.5, 2.083, 1.368, 0.962, 0.759], final: 3.875, clutchNm: 480,
		mass: 1300, cda: 0.8, tyreR: 0.315, mu: 1, drive: "awd", wb: 2.224, cgh: 0.5, wdf: 0.58,
		ref: { hp: 302, hpRpm: 6700, nm: 350, nmRpm: 3700, t100: 4.9, src: "Audi Sport Quattro" },
	});

	// prettier-ignore
	preset("rx7", {
		name: "Mazda RX-7 FD",
		blurb: "Two rotors, two turbos and a shape that never got old. Brap, brap, brap.",
		layout: "W2", bore: 105, stroke: 15, rod: 80, cr: 9,
		dIn: 0, dEx: 0, liftIn: 1, liftEx: 1, ivo: -1, ivc: 42, evo: 60, evc: 10, flow: 0.66,
		runnerL: 320, runnerD: 52, plenum: 3, throttleD: 70,
		header: "4-1", primL: 440, primD: 48, pipeD: 76, muffler: "straight", pipeL: 2.8,
		boost: "turbo", boostBar: 0.36, turboSize: 0.95, bov: "atmo",
		idle: 850, redline: 8000, inertia: 0.12, recMass: 0,
		lambda: 0.8, overrun: "pops",
		ratios: [3.483, 2.015, 1.391, 1, 0.719], final: 4.1, clutchNm: 420,
		mass: 1300, cda: 0.56, tyreR: 0.315, mu: 1.08, wb: 2.425, cgh: 0.45, wdf: 0.5,
		ref: { hp: 255, hpRpm: 6500, nm: 294, nmRpm: 5000, t100: 5.3, src: "Mazda RX-7 FD (US)" },
	});

	// prettier-ignore
	preset("beetle", {
		starter: "direct", // no gearbox inside, see starter.js
		name: "VW Beetle 1600",
		blurb: "Fifty horsepower and all the time in the world. Everybody has a story about one.",
		layout: "F4", bore: 85.5, stroke: 69, rod: 137, cr: 6.9,
		nIn: 1, nEx: 1, dIn: 35.5, dEx: 32, liftIn: 8, liftEx: 7.6, ivo: -13, ivc: 83, evo: 42,
		evc: 5, flow: 0.75,
		runnerL: 518, runnerD: 29, plenum: 0.8, throttleD: 26,
		header: "4-1", primL: 392, primD: 30, uel: 0.4, pipeD: 34, muffler: "chambered", pipeL: 0.7,
		idle: 850, redline: 4600, inertia: 0.16, recMass: 0.62, fric: 1.05,
		octane: 91, lambda: 0.91,
		ratios: [3.78, 2.06, 1.26, 0.89], final: 3.875, clutchNm: 170,
		mass: 890, cda: 0.86, crr: 0.014, tyreR: 0.315, mu: 0.8, wb: 2.42, cgh: 0.55, wdf: 0.41,
		ref: { hp: 49, hpRpm: 4000, nm: 103, nmRpm: 2000, src: "VW Beetle 1600" },
	});

	// prettier-ignore
	preset("grandv12", {
		name: "Grand tourer V12 6.0",
		blurb: "Invented, not copied: a silky 60° V12 with an automatic gearbox.",
		layout: "V12", bank: 60, bore: 89, stroke: 80.3, rod: 138, cr: 11,
		dIn: 35, dEx: 30, liftIn: 10.5, liftEx: 10, ivo: 16, ivc: 60, evo: 54, evc: 14, vvt: 25,
		runnerL: 330, runnerD: 44, plenum: 10, throttleD: 105,
		header: "4-1", primL: 560, primD: 41, cross: "X", pipeD: 66, muffler: "stock", pipeL: 3.4,
		idle: 650, redline: 7500, inertia: 0.35, recMass: 0.42,
		box: "auto", ratios: [4.17, 2.34, 1.52, 1.14, 0.87, 0.69], final: 3.46, clutchNm: 850,
		mass: 1800, cda: 0.69, tyreR: 0.345, mu: 1.1, wb: 2.74, wdf: 0.5,
	});

	// prettier-ignore
	preset("radial", {
		name: "Radial-9 hot rod",
		blurb: "Nobody should put an aircraft engine in a car. Here it is anyway.",
		layout: "R9", bore: 125, stroke: 125, rod: 235, cr: 7,
		nIn: 1, nEx: 1, dIn: 62, dEx: 52, liftIn: 14, liftEx: 14, ivo: 8, ivc: 50, evo: 60, evc: 12,
		flow: 0.9,
		runnerL: 450, runnerD: 58, plenum: 14, throttleD: 125,
		header: "stacks", primL: 420, primD: 58, cross: "none", pipeD: 80, muffler: "straight",
		pipeL: 0.3,
		idle: 500, redline: 2900, inertia: 1.9, recMass: 2,
		octane: 98, overrun: "pops",
		box: "auto", ratios: [2.5, 1.5, 1], final: 1.65, clutchNm: 2600,
		mass: 1700, cda: 1, tyreR: 0.38, mu: 1.1, wb: 2.9, cgh: 0.6, wdf: 0.5,
	});

	// prettier-ignore
	preset("thumper", {
		name: "Single thumper 500",
		blurb: "One big piston. Count the bangs.",
		layout: "I1", bore: 89, stroke: 80, rod: 138, cr: 10.5,
		dIn: 35, dEx: 30, liftIn: 9.5, liftEx: 9, ivo: 20, ivc: 58, evo: 56, evc: 18,
		runnerL: 220, runnerD: 44, plenum: 0.9, throttleD: 42,
		header: "stacks", primL: 800, primD: 42, cross: "none", pipeD: 46, muffler: "glasspack",
		pipeL: 0.5,
		idle: 1300, redline: 7500, inertia: 0.035, recMass: 0.42,
		overrun: "pops",
		box: "dogbox", ratios: [2.9, 2.05, 1.55, 1.24, 1.04], final: 6.2, clutchNm: 90,
		mass: 230, cda: 0.55, crr: 0.016, tyreR: 0.31, mu: 1, wb: 1.45, cgh: 0.55, wdf: 0.47,
	});

	// prettier-ignore
	preset("blown", {
		name: "Blown drag V8 8.2",
		blurb: "Supercharger the size of a suitcase, no mufflers, no manners.",
		layout: "V8", bank: 90, bore: 114, stroke: 101, rod: 156, cr: 8.5,
		nIn: 1, nEx: 1, dIn: 59, dEx: 48, liftIn: 17.5, liftEx: 17, ivo: 30, ivc: 72, evo: 74,
		evc: 30, flow: 1.05,
		runnerL: 160, runnerD: 62, plenum: 6, throttleD: 125,
		header: "stacks", primL: 700, primD: 57, cross: "none", pipeD: 60, muffler: "straight",
		pipeL: 0.3,
		boost: "super", boostBar: 0.9,
		idle: 950, redline: 7200, inertia: 0.38, recMass: 0.85,
		octane: 110, lambda: 0.8, overrun: "pops", limiter: "spark",
		box: "dogbox", ratios: [2.5, 1.75, 1.3, 1], final: 3.9, clutchNm: 2400,
		mass: 1350, cda: 0.75, tyreR: 0.4, mu: 1.6, wb: 2.9, cgh: 0.45, wdf: 0.45,
	});

	ES.PRESETS = presets;
	ES.BASE = base;
	// The menu: a heading, then the engines under it.
	// prettier-ignore
	ES.PRESET_GROUPS = [
		["Porsche", ["boxer6", "carrera27", "turbo930", "p959", "carreragt", "turbos"]],
		["America", ["muscle", "gt350", "hellcat"]],
		["Italy", ["f40", "exotic", "countach", "aventador"]],
		["Germany", ["c63", "sixpack", "m5", "quattro", "diesel", "beetle"]],
		["Britain", ["mclarenf1"]],
		["Japan", ["supra", "gtr", "rx7", "v10", "screamer", "roadster", "rotary", "rally"]],
		["Two wheels", ["cruiser", "thumper"]],
		["Invented", ["grandv12", "radial", "blown"]],
	];
	ES.PRESET_ORDER = ES.PRESET_GROUPS.flatMap(([, ids]) => ids);

	// --- Everything you can change in the garage ----------------------------------
	// t: which tab, k: the key in the lists above, label: its name on screen,
	// type: "num" is a slider, "pick" is a menu, show: when to offer it (always, if left
	// out), pair: another key that gets the same value, and a hint in plain words.
	const hasPistons = cfg => layouts[cfg.layout].family !== "wankel";
	const isRotary = cfg => layouts[cfg.layout].family === "wankel";
	const isPetrol = cfg => cfg.kind !== "diesel";
	const hasTurbo = cfg => cfg.boost === "turbo";

	// prettier-ignore
	const schema = (ES.SCHEMA = [
		// Block
		{ t: "Block", k: "layout", label: "Layout", type: "pick", opts: Object.keys(layouts).map(k => [k, layouts[k].name]),
			hint: "How the cylinders are arranged around the crankshaft (the shaft that turns up-and-down into round-and-round). This sets the rhythm of the bangs." },
		{ t: "Block", k: "bank", label: "V angle", type: "num", min: 15, max: 120, step: 1, unit: "°", show: cfg => layouts[cfg.layout].family === "vee",
			hint: "Angle between the two rows of cylinders. Firing gaps are worked out from it, so odd angles give uneven beats." },
		{ t: "Block", k: "kind", label: "Burns", type: "pick", opts: [["otto", "Petrol (spark)"], ["diesel", "Diesel (squeeze)"]], show: hasPistons,
			hint: "Petrol is lit by a spark. Diesel is lit by air squeezed so hard that it is hot enough by itself." },
		{ t: "Block", k: "bore", label: "Bore", type: "num", min: 50, max: 140, step: 0.5, unit: "mm", show: hasPistons,
			hint: "Width of each cylinder. Wider means more air and room for bigger valves." },
		{ t: "Block", k: "stroke", label: "Stroke", type: "num", min: 40, max: 140, step: 0.5, unit: "mm", show: hasPistons,
			hint: "How far the piston travels. Longer gives leverage low down, but the pistons move faster at high rpm." },
		{ t: "Block", k: "rod", label: "Rod length", type: "num", min: 80, max: 260, step: 1, unit: "mm", show: hasPistons,
			hint: "The link between piston and crankshaft." },
		{ t: "Block", k: "bore", id: "wr", label: "Rotor radius", type: "num", min: 70, max: 140, step: 1, unit: "mm", show: isRotary,
			hint: "Centre of the rotor to its tip." },
		{ t: "Block", k: "stroke", id: "we", label: "Eccentricity", type: "num", min: 9, max: 20, step: 0.5, unit: "mm", show: isRotary,
			hint: "How far the rotor centre sits from the shaft centre. It is the crank arm of a rotary." },
		{ t: "Block", k: "rod", id: "ww", label: "Rotor width", type: "num", min: 40, max: 120, step: 1, unit: "mm", show: isRotary,
			hint: "How thick each rotor is." },
		{ t: "Block", k: "cr", label: "Compression ratio", type: "num", min: 6, max: 22, step: 0.1, unit: ":1",
			hint: "How many times smaller the space gets when the piston is at the top. More squeeze gives more push from the same fuel, until the fuel goes off by itself (knock)." },
		{ t: "Block", k: "inertia", label: "Flywheel + crank", type: "num", min: 0.02, max: 2.5, step: 0.005, unit: "kg·m²",
			hint: "How hard the spinning parts are to speed up. Light revs freely but stalls easily. Heavy is smooth and lazy." },
		{ t: "Block", k: "redline", label: "Redline", type: "num", min: 2000, max: 14000, step: 100, unit: "rpm",
			hint: "Where the engine computer stops the fun." },
		{ t: "Block", k: "idle", label: "Idle", type: "num", min: 350, max: 2000, step: 10, unit: "rpm",
			hint: "Speed it ticks over at with no pedal." },

		// Breathing
		{ t: "Breathing", k: "dIn", label: "Intake valve", type: "num", min: 15, max: 70, step: 0.5, unit: "mm", show: hasPistons,
			hint: "Diameter of the valves that let fresh air in." },
		{ t: "Breathing", k: "dEx", label: "Exhaust valve", type: "num", min: 15, max: 60, step: 0.5, unit: "mm", show: hasPistons,
			hint: "Diameter of the valves that let burnt gas out." },
		{ t: "Breathing", k: "nIn", label: "Valves per cylinder", type: "pick", opts: [[1, "2 valves"], [2, "4 valves"]], pair: "nEx", show: hasPistons,
			hint: "Four small valves have more edge to breathe through than two big ones." },
		{ t: "Breathing", k: "liftIn", label: "Intake lift", type: "num", min: 4, max: 20, step: 0.1, unit: "mm", show: hasPistons,
			hint: "How far the cam pushes the intake valves open." },
		{ t: "Breathing", k: "liftEx", label: "Exhaust lift", type: "num", min: 4, max: 20, step: 0.1, unit: "mm", show: hasPistons,
			hint: "How far the cam pushes the exhaust valves open." },
		{ t: "Breathing", k: "ivo", label: "Intake opens", type: "num", min: -40, max: 70, step: 1, unit: "° before top",
			hint: "Opening early, while the exhaust is still open, is called overlap. Lots of it gives a lumpy idle and a strong top end." },
		{ t: "Breathing", k: "ivc", label: "Intake closes", type: "num", min: 0, max: 110, step: 1, unit: "° after bottom",
			hint: "Closing late lets fast-moving air keep piling in at high rpm, but pushes some back out at low rpm." },
		{ t: "Breathing", k: "evo", label: "Exhaust opens", type: "num", min: 10, max: 110, step: 1, unit: "° before bottom",
			hint: "Opening early lets the pressure blow out on its own. That burst is most of what you hear." },
		{ t: "Breathing", k: "evc", label: "Exhaust closes", type: "num", min: -40, max: 70, step: 1, unit: "° after top",
			hint: "The other half of overlap." },
		{ t: "Breathing", k: "vvt", label: "Variable cam swing", type: "num", min: 0, max: 50, step: 1, unit: "°", show: hasPistons,
			hint: "Lets the computer slide the intake cam timing with rpm, so it breathes well both low and high. 0 = fixed." },
		{ t: "Breathing", k: "vtec", label: "Wild cam above", type: "num", min: 0, max: 9000, step: 100, unit: "rpm", show: hasPistons,
			hint: "Switches to a second, more aggressive cam lobe at this rpm. 0 = off." },
		{ t: "Breathing", k: "flow", label: "Port flow", type: "num", min: 0.6, max: 1.4, step: 0.01, unit: "×",
			hint: "How smoothly the passages in the head let air through. 1 is a good modern head." },
		{ t: "Breathing", k: "intake", label: "Intake", type: "pick", opts: [["plenum", "Shared box + 1 throttle"], ["itb", "One throttle each"]], show: cfg => cfg.boost === "na" && cfg.kind !== "diesel",
			hint: "One throttle per cylinder gives sharp response and a loud intake snarl." },
		{ t: "Breathing", k: "runnerL", label: "Intake pipe length", type: "num", min: 80, max: 900, step: 5, unit: "mm",
			hint: "Pressure waves bounce in this pipe. Get the length right and a wave arrives just in time to shove in extra air. Longer helps low rpm, shorter helps high." },
		{ t: "Breathing", k: "runnerD", label: "Intake pipe width", type: "num", min: 20, max: 90, step: 1, unit: "mm",
			hint: "Wide flows more, narrow keeps the air moving fast at low rpm." },
		{ t: "Breathing", k: "throttleD", label: "Throttle width", type: "num", min: 20, max: 140, step: 1, unit: "mm",
			hint: "The flap your right foot controls." },

		// Exhaust
		{ t: "Exhaust", k: "header", label: "Headers", type: "pick", opts: [["4-1", "All into one"], ["4-2-1", "Pairs, then one"], ["log", "Stubby log manifold"], ["stacks", "Open stacks, one each"]],
			hint: "The pipes bolted to the engine. Where they join decides how the pulses help or fight each other." },
		{ t: "Exhaust", k: "primL", label: "Header length", type: "num", min: 80, max: 1500, step: 10, unit: "mm",
			hint: "Like organ pipes: the length sets which rpm gets a helpful suck on the exhaust valve." },
		{ t: "Exhaust", k: "primD", label: "Header width", type: "num", min: 20, max: 90, step: 1, unit: "mm",
			hint: "Narrow is punchy low down, wide breathes up high." },
		{ t: "Exhaust", k: "uel", label: "Unequal headers", type: "num", min: 0, max: 1, step: 0.05, unit: "",
			hint: "Makes half the header pipes longer, so pulses arrive off-beat. This is where the boxer rumble comes from." },
		{ t: "Exhaust", k: "cross", label: "Left and right join", type: "pick", opts: [["none", "Never"], ["H", "H-pipe"], ["X", "X-pipe"], ["merge", "Into one pipe"]], show: (cfg, layout) => layout.groups.length > 1 && cfg.header !== "stacks",
			hint: "How much the two sides of the exhaust talk to each other." },
		{ t: "Exhaust", k: "muffler", label: "Muffler", type: "pick", opts: [["straight", "None"], ["glasspack", "Straight-through"], ["chambered", "Chambered"], ["stock", "Quiet stock box"]],
			hint: "Chambers bounce sound back on itself to cancel it. Packing soaks up the hiss." },
		{ t: "Exhaust", k: "pipeL", label: "Pipe to the back", type: "num", min: 0.2, max: 6, step: 0.1, unit: "m",
			hint: "Length from headers to tailpipe. Sets the low hum." },
		{ t: "Exhaust", k: "pipeD", label: "Pipe width", type: "num", min: 25, max: 120, step: 1, unit: "mm",
			hint: "Too small chokes it, too big sounds hollow." },

		// Boost
		{ t: "Boost", k: "boost", label: "Forced air", type: "pick", opts: [["na", "None"], ["turbo", "Turbocharger"], ["super", "Supercharger"]],
			hint: "A turbo is an air pump spun by exhaust gas, so it is free but takes time to spool up. A supercharger is driven by the crankshaft: instant, but it costs power to spin." },
		{ t: "Boost", k: "boostBar", label: "Boost target", type: "num", min: 0.1, max: 2.5, step: 0.05, unit: "bar", show: cfg => cfg.boost !== "na",
			hint: "How much extra air pressure. 1 bar is about double the air." },
		{ t: "Boost", k: "turboSize", label: "Turbo size", type: "num", min: 0.5, max: 2, step: 0.02, unit: "×", show: hasTurbo,
			hint: "Small spools early and runs out of breath. Big is lazy and then it is not." },
		{ t: "Boost", k: "bov", label: "Dump valve", type: "pick", opts: [["atmo", "Vents out (pssh)"], ["recirc", "Quiet"], ["none", "None (flutter)"]], show: hasTurbo,
			hint: "When you lift off, squeezed air has nowhere to go. Without a valve it chops back through the turbo: that flutter is called surge." },

		// Computer
		{ t: "Computer", k: "octane", label: "Octane", type: "num", min: 80, max: 115, step: 1, unit: "RON", show: isPetrol,
			hint: "How much squeezing the fuel takes before it explodes by itself. Too low and you will hear it ping." },
		{ t: "Computer", k: "lambda", label: "Full-power mix", type: "num", min: 0.7, max: 1.6, step: 0.01, unit: "λ",
			hint: "1.0 is exactly enough air to burn all the fuel. Lower is richer: cooler, and best power is near 0.88." },
		{ t: "Computer", k: "sparkTrim", label: "Spark trim", type: "num", min: -25, max: 20, step: 1, unit: "°", show: isPetrol,
			hint: "Light the fire earlier (+) or later (-) than the computer wants. Too early knocks, too late wastes heat down the exhaust." },
		{ t: "Computer", k: "overrun", label: "Off the gas", type: "pick", opts: [["cut", "Cut the fuel"], ["pops", "Pops and bangs"]], show: isPetrol,
			hint: "Keep feeding a little fuel with a late spark when you lift, and it burns in the exhaust instead." },
		{ t: "Computer", k: "limiter", label: "Rev limiter", type: "pick", opts: [["fuel", "Fuel cut"], ["spark", "Spark cut (loud)"]], show: isPetrol,
			hint: "Spark cut throws unburnt fuel into the hot exhaust. Flames." },

		// Gearbox
		{ t: "Gearbox", k: "box", label: "Type", type: "pick", opts: [["manual", "Manual, H-pattern"], ["dogbox", "Sequential dog box"], ["robot", "Automated manual"], ["dct", "Dual clutch"], ["auto", "Automatic (fluid)"], ["cvt", "CVT (belt)"]],
			hint: "Manual: you work the clutch. Dog box: race gears, shove it in. Automated manual: one clutch, worked by a computer, with a kick at every shift. Dual clutch: the next gear is already waiting. Automatic: oil does the slipping. CVT: no gears, just a belt between cones." },
		{ t: "Gearbox", k: "shiftMs", label: "Shift time", type: "num", min: 30, max: 500, step: 5, unit: "ms", show: cfg => cfg.box === "robot",
			hint: "How fast the computer works the clutch and the gears with your foot down. Quicker kicks harder." },
		{ t: "Gearbox", k: "ratios", label: "Gear ratios", type: "ratios",
			hint: "Engine turns per output-shaft turn. First is big for pulling away, top is small for cruising." },
		{ t: "Gearbox", k: "final", label: "Final drive", type: "num", min: 1, max: 8, step: 0.01, unit: ":1",
			hint: "One last gear-down at the axle. Higher pulls harder but runs out of speed sooner." },
		{ t: "Gearbox", k: "clutchNm", label: "Clutch grip", type: "num", min: 60, max: 3000, step: 10, unit: "N·m",
			hint: "Twist it can hold before it slips." },
		{ t: "Gearbox", k: "lash", label: "Driveline slop", type: "num", min: 0, max: 5, step: 0.1, unit: "°",
			hint: "Free play between gear teeth and joints. It is the clunk when you get on and off the gas." },

		// Car
		{ t: "Car", k: "mass", label: "Weight", type: "num", min: 150, max: 4000, step: 10, unit: "kg",
			hint: "Everything the engine has to drag along, driver included." },
		{ t: "Car", k: "drive", label: "Driven wheels", type: "pick", opts: [["rwd", "Rear"], ["fwd", "Front"], ["awd", "All four"]],
			hint: "Weight shifts backward when you speed up, so rear drive grips harder and front drive lets go." },
		{ t: "Car", k: "mu", label: "Tyre grip", type: "num", min: 0.1, max: 2, step: 0.05, unit: "μ",
			hint: "1.0 is a good road tyre in the dry. 0.3 is snow." },
		{ t: "Car", k: "tyreR", label: "Wheel radius", type: "num", min: 0.2, max: 0.5, step: 0.005, unit: "m",
			hint: "Bigger wheels are like a taller gear." },
		{ t: "Car", k: "cda", label: "Air drag", type: "num", min: 0.3, max: 1.5, step: 0.01, unit: "m²",
			hint: "Slipperiness times frontal size. This is what sets your top speed." },
		{ t: "Car", k: "grade", label: "Hill", type: "num", min: -20, max: 25, step: 1, unit: "%",
			hint: "Slope of the road. Try a hill start." },
	]);


	// Fill in missing settings and nudge impossible combinations into possible ones.
	ES.fixCfg = function (c) {
		// keep combinations possible
		c = Object.assign({}, base, c);
		const fam = layouts[c.layout].family;
		if (c.boost !== "na" || c.kind === "diesel") {
			c.intake = "plenum";
		}
		if (fam === "wankel") {
			c.kind = "otto";
			c.vvt = 0;
			c.vtec = 0;
			if (c.stroke > 20) {
				const r = presets.rotary;
				for (const k of ["bore", "stroke", "rod", "ivo", "ivc", "evo", "evc", "recMass"]) {
					c[k] = r[k];
				}
			}
		} else {
			if (c.stroke <= 20) {
				const r = base;
				for (const k of [
					"bore",
					"stroke",
					"rod",
					"ivo",
					"ivc",
					"evo",
					"evc",
					"recMass",
					"dIn",
					"dEx",
					"liftIn",
					"liftEx",
					"nIn",
					"nEx",
				]) {
					c[k] = r[k];
				}
			}
			c.rod = Math.max(c.rod, c.stroke * 1.25);
		}
		for (const s of schema) {
			if (
				s.type === "num" &&
				typeof c[s.k] === "number" &&
				(!s.show || (s.k !== "bore" && s.k !== "stroke" && s.k !== "rod"))
			) {
				c[s.k] = Math.min(s.max, Math.max(s.min, c[s.k]));
			}
		}
		if (c.kind === "diesel") {
			c.cr = Math.max(c.cr, 13);
			c.lambda = Math.max(1.15, c.lambda);
		} else {
			c.lambda = Math.min(1.15, c.lambda);
		}
		if (!c.ratios || !c.ratios.length) {
			c.ratios = base.ratios.slice();
		}
		return c;
	};

	// Engine size in cubic metres. Times 1,000 is litres.
	ES.displacement = function (c, lay) {
		if (lay.family === "wankel") {
			return 3 * Math.sqrt(3) * c.bore * c.stroke * c.rod * 1e-9 * lay.slices;
		} // m3
		return (Math.PI / 4) * c.bore * c.bore * c.stroke * 1e-9 * lay.n;
	};
	if (typeof module !== "undefined") {
		module.exports = ES;
	}
})(typeof self !== "undefined" ? self : globalThis);
