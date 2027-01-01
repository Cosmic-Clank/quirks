// roadview.js: the car seen from the side, driving into the sunset.
//
// The car's position, speed and wheelspin come from the simulation. This file only
// draws them. What each car looks like is in cars.js. Scenery far away slides past slower than scenery close by, which is
// what gives a flat picture its depth ("parallax").
(function () {
	"use strict";
	const { COLOR, dither } = window.PX;
	const CARS = window.CARS;
	const clamp = (x, low, high) => (x < low ? low : x > high ? high : x);

	const SKY = [COLOR.purple, COLOR.magenta, COLOR.pink, COLOR.amber, COLOR.yellow];

	// A number from 0 to 1 that looks random but is always the same for the same n.
	// It decides how tall tower number n is, so towers don't change as they pass.
	function steadyRandom(n) {
		const q = Math.sin(n * 127.1) * 43758.5;
		return q - Math.floor(q);
	}

	class RoadView {
		constructor(screen) {
			this.p = screen;
			this.tilt = 0; // nose up or down, and how fast that is changing
			this.tiltSpeed = 0;
			this.smoke = []; // puffs: [x, y, speed x, speed y, life left from 1 to 0]
			this.wheelAngles = [0, 0]; // rear, front
			this.t = 0; // frames drawn
			this.lean = 0; // the car slides a little forward on screen as it speeds up
		}

		set(m) {
			this.cfg = m.cfg;
		}

		draw(state, dt) {
			const cfg = this.cfg;
			if (!cfg) {
				return;
			}
			this.t++;
			const width = this.p.W;
			const height = this.p.H;
			const horizon = Math.round(height * 0.62);
			const slope = Math.atan((cfg.grade || 0) / 100);
			const scene = {
				width,
				height,
				horizon,
				slope,
				distance: state.distance,
				speed: state.carSpeed * state.timeScale,
				roadTop: horizon + Math.round(height * 0.1),
				// how far the ground is shifted up or down at x, because of the hill
				hillAt: x => Math.round((x - width / 2) * -Math.tan(slope)),
			};
			this.drawSky(scene);
			this.drawGround(scene);
			this.drawRoadside(scene);
			const car = this.placeCar(scene, state, dt);
			this.drawSmoke(scene, car, state);
			this.drawShadow(car);
			if (car.art.body) {
				this.drawBody(car, state);
				this.drawWheels(scene, car, state, dt);
			} else {
				// on a motorbike the wheels are behind everything else
				this.drawWheels(scene, car, state, dt);
				this.drawBody(car, state);
			}
			this.drawExhaust(car, state);
			this.drawSpeedLines(scene);
			if (state.blown) {
				for (let i = 0; i < 3; i++) {
					this.smoke.push([
						car.x + 130 * car.scale,
						car.groundY - 90 * car.scale,
						-0.5 + Math.random(),
						-1 - Math.random(),
						1,
					]);
				}
			}
			this.drawNumbers(scene, state);
		}

		// Repeat something along the road, every gap pixels. Nearness says how many
		// pixels it slides per metre driven: small for far away, large for close by.
		repeat(scene, nearness, gap, drawOne) {
			const offset = scene.distance * nearness;
			for (let i = Math.floor(offset / gap) - 1; i * gap - offset < scene.width + gap; i++) {
				drawOne((i * gap - offset) | 0, i);
			}
		}

		drawSky(scene) {
			const screen = this.p;
			const { width, horizon } = scene;
			for (let y = 0; y < horizon; y++) {
				const place = (y / horizon) * 3.99;
				const i = place | 0;
				for (let x = 0; x < width; x++) {
					screen.b[y * width + x] = dither(x, y) < place - i ? SKY[i + 1] : SKY[i];
				}
			}
			// the sun
			screen.disc(width * 0.72, horizon - 12, 15, COLOR.yellow);
			screen.disc(width * 0.72, horizon - 12, 12, COLOR.cream);

			// towers far away, some with a spire, with a few lit windows
			this.repeat(scene, 0.35, 26, (x, i) => {
				const h = (14 + steadyRandom(i) * 38) | 0;
				const w = (9 + steadyRandom(i + 50) * 11) | 0;
				if (steadyRandom(i + 7) < 0.25) {
					return;
				}
				const top = horizon - h;
				screen.rect(x, top, w, h, COLOR.purple);
				if (steadyRandom(i + 3) > 0.72) {
					screen.poly([x + w / 2 - 3, top, x + w / 2, top - 22, x + w / 2 + 3, top], COLOR.purple);
				}
				for (let a = 3; a < h - 2; a += 4) {
					for (let b = 2; b < w - 2; b += 3) {
						if (steadyRandom(i * 31 + a * 7 + b) > 0.6) {
							screen.px(x + b, top + a, COLOR.yellow);
						}
					}
				}
			});
			// dunes, closer by
			this.repeat(scene, 1.2, 70, (x, i) => {
				const w = 90 + steadyRandom(i) * 60;
				const h = 6 + steadyRandom(i + 9) * 9;
				screen.poly(
					[
						x - w / 2,
						horizon,
						x - w * 0.1,
						horizon - h,
						x + w * 0.16,
						horizon - h * 0.9,
						x + w / 2,
						horizon,
					],
					(a, b) => (dither(a, b) < 0.45 ? COLOR.clay : COLOR.orange),
				);
			});
		}

		// Sand, then the pale edge of the road, then the road itself.
		drawGround(scene) {
			const screen = this.p;
			const { width, height, horizon, roadTop, distance } = scene;
			for (let x = 0; x < width; x++) {
				const hill = scene.hillAt(x);
				for (let y = horizon; y < height; y++) {
					const level = y - hill;
					let color;
					if (level < roadTop) {
						color = dither(x + ((distance * 9) | 0), y) < 0.3 ? COLOR.clay : COLOR.peach;
					} else if (level < roadTop + 2) {
						color = COLOR.sand;
					} else {
						color = dither(x, y) < 0.15 ? COLOR.plum : COLOR.slate;
					}
					screen.b[y * width + x] = color;
				}
				// uphill, the sand reaches above the horizon
				if (scene.slope) {
					for (let y = Math.max(0, horizon + hill); y < horizon; y++) {
						screen.b[y * width + x] = COLOR.peach;
					}
				}
			}
		}

		drawRoadside(scene) {
			const screen = this.p;
			const { roadTop, hillAt } = scene;
			// posts with a red top
			this.repeat(scene, 4, 46, x => {
				const y = roadTop + hillAt(x);
				screen.rect(x, y - 11, 2, 11, COLOR.cream);
				screen.rect(x, y - 11, 2, 3, COLOR.red);
			});
			// lane markings, stretched by speed
			this.repeat(scene, 13, 90, x => {
				const y = roadTop + 20 + hillAt(x);
				screen.rect(x, y, 30 + Math.min(40, scene.speed * 0.8), 2, COLOR.cream);
			});
			// road signs
			this.repeat(scene, 6, 400, (x, i) => {
				if (steadyRandom(i + 2) > 0.5) {
					const y = roadTop + hillAt(x);
					screen.v(x + 6, y - 34, 34, COLOR.mud);
					screen.rect(x - 4, y - 46, 24, 13, COLOR.teal);
					screen.box(x - 4, y - 46, 24, 13, COLOR.paleMint);
					screen.text(x, y - 42, (Math.abs(i) % 900) + "KM", COLOR.cream);
				}
			});
		}

		// Work out where the car is and how it is tilted this frame.
		placeCar(scene, state, dt) {
			const cfg = this.cfg;
			const art = CARS[cfg.id] || CARS.muscle;
			const isBike = !art.body;
			const scale = Math.min(0.5, scene.width / 1150); // our pixels per centimetre
			const x = scene.width * 0.46 + this.lean;
			this.lean += (clamp(state.acceleration * 1.2, -8, 8) - this.lean) * 0.03;

			// The body sits on springs: speeding up lifts the nose, braking dips it.
			const wantedTilt = clamp(-state.acceleration * 0.005, -0.035, 0.045) * (isBike ? 2.6 : 1);
			this.tiltSpeed += ((wantedTilt - this.tilt) * 90 - this.tiltSpeed * 9) * Math.min(0.03, dt);
			this.tilt += this.tiltSpeed * Math.min(0.03, dt);
			// A running engine makes the body tremble.
			const tremble = state.running ? Math.sin(this.t * 1.9) * (state.rpm < 1500 ? 0.35 : 0.15) : 0;

			const groundY = scene.roadTop + 14 + scene.hillAt(x);
			const wheelRadius = cfg.tyreR * 100 * scale;
			const angle = this.tilt - scene.slope;
			const pivot = wheelRadius; // the body turns around a point at axle height

			// Turn a point on the car, in centimetres, into a point on the screen.
			const at = ([cm, height]) => {
				const px = cm * scale;
				const py = pivot - height * scale;
				return [
					x + px * Math.cos(angle) - py * Math.sin(angle),
					groundY - pivot + px * Math.sin(angle) + py * Math.cos(angle) + tremble,
				];
			};
			return { art, x, groundY, scale, wheelRadius, wheelbase: cfg.wb * 100 * scale, at };
		}

		// Tyre smoke, clutch smoke, and the haze of a wrecked engine.
		drawSmoke(scene, car, state) {
			const screen = this.p;
			if (state.squeal > 0.06 || state.clutchTemp > 620) {
				const drivenSide = this.cfg.drive === "fwd" ? 1 : -1;
				for (let i = 0; i < 2; i++) {
					this.smoke.push([
						car.x + (drivenSide * car.wheelbase) / 2,
						car.groundY - 1,
						-1 - Math.random() * 2,
						-Math.random() * 0.8,
						1,
					]);
				}
			}
			this.smoke = this.smoke.filter(puff => (puff[4] -= 0.02) > 0);
			for (const puff of this.smoke) {
				puff[0] += puff[2] - scene.speed * 0.05;
				puff[1] += puff[3];
				const life = puff[4];
				screen.disc(puff[0], puff[1], (1 - life) * 11 + 2, (x, y) =>
					dither(x, y) < life * 0.7 ? COLOR.pale : -1,
				);
			}
		}

		drawShadow(car) {
			const reach = car.wheelbase / 2 + 75 * car.scale;
			this.p.disc(car.x, car.groundY + 1, reach, (x, y) =>
				y > car.groundY - 2 && y < car.groundY + 2 ? COLOR.night : -1,
			);
		}

		// Draw one extra piece from cars.js: a dot, a line, or a filled shape.
		drawPiece(car, piece) {
			const screen = this.p;
			const points = piece.points.map(car.at);
			if (piece.radius) {
				screen.disc(...points[0], Math.max(1, piece.radius * car.scale), piece.color);
			} else if (piece.width) {
				const width = Math.max(1, piece.width * car.scale);
				for (let i = 0; i + 1 < points.length; i++) {
					if (width < 1.5) {
						screen.line(...points[i], ...points[i + 1], piece.color);
					} else {
						screen.bar(...points[i], ...points[i + 1], width, width, piece.color);
					}
				}
			} else {
				screen.poly(points.flat(), piece.color);
			}
		}

		drawBody(car, state) {
			const screen = this.p;
			const { art, at, scale, groundY } = car;
			for (const piece of art.behind || []) {
				this.drawPiece(car, piece);
			}
			if (art.body) {
				// The lower part of the body is in the shade, blending in over a few pixels.
				const shadeTop = groundY - 38 * scale;
				const shadeSize = 26 * scale;
				screen.poly(art.body.map(at).flat(), (x, y) =>
					dither(x, y) < (y - shadeTop) / shadeSize ? art.dark : art.paint,
				);
				// sunlight along the top edge
				for (let i = 0; i + 1 < art.body.length; i++) {
					const from = art.body[i];
					const to = art.body[i + 1];
					if (from[1] > 62 && to[1] > 62 && from[0] < to[0]) {
						const [x0, y0] = at(from);
						const [x1, y1] = at(to);
						screen.line(x0, y0 + 0.5, x1, y1 + 0.5, art.shine);
					}
				}
				this.cutWheelArches(car);
				for (const pane of art.glass) {
					// dark glass with the sky shining in the top of it
					const points = pane.map(at);
					const top = Math.min(...points.map(p => p[1]));
					screen.poly(points.flat(), (x, y) =>
						dither(x, y) < 0.7 - (y - top) * 0.16 ? COLOR.blue : COLOR.night,
					);
				}
			}
			for (const piece of art.front || []) {
				this.drawPiece(car, piece);
			}

			const braking = state.brake > 0.05;
			const [tailX, tailY] = at(art.tail);
			screen.rect(tailX, tailY, 3, 3, braking ? COLOR.yellow : COLOR.red);
			if (braking) {
				screen.rect(tailX - 2, tailY - 1, 2, 5, COLOR.red);
			}
			const [headX, headY] = at(art.head);
			screen.rect(headX - 2, headY - 1, 4, 3, COLOR.cream);
			screen.px(headX + 1, headY, COLOR.yellow);
		}

		// Dark half circles in the body, so the wheels sit inside it.
		cutWheelArches(car) {
			const sill = car.groundY - 8 * car.scale;
			for (const side of [-0.5, 0.5]) {
				const x = car.x + side * car.wheelbase;
				this.p.disc(x, car.groundY - car.wheelRadius, car.wheelRadius * 1.16, (_, y) =>
					y < sill ? COLOR.ink : -1,
				);
			}
		}

		drawWheels(scene, car, state, dt) {
			const screen = this.p;
			const cfg = this.cfg;
			const radius = car.wheelRadius;
			const { rim, spokes } = car.art;
			for (let i = 0; i < 2; i++) {
				const isRear = i === 0;
				// Driven wheels can spin faster than the car moves. The others just roll.
				const isDriven = cfg.drive === "awd" || (cfg.drive === "rwd") === isRear;
				const turning = isDriven ? state.wheelSpeed : state.carSpeed / cfg.tyreR;
				this.wheelAngles[i] += turning * state.timeScale * dt;

				const x = car.x + ((isRear ? -1 : 1) * car.wheelbase) / 2;
				const y = car.groundY - radius + scene.hillAt(x) - scene.hillAt(car.x);
				screen.disc(x, y, radius, COLOR.ink);
				const isBike = !car.art.body;
				screen.disc(x, y, radius * (isBike ? 0.82 : 0.7), isBike ? COLOR.slate : COLOR.plum);
				if (turning * state.timeScale > 28) {
					// too fast to see the spokes
					screen.ring(x, y, radius * 0.38, rim);
				} else {
					for (let spoke = 0; spoke < spokes; spoke++) {
						const a = this.wheelAngles[i] + (spoke / spokes) * 2 * Math.PI;
						screen.line(
							x,
							y,
							x + Math.cos(a) * radius * 0.62,
							y + Math.sin(a) * radius * 0.62,
							rim,
						);
					}
				}
				screen.ring(x, y, radius * 0.68, rim);
				screen.px(x, y, COLOR.cream);
			}
		}

		// Flames when fuel burns in the exhaust, or small puffs at idle.
		drawExhaust(car, state) {
			const [x, y] = car.at(car.art.exhaust);
			if (state.flame > 0.05) {
				const length = state.flame * 110 * car.scale;
				for (let i = 0; i < 46; i++) {
					const d = Math.random() * length;
					this.p.px(
						x - d,
						y + (Math.random() - 0.5) * (6 - d * 0.2),
						d < length * 0.3 ? COLOR.cream : d < length * 0.65 ? COLOR.yellow : COLOR.orange,
					);
				}
			} else if (state.running && state.carSpeed < 4 && this.t % 9 === 0) {
				this.smoke.push([x, y, -0.4, -0.15, 0.3]);
			}
		}

		drawSpeedLines(scene) {
			if (scene.speed > 30) {
				for (let i = 0; i < (scene.speed - 30) / 7; i++) {
					const y = (Math.random() * scene.height) | 0;
					this.p.h(Math.random() * scene.width, y, 8 + scene.speed * 0.3, COLOR.cream);
				}
			}
		}

		drawNumbers(scene, state) {
			const screen = this.p;
			const { width } = scene;
			const timing = state.runTimer != null;
			let time = "--";
			if (state.timeTo100) {
				time = state.timeTo100.toFixed(1) + "S";
			} else if (timing) {
				time = state.runTimer.toFixed(1) + "S";
			}
			const grade = this.cfg.grade;
			screen.rect(0, 0, width, 9, COLOR.ink);
			screen.text(3, 2, "0-100 " + time, timing ? COLOR.yellow : COLOR.sand);
			screen.textC(
				width / 2,
				2,
				(state.distance / 1000).toFixed(2) + " KM" + (grade ? "  HILL " + grade + "%" : ""),
				COLOR.sand,
			);
			screen.textR(width - 2, 2, "TOP " + Math.round(state.topSpeed) + " KM/H", COLOR.sand);
		}
	}

	window.RoadView = RoadView;
})();
