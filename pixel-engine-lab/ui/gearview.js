// gearview.js: the clutch and gearbox, cut open and seen from the side.
//
// Gears are drawn as drums. The lines on them are teeth rolling past, at the simulated
// speed of that shaft. Orange marks the path the power takes.
//
// this.ang holds how far each part has turned. e is the engine, i the shaft going into
// the gearbox, o the shaft coming out, l the layshaft below, and a the axle.
(function () {
	"use strict";
	const { COLOR } = window.PX;
	const mod = (a, b) => ((a % b) + b) % b;
	class GearView {
		constructor(pix) {
			this.p = pix;
			this.ang = { e: 0, i: 0, o: 0, l: 0, a: 0, b: 0, t: 0 };
			this.slv = {};
			this.fr = 0;
		}

		set(m) {
			this.cfg = m.cfg;
			const ratios = m.cfg.ratios;
			this.N = ratios.length;
			this.g = ratios.map(r => {
				const k = 1.35;
				let a = 1 / (1 + r / k);
				a = Math.max(0.2, Math.min(0.62, a));
				return a;
			});
		}

		// A toothed drum seen edge-on.
		drum(x, y, thickness, radius, angle, teeth, color, loaded) {
			const screen = this.p;
			x = Math.round(x);
			y = Math.round(y);
			thickness = Math.max(3, Math.round(thickness));
			radius = Math.max(2, Math.round(radius));
			screen.rect(x, y - radius, thickness, radius * 2, color);
			const bright = loaded ? COLOR.yellow : COLOR.pale;
			const dark = loaded ? COLOR.orange : COLOR.slate;
			for (let k = 0; k < teeth; k++) {
				const toothAngle = mod(angle + (k / teeth) * 6.2832, 6.2832);
				if (toothAngle > Math.PI) {
					continue;
				}
				const toothY = Math.round(y - Math.cos(toothAngle) * (radius - 0.5));
				screen.h(x, toothY, thickness, dark);
				if (Math.sin(toothAngle) > 0.55) {
					screen.h(x, toothY + 1, thickness, bright);
				}
			}
			screen.h(x, y - radius, thickness, COLOR.plum);
			screen.h(x, y + radius - 1, thickness, COLOR.night);
			screen.v(x, y - radius, radius * 2, loaded ? COLOR.amber : COLOR.silver);
			screen.v(x + thickness - 1, y - radius, radius * 2, COLOR.plum);
		}

		shaft(x0, x1, y, radius, angle, loaded) {
			const screen = this.p;
			x0 |= 0;
			x1 |= 0;
			radius = Math.max(1, radius | 0);
			screen.rect(x0, y - radius, x1 - x0, radius * 2 + 1, loaded ? COLOR.orange : COLOR.steel);
			screen.h(x0, y - radius, x1 - x0, loaded ? COLOR.yellow : COLOR.pale);
			screen.h(x0, y + radius, x1 - x0, loaded ? COLOR.maroon : COLOR.plum);
			for (let k = 0; k < 2; k++) {
				const lineAngle = mod(angle + k * Math.PI, 6.2832);
				if (lineAngle < Math.PI) {
					const lineY = y - Math.cos(lineAngle) * radius;
					screen.h(x0, lineY, x1 - x0, loaded ? COLOR.amber : COLOR.slate);
				}
			}
		}

		draw(state, dt) {
			const screen = this.p;
			const width = screen.W;
			const height = screen.H;
			const cfg = this.cfg;
			const turn = state.viewSpeed * dt;
			const angles = this.ang;
			if (!cfg) {
				return;
			}
			screen.clear(COLOR.night);
			for (let y = 0; y < height; y += 8) {
				for (let x = ((y / 8) & 1) * 4; x < width; x += 8) {
					screen.px(x, y, COLOR.plum);
				}
			}
			this.fr++;
			angles.e += state.speed * turn;
			angles.i += state.inputSpeed * turn;
			angles.o += state.outputSpeed * turn;
			const box = cfg.box;
			const hasOneClutch = box === "manual" || box === "dogbox" || box === "robot";
			const shaftY = Math.round(height * (hasOneClutch ? 0.38 : 0.45));
			const loaded = Math.abs(state.clutchTorque) > 4;
			if (hasOneClutch) {
				this.manual(state, turn, shaftY, loaded);
			} else if (box === "dct") {
				this.dct(state, turn, shaftY, loaded);
			} else if (box === "auto") {
				this.auto(state, turn, shaftY, loaded);
			} else {
				this.cvt(state, turn, shaftY, loaded);
			}
			// heat and slip
			const clutchHeat = state.clutchTemp - 273;
			screen.text(
				4,
				height - 8,
				box === "auto" || box === "cvt"
					? "FLUID SLIP " + Math.round(Math.max(0, 1 - state.fluidRatio) * 100) + "%"
					: "CLUTCH " + Math.round(clutchHeat) + "°C",
				clutchHeat > 280 ? COLOR.red : clutchHeat > 150 ? COLOR.amber : COLOR.taupe,
			);
			screen.textR(
				width - 4,
				height - 8,
				"TWIST " + Math.round(state.clutchTorque) + " N·M",
				loaded ? COLOR.amber : COLOR.taupe,
			);
		}

		flywheel(x, y, radius) {
			this.shaft(0, x, y, 4, this.ang.e, true);
			this.drum(x, y, 7, radius, this.ang.e, 26, COLOR.silver);
		}

		plate(x, y, radius, gap, heat, state) {
			// friction disc between flywheel and pressure plate
			const screen = this.p;
			const color =
				heat > 560
					? this.fr & 4
						? COLOR.yellow
						: COLOR.orange
					: heat > 430
						? COLOR.red
						: COLOR.clay;
			screen.rect(x + 8 + gap * 0.5, y - radius + 3, 3, radius * 2 - 6, color);
			screen.h(x + 8 + gap * 0.5, y - radius + 3, 3, COLOR.amber);
			for (let j = -radius + 6; j < radius - 6; j += 5) {
				screen.px(x + 9 + gap * 0.5, y + j + (((this.ang.i * 4) | 0) % 5), COLOR.brown);
			}
			screen.rect(x + 12 + gap, y - radius + 2, 4, radius * 2 - 4, COLOR.steel);
			screen.v(x + 12 + gap, y - radius + 2, radius * 2 - 4, COLOR.pale);
			screen.line(x + 16 + gap, y - radius + 5, x + 23, y - 6, COLOR.taupe);
			screen.line(x + 16 + gap, y + radius - 5, x + 23, y + 6, COLOR.taupe);
			const slip = Math.abs(state.speed - state.inputSpeed);
			if (gap < 2.5 && slip > 15 && Math.abs(state.clutchTorque) > 5) {
				for (let j = 0; j < 5; j++) {
					screen.px(
						x + 6 + Math.random() * 9,
						y + (Math.random() * 2 - 1) * radius,
						Math.random() < 0.5 ? COLOR.yellow : COLOR.orange,
					);
				}
			}
		}

		manual(state, turn, shaftY, loaded) {
			const screen = this.p;
			const width = screen.W;
			const height = screen.H;
			const gears = this.N;
			const cfg = this.cfg;
			const angles = this.ang;
			const radius = Math.min(40, height * 0.27) | 0;
			const x0 = 16;
			const gap = Math.round(Math.max(0, Math.min(1, (state.clutchPedal - 0.3) / 0.5)) * 5);
			const open = state.clutchGrip < 1;
			this.flywheel(x0, shaftY, radius);
			this.plate(x0, shaftY, radius, gap, state.clutchTemp, state);
			screen.textC(x0 + 12, shaftY - radius - 8, "CLUTCH", COLOR.sand);
			if (cfg.box === "robot") {
				// a little computer, lit up while it works the clutch
				const works = gap > 0 || state.gear !== state.wantedGear;
				screen.rect(x0 + 2, shaftY + radius + 5, 21, 9, works ? COLOR.amber : COLOR.slate);
				screen.textC(x0 + 13, shaftY + radius + 7, "AUTO", works ? COLOR.ink : COLOR.sand);
			}
			const gearsX = x0 + 46;
			const gearsEnd = width - 54;
			const layshaftY = Math.round(shaftY + Math.min(height * 0.3, 46));
			const shaftGap = layshaftY - shaftY;
			const step = (gearsEnd - gearsX - 12) / (gears + 0);
			const driving = state.gear !== 0 && loaded;
			this.shaft(x0 + 20, gearsX + 8, shaftY, 2, angles.i, !open && loaded);
			const inputShare = 0.42;
			angles.l -= (state.inputSpeed * turn * inputShare) / (1 - inputShare);
			this.shaft(gearsX - 4, gearsEnd - 4, layshaftY, 2, angles.l, driving);
			this.shaft(gearsX + 14, gearsEnd + 22, shaftY, 3, angles.o, driving);
			this.drum(gearsX, shaftY, 8, shaftGap * inputShare, angles.i, 14, COLOR.taupe, driving);
			this.drum(
				gearsX,
				layshaftY,
				8,
				shaftGap * (1 - inputShare),
				angles.l,
				18,
				COLOR.taupe,
				driving,
			);
			this.ag = this.ag || [];
			for (let gear = 1; gear <= gears; gear++) {
				const share = this.g[gear - 1];
				const x = gearsX + 16 + (gear - 1) * step;
				const gearWidth = Math.max(5, Math.min(11, step * 0.42)) | 0;
				const freeSpeed = state.inputSpeed / cfg.ratios[gear - 1];
				this.ag[gear] = (this.ag[gear] || 0) + freeSpeed * turn;
				const engaged = state.gear === gear;
				const glow = engaged && loaded;
				this.drum(
					x,
					layshaftY,
					gearWidth,
					shaftGap * share - 0.5,
					angles.l,
					Math.max(8, (22 * share) | 0),
					COLOR.taupe,
					glow,
				);
				this.drum(
					x,
					shaftY,
					gearWidth,
					shaftGap * (1 - share) - 0.5,
					engaged ? angles.o : this.ag[gear],
					Math.max(10, (26 * (1 - share)) | 0),
					10 - 1,
					glow,
				);
				screen.textC(
					x + gearWidth / 2 + 1,
					layshaftY + shaftGap * share + 3,
					String(gear),
					engaged ? COLOR.yellow : state.wantedGear === gear ? COLOR.amber : COLOR.pale,
				);
			}
			// sliding sleeves, one between each pair of gears
			for (let pair = 0; pair * 2 < gears; pair++) {
				const first = pair * 2 + 1;
				const second = first + 1;
				const gearWidth = Math.max(5, Math.min(11, step * 0.42)) | 0;
				const left = gearsX + 16 + (first - 1) * step + gearWidth;
				const right = second <= gears ? gearsX + 16 + (second - 1) * step : left + 14;
				const middle = (left + right) / 2;
				let slide = 0;
				const goal =
					state.gear === first
						? -1
						: state.gear === second
							? 1
							: state.wantedGear === first
								? -0.45
								: state.wantedGear === second
									? 0.45
									: 0;
				this.slv[pair] = (this.slv[pair] || 0) + (goal - (this.slv[pair] || 0)) * 0.3;
				slide = this.slv[pair];
				const sleeveWidth = Math.max(4, (right - left) * 0.42);
				const x = middle - sleeveWidth / 2 + (slide * (right - left - sleeveWidth)) / 2;
				const locked = Math.abs(slide) > 0.9;
				screen.rect(x, shaftY - 8, sleeveWidth, 17, locked ? COLOR.orange : COLOR.teal);
				screen.h(x, shaftY - 8, sleeveWidth, locked ? COLOR.yellow : COLOR.paleMint);
				screen.h(x, shaftY + 8, sleeveWidth, COLOR.plum);
				screen.v(x + sleeveWidth / 2, shaftY - 13, 5, COLOR.cream);
				if (Math.abs(slide) > 0.2 && !locked) {
					const cx = slide < 0 ? x - 2 : x + sleeveWidth;
					screen.v(
						cx,
						shaftY - 7,
						15,
						state.grind > 0.1 ? (this.fr & 1 ? COLOR.yellow : COLOR.red) : COLOR.amber,
					);
					if (state.grind > 0.05) {
						for (let q = 0; q < 8; q++) {
							screen.px(cx + Math.random() * 8 - 4, shaftY + Math.random() * 26 - 13, COLOR.yellow);
						}
					}
				}
			}
			this.tail(gearsEnd + 10, shaftY, state, turn, driving);
			if (state.grind > 0.1) {
				screen.textC(width / 2, 4, "GRIND!", COLOR.red);
			}
			screen.text(
				gearsX + 16,
				4,
				state.gear === 0
					? state.wantedGear
						? "MATCHING SPEEDS"
						: "NEUTRAL: NOTHING CONNECTED"
					: state.gear < 0
						? "REVERSE"
						: "GEAR " +
							state.gear +
							": ENGINE TURNS " +
							cfg.ratios[state.gear - 1].toFixed(2) +
							"×",
				state.gear === 0 ? COLOR.taupe : COLOR.cream,
			);
		}

		tail(x, shaftY, state, turn, driving) {
			// final drive and wheel
			const screen = this.p;
			const width = screen.W;
			const angles = this.ang;
			angles.a += state.wheelSpeed * turn * 1;
			const wheelX = width - 20;
			this.shaft(x - 4, wheelX - 2, shaftY, 2, angles.o, driving);
			const y2 = shaftY;
			screen.disc(wheelX, y2, 13, COLOR.taupe);
			screen.ring(wheelX, y2, 13, COLOR.brown);
			for (let t = 0; t < 16; t++) {
				const a = angles.a + (t / 16) * 6.283;
				screen.px(wheelX + 12 * Math.cos(a), y2 + 12 * Math.sin(a), COLOR.ink);
				screen.px(wheelX + 11 * Math.cos(a), y2 + 11 * Math.sin(a), COLOR.brown);
			}
			screen.disc(wheelX, y2, 4, driving ? COLOR.orange : COLOR.steel);
			screen.px(wheelX + 3 * Math.cos(angles.a), y2 + 3 * Math.sin(angles.a), COLOR.cream);
			screen.textC(wheelX, shaftY + 18, "AXLE", COLOR.sand);
			screen.textC(wheelX, shaftY + 25, this.cfg.final.toFixed(2) + "×", COLOR.pale);
		}

		dct(state, turn, shaftY, loaded) {
			const screen = this.p;
			const width = screen.W;
			const height = screen.H;
			const gears = this.N;
			const cfg = this.cfg;
			const angles = this.ang;
			const radius = Math.min(38, height * 0.26) | 0;
			const x0 = 14;
			this.flywheel(x0, shaftY, radius);
			const speedA = state.outputSpeed * (cfg.ratios[Math.max(1, state.gearA) - 1] || 1);
			const speedB = state.outputSpeed * (cfg.ratios[Math.max(1, state.gearB) - 1] || 1);
			angles.a2 = (angles.a2 || 0) + speedA * turn;
			angles.b2 = (angles.b2 || 0) + speedB * turn;
			const drawPlate = (x, y0, h, cap, nm, col, ang) => {
				const open = cap > 2 ? 0 : 3;
				const on = cap > 2;
				screen.rect(x + 9 + open, y0, 4, h, on ? col : COLOR.steel);
				screen.rect(x + 14 + open * 2, y0, 3, h, COLOR.silver);
				for (let j = 2; j < h; j += 4) {
					screen.px(x + 10 + open, y0 + ((j + ((ang * 6) | 0)) % h), COLOR.ink);
				}
			};
			drawPlate(x0, shaftY - radius + 2, radius - 13, state.gripA, "A", COLOR.orange, angles.a2);
			drawPlate(x0, shaftY + 13, radius - 13, state.gripA, "A", COLOR.orange, angles.a2);
			drawPlate(x0 + 10, shaftY - 11, 8, state.gripB, "B", COLOR.mint, angles.b2);
			drawPlate(x0 + 10, shaftY + 4, 8, state.gripB, "B", COLOR.mint, angles.b2);
			screen.text(x0 + 6, shaftY - radius - 8, "A", state.gripA > 2 ? COLOR.orange : COLOR.pale);
			screen.text(x0 + 24, shaftY - radius - 8, "B", state.gripB > 2 ? COLOR.mint : COLOR.pale);
			const gearsX = x0 + 44;
			const gearsEnd = width - 50;
			const step = ((gearsEnd - gearsX) / (gears + 1)) | 0;
			const upperY = Math.round(shaftY - Math.min(height * 0.23, 32));
			const lowerY = Math.round(shaftY + Math.min(height * 0.23, 32));
			const shaftGap = shaftY - upperY;
			this.shaft(x0 + 30, gearsEnd, shaftY, 3, angles.a2, state.gripA > 2);
			this.shaft(x0 + 40, gearsX + step * (gears * 0.5), shaftY, 1, angles.b2, state.gripB > 2);
			this.shaft(gearsX, gearsEnd + 8, upperY, 2, angles.o, state.gripA > 2);
			this.shaft(gearsX, gearsEnd + 8, lowerY, 2, angles.o, state.gripB > 2);
			for (let gear = 1; gear <= gears; gear++) {
				const odd = gear & 1;
				const y = odd ? upperY : lowerY;
				const x = gearsX + 4 + (gear - 1) * step;
				const a = this.g[gear - 1];
				const on = (odd ? state.gearA : state.gearB) === gear;
				const cap = odd ? state.gripA : state.gripB;
				const l = on && cap > 2;
				this.drum(
					x,
					shaftY,
					Math.min(10, step - 4),
					shaftGap * a,
					odd ? angles.a2 : angles.b2,
					14,
					COLOR.taupe,
					l,
				);
				this.drum(
					x,
					y,
					Math.min(10, step - 4),
					shaftGap * (1 - a),
					angles.o,
					18,
					on ? COLOR.teal : COLOR.taupe,
					l,
				);
				screen.textC(
					x + 5,
					odd ? shaftY + shaftGap * a + 4 : shaftY - shaftGap * a - 8,
					String(gear),
					l ? COLOR.yellow : on ? COLOR.mint : COLOR.pale,
				);
			}
			screen.v(gearsEnd + 8, upperY, lowerY - upperY, COLOR.steel);
			screen.v(gearsEnd + 9, upperY, lowerY - upperY, COLOR.pale);
			this.tail(gearsEnd + 10, shaftY, state, turn, loaded);
			const waiting = state.activeGear & 1 ? state.gearB : state.gearA;
			screen.text(
				gearsX,
				4,
				state.wantedGear === 0
					? "NEUTRAL"
					: "IN " +
							(state.activeGear < 0 ? "R" : state.activeGear) +
							". " +
							(waiting > 0 ? "GEAR " + waiting + " ALREADY WAITING" : ""),
				COLOR.cream,
			);
		}

		auto(state, turn, shaftY, loaded) {
			const screen = this.p;
			const width = screen.W;
			const height = screen.H;
			const angles = this.ang;
			const radius = Math.min(40, height * 0.28) | 0;
			this.converter(state, turn, shaftY, radius, 12);
			const centerX = Math.round(width * 0.54);
			const ringRadius = Math.min(height * 0.33, 46);
			this.shaft(74, centerX, shaftY, 2, angles.i, loaded);
			this.shaft(centerX, width - 40, shaftY, 3, angles.o, loaded);
			// planetary set, seen from the front. Ring held or driven; speeds follow the real ratio
			const sunTeeth = 30;
			const ringTeeth = 66;
			const carrierSpeed = state.outputSpeed;
			const sunSpeed = state.inputSpeed;
			const ringSpeed = ((sunTeeth + ringTeeth) * carrierSpeed - sunTeeth * sunSpeed) / ringTeeth;
			angles.s = (angles.s || 0) + sunSpeed * turn;
			angles.c = (angles.c || 0) + carrierSpeed * turn;
			angles.r = (angles.r || 0) + ringSpeed * turn;
			const planetSpeed = carrierSpeed - (((sunSpeed - carrierSpeed) * sunTeeth) / 18) * 1;
			angles.p = (angles.p || 0) + planetSpeed * turn;
			screen.disc(centerX, shaftY, ringRadius + 5, COLOR.slate);
			screen.ring(centerX, shaftY, ringRadius + 5, COLOR.silver);
			screen.disc(centerX, shaftY, ringRadius, COLOR.ink);
			for (let t = 0; t < 44; t++) {
				const a = angles.r + (t / 44) * 6.2832;
				screen.line(
					centerX + Math.cos(a) * ringRadius,
					shaftY + Math.sin(a) * ringRadius,
					centerX + Math.cos(a) * (ringRadius - 3),
					shaftY + Math.sin(a) * (ringRadius - 3),
					COLOR.pale,
				);
			}
			const gear = (x, y, rr, n, an, c1, c2) => {
				screen.disc(x, y, rr, c1);
				for (let t = 0; t < n; t++) {
					const a = an + (t / n) * 6.2832;
					screen.px(x + Math.cos(a) * (rr + 1), y + Math.sin(a) * (rr + 1), c1);
					screen.px(x + Math.cos(a) * rr, y + Math.sin(a) * rr, c2);
				}
				screen.disc(x, y, Math.max(1, rr * 0.3), COLOR.ink);
				screen.line(x, y, x + Math.cos(an) * rr * 0.8, y + Math.sin(an) * rr * 0.8, c2);
			};
			const sunRadius = ringRadius * 0.38;
			const planetRadius = (ringRadius - 3 - sunRadius) / 2 - 1;
			const carrierRadius = sunRadius + planetRadius + 1;
			const planets = [];
			for (let q = 0; q < 3; q++) {
				const a = angles.c + q * 2.0944;
				planets.push(centerX + Math.cos(a) * carrierRadius, shaftY + Math.sin(a) * carrierRadius);
			}
			screen.outline(planets, loaded ? COLOR.orange : COLOR.teal);
			for (let q = 0; q < 3; q++) {
				gear(
					planets[q * 2],
					planets[q * 2 + 1],
					planetRadius,
					14,
					angles.p,
					COLOR.teal,
					COLOR.paleMint,
				);
			}
			gear(
				centerX,
				shaftY,
				sunRadius,
				18,
				angles.s,
				loaded ? COLOR.orange : COLOR.clay,
				COLOR.yellow,
			);
			screen.textC(centerX, shaftY + ringRadius + 9, "PLANETARY GEARS", COLOR.sand); // clutch packs
			for (let g = 1; g <= this.N; g++) {
				const x = width - 46 + ((g - 1) % 3) * 12;
				const y = 14 + (((g - 1) / 3) | 0) * 11;
				const on = state.activeGear === g && state.shiftTime < 0;
				const nx = state.shiftTime >= 0 && (state.gearB === g || state.gearA === g);
				screen.rect(x, y, 9, 8, on ? COLOR.orange : nx ? COLOR.amber : COLOR.slate);
				screen.textC(x + 5, y + 2, g, on || nx ? COLOR.ink : COLOR.pale);
			}
			this.tail(width - 30, shaftY, state, turn, loaded);
			screen.text(
				70,
				4,
				state.wantedGear === 0
					? "NEUTRAL"
					: state.wantedGear < 0
						? "REVERSE"
						: (state.shiftTime >= 0
								? "SWAPPING " + state.gearA + " FOR " + state.gearB
								: "GEAR " + state.activeGear) +
							(state.lockUp > 0.6 ? ". LOCKED SOLID" : ". OIL DRIVE"),
				COLOR.cream,
			);
		}

		converter(state, turn, shaftY, radius, x) {
			// two facing fans in oil
			const screen = this.p;
			const angles = this.ang;
			this.shaft(0, x, shaftY, 4, angles.e, true);
			const w = 24;
			for (let j = -radius; j <= radius; j++) {
				const h = Math.sqrt(1 - (j / radius) ** 2) * w;
				screen.h(x, shaftY + j, 4 + h * 0.5, COLOR.steel);
				screen.h(x + 30 - h * 0.1, shaftY + j, 4 + h * 0.5, COLOR.steel);
			}
			screen.rect(x + 3, shaftY - radius + 4, 42, radius * 2 - 8, COLOR.brown);
			for (let j = -radius + 7; j < radius - 6; j += 1) {
				const m = mod(j + angles.e * 9, 7) < 2;
				const t = mod(j + angles.i * 9, 7) < 2;
				screen.h(x + 5, shaftY + j, 14, m ? COLOR.amber : COLOR.clay);
				screen.h(x + 28, shaftY + j, 14, t ? COLOR.paleMint : COLOR.teal);
			}
			screen.rect(x + 20, shaftY - 9, 7, 18, COLOR.silver);
			const slipSpeed = Math.max(0, state.speed - state.inputSpeed);
			for (let q = 0; q < 14; q++) {
				const a = this.fr * 0.05 * Math.min(6, slipSpeed * 0.02 + 0.6) + q * 0.449;
				screen.px(
					x + 23 + Math.cos(a) * 12,
					shaftY + (q & 1 ? 1 : -1) * (radius * 0.58 + Math.sin(a) * radius * 0.25),
					q % 3 ? COLOR.amber : COLOR.yellow,
				);
			}
			this.shaft(x + 44, x + 62, shaftY, 2, angles.i, Math.abs(state.clutchTorque) > 4);
			if (state.lockUp > 0.3) {
				screen.rect(x + 45, shaftY - radius + 6, 3, radius * 2 - 12, COLOR.orange);
			}
			screen.textC(x + 24, shaftY - radius - 8, "FLUID COUPLING", COLOR.sand);
			screen.text(x, shaftY + radius + 3, "PUMP", COLOR.amber);
			screen.text(x + 28, shaftY + radius + 3, "TURBINE", COLOR.mint);
		}

		cvt(state, turn, shaftY, loaded) {
			const screen = this.p;
			const width = screen.W;
			const height = screen.H;
			const cfg = this.cfg;
			const angles = this.ang;
			const lowestGear = cfg.ratios[0];
			const tallestGear = cfg.ratios[this.N - 1];
			this.converter(state, turn, shaftY, Math.min(36, height * 0.26) | 0, 10);
			const ratio = Math.max(0.2, state.ratio);
			const q = Math.sqrt(ratio);
			const baseRadius = Math.min(height * 0.17, 26);
			const engineRadius = Math.max(
				6,
				Math.min(
					baseRadius * 1.7,
					(baseRadius / q) * Math.sqrt(Math.sqrt(lowestGear * tallestGear)),
				),
			);
			const wheelRadius = Math.max(
				6,
				Math.min(
					baseRadius * 1.7,
					(baseRadius * q) / Math.sqrt(Math.sqrt(lowestGear * tallestGear)),
				),
			);
			const engineX = width * 0.42;
			const wheelX = width * 0.72;
			const coneRadius = baseRadius * 1.75;
			angles.a3 = (angles.a3 || 0) + state.inputSpeed * turn;
			angles.b3 = (angles.b3 || 0) + state.outputSpeed * turn;
			this.bt = (this.bt || 0) + state.inputSpeed * turn * engineRadius;
			for (const [x, rr, an, nm] of [
				[engineX, engineRadius, angles.a3, "ENGINE CONE"],
				[wheelX, wheelRadius, angles.b3, "WHEEL CONE"],
			]) {
				screen.disc(x, shaftY, coneRadius, COLOR.slate);
				screen.ring(x, shaftY, coneRadius, COLOR.silver);
				for (let t = 0; t < 12; t++) {
					const a = an + (t / 12) * 6.2832;
					screen.line(
						x + Math.cos(a) * 5,
						shaftY + Math.sin(a) * 5,
						x + Math.cos(a) * (coneRadius - 2),
						shaftY + Math.sin(a) * (coneRadius - 2),
						t ? COLOR.steel : COLOR.pale,
					);
				}
				screen.disc(x, shaftY, 4, COLOR.pale);
				screen.ring(x, shaftY, rr, COLOR.amber);
				screen.ring(x, shaftY, rr + 1, COLOR.amber);
				screen.ring(x, shaftY, rr - 1, COLOR.clay);
				screen.textC(x, shaftY + coneRadius + 5, nm, COLOR.sand);
			}
			const d = wheelX - engineX;
			const beltAngle = Math.asin((engineRadius - wheelRadius) / d);
			for (const s of [-1, 1]) {
				const sx = Math.sin(beltAngle);
				const cxx = Math.cos(beltAngle);
				const x1 = engineX + engineRadius * sx;
				const y1 = shaftY + s * engineRadius * cxx;
				const x2 = wheelX + wheelRadius * sx;
				const y2 = shaftY + s * wheelRadius * cxx;
				screen.bar(x1, y1, x2, y2, 3, 3, loaded ? COLOR.orange : COLOR.clay);
				const L = Math.hypot(x2 - x1, y2 - y1);
				for (let t = mod(-s * this.bt, 6); t < L; t += 6) {
					screen.px(x1 + ((x2 - x1) * t) / L, y1 + ((y2 - y1) * t) / L, COLOR.yellow);
				}
			}
			this.tail(width - 30, shaftY, state, turn, loaded);
			screen.text(
				74,
				4,
				state.wantedGear === 0 ? "NEUTRAL" : "RATIO " + ratio.toFixed(2) + " AND SLIDING",
				COLOR.cream,
			);
		}
	}
	window.GearView = GearView;
})();
