// cockpit.js: the dials, and the gear lever you can drag.
(function () {
	"use strict";
	const { COLOR } = window.PX;
	const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
	class Dials {
		constructor(p) {
			this.p = p;
			this.r = 0;
			this.g = 0;
		}

		set(m) {
			this.cfg = m.cfg;
		}

		draw(state) {
			const screen = this.p;
			const width = screen.W;
			const height = screen.H;
			const cfg = this.cfg;
			if (!cfg) {
				return;
			}
			screen.clear(COLOR.ink);
			this.r += (state.rpm - this.r) * 0.5;
			const redline = cfg.redline;
			const fullScale = Math.ceil((redline * 1.12) / 1000) * 1000;
			const tiny = width < 260;
			const low = height < 62;
			const digitSize = tiny ? 3 : 4;
			const radius = Math.min(height - 7, width * (tiny ? 0.2 : 0.27));
			const centerX = radius + 5;
			const centerY = height - 5;
			const angleOf = r => Math.PI * (1 + clamp(r / fullScale, 0, 1.02) * 0.98);
			for (let k = 0; k <= 180; k++) {
				const a = Math.PI * (1 + k / 180);
				const r = ((k / 180) * fullScale) / 0.98;
				const on = r <= this.r;
				for (let q = radius - 8; q < radius - 2; q++) {
					screen.px(
						centerX + Math.cos(a) * q,
						centerY + Math.sin(a) * q,
						r > redline
							? on
								? COLOR.yellow
								: COLOR.maroon
							: on
								? r > redline * 0.85
									? COLOR.orange
									: COLOR.amber
								: COLOR.plum,
					);
				}
			}
			const labelStep = fullScale > 9000 ? 2000 : 1000;
			for (let r = 0; r <= fullScale; r += labelStep / 2) {
				const a = angleOf(r);
				const labelled = r % labelStep === 0;
				screen.line(
					centerX + Math.cos(a) * (radius - 1),
					centerY + Math.sin(a) * (radius - 1),
					centerX + Math.cos(a) * (radius - (labelled ? 11 : 6)),
					centerY + Math.sin(a) * (radius - (labelled ? 11 : 6)),
					r >= redline ? COLOR.red : COLOR.sand,
				);
				if (labelled) {
					screen.textC(
						centerX + Math.cos(a) * (radius - 16) + 1,
						centerY + Math.sin(a) * (radius - 16) - 2,
						r / 1000,
						r >= redline ? COLOR.red : COLOR.cream,
					);
				}
			}
			const a = angleOf(this.r);
			screen.bar(
				centerX,
				centerY,
				centerX + Math.cos(a) * (radius - 10),
				centerY + Math.sin(a) * (radius - 10),
				4,
				1,
				COLOR.red,
			);
			screen.disc(centerX, centerY, 4, COLOR.cream);
			if (radius > 48) {
				// on a small dial this would sit on top of the numbers
				screen.textC(centerX, centerY - 20, "X1000", COLOR.taupe);
			}
			screen.textC(centerX, centerY - 12, Math.round(this.r), COLOR.cream);
			// gear, speed
			const gearX = centerX + radius + 8;
			const auto = !(cfg.box === "manual" || cfg.box === "dogbox");
			const gearName =
				state.gear < 0
					? "R"
					: state.wantedGear === 0 && state.gear === 0
						? "N"
						: state.gear === 0
							? "N"
							: cfg.box === "cvt"
								? "D"
								: String(state.activeGear && auto ? state.activeGear : state.gear);
			const gearY = low ? 1 : 4;
			screen.rect(gearX, gearY, 28, 36, COLOR.night);
			screen.box(gearX, gearY, 28, 36, COLOR.steel);
			screen.big(
				gearX + 4,
				gearY + 4,
				gearName,
				state.gear !== state.wantedGear ? COLOR.amber : COLOR.cream,
				4,
			);
			if (!low) {
				screen.textC(
					gearX + 15,
					44,
					auto ? { robot: "ROBOT", dct: "DUAL", auto: "AUTO", cvt: "CVT" }[cfg.box] : "GEAR",
					COLOR.taupe,
				);
			}
			const speedX = gearX + 36;
			const speedText = String(Math.round(Math.abs(state.carSpeed) * 3.6));
			screen.big(
				speedX + (3 - speedText.length) * digitSize * 6,
				low ? 3 : 6,
				speedText,
				COLOR.paleMint,
				digitSize,
			);
			screen.text(speedX + (tiny ? 36 : 54), low ? (tiny ? 28 : 34) : 38, "KM/H", COLOR.taupe);
			// shift light bar
			const lightCount = 10;
			const litCount = clamp((this.r / redline - 0.72) / 0.27, 0, 1) * lightCount;
			if (!low) {
				for (let k = 0; k < lightCount; k++) {
					const on = k < litCount;
					const col = k < 5 ? COLOR.green : k < 8 ? COLOR.amber : COLOR.red;
					screen.rect(
						speedX + k * 7,
						48,
						5,
						4,
						on ? (state.limiting ? (state.frame & 2 ? COLOR.red : COLOR.cream) : col) : COLOR.plum,
					);
				}
			}
			// little gauges
			const gaugesX = speedX + 78;
			const bars = [
				["GAS", state.pedal, COLOR.lime],
				[
					"BOOST",
					cfg.boost === "na"
						? state.intakePressure / 1.0132e5
						: clamp(state.boost / 1e5 / Math.max(0.2, cfg.boostBar * 1.2), 0, 1),
					COLOR.sky,
				],
				["OIL", clamp((state.oilTemp - 290) / 90, 0, 1), COLOR.amber],
				["CLUTCH", clamp(1 - state.clutchPedal, 0, 1), COLOR.orange],
			];
			const barWidth = Math.max(20, width - gaugesX - 46);
			if (!tiny && barWidth > 20 && gaugesX + barWidth + 40 < width + 4) {
				bars.forEach((b, i) => {
					const y = 5 + i * 12;
					screen.text(gaugesX, y, i === 1 && cfg.boost === "na" ? "INTAKE" : b[0], COLOR.sand);
					screen.rect(gaugesX + 28, y, barWidth, 5, COLOR.plum);
					screen.rect(gaugesX + 28, y, barWidth * clamp(b[1], 0, 1), 5, b[2]);
					const t =
						i === 0
							? Math.round(b[1] * 100) + "%"
							: i === 1
								? cfg.boost === "na"
									? (state.intakePressure / 1e5).toFixed(2)
									: (state.boost / 1e5).toFixed(2)
								: i === 2
									? Math.round(state.oilTemp - 273) + "°"
									: Math.round(clamp(1 - state.clutchPedal, 0, 1) * 100) + "%";
					screen.text(gaugesX + 30 + barWidth, y, t, COLOR.cream);
				});
			}
			const lamps = [
				["LIMIT", state.limiting, COLOR.red],
				["KNOCK", state.knockLevel > 0.06, COLOR.orange],
				["GRIP", state.tractionCut > 0.05 || state.squeal > 0.1, COLOR.amber],
				["FUEL CUT", state.fuelCut && state.running, COLOR.sky],
				["CAM", state.wildCamOn, COLOR.lime],
				["STALL", state.ignitionOn && !state.running && !state.starter, COLOR.red],
			];
			let lampX = gearX;
			for (const lamp of lamps) {
				const lampWidth = lamp[0].length * 4 + 3;
				if (lampX + lampWidth > (low && !tiny ? gaugesX - 4 : width)) {
					break;
				}
				screen.rect(lampX, height - 10, lampWidth, 9, lamp[1] ? lamp[2] : COLOR.night);
				screen.text(lampX + 2, height - 8, lamp[0], lamp[1] ? COLOR.ink : COLOR.steel);
				lampX += lampWidth + 2;
			}
		}
	}
	// Gear lever: drag it or click a slot.
	class Shifter {
		constructor(p, send) {
			this.p = p;
			this.send = send;
			this.x = 0.5;
			this.y = 0.5;
			const el = p.c;
			const shareOf = e => {
				const r = el.getBoundingClientRect();
				return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height];
			};
			el.addEventListener("pointerdown", e => {
				el.setPointerCapture(e.pointerId);
				this.drag = true;
				this.pick(...shareOf(e), true);
			});
			el.addEventListener("pointermove", e => {
				if (this.drag) {
					this.pick(...shareOf(e), false);
				}
			});
			const up = () => {
				this.drag = false;
			};
			el.addEventListener("pointerup", up);
			el.addEventListener("pointercancel", up);
		}

		set(m) {
			this.cfg = m.cfg;
			const cfg = m.cfg;
			const gears = cfg.ratios.length;
			this.slots = [];
			if (cfg.box === "manual") {
				const columns = Math.ceil(gears / 2) + 1;
				for (let gear = 1; gear <= gears; gear++) {
					this.slots.push([((gear - 1) >> 1) + 1, gear & 1 ? 0 : 1, gear, String(gear)]);
				}
				this.slots.push([0, 0, -1, "R"]);
				this.cols = columns;
				this.h = true;
			} else {
				this.h = false;
				const slots = [
					[0, 0, -1, "R"],
					[0, 1, 0, "N"],
				];
				if (cfg.box !== "dogbox") {
					slots.push([0, 2, 1, "D"]);
				}
				this.slots = slots;
			}
		}

		geo() {
			const width = this.p.W;
			const height = this.p.H;
			if (this.h) {
				const columnWidth = (width - 26) / Math.max(1, this.cols - 1);
				return s => [13 + s[0] * columnWidth, s[1] ? height - 15 : 17];
			}
			const n = this.slots.length;
			return s => [width * 0.26, 14 + (s[1] * (height - 30)) / Math.max(1, n - 1)];
		}

		pick(shareX, shareY, click) {
			const width = this.p.W;
			const height = this.p.H;
			const x = shareX * width;
			const y = shareY * height;
			const place = this.geo();
			if (!this.h && x > width * 0.5) {
				if (click) {
					this.send(y < height / 2 ? { up: 1 } : { down: 1 });
				}
				return;
			}
			if (this.h && Math.abs(y - height / 2) < height * 0.13) {
				this.go(0);
				return;
			}
			let nearest = null;
			let nearestDistance = 1e9;
			for (const s of this.slots) {
				const [a, c] = place(s);
				const d = Math.hypot(a - x, c - y);
				if (d < nearestDistance) {
					nearestDistance = d;
					nearest = s;
				}
			}
			if (nearest && nearestDistance < 26) {
				this.go(nearest[2]);
			}
		}

		go(g) {
			if (g === this.last) {
				return;
			}
			this.last = g;
			this.send({ g });
		}

		draw(state) {
			const screen = this.p;
			const width = screen.W;
			const height = screen.H;
			if (!this.cfg) {
				return;
			}
			screen.clear(COLOR.slate);
			screen.box(0, 0, width, height, COLOR.plum);
			screen.h(0, 0, width, COLOR.silver);
			screen.v(0, 0, height, COLOR.silver);
			const place = this.geo();
			this.last = state.wantedGear;
			if (this.h) {
				const middle = height / 2;
				const xs = this.slots.map(s => place(s)[0]);
				screen.rect(
					Math.min(...xs) - 2,
					middle - 2,
					Math.max(...xs) - Math.min(...xs) + 5,
					5,
					COLOR.ink,
				);
				for (const s of this.slots) {
					const [x, y] = place(s);
					screen.rect(x - 2, Math.min(y, middle), 5, Math.abs(y - middle), COLOR.ink);
					screen.text(
						x + 5,
						s[1] ? y - 2 : y - 2,
						s[3],
						state.gear === s[2] ? COLOR.yellow : COLOR.sand,
					);
				}
				const t = this.slots.find(s => s[2] === state.wantedGear);
				let [targetX, targetY] = t ? place(t) : [width / 2, middle];
				if (t && state.gear !== state.wantedGear) {
					targetY = middle + (targetY - middle) * 0.5;
				}
				if (Math.abs(this.y - middle) > 3 && Math.abs(targetX - this.x) > 2) {
					targetY = middle;
				} else if (Math.abs(targetX - this.x) > 3) {
					targetY = middle;
				}
				this.x +=
					(targetX - this.x) *
					(Math.abs(this.y - middle) < 5 || Math.abs(targetX - this.x) < 2 ? 0.45 : 0);
				this.y += (targetY - this.y) * 0.5;
				const rattle = state.grind > 0.08 ? Math.random() * 3 - 1.5 : 0;
				screen.disc(this.x + rattle, this.y, 8, COLOR.ink);
				screen.disc(this.x + rattle, this.y - 1, 7, COLOR.red);
				screen.disc(this.x - 2 + rattle, this.y - 3, 2, COLOR.pink);
				screen.textC(
					this.x + rattle + 1,
					this.y - 2,
					state.gear === 0 ? "N" : state.gear < 0 ? "R" : state.gear,
					COLOR.cream,
				);
				return;
			}
			const slotX = width * 0.26;
			screen.rect(slotX - 2, 12, 5, height - 26, COLOR.ink);
			for (const s of this.slots) {
				const [x, y] = place(s);
				screen.text(x + 11, y - 2, s[3], COLOR.sand);
			}
			const dog = this.cfg.box === "dogbox";
			const cur = state.wantedGear < 0 ? 0 : state.wantedGear === 0 ? 1 : dog ? 1 : 2;
			const [, yy] = place(this.slots[cur]);
			this.y += (yy - this.y) * 0.35;
			screen.disc(slotX, this.y, 8, COLOR.ink);
			screen.disc(slotX, this.y - 1, 7, COLOR.red);
			screen.disc(slotX - 2, this.y - 3, 2, COLOR.pink);
			for (const [t, y] of [
				["+", 4],
				["-", height / 2 + 2],
			]) {
				const x = (width * 0.54) | 0;
				const w = (width * 0.4) | 0;
				const h = (height / 2 - 6) | 0;
				screen.rect(x, y, w, h, COLOR.taupe);
				screen.h(x, y, w, COLOR.cream);
				screen.v(x, y, h, COLOR.cream);
				screen.h(x, y + h - 1, w, COLOR.plum);
				screen.v(x + w - 1, y, h, COLOR.plum);
				const mx = (x + w / 2) | 0;
				const my = (y + h / 2) | 0;
				screen.rect(mx - 5, my - 1, 11, 3, COLOR.ink);
				if (t === "+") {
					screen.rect(mx - 1, my - 5, 3, 11, COLOR.ink);
				}
			}
		}
	}
	Object.assign(window, { Dials, Shifter });
})();
