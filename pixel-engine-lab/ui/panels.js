// panels.js: the smaller windows full of graphs: exhaust waves, power graph, cylinder
// pressure, push against space, where the fuel goes, and the sound.
//
// Each window is a class with two methods: set(m) is called when a new engine has been
// built, and draw(state) for every picture.
(function () {
	"use strict";
	const { COLOR, dither, heatColor, waveColor } = window.PX;
	const mod = (a, b) => ((a % b) + b) % b;
	const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
	const STROKE_COLORS = window.EngineView.STROKE_COLORS;
	function dots(p) {
		p.clear(COLOR.night);
	}

	// Pressure waves running down the exhaust.
	class WaveView {
		constructor(p) {
			this.p = p;
			this.sc = 1;
		}

		set(m) {
			// lay the pipes out left to right by distance from the engine
			this.m = m;
			const pipes = m.pipes;
			const layout = m.lay;
			const headers = pipes.filter(q => q.kind === "primary");
			const stacks = m.cfg.header === "stacks" && m.cfg.boost !== "turbo";
			const groupOf = {};
			layout.groups.forEach((g, key) =>
				g.forEach(i => {
					groupOf[i] = key;
				}),
			);
			const order = [];
			(stacks ? headers.map((q, i) => [i]) : layout.groups).forEach(g =>
				g.forEach(i => order.push(i)),
			);
			const headerCount = order.length;
			this.seg = [];
			const groupY = key =>
				stacks
					? (order.indexOf(key) + 0.5) / headerCount
					: (() => {
							const g = layout.groups[key] || layout.groups[0];
							const ys = g.map(i => (order.indexOf(i) + 0.5) / headerCount);
							return (ys[0] + ys[ys.length - 1]) / 2;
						})();
			const headerLength = Math.max(...headers.map(q => q.L));
			const singlePipe =
				pipes.some(q => q.kind === "mid" && q.L > 0) &&
				pipes.filter(q => q.kind === "mid").length === 1;
			const reached = {};
			for (const q of pipes) {
				if (q.kind === "primary") {
					const key = stacks ? q.port : groupOf[q.port];
					const y0 = (order.indexOf(q.port) + 0.5) / headerCount;
					this.seg.push({ q, x0: 0, x1: headerLength, y0, y1: groupY(key), w: 2, curve: 1 });
					reached[key] = headerLength;
				} else {
					const key =
						(q.kind === "mid" && singlePipe) || (singlePipe && ["muffler", "tail"].includes(q.kind))
							? "m"
							: q.group;
					if (key === "m" && reached.m == null) {
						reached.m = Math.max(...Object.values(reached));
					}
					const isSecondary = q.kind === "secondary";
					if (isSecondary) {
						const n = this.seg.filter(
							s => s.q.kind === "secondary" && s.q.group === q.group,
						).length;
						this.seg.push({
							q,
							x0: headerLength,
							x1: headerLength + q.L,
							y0: groupY(q.group) + (n ? 0.06 : -0.06),
							y1: groupY(q.group),
							w: 2,
						});
						reached[q.group + "s"] = headerLength + q.L;
						continue;
					}
					let from = reached[key] == null ? headerLength : reached[key];
					if (q.kind === "collector" && reached[q.group + "s"]) {
						from = reached[q.group + "s"];
					}
					if (q.kind === "hpipe") {
						this.seg.push({ q, x0: from, x1: from, y0: groupY(0), y1: groupY(1), w: 2 });
						continue;
					}
					const y = key === "m" ? 0.5 : groupY(key);
					this.seg.push({
						q,
						x0: from,
						x1: from + q.L,
						y0: q.kind === "mid" && key === "m" ? y : y,
						y1: y,
						w: q.kind === "muffler" ? clamp((q.D / 0.06) * 4, 4, 14) : 3,
					});
					reached[key] = from + q.L;
				}
			}
			this.maxX = Math.max(...this.seg.map(s => s.x1));
			this.one = singlePipe;
		}

		draw(state) {
			const screen = this.p;
			const width = screen.W;
			const height = screen.H;
			dots(screen);
			if (!this.m || !state.waves) {
				return;
			}
			const pointCount = this.m.pbN;
			const frame = clamp(
				((state.crankAngle / ((this.m.lay.cycle * Math.PI) / 180)) * 120) | 0,
				0,
				119,
			);
			const waves = state.waves;
			let strongest = 0;
			for (let i = 0; i < waves.length; i += 7) {
				const a = Math.abs(waves[i]);
				if (a > strongest) {
					strongest = a;
				}
			}
			this.sc += (Math.max(2500, strongest) - this.sc) * 0.08;
			const toX = x => 12 + (x / this.maxX) * (width - 34);
			const toY = y => 14 + y * (height - 32);
			if (this.one && this.m.lay.groups.length > 1) {
				const c = this.seg.filter(s => s.q.kind === "collector");
				for (const s of c) {
					screen.line(toX(s.x1), toY(s.y1), toX(s.x1) + 3, toY(0.5), COLOR.steel);
				}
			}
			for (const s of this.seg) {
				const q = s.q;
				const x0 = toX(s.x0);
				const x1 = toX(s.x1);
				const y0 = toY(s.y0);
				const y1 = toY(s.y1);
				const len = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) | 0;
				const w = s.w;
				for (let k = 0; k <= len; k++) {
					const u = k / Math.max(1, len);
					const fi = u * q.n - 0.5;
					const i = clamp(Math.floor(fi), 0, q.n - 1);
					const j = Math.min(q.n - 1, i + 1);
					const fr = clamp(fi - i, 0, 1);
					const a = waves[frame * pointCount + q.o + i];
					const b = waves[frame * pointCount + q.o + j];
					const v = (a + (b - a) * fr) / this.sc;
					const x = Math.round(x0 + (x1 - x0) * u);
					const e = s.curve ? u * u * (3 - 2 * u) : u;
					const y = Math.round(y0 + (y1 - y0) * e);
					const vv = Math.sign(v) * Math.pow(Math.min(1, Math.abs(v) * 1.15), 0.7);
					if (x1 === x0) {
						for (let d = -1; d <= 1; d++) {
							screen.px(x + d, y, waveColor(vv, x + d, y));
						}
					} else {
						screen.px(x, y - w - 1, COLOR.silver);
						screen.px(x, y + w + 1, COLOR.slate);
						for (let d = -w; d <= w; d++) {
							screen.px(x, y + d, waveColor(vv, x, y + d));
						}
					}
				}
				if (q.kind === "muffler") {
					screen.v(x0, y0 - w - 1, 2 * w + 3, COLOR.pale);
					screen.v(x1, y0 - w - 1, 2 * w + 3, COLOR.pale);
				}
			}
			for (const s of this.seg) {
				if (s.q.kind === "primary") {
					screen.text(2, toY(s.y0) - 2, s.q.port + 1, COLOR.pale);
				}
			}
			if (this.m.cfg.boost === "turbo") {
				const c = this.seg.filter(s => s.q.kind === "mid")[0];
				if (c) {
					const x = toX(c.x0);
					const y = toY(0.5);
					this.ta = (this.ta || 0) + Math.min(0.6, state.turboRpm / 1.2e5);
					screen.disc(x, y, 9, COLOR.slate);
					screen.ring(x, y, 9, COLOR.pale);
					for (let k = 0; k < 6; k++) {
						const a = this.ta + k * 1.047;
						screen.line(x, y, x + Math.cos(a) * 7, y + Math.sin(a) * 7, COLOR.amber);
					}
					screen.textC(x, y - 18, "TURBO", COLOR.sand);
					screen.textC(x, y + 12, Math.round(state.turboRpm / 1000) + "K", COLOR.amber);
				}
			}
			if (state.flame > 0.03) {
				const tl = this.seg.filter(s => s.x1 >= this.maxX - 0.02);
				for (const s of tl) {
					const L = state.flame * 16;
					for (let k = 0; k < 30; k++) {
						const d = Math.random() * L;
						screen.px(
							toX(s.x1) + 2 + d,
							toY(s.y1) + (Math.random() - 0.5) * (8 - d * 0.4),
							d < L * 0.4 ? COLOR.cream : d < L * 0.7 ? COLOR.yellow : COLOR.orange,
						);
					}
				}
			}
			screen.text(3, 3, "ENGINE", COLOR.sand);
			screen.textR(width - 3, 3, "TAILPIPE", COLOR.sand);
			const legendX = width / 2 - 46;
			screen.text(legendX - 30, height - 8, "SUCK", COLOR.sky);
			for (let i = 0; i < 92; i++) {
				for (let j = 0; j < 4; j++) {
					screen.px(legendX - 10 + i, height - 7 + j, waveColor(i / 46 - 1, i, j));
				}
			}
			screen.text(
				legendX + 86,
				height - 8,
				"SQUEEZE " + (this.sc / 1e5).toFixed(2) + " BAR",
				COLOR.amber,
			);
		}
	}

	// Pressure against volume: the area inside the loop is the work you get.
	class PVView {
		constructor(p) {
			this.p = p;
			this.log = true;
			this.pm = 30;
		}

		set(m) {
			this.m = m;
		}

		draw(state) {
			const screen = this.p;
			const width = screen.W;
			const height = screen.H;
			dots(screen);
			if (!this.m || !state.pressureMap) {
				return;
			}
			const volumes = this.m.tV;
			const first = state.selected * 360;
			const steps = 360;
			let peak = 1;
			for (let k = 0; k < steps; k++) {
				peak = Math.max(peak, state.pressureMap[first + k] / 1e5);
			}
			this.pm += (peak * 1.1 - this.pm) * 0.1;
			const smallest = Math.min(...volumes);
			const largest = Math.max(...volumes);
			const left = 20;
			const bottom = height - 14;
			const top = 6;
			const right = width - 6;
			const log = this.log;
			const acrossShare = v =>
				log
					? Math.log(v / smallest) / Math.log(largest / smallest)
					: (v - smallest) / (largest - smallest);
			const upShare = q =>
				log
					? clamp(Math.log(q / 0.15) / Math.log(Math.max(60, this.pm) / 0.15), 0, 1)
					: clamp(q / this.pm, 0, 1);
			const toX = v => left + acrossShare(v) * (right - left);
			const toY = q => bottom - upShare(q) * (bottom - top);
			screen.box(left, top, right - left + 1, bottom - top + 1, COLOR.slate);
			for (const q of log ? [0.3, 1, 3, 10, 30, 100] : [20, 40, 60, 80, 100, 120]) {
				if (q < (log ? Math.max(60, this.pm) : this.pm)) {
					const y = toY(q);
					for (let x = left; x < right; x += 4) {
						screen.px(x, y, COLOR.slate);
					}
					screen.textR(left - 2, y - 2, q, COLOR.taupe);
				}
			}
			const pointAt = k => {
				const v = volumes[mod(k, 360) * 4];
				const q = state.pressureMap[first + mod(k, 360)] / 1e5;
				return [toX(v), toY(q)];
			};
			const powerLoop = [];
			for (let k = 0; k <= 90; k++) {
				powerLoop.push(...pointAt(k));
			}
			for (let k = 359; k >= 270; k--) {
				powerLoop.push(...pointAt(k));
			}
			screen.poly(powerLoop, (x, y) => (dither(x, y) < 0.35 ? COLOR.maroon : COLOR.night));
			for (let k = 0; k < steps; k++) {
				const a = pointAt(k);
				const b = pointAt(k + 1);
				const st = Math.min(3, (k / 90) | 0);
				screen.line(a[0], a[1], b[0], b[1], STROKE_COLORS[st]);
			}
			const now =
				(mod(
					(state.crankAngle * 180) / Math.PI - this.m.lay.cyl[state.selected].fire,
					this.m.lay.cycle,
				) /
					this.m.lay.cycle) *
				360;
			const c = pointAt(Math.floor(now));
			screen.disc(c[0], c[1], 2.5, COLOR.cream);
			screen.ring(c[0], c[1], 4, COLOR.yellow);
			screen.textC(
				(left + right) / 2,
				height - 7,
				"SPACE ABOVE PISTON " + (log ? "(LOG)" : ""),
				COLOR.taupe,
			);
			screen.text(left + 3, bottom - 8, "PRESSURE IN BAR", COLOR.taupe);
			screen.textR(right - 3, top + 3, "PEAK " + peak.toFixed(0), COLOR.amber);
			screen.textR(
				right - 3,
				top + 10,
				"WORK " +
					(
						(state.meanPressure[state.selected] * this.m.vd) /
						(this.m.lay.family === "wankel" ? this.m.lay.slices : this.m.lay.n)
					).toFixed(0) +
					" J",
				COLOR.cream,
			);
		}
	}

	// Every cylinder's pressure across one full cycle, stacked in firing order.
	class CycleView {
		constructor(p) {
			this.p = p;
			this.mx = 30;
		}

		set(m) {
			this.m = m;
			this.ord = m.lay.cyl.map((c, i) => i).sort((a, b) => m.lay.cyl[a].fire - m.lay.cyl[b].fire);
		}

		draw(state) {
			const screen = this.p;
			const width = screen.W;
			const height = screen.H;
			dots(screen);
			if (!this.m || !state.pressureMap) {
				return;
			}
			const rows = this.ord.length;
			const left = 12;
			const bottom = height - 10;
			const top = 8 + Math.min(34, ((bottom - 8) / rows) * 1.5);
			const rowHeight = (bottom - top) / rows;
			const cycle = this.m.lay.cycle;
			let peak = 5;
			for (let i = 0; i < state.pressureMap.length; i += 2) {
				peak = Math.max(peak, state.pressureMap[i] / 1e5);
			}
			this.mx += (peak - this.mx) * 0.1;
			const hillHeight = Math.min(rowHeight * 2.4, 46);
			for (let d = 0; d <= cycle; d += 180) {
				const x = left + (d / cycle) * (width - left - 2);
				for (let y = 8; y < bottom; y += 3) {
					screen.px(x, y, COLOR.slate);
				}
				screen.textC(clamp(x, left + 4, width - 8), height - 7, d, COLOR.taupe);
			}
			this.ord.forEach((i, r) => {
				const baseY = top + rowHeight * (r + 1);
				const fireAngle = this.m.lay.cyl[i].fire;
				const selected = i === state.selected;
				let lastY = baseY;
				for (let x = left; x < width - 2; x++) {
					const th = ((x - left) / (width - left - 2)) * cycle;
					const b = ((mod(th - fireAngle, cycle) / cycle) * 360) | 0;
					const q = state.pressureMap[i * 360 + b] / 1e5;
					const y = Math.round(baseY - (Math.max(0, q - 0.9) / this.mx) * hillHeight);
					const temp = state.tempMap[i * 360 + b];
					for (let yy = y; yy < baseY; yy++) {
						screen.px(
							x,
							yy,
							yy === y
								? selected
									? COLOR.cream
									: COLOR.pale
								: dither(x, yy) < 0.75
									? heatColor(temp, x, yy)
									: COLOR.night,
						);
					}
					if (y >= baseY - 0.5) {
						screen.px(x, baseY - 1, STROKE_COLORS[Math.min(3, (b / 90) | 0)]);
					}
					if (Math.abs(lastY - y) > 1) {
						screen.line(x - 1, lastY, x, y, selected ? COLOR.cream : COLOR.pale);
					}
					lastY = y;
				}
				screen.textR(left - 2, baseY - 6, i + 1, selected ? COLOR.yellow : COLOR.pale);
			});
			const x =
				left + (mod((state.crankAngle * 180) / Math.PI, cycle) / cycle) * (width - left - 2);
			screen.v(x, 6, bottom - 6, COLOR.cream);
			screen.px(x - 1, 5, COLOR.cream);
			screen.px(x + 1, 5, COLOR.cream);
		}
	}

	class DynoView {
		constructor(p) {
			this.p = p;
			this.cur = null;
			this.ghost = null;
			this.trail = [];
		}

		set(m) {
			this.m = m;
		}

		draw(state) {
			const screen = this.p;
			const width = screen.W;
			const height = screen.H;
			dots(screen);
			if (!this.m) {
				return;
			}
			const cfg = this.m.cfg;
			const left = 18;
			const right = width - 20;
			const top = 12;
			const bottom = height - 12;
			const points = [].concat(this.cur || [], this.ghost || []);
			let mostTorque = 50;
			let mostPower = 50;
			for (const q of points) {
				mostTorque = Math.max(mostTorque, q.nm);
				mostPower = Math.max(mostPower, q.hp);
			}
			if (cfg.ref) {
				mostTorque = Math.max(mostTorque, cfg.ref.nm);
				mostPower = Math.max(mostPower, cfg.ref.hp);
			}
			mostTorque *= 1.12;
			mostPower *= 1.12;
			const toX = r => left + (r / (cfg.redline * 1.03)) * (right - left);
			const torqueY = v => bottom - clamp(v / mostTorque, 0, 1.05) * (bottom - top);
			const powerY = v => bottom - clamp(v / mostPower, 0, 1.05) * (bottom - top);
			for (let r = 0; r <= cfg.redline; r += cfg.redline > 5000 ? 1000 : 500) {
				const x = toX(r);
				for (let y = top; y < bottom; y += 4) {
					screen.px(x, y, COLOR.slate);
				}
				if (cfg.redline <= 10000 || r % 2000 === 0) {
					screen.textC(x, height - 8, r >= 1000 ? r / 1000 + (r % 1000 ? "" : "") : r, COLOR.taupe);
				}
			}
			screen.h(left, bottom, right - left, COLOR.steel);
			for (let y = top; y < bottom; y += 2) {
				screen.px(toX(cfg.redline), y, COLOR.red);
			}
			const niceStep = v => {
				const a = [50, 100, 200, 250, 500, 1000, 2000].find(z => v / z < 5) || 5000;
				return a;
			};
			for (let v = niceStep(mostTorque); v < mostTorque; v += niceStep(mostTorque)) {
				screen.textR(left - 2, torqueY(v) - 2, v, COLOR.mint);
			}
			for (let v = niceStep(mostPower); v < mostPower; v += niceStep(mostPower)) {
				screen.text(right + 3, powerY(v) - 2, v, COLOR.amber);
			}
			const drawCurve = (a, k, Y, col, dash) => {
				if (!a) {
					return;
				}
				for (let i = 1; i < a.length; i++) {
					const x0 = toX(a[i - 1].rpm);
					const y0 = Y(a[i - 1][k]);
					const x1 = toX(a[i].rpm);
					const y1 = Y(a[i][k]);
					if (dash) {
						const n = Math.max(2, (x1 - x0) | 0);
						for (let q = 0; q < n; q += 3) {
							screen.px(x0 + ((x1 - x0) * q) / n, y0 + ((y1 - y0) * q) / n, col);
						}
					} else {
						screen.line(x0, y0, x1, y1, col);
						screen.line(x0, y0 + 1, x1, y1 + 1, col);
					}
				}
			};
			if (this.ghost !== this.cur) {
				drawCurve(this.ghost, "nm", torqueY, COLOR.teal, 1);
				drawCurve(this.ghost, "hp", powerY, COLOR.clay, 1);
			}
			drawCurve(this.cur, "nm", torqueY, COLOR.mint);
			drawCurve(this.cur, "hp", powerY, COLOR.amber);
			if (cfg.ref) {
				const x = toX(cfg.ref.nmRpm);
				const y = torqueY(cfg.ref.nm);
				const x2 = toX(cfg.ref.hpRpm);
				const y2 = powerY(cfg.ref.hp);
				for (const [a, b, col] of [
					[x, y, COLOR.paleMint],
					[x2, y2, COLOR.yellow],
				]) {
					screen.line(a - 3, b - 3, a + 3, b + 3, col);
					screen.line(a - 3, b + 3, a + 3, b - 3, col);
				}
			}
			if (state.rpm > 200) {
				const x = toX(state.rpm);
				const y = torqueY(Math.max(0, state.torque));
				this.trail.push([x, y]);
				if (this.trail.length > 40) {
					this.trail.shift();
				}
				this.trail.forEach((q, i) => screen.px(q[0], q[1], i > 25 ? COLOR.cream : COLOR.silver));
				screen.disc(x, y, 2, COLOR.cream);
			}
			screen.text(left, 3, "TWIST N·M", COLOR.mint);
			screen.textR(right, 3, "POWER HP", COLOR.amber);
			if (this.cur && this.cur.length) {
				const a = this.cur.reduce((u, v) => (v.hp > u.hp ? v : u));
				const b = this.cur.reduce((u, v) => (v.nm > u.nm ? v : u));
				this.peak = [a, b];
			}
		}
	}

	// Sound falling down the screen: left is low notes, right is high.
	class SpecView {
		constructor(p) {
			this.p = p;
			this.row = null;
		}

		set(m) {
			this.m = m;
		}

		draw(state) {
			const screen = this.p;
			const width = screen.W;
			const height = screen.H;
			if (!this.row || this.row.W !== width || this.row.H !== height) {
				screen.clear(COLOR.ink);
				this.row = { W: width, H: height };
			}
			const top = 16;
			const b = screen.b;
			b.copyWithin((top + 1) * width, top * width, (height - 1) * width);
			const spectrum = state.spectrum;
			const lowestNote = 25;
			const highestNote = 9000;
			const noteAt = x => lowestNote * Math.pow(highestNote / lowestNote, x / width);
			screen.rect(0, 0, width, top, COLOR.night);
			const ramp = [
				COLOR.ink,
				COLOR.night,
				COLOR.plum,
				COLOR.purple,
				COLOR.magenta,
				COLOR.red,
				COLOR.orange,
				COLOR.amber,
				COLOR.yellow,
				COLOR.cream,
			];
			if (spectrum) {
				const hzPerBin = state.sampleRate / 2 / spectrum.length;
				for (let x = 0; x < width; x++) {
					const a = noteAt(x) / hzPerBin;
					const z = Math.max(a + 1, noteAt(x + 1) / hzPerBin);
					let v = 0;
					if (z - a <= 1.5) {
						const i = a | 0;
						v = spectrum[i] + (spectrum[i + 1] - spectrum[i]) * (a - i);
					} else {
						for (let i = a | 0; i < z; i++) {
							v = Math.max(v, spectrum[i]);
						}
					}
					const l = clamp((v - 40) / 180, 0, 0.999) * (ramp.length - 1);
					const i = l | 0;
					b[top * width + x] =
						dither(x, this.p.H + (state.frame & 3)) < l - i ? ramp[i + 1] : ramp[i];
				}
			} else {
				screen.h(0, top, width, COLOR.ink);
			}
			for (const f of [50, 100, 200, 500, 1000, 2000, 5000]) {
				const x = (Math.log(f / lowestNote) / Math.log(highestNote / lowestNote)) * width;
				screen.px(x, top - 1, COLOR.taupe);
				screen.px(x, top - 2, COLOR.taupe);
				screen.textC(x, 2, f >= 1000 ? f / 1000 + "K" : f, COLOR.taupe);
			}
			if (state.rpm > 300) {
				const n = this.m.lay.n;
				const bangsPerSecond =
					(((state.rpm / 60) * n) / (this.m.lay.cycle / 360)) * state.timeScale;
				const x =
					(Math.log(bangsPerSecond / lowestNote) / Math.log(highestNote / lowestNote)) * width;
				if (x > 0) {
					screen.v(x, 8, top - 8, COLOR.cream);
					const s = "BANGS " + Math.round(bangsPerSecond) + "/S";
					screen.text(clamp(x + 3, 1, width - s.length * 4), 9, s, COLOR.cream, COLOR.night);
				}
			}
		}
	}

	// Where every joule of fuel goes.
	class FlowView {
		constructor(p) {
			this.p = p;
			this.t = 0;
			this.v = {};
		}
		set() {}
		draw(state) {
			const screen = this.p;
			const width = screen.W;
			const height = screen.H;
			dots(screen);
			const energy = state.energyAvg;
			if (!energy) {
				return;
			}
			this.t++;
			const fuel = Math.max(1, energy.fuel);
			const burning = energy.fuel > 300;
			const pistonWork = Math.max(0, energy.ind);
			const friction = Math.max(0, energy.fric) + (state.blowerPower || 0);
			const crank = Math.max(0, pistonWork - friction);
			const raw = {
				crank: crank / fuel,
				fr: Math.min(friction, pistonWork) / fuel,
				wall: Math.max(0, energy.wall) / fuel,
				unb: Math.max(0, energy.unb) / fuel,
			};
			raw.exh = Math.max(0, 1 - raw.crank - raw.fr - raw.wall - raw.unb);
			for (const k in raw) {
				this.v[k] = (this.v[k] || 0) + (raw[k] - (this.v[k] || 0)) * 0.12;
			}
			const shares = this.v;
			const total = Math.max(1, shares.crank + shares.fr + shares.wall + shares.unb + shares.exh);
			const tall = height - 26;
			const top = 14;
			const left = 26;
			const right = width - 62;
			screen.text(2, 4, "FUEL IN", COLOR.amber);
			screen.text(
				2,
				top + tall + 5,
				burning
					? (energy.fuel / 1000).toFixed(0) +
							" KW = " +
							(((energy.fuel / 43.5e6) * 3600) / 0.745).toFixed(1) +
							" L/H"
					: "NO FUEL FLOWING",
				COLOR.sand,
			);
			if (!burning) {
				screen.textC(width / 2, height / 2, "START THE ENGINE", COLOR.taupe);
				return;
			}
			const flows = [
				["crank", "WHEELS", COLOR.lime],
				["fr", "RUBBING", COLOR.clay],
				["wall", "COOLANT", COLOR.sky],
				["exh", "HOT EXHAUST", COLOR.orange],
				["unb", "UNBURNT", COLOR.magenta],
			];
			const gap = 5;
			let sourceY = top;
			let targetY = top;
			const room = tall - gap * 4;
			let labelFloor = 2; // the next label may not start above this
			flows.forEach(([k, nm, col], i) => {
				const q = shares[k] / total;
				const heightIn = q * tall;
				const heightOut = Math.max(1, q * room);
				for (let x = 0; left + x < right; x++) {
					const u = x / (right - left);
					const e = u * u * (3 - 2 * u);
					const y = sourceY + (targetY - sourceY) * e;
					const h = heightIn + (heightOut - heightIn) * e;
					for (let j = 0; j < h; j++) {
						const yy = (y + j) | 0;
						const d = mod(x - this.t * 1.2 + j * 3, 23) < 2 && (j | 0) % 4 === 1;
						screen.px(
							left + x,
							yy,
							d
								? COLOR.cream
								: u < 0.3
									? dither(left + x, yy) < u / 0.3
										? col
										: COLOR.amber
									: col,
						);
					}
				}
				// Label each band at its middle, but keep labels from landing on each other.
				const lowest = height - 14 - 13 * (flows.length - 1 - i);
				const ty = clamp(targetY + heightOut / 2 - 5, labelFloor, lowest);
				labelFloor = ty + 13;
				screen.text(
					right + 3,
					ty,
					nm,
					col === COLOR.clay ? COLOR.peach : col,
				);
				screen.text(
					right + 3,
					ty + 6,
					Math.round((shares[k] / total) * 100) + "%",
					COLOR.cream,
				);
				sourceY += heightIn;
				targetY += heightOut + gap;
			});
			screen.rect(left - 8, top, 8, tall, COLOR.amber);
			screen.v(left - 8, top, tall, COLOR.yellow);
		}
	}

	Object.assign(window, { WaveView, PVView, CycleView, DynoView, SpecView, FlowView });
})();
