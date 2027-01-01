// sound.js: puts microphones around the simulated car.
//
// Nothing here is a recording. Where each sound comes from:
// - exhaust: how fast the flow out of each tailpipe changes. That is exactly the sound
//   an opening makes, so this is real physics.
// - intake: the same, at the air inlet.
// - engine block: pressure jumps in the cylinders, and valves landing, ring the metal.
// - starter: its gear teeth, brushes and the clack of its solenoid, see starter.js.
// - turbo, gears, tyres, wind: simple rules, driven by the simulated speeds and forces.
(function (root) {
	"use strict";
	const ES = (root.ES = root.ES || {});
	const TAU = Math.PI * 2;
	const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
	// How loud the starter is next to the rest of the engine. Chosen by hand, not physics.
	const STARTER_LOUDNESS = 0.035;
	const STARTER_CLACK = 0.06;

	// Lets low notes through and muffles high ones ("low-pass filter").
	class LP {
		constructor(fc, fs) {
			this.y = 0;
			this.set(fc, fs);
		}

		set(fc, fs) {
			this.k = 1 - Math.exp((-TAU * fc) / fs);
		}

		p(x) {
			return (this.y += (x - this.y) * this.k);
		}
	}
	// One note that a piece of metal rings at when you hit it. f: note in Hz, q: how long it
	// rings, g: how loud.
	class Mode {
		constructor(f, q, g, fs) {
			const r = Math.exp((-Math.PI * f) / q / fs);
			this.a1 = 2 * r * Math.cos((TAU * f) / fs);
			this.a2 = -r * r;
			this.g = g * (1 - r);
			this.y1 = 0;
			this.y2 = 0;
		}

		p(x) {
			const y = x * this.g + this.a1 * this.y1 + this.a2 * this.y2;
			this.y2 = this.y1;
			this.y1 = y;
			return y;
		}
	}
	// Where you can listen from.
	//   g: how loud you hear the exhaust, intake, block, turbo, gears, tyres and wind there
	//   f: where the treble of exhaust, intake and block is cut off, in Hz. A wall in
	//      between muffles high notes first.
	//   echo: how much bounces off the ground
	ES.MICS = {
		behind: {
			name: "Behind the car",
			g: [1, 0.1, 0.1, 0.25, 0.1, 0.8, 0.0],
			f: [9000, 2500, 3000],
			echo: 0.45,
		},
		bay: {
			name: "Under the bonnet",
			g: [0.22, 0.8, 1, 1, 0.45, 0.25, 0.0],
			f: [1500, 9000, 11000],
			echo: 0.1,
		},
		cabin: {
			name: "Driver's seat",
			g: [0.5, 0.55, 0.28, 0.6, 0.6, 0.7, 0.8],
			f: [900, 1600, 1200],
			echo: 0,
		},
		track: {
			name: "Trackside fly-by",
			g: [1, 0.45, 0.3, 0.4, 0.2, 0.9, 0.1],
			f: [8000, 5000, 4000],
			echo: 0.5,
		},
	};
	class Sound {
		constructor(cfg, fs, engine, driveline) {
			this.cfg = cfg;
			this.fs = fs;
			this.e = engine;
			this.d = driveline;
			this.rng = new ES.Rng(99);
			const boreScale = clamp(cfg.bore / 86, 0.7, 1.5);
			const pitch = 1 / Math.pow(boreScale, 0.6);
			const dieselPitch = cfg.kind === "diesel" ? 0.9 : 1;
			this.modes = [
				[420, 9, 0.5],
				[780, 12, 0.8],
				[1270, 16, 1],
				[1840, 18, 1],
				[2650, 20, 0.9],
				[3500, 22, 0.7],
				[4700, 22, 0.5],
				[6300, 24, 0.35],
			].map(m => new Mode(m[0] * pitch * dieselPitch, m[1], m[2], fs));
			this.body = [
				[95, 6, 1],
				[170, 8, 0.8],
				[310, 9, 0.5],
			].map(m => new Mode(m[0], m[1], m[2], fs));
			this.sq = [
				new Mode(880, 30, 1, fs),
				new Mode(1120, 30, 0.7, fs),
				new Mode(1710, 26, 0.35, fs),
			];
			this.l = {};
			for (const k of ["exL", "exR", "in", "blk", "road", "wind", "wind2", "road2", "o1", "o2"]) {
				this.l[k] = new LP(4000, fs);
			}
			this.l.road.set(420, fs);
			this.l.road2.set(900, fs);
			this.l.wind.set(500, fs);
			this.l.wind2.set(1400, fs);
			this.l.o1.set(11500, fs);
			this.l.o2.set(11500, fs);
			this.hpL = 0;
			this.hpR = 0;
			this.dl = new Float32Array(32768);
			this.dn = 0;
			this.user = { exhaust: 1, intake: 1, block: 1, turbo: 1, gears: 1, road: 1 };
			const litres = engine.airPerTurn * 1000;
			this.kE = 0.0016 * Math.pow(2 / litres, 0.35);
			this.kI = 0.004 * Math.pow(2 / litres, 0.35);
			this.kB = 1.5e-6;
			this.env = 0.3;
			this.kD = cfg.kind === "diesel" ? 1.6 : 1;
			this.mic("behind");
			this.tx = -140;
			this.n = 0;
			this.L = 0;
			this.R = 0;
			this.bus = [0, 0, 0, 0, 0, 0];
			this.pv = 0;
		}

		mic(name) {
			this.mk = name;
			const mic = (this.m = ES.MICS[name] || ES.MICS.behind);
			const fs = this.fs;
			this.l.exL.set(mic.f[0], fs);
			this.l.exR.set(mic.f[0], fs);
			this.l.in.set(mic.f[1], fs);
			this.l.blk.set(mic.f[2], fs);
		}

		step() {
			const engine = this.e;
			const driveline = this.d;
			const gains = this.m.g;
			const user = this.user;
			const filters = this.l;
			const random = this.rng;
			const afterfire = (engine.afterfireSound || 0) * (1 + 0.06 * random.g());
			const afterfireClick = (afterfire - (this.ab || 0)) * this.fs * this.kE * 0.08;
			this.ab = afterfire;
			engine.afterfireSound = 0;
			const rumbleCut = 0.0118;
			this.xL = (this.xL || 0) + (engine.soundLeft - (this.xL || 0)) * rumbleCut;
			this.xR = (this.xR || 0) + (engine.soundRight - (this.xR || 0)) * rumbleCut;
			const exL =
				filters.exL.p((engine.soundLeft - 0.9 * this.xL) * this.kE + afterfireClick) *
				gains[0] *
				user.exhaust;
			const exR =
				filters.exR.p((engine.soundRight - 0.9 * this.xR) * this.kE + afterfireClick) *
				gains[0] *
				user.exhaust;
			const intake = filters.in.p(engine.soundIntake * this.kI) * gains[1] * user.intake;
			// metal: what the pressure jump hits, plus valves snapping shut
			const knocks =
				engine.soundBlock * this.kB +
				(engine.click > 0.5 ? (engine.click - (this.ck || 0)) * 0.02 : 0) *
					(0.25 + engine.rpm / 7000) *
					(engine.sampleCount % 2 ? 1 : -1);
			this.ck = engine.click;
			// The starter is bolted to the block, so its clacks ring the same metal.
			const starter = engine.starterMotor;
			const clack = starter.knock * STARTER_CLACK;
			let ringing = knocks * 0.05 + starter.noise(random) * STARTER_LOUDNESS;
			for (const mode of this.modes) {
				ringing += mode.p(knocks + clack);
			}
			const block = filters.blk.p(ringing * 2.2) * gains[2] * user.block * this.kD;
			this.bv = (this.bv || 0) + (engine.soundDumpValve - (this.bv || 0)) * 0.5;
			this.bh = (this.bh || 0) + (this.bv - (this.bh || 0)) * 0.15;
			const turbo =
				(engine.soundTurbo * 0.02 + (this.bv - this.bh) * 0.012) * gains[3] * user.turbo;
			let gears = driveline ? driveline.noise(random) * 0.16 : 0;
			if (driveline) {
				const newClunk = driveline.clunk - (this.pc || 0);
				this.pc = driveline.clunk;
				let thud = 0;
				const x = newClunk > 0.002 ? newClunk * 9 : 0;
				for (const mode2 of this.body) {
					thud += mode2.p(x * 6);
				}
				gears += thud;
			}
			gears *= gains[4] * user.gears;
			let road = 0;
			if (driveline) {
				const speed = Math.abs(driveline.carSpeed);
				const noise = random.g();
				const screech = driveline.squeal * (0.8 + 0.2 * noise) * 0.9;
				if (driveline.squeal > 0.003) {
					const x = noise * screech;
					road += (this.sq[0].p(x) + this.sq[1].p(x) + this.sq[2].p(x)) * 2.2;
				}
				road += filters.road2.p(filters.road.p(noise)) * Math.min(1, speed / 45) * 0.16;
				const wind = filters.wind2.p(filters.wind.p(random.g()));
				road = road * gains[5] + wind * Math.min(1.4, (speed * speed) / 2600) * 0.5 * gains[6];
				road *= user.road;
			}
			const middle = intake + block + turbo + gears;
			let L = exL + middle * 0.95 + road;
			let R = exR + middle * 1.05 + road * 0.9;
			if (this.mk === "behind" || this.mk === "bay") {
				const mode3 = (exL + exR) * 0.25;
				L += mode3;
				R += mode3;
			}
			if (this.mk === "cabin") {
				const peak = (L + R) * 0.35;
				L = L * 0.5 + peak;
				R = R * 0.5 + peak;
			}
			// ground bounce / fly-by with Doppler shift
			const echoBuffer = this.dl;
			const writeAt = this.dn;
			const mask = 32767;
			if (this.mk === "track" && driveline) {
				const forwardSpeed = Math.max(0, driveline.carSpeed);
				this.tx += forwardSpeed / this.fs;
				if (this.tx > 170) {
					this.tx = -170;
					this.fade = 0;
				}
				if (forwardSpeed < 3) {
					this.tx += (-6 - this.tx) * 0.00002;
				}
				this.fade = Math.min(1, (this.fade == null ? 1 : this.fade) + 0.4 / this.fs);
				const fadeEdge = clamp((170 - Math.abs(this.tx)) / 30, 0, 1);
				echoBuffer[writeAt] = (L + R) * 0.5;
				const distance = Math.hypot(this.tx, 7);
				const delay = Math.min(32000, (distance / 343) * this.fs);
				const i = delay | 0;
				const part = delay - i;
				let heard = echoBuffer[(writeAt - i) & mask];
				heard += (echoBuffer[(writeAt - i - 1) & mask] - heard) * part;
				const groundDelay = Math.min(32000, ((distance + 1.1) / 343) * this.fs) | 0;
				heard += 0.45 * echoBuffer[(writeAt - groundDelay) & mask];
				const loudness = (9 / (distance + 2)) * fadeEdge;
				const pan = clamp(this.tx / 25, -0.85, 0.85);
				L = heard * loudness * (1 - pan) * 0.9;
				R = heard * loudness * (1 + pan) * 0.9;
			} else {
				const extra = (L + R) * 0.5;
				echoBuffer[writeAt] = extra;
				const echo = this.m.echo;
				L += echo * 0.5 * echoBuffer[(writeAt - 97) & mask];
				R += echo * 0.5 * echoBuffer[(writeAt - 128) & mask];
			}
			this.dn = (writeAt + 1) & mask;
			// remove DC, level the huge range between idle and redline a little, and soft-limit
			this.hpL += (L - this.hpL) * 0.0022;
			this.hpR += (R - this.hpR) * 0.0022;
			L -= this.hpL;
			R -= this.hpR;
			L = filters.o1.p(L);
			R = filters.o2.p(R);
			const peak = Math.max(Math.abs(L), Math.abs(R));
			this.env += (peak - this.env) * (peak > this.env ? 0.0025 : 0.00002);
			const gain = 0.5 / Math.pow(this.env + 0.004, 0.72);
			L *= gain;
			R *= gain;
			L = L / Math.pow(1 + L * L * L * L, 0.25);
			R = R / Math.pow(1 + R * R * R * R, 0.25);
			if ((this.n++ & 255) === 0) {
				const meters = this.bus;
				meters[0] = Math.max(Math.abs(exL + exR) * gain, meters[0] * 0.9);
				meters[1] = Math.max(Math.abs(intake) * gain, meters[1] * 0.9);
				meters[2] = Math.max(Math.abs(block) * gain, meters[2] * 0.9);
				meters[3] = Math.max(Math.abs(turbo) * gain, meters[3] * 0.9);
				meters[4] = Math.max(Math.abs(gears) * gain, meters[4] * 0.9);
				meters[5] = Math.max(Math.abs(road) * gain, meters[5] * 0.9);
			}
			this.L = L;
			this.R = R;
		}
	}
	ES.Sound = Sound;
	if (typeof module !== "undefined") {
		module.exports = ES;
	}
})(typeof self !== "undefined" ? self : globalThis);
