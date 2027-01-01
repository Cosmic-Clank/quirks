// engineview.js: the cutaway of the engine.
//
// Nothing here is a canned animation. Every piston, rod, cam and gas color is placed from
// the crank angle, and from what the simulation recorded at that angle.
//
// To draw a tilted cylinder, points are given as [d, w]: d is the distance from the
// crankshaft along the cylinder, w is how far to the side. X(d, w) and Y(d, w) turn that
// into a place on the screen.
(function () {
	"use strict";
	const { COLOR, dither, heatColor } = window.PX;
	const DEG = Math.PI / 180;
	const mod = (a, b) => ((a % b) + b) % b;
	const STROKES = ["BANG", "BLOW", "SUCK", "SQUEEZE"];
	const STROKE_COLORS = [COLOR.amber, COLOR.clay, COLOR.sky, COLOR.magenta];
	const SPECKS_PER_SECOND = 2.5; // how often the fastest specks cross a port
	const SLOWEST_SPECKS = 2; // m/s, slower gas counts as standing still

	class EngineView {
		constructor(pix) {
			this.p = pix;
			this.sel = 0;
			this.zoom = false;
			this.labels = true;
			this.hits = [];
			this.t = 0;
			this.lastDrawn = 0;
			this.specksMoved = {}; // how far the specks in each port have come, 0 to 1
			this.sh = [0, 0];
		}

		set(m) {
			this.m = m;
			this.cfg = m.cfg;
			this.lay = m.lay;
			if (this.sel >= m.lay.n) {
				this.sel = 0;
			}
			const cfg = m.cfg;
			if (m.lay.family === "wankel") {
				return;
			}
			const bore = cfg.bore;
			const crankRadius = cfg.stroke / 2;
			const rodLength = cfg.rod;
			// Sizes in millimetres, measured from the middle of the crankshaft outward.
			this.g = {
				bore,
				crankRadius,
				rodLength,
				crownHeight: 0.4 * bore, // from the piston's pin to its top
				gapAtTop: Math.max(3, (cfg.stroke / (cfg.cr - 1)) * 0.8), // space left when the piston is up
			};
			const g = this.g;
			// deck = where the cylinder ends and the head begins
			g.deck = rodLength + crankRadius + g.crownHeight + g.gapAtTop;
			// four-valve heads have a little roof over the piston
			g.roofHeight = cfg.nIn > 1 ? 0.13 * bore : 0;
			g.camRadius = 0.15 * bore;
			g.top = g.deck + 0.92 * bore + 2.4 * g.camRadius;
			g.headHalfWidth = 0.66 * bore;
			this.maxIn = Math.max(...m.cam.map(q => Math.max(...q.in)));
			this.maxEx = Math.max(...m.cam.map(q => Math.max(...q.ex)));
		}

		phase(index, crankAngle) {
			return mod(crankAngle / DEG - this.lay.cyl[index].fire, this.lay.cycle);
		}

		pos(angle) {
			const { crankRadius: r, rodLength: L } = this.g;
			return r * Math.cos(angle) + Math.sqrt(L * L - r * r * Math.sin(angle) ** 2);
		} // pin height above crank centre

		lift(isExhaust, phase, wildCam) {
			const cam = this.m.cam[wildCam && this.m.cam.length > 1 ? 1 : 0];
			const table = isExhaust ? cam.ex : cam.in;
			const place = mod(phase, 720) / 2;
			const slot = place | 0;
			const opening =
				table[slot % 360] + (table[(slot + 1) % 360] - table[slot % 360]) * (place - slot);
			return (
				(opening / (isExhaust ? this.maxEx : this.maxIn)) *
				(isExhaust ? this.cfg.liftEx : this.cfg.liftIn) *
				(wildCam && this.cfg.camHi ? 1.3 : 1)
			);
		}

		at(map, index, phase) {
			const bin = Math.min(359, ((phase / this.lay.cycle) * 360) | 0);
			return map ? map[index * 360 + bin] : 0;
		}

		bounds(banks) {
			const size = this.g;
			let x0 = -size.crankRadius - 0.36 * size.bore;
			let x1 = -x0;
			let y0 = x0;
			let y1 = x1 + 0.1 * size.bore;
			for (const bank of banks) {
				const sin = Math.sin(bank * DEG);
				const cos = Math.cos(bank * DEG);
				for (const [d, w] of [
					[size.top, -size.headHalfWidth],
					[size.top, size.headHalfWidth],
					[size.deck, -size.headHalfWidth * 1.35],
					[size.deck, size.headHalfWidth * 1.35],
				]) {
					const x = d * sin + w * cos;
					const y = -d * cos + w * sin;
					x0 = Math.min(x0, x);
					x1 = Math.max(x1, x);
					y0 = Math.min(y0, y);
					y1 = Math.max(y1, y);
				}
			}
			return [x0, y0, x1, y1];
		}

		draw(state) {
			const screen = this.p;
			if (!this.m) {
				return;
			}
			const width = screen.W;
			const height = screen.H;
			this.t++;
			const now = performance.now() / 1000;
			this.dt = Math.min(0.1, now - this.lastDrawn);
			this.lastDrawn = now;
			screen.clear(COLOR.night);
			for (let y = 0; y < height; y += 8) {
				for (let x = ((y / 8) & 1) * 4; x < width; x += 8) {
					screen.px(x, y, COLOR.plum);
				}
			}
			this.hits = [];
			const layout = this.lay;
			if (layout.family === "wankel") {
				return this.wankel(state);
			}
			this.shake(state);
			const slices = [];
			layout.cyl.forEach((c, i) => {
				(slices[c.slice] = slices[c.slice] || []).push(i);
			});
			const show = this.zoom ? [slices[layout.cyl[this.sel].slice]] : slices;
			const shownCount = show.length;
			const box = this.bounds(layout.banks);
			const boxWidth = box[2] - box[0];
			const boxHeight = box[3] - box[1];
			const padTop = 10;
			const padBottom = 12;
			const side = this.zoom && this.labels ? 74 : 4;
			let best = 0;
			let columns = 1;
			for (let k = 1; k <= shownCount; k++) {
				const rowCount = Math.ceil(shownCount / k);
				const scale = Math.min(
					(width - side * 2) / k / (boxWidth * 1.04),
					(height - padTop - padBottom) / rowCount / (boxHeight * 1.06),
				);
				if (scale > best) {
					best = scale;
					columns = k;
				}
			}
			const fit = Math.min(best, 1.6);
			const rows = Math.ceil(shownCount / columns);
			const columnWidth = (width - side * 2) / columns;
			const rowHeight = (height - padTop - padBottom) / rows;
			const places = show.map((slice, k) => {
				const c = k % columns;
				const r = (k / columns) | 0;
				const inRow = r === rows - 1 ? shownCount - r * columns : columns;
				return [
					side +
						columnWidth * (c + 0.5) +
						((columns - inRow) * columnWidth) / 2 +
						this.sh[0] -
						((box[0] + box[2]) / 2) * fit,
					padTop + rowHeight * (r + 0.5) - ((box[1] + box[3]) / 2) * fit + this.sh[1],
				];
			});
			for (let k = 0; k + 1 < shownCount; k++) {
				if ((k + 1) % columns) {
					const [x, y] = places[k];
					const x2 = places[k + 1][0];
					const h = Math.max(2, 0.12 * this.g.bore * fit);
					screen.rect(x, y - h, x2 - x, h * 2, COLOR.slate);
					screen.h(x, y - h, x2 - x, COLOR.silver);
					screen.h(x, y + h - 1, x2 - x, COLOR.plum);
				}
			}
			show.forEach((slice, k) => this.slice(places[k][0], places[k][1], fit, slice, state));
			if (this.zoom && this.labels) {
				this.callouts(places[0][0], places[0][1], fit, this.sel, state);
			}
		}

		shake(state) {
			// unbalanced push and pull of the pistons, felt by the engine mounts
			const cfg = this.cfg;
			const size = this.g;
			const speed = state.speed || 0;
			let fx = 0;
			let fy = 0;
			const strength = ((cfg.recMass * size.crankRadius) / 1000) * speed * speed;
			this.lay.cyl.forEach((cylinder, i) => {
				const angle = this.phase(i, state.crankAngle) * DEG;
				const push = Math.cos(angle) + (size.crankRadius / size.rodLength) * Math.cos(2 * angle);
				const lean = cylinder.bank * DEG;
				const pinAngle = angle + lean;
				fx += strength * (push * Math.sin(lean) - 0.5 * Math.sin(pinAngle));
				fy -= strength * (push * Math.cos(lean) - 0.5 * Math.cos(pinAngle));
			});
			this.force = Math.hypot(fx, fy);
			const px = push => Math.max(-3, Math.min(3, push / 3500));
			this.sh = [Math.round(px(fx)), Math.round(px(fy))];
			if (state.calm) {
				this.sh = [0, 0];
			}
		}

		slice(cx, cy, scale, cylinders, state) {
			const screen = this.p;
			const g = this.g;
			const layout = this.lay;
			const caseRadius = (g.crankRadius + 0.3 * g.bore) * scale;
			// crankcase
			screen.disc(cx, cy, caseRadius + 3, COLOR.slate);
			screen.ring(cx, cy, caseRadius + 3, COLOR.silver);
			screen.disc(cx, cy, caseRadius, COLOR.ink);
			if (layout.family === "inline") {
				const w = caseRadius * 0.95;
				screen.rect(cx - w, cy + caseRadius * 0.55, w * 2, caseRadius * 0.62, COLOR.slate);
				screen.dith(
					cx - w + 2,
					cy + caseRadius * 0.6,
					w * 2 - 4,
					caseRadius * 0.5,
					COLOR.mud,
					COLOR.clay,
					0.5,
				);
				screen.h(cx - w + 2, cy + caseRadius * 0.6, w * 2 - 4, COLOR.amber);
				screen.disc(cx, cy, caseRadius, (x, y) =>
					y > cy + caseRadius * 0.66 ? COLOR.mud : COLOR.ink,
				);
			}
			for (const i of cylinders) {
				this.cylinder(cx, cy, scale, i, state);
			}
			// crank on top of the rods
			for (const i of cylinders) {
				const cylinder = layout.cyl[i];
				const angle = (state.crankAngle / DEG + layout.crankZero + cylinder.pin) * DEG;
				const sx = Math.sin(angle);
				const sy = -Math.cos(angle);
				const pinX = cx + g.crankRadius * scale * sx;
				const pinY = cy + g.crankRadius * scale * sy;
				const pinRadius = 0.2 * g.bore * scale;
				screen.bar(
					cx + sx * -g.crankRadius * scale * 0.35,
					cy + sy * -g.crankRadius * scale * 0.35,
					pinX,
					pinY,
					pinRadius * 2.6,
					pinRadius * 1.7,
					COLOR.steel,
				);
				const nx = -sy;
				const ny = sx;
				const weightRadius = (g.crankRadius + 0.13 * g.bore) * scale;
				const outline = [cx + nx * weightRadius * 0.75, cy + ny * weightRadius * 0.75];
				for (let k = 0; k <= 6; k++) {
					const t = angle + Math.PI - (1 - k / 3) * 1.05 * -1;
					outline.push(cx + Math.sin(t) * weightRadius, cy - Math.cos(t) * weightRadius);
				}
				outline.push(cx - nx * weightRadius * 0.75, cy - ny * weightRadius * 0.75);
				screen.poly(outline, COLOR.steel);
				screen.outline(outline, COLOR.slate);
				screen.disc(pinX, pinY, pinRadius * 0.95, COLOR.silver);
				screen.disc(pinX, pinY, Math.max(1, pinRadius * 0.45), COLOR.ink);
			}
			screen.disc(cx, cy, 0.19 * g.bore * scale, COLOR.pale);
			screen.disc(cx, cy, 0.19 * g.bore * scale * 0.5, COLOR.steel);
			screen.px(cx, cy, COLOR.ink);
		}

		cylinder(cx, cy, scale, index, state) {
			const screen = this.p;
			const g = this.g;
			const cylinder = this.lay.cyl[index];
			const cfg = this.cfg;
			const angle = cylinder.bank * DEG;
			const alongX = Math.sin(angle);
			const alongY = -Math.cos(angle);
			const acrossX = Math.cos(angle);
			const acrossY = Math.sin(angle);
			const bore = g.bore;
			const half = bore / 2;
			const X = (d, w) => cx + scale * (d * alongX + w * acrossX);
			const Y = (d, w) => cy + scale * (d * alongY + w * acrossY);
			const Q = (...points) => {
				const out = [];
				for (const [d, w] of points) {
					out.push(X(d, w), Y(d, w));
				}
				return out;
			};
			const phase = this.phase(index, state.crankAngle);
			const a = phase * DEG;
			const pinHeight = this.pos(a);
			const crown = pinHeight + g.crownHeight;
			const deck = g.deck;
			const inSide = cylinder.bank > 0 ? -1 : 1;
			const intakeSide = this.lay.family === "inline" ? -1 : inSide;
			const linerBottom = deck - cfg.stroke - g.crownHeight - 0.28 * bore - g.gapAtTop;
			const pressure = this.at(state.pressureMap, index, phase) || 101325;
			const temp = this.at(state.tempMap, index, phase) || 300;
			const burnt = this.at(state.burntMap, index, phase);
			const wildCam = state.wildCamOn;
			const selected = index === this.sel;
			const wall = 0.13 * bore;
			// liner and water jacket
			screen.poly(
				Q(
					[linerBottom, -half - wall * 1.7],
					[deck, -half - wall * 1.7],
					[deck, half + wall * 1.7],
					[linerBottom, half + wall * 1.7],
				),
				COLOR.slate,
			);
			const waterColor = (x, y) => (dither(x, y) < 0.3 ? COLOR.teal : COLOR.deepTeal);
			screen.poly(
				Q(
					[deck - 0.75 * cfg.stroke, -half - wall * 1.3],
					[deck - 2, -half - wall * 1.3],
					[deck - 2, -half - wall * 0.5],
					[deck - 0.75 * cfg.stroke, -half - wall * 0.5],
				),
				waterColor,
			);
			screen.poly(
				Q(
					[deck - 0.75 * cfg.stroke, half + wall * 0.5],
					[deck - 2, half + wall * 0.5],
					[deck - 2, half + wall * 1.3],
					[deck - 0.75 * cfg.stroke, half + wall * 1.3],
				),
				waterColor,
			);
			screen.poly(
				Q([linerBottom, -half], [deck, -half], [deck, half], [linerBottom, half]),
				COLOR.ink,
			);
			// head
			const headTop = deck + 0.58 * bore;
			screen.poly(
				Q(
					[deck, -half - wall * 1.7],
					[headTop, -half - wall * 1.2],
					[headTop, half + wall * 1.2],
					[deck, half + wall * 1.7],
				),
				COLOR.steel,
			);
			// gas in the chamber: colour is temperature, how solid the colour is shows pressure
			const solidity = Math.max(
				0.16,
				Math.min(1, 0.3 + 0.3 * Math.log10(Math.max(0.2, pressure / 1e5)) * 1.3),
			);
			const advance = state.sparkAdvance ? state.sparkAdvance[index] : 20;
			const sparkAt = mod(720 - advance, 720);
			const burning = (phase > sparkAt && phase - sparkAt < 90) || phase < 70;
			const plug = [X(deck + g.roofHeight * 0.9, 0), Y(deck + g.roofHeight * 0.9, 0)];
			const flameSize =
				state.fired === false
					? 0
					: burning
						? Math.pow(Math.max(0, Math.min(1, (burnt - 0.06) / 0.9)), 0.45)
						: 0;
			const flameRadius = flameSize * bore * 0.62 * scale;
			const flameRadius2 = flameRadius * flameRadius;
			const tick = this.t >> 1;
			const unburntTemp = Math.min(temp, 900);
			const gas = (x, y) => {
				const dx = x - plug[0];
				const dy = y - plug[1];
				const distance2 = dx * dx + dy * dy;
				if (flameSize > 0.02 && flameSize < 0.985) {
					if (distance2 < flameRadius2) {
						return distance2 > flameRadius2 * 0.72
							? dither(x + tick, y) < 0.5
								? COLOR.cream
								: COLOR.yellow
							: heatColor(Math.max(temp, 1900), x, y + tick);
					}
					return dither(x, y) < solidity ? heatColor(unburntTemp, x, y) : COLOR.night;
				}
				return dither(x, y) < solidity ? heatColor(temp, x, y) : COLOR.night;
			};
			screen.poly(
				g.roofHeight
					? Q([crown, -half], [deck, -half], [deck + g.roofHeight, 0], [deck, half], [crown, half])
					: Q([crown, -half], [deck + 0.5, -half], [deck + 0.5, half], [crown, half]),
				gas,
			);
			// ports and valves
			const intakeX = intakeSide * 0.25 * bore;
			const exhaustX = -intakeSide * 0.25 * bore;
			const intakeHalf = Math.min(0.46 * bore, cfg.dIn) * 0.5;
			const exhaustHalf = Math.min(0.42 * bore, cfg.dEx) * 0.5;
			const seat = deck + g.roofHeight * 0.45;
			const intakeLift = this.lift(0, phase + (state.camShift || 0), wildCam);
			const exhaustLift = this.lift(1, phase, wildCam);
			const airAmount = Math.max(0.12, Math.min(1, (state.intakePressure || 1e5) / 1.3e5));
			const exhaustTemp = state.exhaustTemp || 800;
			const port = (w, sd, dv, col) => {
				screen.poly(
					Q(
						[seat - 1, w - dv * 0.85],
						[seat - 1, w + dv * 0.85],
						[seat + 0.22 * bore, w + sd * dv * 0.5 + dv * 0.62],
						[seat + 0.42 * bore, sd * (half + wall * 2.2)],
						[seat + 0.14 * bore, sd * (half + wall * 2.2)],
						[seat + 0.1 * bore, w + sd * dv * 0.9],
					),
					col,
				);
			};
			port(intakeX, intakeSide, intakeHalf, (x, y) =>
				dither(x, y) < airAmount ? COLOR.sky : COLOR.navy,
			);
			port(exhaustX, -intakeSide, exhaustHalf, (x, y) =>
				dither(x, y) < 0.55 ? heatColor(exhaustTemp, x, y) : 21,
			);
			// Moving specks show which way the gas goes: gasSpeed is how fast it really leaves the
			// cylinder here, in m/s. That is far too quick to see, so they are slowed down, but
			// faster gas still means faster specks. No flow, no specks.
			const specks = (name, w, sd, gasSpeed, col) => {
				if (Math.abs(gasSpeed) < SLOWEST_SPECKS || state.gasIsStill) {
					return;
				}
				const key = name + index;
				const pace = (SPECKS_PER_SECOND * gasSpeed) / (Math.abs(gasSpeed) + 15);
				this.specksMoved[key] = mod((this.specksMoved[key] || 0) + pace * this.dt, 1);
				for (let k = 0; k < 5; k++) {
					const t = mod(k / 5 + this.specksMoved[key], 1);
					const pd = seat + 0.28 * bore * Math.min(1, t * 2);
					const pw = w + (sd * (half + wall * 2) - w) * Math.max(0, t * 1.6 - 0.6);
					screen.px(X(pd, pw), Y(pd, pw), col);
				}
			};
			const speedIn = this.at(state.intakeSpeedMap, index, phase) || 0;
			const speedOut = this.at(state.exhaustSpeedMap, index, phase) || 0;
			specks("in", intakeX, intakeSide, -speedIn, COLOR.cream);
			specks("out", exhaustX, -intakeSide, speedOut, COLOR.yellow);
			const camBase = deck + 0.92 * bore;
			const valve = (w, dv, l, col, k) => {
				const d = seat - l * 1.25;
				screen.line(
					X(d, w),
					Y(d, w),
					X(camBase - l * 1.25, w),
					Y(camBase - l * 1.25, w),
					COLOR.pale,
				);
				screen.poly(
					Q(
						[d - 0.02 * bore, w - dv],
						[d + 0.025 * bore, w - dv],
						[d + 0.12 * bore, w - 0.02 * bore],
						[d + 0.12 * bore, w + 0.02 * bore],
						[d + 0.025 * bore, w + dv],
						[d - 0.02 * bore, w + dv],
					),
					col,
				);
				if (scale * bore > 30) {
					const n = 5;
					for (let j = 0; j < n; j++) {
						const d0 = headTop + ((camBase - l * 1.25 - headTop) * j) / n;
						const d1 = headTop + ((camBase - l * 1.25 - headTop) * (j + 1)) / n;
						const e = 0.09 * bore;
						screen.line(X(d0, w - e), Y(d0, w - e), X(d1, w + e), Y(d1, w + e), COLOR.mud);
					}
				} // spring
				const camCentre = camBase + g.camRadius;
				const camOutline = [];
				const camPhase = phase + (k ? 0 : state.camShift || 0);
				for (let j = 0; j < 20; j++) {
					const around = (j / 20) * Math.PI * 2;
					const r =
						g.camRadius +
						this.lift(
							k,
							camPhase + (2 * (around > Math.PI ? around - 2 * Math.PI : around)) / DEG,
							wildCam,
						) *
							1.25;
					const dd = -Math.cos(around) * r;
					const ww = Math.sin(around) * r;
					camOutline.push(X(camCentre + dd, w + ww), Y(camCentre + dd, w + ww));
				}
				screen.poly(camOutline, l > 0.2 ? COLOR.amber : COLOR.clay);
				screen.outline(camOutline, COLOR.brown);
				screen.px(X(camCentre, w), Y(camCentre, w), COLOR.ink);
			};
			valve(intakeX, intakeHalf, intakeLift, COLOR.mint, 0);
			valve(exhaustX, exhaustHalf, exhaustLift, COLOR.orange, 1);
			// spark plug or injector
			const plugTip = deck + g.roofHeight + 0.02 * bore;
			screen.bar(
				X(plugTip, 0),
				Y(plugTip, 0),
				X(plugTip + 0.62 * bore, 0),
				Y(plugTip + 0.62 * bore, 0),
				Math.max(1, 0.05 * bore * scale),
				Math.max(2, 0.13 * bore * scale),
				this.cfg.kind === "diesel" ? COLOR.taupe : COLOR.cream,
			);
			const since = mod(phase - sparkAt, 720);
			if (state.sparksOn !== false && since < 12 && state.speed > 5) {
				const sparkX = X(plugTip - 0.05 * bore, 0);
				const sparkY = Y(plugTip - 0.05 * bore, 0);
				if (this.cfg.kind === "diesel") {
					for (const k of [-0.9, -0.35, 0.35, 0.9]) {
						screen.line(
							sparkX,
							sparkY,
							X(plugTip - 0.16 * bore, k * 0.36 * bore),
							Y(plugTip - 0.16 * bore, k * 0.36 * bore),
							COLOR.lime,
						);
					}
				} else {
					for (let k = 0; k < 6; k++) {
						const r = (2 + ((this.t + k * 3) % 4)) * Math.max(0.7, (scale * bore) / 40);
						const around = k * 1.047 + this.t;
						screen.line(
							sparkX,
							sparkY,
							sparkX + Math.cos(around) * r,
							sparkY + Math.sin(around) * r,
							k & 1 ? COLOR.yellow : COLOR.cream,
						);
					}
					screen.disc(sparkX, sparkY, Math.max(1, 0.04 * bore * scale), COLOR.cream);
				}
			}
			// rod, then piston
			const crank = (state.crankAngle / DEG + this.lay.crankZero + cylinder.pin) * DEG;
			const crankPinX = cx + g.crankRadius * scale * Math.sin(crank);
			const crankPinY = cy - g.crankRadius * scale * Math.cos(crank);
			screen.bar(
				X(pinHeight, 0),
				Y(pinHeight, 0),
				crankPinX,
				crankPinY,
				0.15 * bore * scale,
				0.24 * bore * scale,
				COLOR.taupe,
			);
			if (scale * bore > 24) {
				screen.bar(
					X(pinHeight, 0),
					Y(pinHeight, 0),
					crankPinX,
					crankPinY,
					0.05 * bore * scale,
					0.08 * bore * scale,
					COLOR.mud,
				);
			}
			screen.disc(crankPinX, crankPinY, 0.25 * bore * scale, COLOR.taupe);
			const skirt = pinHeight - 0.24 * bore;
			screen.poly(
				Q(
					[crown, -half + 0.5],
					[crown, half - 0.5],
					[crown - 0.36 * bore, half - 0.5],
					[skirt, half - 0.06 * bore],
					[skirt, half - 0.2 * bore],
					[pinHeight - 0.02 * bore, half - 0.26 * bore],
					[pinHeight - 0.02 * bore, -half + 0.26 * bore],
					[skirt, -half + 0.2 * bore],
					[skirt, -half + 0.06 * bore],
					[crown - 0.36 * bore, -half + 0.5],
				),
				COLOR.silver,
			);
			screen.line(
				X(crown - 0.3, -half + 1),
				Y(crown - 0.3, -half + 1),
				X(crown - 0.3, half - 1),
				Y(crown - 0.3, half - 1),
				selected ? COLOR.yellow : COLOR.cream,
			);
			if (scale * bore > 20) {
				for (const r of [0.09, 0.17, 0.25]) {
					screen.line(
						X(crown - r * bore, -half),
						Y(crown - r * bore, -half),
						X(crown - r * bore, half - 0.5),
						Y(crown - r * bore, half - 0.5),
						r > 0.2 ? COLOR.mud : COLOR.slate,
					);
				}
			}
			screen.disc(X(pinHeight, 0), Y(pinHeight, 0), Math.max(1, 0.1 * bore * scale), COLOR.pale);
			screen.disc(
				X(pinHeight, 0),
				Y(pinHeight, 0),
				Math.max(0.5, 0.05 * bore * scale),
				COLOR.slate,
			);
			// number and stroke
			const k = (phase / 180) | 0;
			const middle = deck - cfg.stroke * 0.5;
			const nx = X(camBase + 2.9 * g.camRadius, 0);
			const ny = Y(camBase + 2.9 * g.camRadius, 0);
			screen.textC(
				nx,
				ny - 2,
				String(index + 1),
				selected ? COLOR.yellow : COLOR.pale,
				selected ? COLOR.maroon : COLOR.plum,
			);
			if (this.zoom || scale * bore > 46) {
				screen.textC(
					X(linerBottom - 0.02 * bore, 0) + 0,
					Math.min(
						screen.H - 7,
						cy + (g.crankRadius + 0.42 * bore) * scale + (this.lay.family === "inline" ? 4 : 2),
					),
					"",
					COLOR.cream,
				);
			}
			this.hits.push([X(middle, 0), Y(middle, 0), bore * scale, index]);
			this.info = this.info || {};
			if (selected) {
				this.info = {
					k,
					P: pressure,
					T: temp,
					xb: burnt,
					ph: phase,
					lI: intakeLift,
					lE: exhaustLift,
					adv: advance,
				};
			}
		}

		callouts(cx, cy, scale, index, state) {
			// names of parts, with lines to them
			const screen = this.p;
			const g = this.g;
			const cylinder = this.lay.cyl[index];
			const angle = cylinder.bank * DEG;
			const bore = g.bore;
			const X = (d, w) => cx + scale * (d * Math.sin(angle) + w * Math.cos(angle));
			const Y = (d, w) => cy + scale * (-d * Math.cos(angle) + w * Math.sin(angle));
			const phase = this.phase(index, state.crankAngle);
			const pinHeight = this.pos(phase * DEG);
			const intakeSide = this.lay.family === "inline" ? -1 : cylinder.bank > 0 ? -1 : 1;
			const deck = g.deck;
			const items = [
				["CAMSHAFT", deck + 0.92 * bore + g.camRadius, intakeSide * 0.25 * bore],
				["INTAKE VALVE", deck + 0.5 * bore, intakeSide * 0.25 * bore],
				["EXHAUST VALVE", deck + 0.5 * bore, -intakeSide * 0.25 * bore],
				[this.cfg.kind === "diesel" ? "INJECTOR" : "SPARK PLUG", deck + 0.45 * bore, 0],
				["PISTON", pinHeight + 0.2 * bore, 0.2 * bore],
				["CON ROD", pinHeight, 0, 2],
				["WATER JACKET", deck - 0.3 * bore, -(0.5 + 0.12) * bore],
				["CRANKSHAFT", 0, 0],
				["COUNTERWEIGHT", 0, 0, 1],
			];
			const leftSide = [];
			const rightSide = [];
			for (const item of items) {
				let x = X(item[1], item[2]);
				let y = Y(item[1], item[2]);
				if (item[3] === 2) {
					const th = (state.crankAngle / DEG + this.lay.crankZero + cylinder.pin) * DEG;
					x = (x + cx + Math.sin(th) * g.crankRadius * scale) / 2;
					y = (y + cy - Math.cos(th) * g.crankRadius * scale) / 2;
				} else if (item[3]) {
					const th = (state.crankAngle / DEG + this.lay.crankZero + cylinder.pin) * DEG + Math.PI;
					x = cx + Math.sin(th) * g.crankRadius * 0.9 * scale;
					y = cy - Math.cos(th) * g.crankRadius * 0.9 * scale;
				}
				((x < screen.W / 2 && leftSide.length < 5) || rightSide.length >= 5
					? leftSide
					: rightSide
				).push([item[0], x, y]);
			}
			for (const [A, left] of [
				[leftSide, 1],
				[rightSide, 0],
			]) {
				A.sort((a, b) => a[2] - b[2]);
				let nextY = 14;
				const gap = Math.min(28, (screen.H - 30) / Math.max(1, A.length));
				for (const item of A) {
					const textY = Math.max(nextY, Math.min(screen.H - 16, item[2]));
					nextY = textY + Math.min(14, gap);
					const w = item[0].length * 4;
					if (left) {
						screen.text(4, textY, item[0], COLOR.sand);
						screen.line(4 + w, textY + 2, item[1], item[2], COLOR.taupe);
					} else {
						screen.text(screen.W - 3 - w, textY, item[0], COLOR.sand);
						screen.line(screen.W - 5 - w, textY + 2, item[1], item[2], COLOR.taupe);
					}
					screen.px(item[1], item[2], COLOR.yellow);
				}
			}
		}

		// Rotary: a three-sided rotor rolls inside a pinched oval, one turn for every three of the shaft.
		wankel(state) {
			const screen = this.p;
			const layout = this.lay;
			const cfg = this.cfg;
			const radius = cfg.bore;
			const offset = cfg.stroke;
			const count = this.zoom ? 1 : layout.slices;
			const width = screen.W;
			const height = screen.H;
			const scale = Math.min(
				(width - 10) / count / (2 * (radius + offset) * 1.25),
				(height - 24) / (2 * (radius + offset) * 1.18),
			);
			this.sh = [0, 0];
			this.force = 0;
			for (let column = 0; column < count; column++) {
				const rotor = this.zoom ? layout.cyl[this.sel].rotor : column;
				const cx = (width * (column + 0.5)) / count;
				const cy = height / 2 + 1;
				const shaftAngle = state.crankAngle - (2 * Math.PI * rotor) / layout.slices;
				const houseX = a => radius * Math.cos(a) - offset * Math.cos(3 * a);
				const houseY = a => radius * Math.sin(a) - offset * Math.sin(3 * a);
				const shell = k => {
					const o = [];
					for (let i = 0; i < 64; i++) {
						const a = (i / 64) * 2 * Math.PI;
						const x = houseX(a);
						const y = houseY(a);
						const q = Math.hypot(x, y);
						o.push(cx + scale * x * (1 + k / q), cy + scale * y * (1 + k / q));
					}
					return o;
				};
				if (column < count - 1) {
					screen.rect(cx, cy - 4, width / count, 8, COLOR.slate);
					screen.h(cx, cy - 4, width / count, COLOR.silver);
				}
				screen.poly(shell(radius * 0.19), COLOR.slate);
				screen.outline(shell(radius * 0.19), COLOR.silver);
				screen.poly(shell(radius * 0.13), (x, y) =>
					dither(x, y) < 0.3 ? COLOR.teal : COLOR.deepTeal,
				);
				screen.poly(shell(radius * 0.06), COLOR.steel);
				screen.poly(shell(0), COLOR.ink);
				const rotorX = cx + scale * offset * Math.cos(shaftAngle);
				const rotorY = cy + scale * offset * Math.sin(shaftAngle);
				const rotorAngle = shaftAngle / 3;
				const flank = an => {
					const d = an / (Math.PI / 3);
					const m = radius - 2 * offset - 1.5;
					return m + (radius - 1 - m) * (d * d * 0.86 + d * d * d * d * 0.14);
				};
				for (let face = 0; face < 3; face++) {
					// the three pockets of gas
					const i = rotor * 3 + face;
					const phase = mod(state.crankAngle / DEG - layout.cyl[i].fire, 1080);
					const faceAngle = (phase / 3) * DEG;
					const pressure = this.at(state.pressureMap, i, phase) || 1e5;
					const temp = this.at(state.tempMap, i, phase) || 300;
					const solidity = Math.max(
						0.16,
						Math.min(1, 0.3 + 0.39 * Math.log10(Math.max(0.2, pressure / 1e5))),
					);
					const pocket = [];
					const exx = cx + scale * offset * Math.cos(shaftAngle);
					const eyy = cy + scale * offset * Math.sin(shaftAngle);
					const A0 = faceAngle - Math.PI / 3;
					const A1 = faceAngle + Math.PI / 3;
					for (let k = 0; k <= 16; k++) {
						const a = A0 + ((A1 - A0) * k) / 16;
						pocket.push(cx + scale * houseX(a), cy + scale * houseY(a));
					}
					for (let k = 16; k >= 0; k--) {
						const d = -Math.PI / 3 + (((2 * Math.PI) / 3) * k) / 16;
						const q = flank(d);
						pocket.push(
							exx + scale * q * Math.cos(faceAngle + d),
							eyy + scale * q * Math.sin(faceAngle + d),
						);
					}
					screen.poly(pocket, (x, y) =>
						dither(x, y) < solidity ? heatColor(temp, x, y) : COLOR.night,
					);
					const ma = faceAngle;
					const mx = cx + scale * (radius * 0.93) * Math.cos(ma);
					const my = cy + scale * (radius * 0.93) * Math.sin(ma);
					this.hits.push([mx, my, radius * scale * 0.9, i]);
					if (i === this.sel) {
						const k = (phase / 270) | 0;
						this.info = {
							k: k,
							P: pressure,
							T: temp,
							xb: this.at(state.burntMap, i, phase),
							ph: phase,
							lI: 0,
							lE: 0,
							adv: state.sparkAdvance ? state.sparkAdvance[i] : 0,
						};
					}
					screen.textC(
						cx + scale * radius * 1.13 * Math.cos(faceAngle),
						cy + scale * (radius * 1.16) * Math.sin(faceAngle) - 2,
						"ABC"[face],
						i === this.sel ? COLOR.yellow : COLOR.pale,
					);
				}
				const rotorOutline = [];
				for (let face = 0; face < 3; face++) {
					for (let k = 0; k < 12; k++) {
						const d = -Math.PI / 3 + (((2 * Math.PI) / 3) * k) / 12;
						const q = flank(d) - 0.5;
						const a = rotorAngle + (face * 2 * Math.PI) / 3 + d;
						rotorOutline.push(rotorX + scale * q * Math.cos(a), rotorY + scale * q * Math.sin(a));
					}
				}
				screen.poly(rotorOutline, COLOR.silver);
				screen.outline(rotorOutline, COLOR.cream);
				for (let face = 0; face < 3; face++) {
					const a = rotorAngle + (face * 2 * Math.PI) / 3;
					const d = radius * 0.52;
					const rr = radius * 0.15 * scale;
					screen.disc(
						rotorX + scale * d * Math.cos(a),
						rotorY + scale * d * Math.sin(a),
						rr,
						COLOR.steel,
					);
					const b = a + Math.PI / 3;
					screen.disc(
						rotorX + scale * (radius - 2) * Math.cos(b),
						rotorY + scale * (radius - 2) * Math.sin(b),
						1.5,
						COLOR.yellow,
					);
				}
				screen.disc(rotorX, rotorY, offset * 3 * scale, COLOR.slate);
				for (let k = 0; k < 30; k++) {
					const a = rotorAngle + (k / 30) * 2 * Math.PI;
					screen.px(
						rotorX + scale * offset * 2.95 * Math.cos(a),
						rotorY + scale * offset * 2.95 * Math.sin(a),
						COLOR.pale,
					);
				}
				screen.ring(cx, cy, offset * 2 * scale, COLOR.taupe);
				screen.disc(rotorX, rotorY, offset * 1.75 * scale, COLOR.taupe);
				for (let k = 0; k < 20; k++) {
					const a = (k / 20) * 2 * Math.PI;
					screen.px(
						cx + scale * offset * 2 * Math.cos(a),
						cy + scale * offset * 2 * Math.sin(a),
						COLOR.sand,
					);
				}
				screen.disc(cx, cy, offset * 0.8 * scale, COLOR.pale);
				screen.px(cx, cy, COLOR.ink);
				screen.line(cx, cy, rotorX, rotorY, COLOR.red);
				// plugs on the right, ports on the left
				for (const k of [-0.2, 0.2]) {
					const x = cx + scale * houseX(k);
					const y = cy + scale * houseY(k);
					screen.bar(x, y, x + scale * radius * 0.24, y + scale * k * 30, 2, 4, COLOR.cream);
					const phase = mod(state.crankAngle / DEG - (360 * rotor) / layout.slices, 360);
					const sp = mod(360 - (state.sparkAdvance ? state.sparkAdvance[rotor * 3] : 20), 360);
					if (mod(phase - sp, 360) < 18 && state.speed > 5) {
						for (let q = 0; q < 6; q++) {
							screen.line(
								x,
								y,
								x - 1 + Math.cos(q + this.t) * 5,
								y + Math.sin(q + this.t) * 5,
								q & 1 ? COLOR.yellow : COLOR.cream,
							);
						}
					}
				}
				const port = (an, col, name, dy) => {
					const x = cx + scale * houseX(an);
					const y = cy + scale * houseY(an);
					screen.bar(
						x,
						y,
						x - scale * radius * 0.3,
						y + dy * scale * radius * 0.14,
						9 * Math.max(1, scale),
						11 * Math.max(1, scale),
						col,
					);
					if (x - scale * radius * 0.3 > 26 || this.zoom) {
						screen.textR(
							Math.max(name.length * 4 + 2, x - scale * radius * 0.32),
							y + dy * scale * radius * 0.14 - 2,
							name,
							COLOR.sand,
						);
					}
				};
				port(Math.PI + 0.42, (x, y) => (dither(x, y) < 0.6 ? COLOR.sky : COLOR.navy), "AIR IN", -1);
				port(
					Math.PI - 0.42,
					(x, y) => (dither(x, y) < 0.6 ? heatColor(state.exhaustTemp || 800, x, y) : COLOR.maroon),
					"OUT",
					1,
				);
			}
		}
	}
	EngineView.STROKES = STROKES;
	EngineView.STROKE_COLORS = STROKE_COLORS;
	window.EngineView = EngineView;
})();
