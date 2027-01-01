// driveline.js: clutch, gearbox, shafts, tyres and the car.
//
// Every joint that can slip (clutch plates, synchro cones, clutches inside gearboxes) is
// solved the same way. Work out the twist that would stop all slipping this instant. If
// that is more than the joint can hold, let it slip with what it can hold.
//
// Stalling, the bite of a clutch, wheelspin and the lurch when you lift off all come out
// of that one rule. None of them is scripted.
//
// Speeds of shafts are in radians per second. Multiply by RPM to get turns per minute.
(function (root) {
	"use strict";
	const ES = (root.ES = root.ES || {});
	const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
	const TAU = Math.PI * 2;
	const RPM = 9.5493;
	const G = 9.81;
	const AIR_DENSITY = 1.184; // kg per m³ at 25°C, the same air the engine breathes
	const BRAKE_STRENGTH = 1.2; // at full pedal, compared with the most the tyres can hold
	const ANTI_LOCK_SPEED = 6; // how fast the anti-lock eases off and comes back, per second
	class Driveline {
		constructor(cfg, fs, engine) {
			this.cfg = cfg;
			this.fs = fs;
			this.dt = 1 / fs;
			this.engine = engine;
			this.type = cfg.box;
			this.ratios = cfg.ratios;
			this.gearCount = cfg.ratios.length;
			this.finalDrive = cfg.final;
			this.gear = 0;
			this.wantedGear = 0;
			this.selectTime = 0;
			this.grind = 0;
			this.inputSpeed = 0;
			this.outputSpeed = 0;
			this.wheelSpeed = 0;
			this.carSpeed = 0;
			this.distance = 0;
			this.shaftTwist = 0;
			this.tyreStretch = 0;
			this.acceleration = 0;
			this.weightShift = 0;
			this.inputInertia = 0.006 + 0.00002 * cfg.clutchNm;
			this.outputInertia = 0.03 * (cfg.mass / 1300);
			this.turbineInertia = 0.05;
			const wheels = cfg.drive === "awd" ? 4 : 2;
			this.wheelInertia =
				wheels * 0.95 * Math.pow(cfg.tyreR / 0.31, 2) * clamp(cfg.mass / 1300, 0.35, 1.6);
			this.freeWheelInertia = cfg.drive === "awd" ? 0 : this.wheelInertia;
			this.oilDrag = 0.006 * cfg.clutchNm + 1; // N·m at the gearbox output
			const scale = clamp(cfg.mass / 1300, 0.3, 1.6) * (cfg.drive === "awd" ? 1.7 : 1);
			this.shaftStiffness = 8500 * scale * clamp(engine.displacement * 500, 0.8, 2.5);
			this.shaftDamping = 75 * scale;
			this.freePlay = (cfg.lash * Math.PI) / 360;
			this.clutch = 0;
			this.antiLock = 1; // 1: full brakes, less: easing off because a wheel slides
			this.brake = 0;
			this.assist = true;
			this.auto = true;
			this.clutchTemp = 300;
			this.slipPower = 0;
			this.clutchTorque = 0;
			this.clutchTorque2 = 0;
			this.clutchGrip = 0;
			this.gripA = 0;
			this.gripB = 0;
			this.gearA = 1;
			this.gearB = 2;
			this.activeGear = 0;
			this.shiftTime = -1;
			this.shiftFrom = 0;
			this.shiftTo = 0;
			this.shiftCooldown = 0;
			this.throttle = 0;
			this.pedal = 0;
			this.ratio = cfg.ratios[0];
			this.lockUp = 0;
			this.pumpTorque = 0;
			this.turbineTorque = 0;
			this.fluidRatio = 0;
			this.count = 0;
			this.shaftTorque = 0;
			this.tyreForce = 0;
			this.slip = 0;
			this.squeal = 0;
			this.clunk = 0;
			this.loadedSide = 0;
			this.toothAngle = 0;
			this.grindAngle = 0;
			const torqueGuess =
				engine.displacement *
				1000 *
				100 *
				(cfg.boost === "na" ? 1 : 1 + 0.8 * cfg.boostBar) *
				(engine.wankel ? 1.6 : 1);
			this.peakTorqueGuess = torqueGuess; // rough peak torque
			const stallSpeed =
				(cfg.kind === "diesel"
					? 2500
					: clamp(Math.max(cfg.redline * 0.34, cfg.idle * 2.3), 1100, 4500)) / RPM;
			this.fluidConstant =
				(engine.displacement *
					1e5 *
					(engine.wankel ? 1.6 : 1) *
					(cfg.boost === "na" ? 1.05 : 1.35)) /
				(stallSpeed * stallSpeed);
			this.launchRpm = clamp(cfg.redline * 0.52, 900, 5000); // revs to pull away with, floored
			this.events = [];
			if (this.type !== "manual" && this.type !== "dogbox") {
				this.gear = this.wantedGear = this.activeGear = 1;
			}
			this.helperGrip = cfg.clutchNm;
			this.synchroPush = 1; // how hard the lever is pushed, compared with a hand
			this.tractionControl = true;
			this.tractionCut = 0;
		}

		// Share of the twist lost between the gearbox input and the wheels. Each pair of
		// teeth costs about 1%. Rear axles turn the drive around a corner with sliding teeth,
		// which costs more, and all-wheel drive has more gears and shafts to turn.
		gearLoss() {
			const box = { manual: 0.02, dogbox: 0.02, robot: 0.02, dct: 0.02, auto: 0.03, cvt: 0.1 }[this.type];
			const direct = Math.abs(this.ratioOf(this.gear) - 1) < 0.01; // straight through, no teeth
			const axle = { rwd: 0.035, fwd: 0.015, awd: 0.05 }[this.cfg.drive];
			return (direct ? 0.005 : box) + axle;
		}

		ratioOf(gear) {
			return gear === 0 ? 0 : gear < 0 ? -this.ratios[0] * 0.95 : this.ratios[gear - 1];
		}

		// You work the clutch and the lever.
		get manual() {
			return this.type === "manual" || this.type === "dogbox";
		}

		// One clutch and one set of gears. The automated manual ("robot") is built just like a
		// manual, but a computer works the clutch and the lever.
		get hasOneClutch() {
			return this.manual || this.type === "robot";
		}

		// Ask for a gear: -1 is reverse, 0 is neutral, then 1, 2, 3...
		request(gear) {
			gear = clamp(gear, -1, this.gearCount);
			if (gear === this.wantedGear) {
				return;
			}
			if (gear < 0 && this.carSpeed > 1.5) {
				this.events.push("revlock");
				return;
			}
			if (this.type === "cvt") {
				gear = gear > 0 ? 1 : gear;
			}
			this.wantedGear = gear;
			if (this.manual) {
				this.selectTime = 0;
				if (this.type === "dogbox" && gear > this.gear && this.gear > 0 && this.pedal > 0.3) {
					this.engine.cutTimer = 0.07;
				}
			}
		}

		up() {
			this.manualMode = 6;
			this.request(this.wantedGear + 1);
		}

		down() {
			this.manualMode = 6;
			this.request(this.wantedGear - 1);
		}

		// How much faster the driven tyres turn than the road passes by. 0 is rolling along,
		// 0.1 is 10% faster. Below walking pace it is compared with 4 m/s instead, or the
		// slightest turn of a wheel would count as endless wheelspin.
		wheelspin() {
			const v = this.carSpeed;
			return (this.wheelSpeed * this.cfg.tyreR - v) / Math.max(Math.abs(v), 4);
		}

		// Weight on the driven wheels, in newtons. Speeding up shifts weight to the back.
		drivenLoad() {
			const cfg = this.cfg;
			const weight = cfg.mass * G;
			if (cfg.drive === "awd") {
				return weight;
			}
			const shift = (cfg.mass * this.weightShift * cfg.cgh) / cfg.wb;
			const load = cfg.drive === "rwd" ? weight * (1 - cfg.wdf) + shift : weight * cfg.wdf - shift;
			return Math.max(0.05 * weight, load);
		}

		// The most twist the clutch can pass on in this gear before the tyres spin.
		tyreLimit(gear) {
			const ratio = Math.abs(this.ratioOf(gear)) * this.finalDrive;
			return (this.cfg.mu * this.drivenLoad() * this.cfg.tyreR) / (ratio * (1 - this.gearLoss()));
		}

		// Engine turns per minute that go with the speed of the car in this gear. The speed of
		// the shafts would say the same, except when the wheels spin.
		rpmFromRoad(gear) {
			return (
				Math.abs((this.carSpeed / this.cfg.tyreR) * this.finalDrive * this.ratioOf(gear)) * RPM
			);
		}

		// How hard to press the plates together to get the car moving without dragging
		// the engine down. The more gas, the more revs it waits for.
		launchForce(rpm, gas) {
			const cfg = this.cfg;
			const target = cfg.idle + 120 + (this.launchRpm - cfg.idle) * Math.pow(gas, 1.5);
			const force =
				clamp(((rpm - target) * this.peakTorqueGuess) / (260 + target * 0.14), 0, 1e9) +
				(gas > 0.02
					? clamp((rpm - cfg.idle * 0.9) / 400, 0, 1) * this.peakTorqueGuess * 0.16 * (0.4 + gas)
					: 0);
			// A good driver knows about how much the tyres can take, and lets the clutch slip a
			// bit more when they start to let go.
			const feel = clamp(1 - (this.wheelspin() - 0.1) * 3, 0.35, 1);
			return Math.min(force, this.tyreLimit(this.gear || 1)) * feel;
		}

		// What a driver's foot or a gearbox computer does. That can be slower than the physics,
		// so it only runs 1,500 times a second.
		control() {
			const cfg = this.cfg;
			const engine = this.engine;
			const dt = 32 * this.dt;
			const rpm = engine.rpm;
			const carSpeed = this.carSpeed;
			let pedal = this.pedal;
			// Traction control. Tyres push hardest when they turn about 12% faster than the road
			// passes by. Past that, do what real ones do: light the spark later, which takes
			// power away within one turn of the engine, and meanwhile ease the throttle shut.
			if (this.tractionControl) {
				const tooMuch = this.wheelspin() - 0.12;
				engine.sparkPull = clamp(tooMuch * 200, 0, 35);
				this.tractionCut += clamp(tooMuch * 12, -2.5, 3.5) * dt;
				this.tractionCut = clamp(this.tractionCut, 0, 0.8);
				pedal *= 1 - clamp(this.tractionCut + tooMuch * 0.5, 0, 0.9);
			} else {
				engine.sparkPull = 0;
				this.tractionCut = 0;
			}
			this.shiftCooldown = Math.max(0, this.shiftCooldown - dt);
			this.manualMode = Math.max(0, (this.manualMode || 0) - dt);

			if (this.manual) {
				this.controlManual(pedal, rpm, dt);
				return;
			}
			// ---- boxes that shift by themselves
			const shiftRpm = cfg.redline * 0.985;
			const lowRpm = cfg.kind === "diesel" ? 1250 : Math.max(cfg.idle * 1.35, cfg.redline * 0.16);
			// While the wheels spin, go by the speed of the car, or it would shift up far too soon.
			const geared =
				this.wheelspin() > 0.2
					? this.rpmFromRoad(this.activeGear || 1)
					: this.outputSpeed * this.ratioOf(this.activeGear || 1) * RPM;
			if (this.type === "robot") {
				this.controlRobot(pedal, rpm, geared, shiftRpm, lowRpm, dt);
				return;
			}
			if (this.wantedGear === 0) {
				this.gripA = 0;
				this.gripB = 0;
				this.gear = 0;
			}
			if (this.wantedGear === -1 && this.gear !== -1 && Math.abs(carSpeed) < 2) {
				this.gear = -1;
				this.activeGear = -1;
				this.gearA = -1;
				this.gripA = 0;
				this.gripB = 0;
			}
			if (this.wantedGear > 0 && this.gear <= 0) {
				let gear = 1;
				if (this.type !== "cvt") {
					while (
						gear < this.gearCount &&
						this.outputSpeed * this.ratios[gear - 1] * RPM > shiftRpm * 0.8
					) {
						gear++;
					}
				}
				this.gear = gear;
				this.activeGear = gear;
				this.gearA = gear;
				this.gripA = 0;
				this.wantedGear = gear;
			}
			this.chooseGear(this.pedal, rpm, geared, shiftRpm, lowRpm, dt);
			const fullGrip = this.type === "dct" ? cfg.clutchNm : this.peakTorqueGuess * 5;
			const shiftLength = this.type === "dct" ? 0.11 : 0.28;
			if (this.type === "dct") {
				pedal = this.controlTwinClutch(pedal, rpm, geared, fullGrip, shiftLength, dt);
			} else {
				pedal = this.controlAutomatic(pedal, rpm, lowRpm, fullGrip, shiftLength, dt);
			}
			this.throttle += (pedal - this.throttle) * 0.05;
			this.clutchGrip = Math.max(this.gripA, this.gripB);
			this.clutchPedalShown = 1 - clamp(this.clutchGrip / (this.peakTorqueGuess * 1.2), 0, 1);
		}

		// Gearboxes you shift yourself: the H-pattern manual and the dog box.
		controlManual(pedal, rpm, dt) {
			const cfg = this.cfg;
			const clutchPedal = this.clutch; // pedal: 1 = pressed
			const busy = this.wantedGear !== this.gear || this.syncHold > 0;
			this.syncHold = Math.max(0, (this.syncHold || 0) - dt);
			const biteCurve = p => {
				const x = clamp((0.78 - p) / 0.5, 0, 1);
				return x * x * (3 - 2 * x);
			};
			const fade = clamp(1.25 - (this.clutchTemp - 300) / 1100, 0.35, 1);
			const fullGrip = cfg.clutchNm * fade;
			const liftGas = this.helpWithClutch(pedal, rpm, fullGrip, busy, dt);
			const grip = Math.min(fullGrip * biteCurve(clutchPedal), this.helperGrip);
			this.clutchGrip = grip;
			this.clutchPedalShown = Math.max(
				clutchPedal,
				grip >= fullGrip * 0.98 ? 0 : 0.78 - 0.5 * Math.sqrt(clamp(grip / fullGrip, 0, 1)),
			);
			if (liftGas) {
				pedal *= 0;
			}
			if (this.blipTarget && rpm < this.blipTarget - 60) {
				pedal = Math.max(pedal, clamp((this.blipTarget - rpm) / 900, 0.15, 0.9));
			}
			this.throttle += (pedal - this.throttle) * (pedal > this.throttle ? 0.03 : 0.06);
			this.moveSelector(dt);
			this.grind *= 0.96;
		}

		// "Clutch help": a helpful left foot. It sets how hard the plates may grip, and
		// returns 1 when the gas should be lifted for a shift up.
		helpWithClutch(pedal, rpm, fullGrip, busy, dt) {
			const cfg = this.cfg;
			const engine = this.engine;
			let liftGas = 0;
			if (this.assist) {
				// a helpful left foot
				const ratio = this.ratioOf(this.gear);
				const geared = Math.min(
					Math.abs(this.outputSpeed * ratio),
					this.rpmFromRoad(this.gear) / RPM,
				);
				if (busy) {
					this.helperGrip = Math.max(0, this.helperGrip - (cfg.clutchNm * dt) / 0.02);
					if (this.wantedGear > this.lastGear || this.wantedGear === 0) {
						liftGas = 1;
					} else if (this.wantedGear > 0 && this.wantedGear < this.lastGear) {
						this.blipTarget = Math.abs(this.outputSpeed) * this.ratioOf(this.wantedGear) * RPM;
					}
				} else if (this.gear !== 0) {
					const gap = Math.abs(engine.speed - geared) * RPM;
					this.closeClutch(pedal, rpm, geared, fullGrip, gap > 250 ? 0.2 : 0.05, dt);
				} else {
					this.helperGrip = Math.min(fullGrip, this.helperGrip + (fullGrip * dt) / 0.1);
				}
				if (!busy) {
					this.lastGear = this.gear;
					this.blipTarget = 0;
				}
			} else {
				this.helperGrip = fullGrip;
				this.blipTarget = 0;
				if (!busy) {
					this.lastGear = this.gear;
				}
			}
			return liftGas;
		}

		// In gear: let the clutch slip to pull away, otherwise close it, and open it before the
		// engine stalls. closeTime: seconds from open to fully closed.
		closeClutch(pedal, rpm, geared, fullGrip, closeTime, dt) {
			const cfg = this.cfg;
			const engine = this.engine;
			const gap = Math.abs(engine.speed - geared) * RPM;
			if (
				(geared * RPM < this.launchRpm * 0.8 && gap > 90) ||
				(rpm < cfg.idle * 0.97 && pedal < 0.05)
			) {
				let launchGrip = this.launchForce(rpm, pedal);
				if (rpm < cfg.idle * 0.88) {
					launchGrip = 0;
				}
				this.helperGrip += clamp(
					Math.min(fullGrip, launchGrip) - this.helperGrip,
					(-fullGrip * dt) / 0.03,
					(fullGrip * dt) / 0.15,
				);
			} else {
				this.helperGrip = Math.min(fullGrip, this.helperGrip + (fullGrip * dt) / closeTime);
			}
			if (geared * RPM < cfg.idle * 1.25 && pedal < 0.02) {
				this.helperGrip = Math.max(0, this.helperGrip - (fullGrip * dt) / 0.025);
			}
			if (
				(rpm < cfg.idle * 0.6 && pedal > 0) ||
				(engine.starter && !engine.running) ||
				(rpm < cfg.idle * 0.75 && pedal < 0.02)
			) {
				this.helperGrip = 0;
			}
		}

		// The automated manual. For a shift, the computer does what a racing driver would do,
		// only faster: cut the engine, open the clutch, pull out the old gear, wait until the
		// synchros have matched the speeds, push in the new one, and close the clutch.
		//
		// The famous kick is not added here. When the clutch closes, the engine still spins too
		// fast for the new gear. Slowing it down throws its swing at the wheels, and the quicker
		// the clutch closes, the harder that hits.
		controlRobot(pedal, rpm, geared, shiftRpm, lowRpm, dt) {
			const cfg = this.cfg;
			const engine = this.engine;
			const fade = clamp(1.25 - (this.clutchTemp - 300) / 1100, 0.35, 1);
			const fullGrip = cfg.clutchNm * fade;
			// It only hurries when you do.
			const shiftTime = (cfg.shiftMs / 1000) * (2.5 - 1.5 * this.pedal);
			// To be quicker, the hydraulics have to push harder on the synchros.
			this.synchroPush = clamp(0.2 / shiftTime, 1, 4);

			// Which gear should be in?
			if (this.wantedGear <= 0) {
				// Reverse only goes in when the car (almost) stands still.
				const tooFast = this.wantedGear < 0 && this.gear >= 0 && Math.abs(this.carSpeed) > 2;
				this.activeGear = tooFast ? 0 : this.wantedGear;
				this.shiftTime = -1;
			} else if (this.activeGear <= 0) {
				let gear = 1;
				while (
					gear < this.gearCount &&
					this.outputSpeed * this.ratios[gear - 1] * RPM > shiftRpm * 0.8
				) {
					gear++;
				}
				this.activeGear = this.wantedGear = gear;
			}
			this.chooseGear(this.pedal, rpm, geared, shiftRpm, lowRpm, dt);
			const shifting = this.shiftTime >= 0;
			const target = shifting ? this.shiftTo : this.activeGear;
			const targetSpeed = Math.abs(this.outputSpeed * this.ratioOf(target)); // of the engine

			if (this.gear !== target) {
				// open the clutch, then move the gears
				this.helperGrip = Math.max(0, this.helperGrip - (fullGrip * dt) / (shiftTime * 0.3));
				this.syncRatio = 0;
				if (this.gear !== 0) {
					if (Math.abs(this.clutchTorque) < 0.1 * this.peakTorqueGuess || this.helperGrip === 0) {
						this.gear = 0;
					}
				} else if (this.helperGrip < 0.1 * fullGrip) {
					const speedGap = this.inputSpeed - this.outputSpeed * this.ratioOf(target);
					this.syncRatio = this.ratioOf(target);
					if (Math.abs(speedGap) < 2.5) {
						this.mate(speedGap, target);
					}
				}
			} else if (target !== 0) {
				const standing = Math.abs(this.carSpeed) < 1 && this.brake > 0.1;
				const revving = shifting && this.shiftTo < this.shiftFrom && rpm < targetSpeed * RPM - 150;
				if (standing) {
					// foot on the brake: keep the clutch open, and hold the revs ready for a launch
					this.helperGrip = 0;
					pedal = rpm < this.launchRpm ? pedal : 0;
				} else if (!revving || this.shiftTime > 0.6) {
					this.closeClutch(pedal, rpm, targetSpeed, fullGrip, shiftTime * 0.6, dt);
				}
			} else {
				this.helperGrip = 0;
			}

			if (shifting) {
				this.shiftTime += dt;
				const gap = (engine.speed - targetSpeed) * RPM;
				if (this.shiftTo > this.shiftFrom) {
					// Shifting up: no power until the revs have come down.
					if (gap > 150) {
						engine.cutTimer = Math.max(engine.cutTimer, 0.002);
					}
				} else if (gap < -60) {
					// Shifting down: a blip on the gas, so the revs fit the lower gear.
					pedal = Math.max(pedal, clamp(-gap / 700, 0.2, 1));
				}
				const closed = this.helperGrip > 0.95 * fullGrip || this.helperGrip === 0;
				if (this.gear === target && ((closed && Math.abs(gap) < 200) || this.shiftTime > 1.5)) {
					this.activeGear = target;
					this.shiftTime = -1;
					this.shiftCooldown = 0.35;
				}
			}
			this.throttle += (pedal - this.throttle) * 0.05;
			this.clutchGrip = this.helperGrip;
			this.clutchPedalShown =
				this.clutchGrip >= fullGrip * 0.98
					? 0
					: 0.78 - 0.5 * Math.sqrt(clamp(this.clutchGrip / fullGrip, 0, 1));
		}

		// Slide out of one gear and into the next. Gears can only lock together when both
		// shafts turn at matching speeds.
		moveSelector(dt) {
			const cfg = this.cfg;
			const engine = this.engine;
			// --- selector
			if (this.wantedGear !== this.gear) {
				this.selectTime += dt;
				if (this.gear !== 0 && this.selectTime > 0.02) {
					// pull out of gear: needs the load off the teeth
					const load = Math.abs(this.clutchTorque);
					if (
						load < 0.35 * this.peakTorqueGuess ||
						this.selectTime > 0.12 ||
						this.type === "dogbox"
					) {
						this.inputSpeed = this.outputSpeed * this.ratioOf(this.gear);
						this.gear = 0;
						this.selectTime = 0.02;
					}
				} else if (this.wantedGear === 0) {
					this.gear = 0;
				} else if (this.selectTime > (this.type === "dogbox" ? 0.035 : 0.075)) {
					const ratio = this.ratioOf(this.wantedGear);
					const speedGap = this.inputSpeed - this.outputSpeed * ratio;
					if (this.type === "dogbox") {
						// square teeth: bang it in if the speeds are roughly close
						if (
							Math.abs(speedGap) < 45 ||
							((this.clutchGrip < 0.5 * cfg.clutchNm ||
								engine.cutTimer > 0 ||
								this.throttle < 0.3) &&
								Math.abs(speedGap) < 330)
						) {
							this.mate(speedGap * 1.0);
						} else {
							// Teeth skipping over each other drag the light input shaft toward the right
							// speed. With the clutch open that takes an instant, and it clunks in.
							this.syncRatio = ratio;
							this.grindNow(dt);
							if (this.selectTime > 0.5) {
								this.gear = 0;
								this.wantedGear = 0;
								this.syncRatio = 0;
								this.events.push("missed");
							}
						}
					} else {
						// synchro cones drag the shaft to speed, a baulk ring blocks the teeth until it matches
						this.syncRatio = ratio;
						if (Math.abs(speedGap) < 2.5) {
							this.mate(speedGap);
						} else if (this.clutchGrip > 0.06 * cfg.clutchNm && Math.abs(speedGap) > 12) {
							this.grindNow(dt);
							if (this.selectTime > 1.1) {
								this.wantedGear = 0;
								this.syncRatio = 0;
								this.events.push("grind");
							}
						} else if (this.selectTime > 2.5) {
							this.wantedGear = 0;
							this.syncRatio = 0;
						}
					}
				}
			} else {
				this.syncRatio = 0;
			}
		}

		// Decide which gear an automatic box should be in.
		chooseGear(pedal, rpm, geared, shiftRpm, lowRpm, dt) {
			const cfg = this.cfg;
			if (this.type === "cvt") {
				const lowestRatio = this.ratios[this.gearCount - 1];
				const highestRatio = this.ratios[0];
				const target =
					cfg.idle * 1.25 + (cfg.redline * 0.93 - cfg.idle * 1.25) * Math.pow(pedal, 0.8);
				let want = clamp(
					target / RPM / Math.max(1, Math.abs(this.outputSpeed)),
					lowestRatio,
					highestRatio,
				);
				if (this.gear < 0) {
					want = highestRatio;
				}
				this.ratio += clamp(want - this.ratio, -dt * 2.2, dt * 2.6);
			} else if (this.wantedGear > 0) {
				// schedule: how hard you press sets how late it shifts
				if (
					this.auto &&
					!(this.manualMode > 0) &&
					this.shiftTime < 0 &&
					this.shiftCooldown <= 0 &&
					this.activeGear > 0
				) {
					const shiftUpAt = lowRpm + 350 + (shiftRpm - lowRpm - 350) * Math.pow(pedal, 1.35);
					const gear = this.activeGear;
					if (
						gear < this.gearCount &&
						geared > shiftUpAt &&
						this.slip < 0.25 &&
						!(this.brake > 0.05 && pedal < 0.05)
					) {
						const nextRpm = (geared * this.ratios[gear]) / this.ratios[gear - 1];
						if (nextRpm > lowRpm * 0.95) {
							this.wantedGear = gear + 1;
						}
					} else if (gear > 1) {
						const lowerRpm = (geared * this.ratios[gear - 2]) / this.ratios[gear - 1];
						if (
							geared < lowRpm * 0.98 ||
							(pedal > 0.5 && lowerRpm < lowRpm + (shiftRpm - lowRpm) * Math.pow(pedal, 1.3) * 0.72)
						) {
							let cut = gear - 1;
							while (cut > 1 && this.outputSpeed * this.ratios[cut - 1] * RPM < lowRpm * 0.9) {
								cut--;
							}
							this.wantedGear = cut;
						}
					}
				} else if (
					rpm > cfg.redline * 1.0 &&
					this.activeGear < this.gearCount &&
					this.activeGear > 0 &&
					this.shiftTime < 0 &&
					this.auto
				) {
					this.wantedGear = this.activeGear + 1;
				}
				if (this.wantedGear !== this.activeGear && this.shiftTime < 0 && this.activeGear > 0) {
					const nextRpm = this.outputSpeed * this.ratioOf(this.wantedGear) * RPM;
					if (nextRpm > cfg.redline * 1.04) {
						this.wantedGear = this.activeGear;
						this.events.push("overrev");
					} else {
						this.shiftTime = 0;
						this.shiftFrom = this.activeGear;
						this.shiftTo = this.wantedGear;
					}
				}
			}
		}

		// Twin-clutch: odd gears sit behind clutch A and even gears behind clutch B. To
		// shift, one lets go while the other takes hold. Returns how much gas to give.
		controlTwinClutch(pedal, rpm, geared, fullGrip, shiftLength, dt) {
			const cfg = this.cfg;
			const engine = this.engine;
			const carSpeed = this.carSpeed;
			// two clutches: one lets go while the other takes hold
			let hold = fullGrip;
			const ratio = this.ratioOf(this.activeGear || 1);
			const gearedRpm = Math.min(
				Math.abs(this.outputSpeed * ratio) * RPM,
				this.rpmFromRoad(this.activeGear || 1),
			);
			if (gearedRpm < this.launchRpm * 0.75 && (rpm > gearedRpm + 120 || rpm < cfg.idle * 1.05)) {
				hold = Math.min(
					fullGrip,
					this.launchForce(rpm, pedal) +
						(this.brake < 0.05 && pedal < 0.02 && rpm > cfg.idle * 0.9 && carSpeed < 2.2
							? this.peakTorqueGuess * 0.09
							: 0),
				);
				if (rpm < cfg.idle * 0.92) {
					hold = 0;
				}
			}
			if (gearedRpm < cfg.idle * 1.25 && pedal < 0.02 && carSpeed > 2.2) {
				hold = 0;
			}
			if (this.wantedGear === 0) {
				hold = 0;
			}
			if (this.shiftTime >= 0) {
				const progress = this.shiftTime / shiftLength;
				const up = this.shiftTo > this.shiftFrom;
				const off = this.shiftFrom & 1 ? "gripA" : "gripB";
				const on = this.shiftFrom & 1 ? "gripB" : "gripA";
				const skip = ((this.shiftFrom ^ this.shiftTo) & 1) === 0;
				if (this.shiftTo & 1) {
					this.gearA = this.shiftTo;
				} else {
					this.gearB = this.shiftTo;
				}
				if (
					!up &&
					pedal < 0.05 &&
					this.outputSpeed * this.ratioOf(this.shiftTo) * RPM < cfg.idle * 1.3
				) {
					this.activeGear = this.shiftTo;
					this.gear = this.activeGear;
					this.shiftTime = -1;
					this.gripA = this.gripB = 0;
					this.shiftCooldown = 0.1;
				} else if (skip) {
					this.activeGear = this.shiftTo;
					this.gear = this.activeGear;
					this.shiftTime = -1;
				} else {
					this[off] = fullGrip * clamp(1 - progress * 1.8, 0, 1);
					this[on] =
						Math.min(fullGrip, this.peakTorqueGuess * 1.15) * clamp((progress - 0.35) * 1.6, 0, 1);
					this.shiftTime += dt;
					if (up && progress > 0.25 && progress < 0.8) {
						engine.cutTimer = Math.max(engine.cutTimer, 0.002);
					} else if (!up && progress < 1) {
						const cut = this.outputSpeed * this.ratioOf(this.shiftTo) * RPM;
						if (rpm < cut) {
							pedal = Math.max(pedal, clamp((cut - rpm) / 700, 0.2, 1));
						}
					}
					if (progress >= 1) {
						this.activeGear = this.shiftTo;
						this.gear = this.activeGear;
						this.shiftTime = -1;
						this.shiftCooldown = 0.35;
						this.events.push("shift");
					}
				}
			}
			if (this.shiftTime < 0) {
				const A = this.activeGear & 1 || this.activeGear < 0;
				if (A) {
					this.gearA = this.activeGear;
					this.gripA += (hold - this.gripA) * 0.12;
					this.gripB = 0;
					const p = this.nextGuess(geared, pedal);
					this.gearB = p;
				} else {
					this.gearB = this.activeGear;
					this.gripB += (hold - this.gripB) * 0.12;
					this.gripA = 0;
					this.gearA = this.nextGuess(geared, pedal);
				}
			}
			return pedal;
		}

		// Automatic and CVT: a fluid coupling in front, clutch packs behind.
		// Returns how much gas to give.
		controlAutomatic(pedal, rpm, lowRpm, fullGrip, shiftLength, dt) {
			const cfg = this.cfg;
			const engine = this.engine;
			const carSpeed = this.carSpeed;
			// fluid coupling in front, clutch packs behind
			if (this.shiftTime >= 0) {
				const progress = this.shiftTime / shiftLength;
				this.gearA = this.shiftFrom;
				this.gearB = this.shiftTo;
				this.gripA = fullGrip * clamp(1 - progress * 2.2, 0, 1);
				this.gripB = this.peakTorqueGuess * 3.2 * clamp((progress - 0.2) * 1.1, 0, 1);
				this.shiftTime += dt;
				if (this.shiftTo > this.shiftFrom && progress > 0.3 && progress < 0.7) {
					pedal *= 0.55;
				}
				if (progress >= 1) {
					this.activeGear = this.shiftTo;
					this.gear = this.activeGear;
					this.gearA = this.activeGear;
					this.gripA = fullGrip;
					this.gripB = 0;
					this.shiftTime = -1;
					this.shiftCooldown = 0.5;
					this.events.push("shift");
				}
			} else if (this.wantedGear !== 0) {
				this.gearA = this.activeGear || 1;
				this.gripA += (fullGrip - this.gripA) * 0.05;
				this.gripB = 0;
			}
			// lock-up clutch: once cruising, clamp the fluid coupling solid
			// neutral idle: foot on the brake and off the gas, the box lets the oil spin nearly free so the engine isn't dragged down
			const idleEase = pedal < 0.03 && this.brake > 0.05 && carSpeed < 4 ? 0.2 : 1;
			const lugging = clamp((rpm / cfg.idle - 0.55) / 0.35, 0.03, 1);
			this.fluidDrag =
				(this.fluidDrag || 1) + (Math.min(idleEase, lugging) - (this.fluidDrag || 1)) * 0.02;
			if (rpm < cfg.idle * 1.15) {
				this.lockUp *= 0.9;
			}
			const wantLock =
				this.wantedGear > 0 &&
				this.shiftTime < 0 &&
				(this.type === "cvt"
					? carSpeed > 6
					: this.activeGear >= 2 && this.inputSpeed * RPM > lowRpm * 1.1) &&
				this.brake < 0.3 &&
				engine.rpm > cfg.idle * 1.2;
			this.lockUp += ((wantLock ? 1 : 0) - this.lockUp) * (wantLock ? 0.003 : 0.05);
			return pedal;
		}

		nextGuess(geared, pedal) {
			const gear = this.activeGear;
			if (gear < 0) {
				return 2;
			}
			if (gear >= this.gearCount) {
				return gear - 1;
			}
			if (gear <= 1) {
				return 2;
			}
			return pedal > 0.15 || geared > this.cfg.redline * 0.45 ? gear + 1 : gear - 1;
		}

		mate(speedGap, gear = this.wantedGear) {
			const ratio = this.ratioOf(gear);
			this.inputSpeed = this.outputSpeed * ratio;
			this.gear = gear;
			this.syncRatio = 0;
			this.syncHold = 0.02;
			this.clunk += Math.min(1, Math.abs(speedGap) / 40 + 0.12);
			this.events.push("shift");
		}

		grindNow(dt) {
			this.grind = Math.min(1, this.grind + dt * 9);
			if (!this.grindReported || this.selectTime < 0.1) {
				this.grindReported = 1;
			}
		}

		step() {
			const engine = this.engine;
			const dt = this.dt;
			const cfg = this.cfg;
			if ((engine.sampleCount & 31) === 0) {
				this.control();
				engine.pedal = this.throttle;
			}
			const finalDrive = this.finalDrive;
			const tyreRadius = cfg.tyreR;
			// --- shaft twist, with free play
			const twist = this.shaftTwist;
			const freePlay = this.freePlay;
			const windUp = twist > freePlay ? twist - freePlay : twist < -freePlay ? twist + freePlay : 0;
			const twistRate = this.outputSpeed / finalDrive - this.wheelSpeed;
			let shaftTorque = windUp ? this.shaftStiffness * windUp + this.shaftDamping * twistRate : 0;
			if ((windUp > 0 && shaftTorque < 0) || (windUp < 0 && shaftTorque > 0)) {
				shaftTorque = 0;
			}
			const side = windUp > 0 ? 1 : windUp < 0 ? -1 : 0;
			if (side && side !== this.loadedSide) {
				this.clunk += Math.min(1, Math.abs(twistRate) * 0.1);
				this.loadedSide = side;
			}
			this.shaftTwist += twistRate * dt;
			// Gears rub: part of the twist is lost wherever it goes through teeth, and the oil
			// they swim in drags on the shafts. The side being driven gets what is left.
			const kept = 1 - this.gearLoss();
			const drives = shaftTorque * this.wheelSpeed >= 0;
			const wheelSideTorque = drives ? shaftTorque * kept : shaftTorque;
			const oilDrag =
				clamp(this.outputSpeed, -1, 1) * this.oilDrag * (1 + 0.006 * Math.abs(this.outputSpeed));
			const loadTorque = (drives ? shaftTorque : shaftTorque * kept) / finalDrive + oilDrag;
			this.shaftTorque = shaftTorque;
			// --- power path
			const engineInertia = engine.turningInertia;
			const engineTorque = engine.netTorque;
			const speedBefore = engine.speed;
			if (this.hasOneClutch) {
				const r = this.ratioOf(this.gear);
				if (this.gear !== 0) {
					const gearboxInertia = this.outputInertia + this.inputInertia * r * r;
					const slipSpeed = engine.speed - r * this.outputSpeed;
					let T =
						(slipSpeed / dt + engineTorque / engineInertia + (r * loadTorque) / gearboxInertia) /
						(1 / engineInertia + (r * r) / gearboxInertia);
					const cap = this.clutchGrip * (Math.abs(slipSpeed) > 2 ? 0.92 : 1);
					if (T > cap) {
						T = cap;
					} else if (T < -cap) {
						T = -cap;
					}
					this.clutchTorque = T;
					this.slipPower = Math.abs(T * slipSpeed);
					engine.speed += ((engineTorque - T) / engineInertia) * dt;
					this.outputSpeed += ((r * T - loadTorque) / gearboxInertia) * dt;
					this.inputSpeed = r * this.outputSpeed;
				} else {
					const inputInertia = this.inputInertia;
					let T =
						((engine.speed - this.inputSpeed) / dt + engineTorque / engineInertia) /
						(1 / engineInertia + 1 / inputInertia);
					const cap = this.clutchGrip;
					T = clamp(T, -cap, cap);
					this.clutchTorque = T;
					this.slipPower = Math.abs(T * (engine.speed - this.inputSpeed));
					engine.speed += ((engineTorque - T) / engineInertia) * dt;
					let synchroTorque = 0;
					if (this.syncRatio) {
						const s = this.syncRatio;
						synchroTorque =
							((this.inputSpeed - s * this.outputSpeed) / dt + T / inputInertia) /
							(1 / inputInertia + (s * s) / this.outputInertia);
						const synchroGrip = (38 + 0.09 * cfg.clutchNm) * this.synchroPush;
						synchroTorque = clamp(synchroTorque, -synchroGrip, synchroGrip);
						this.outputSpeed += ((s * synchroTorque - loadTorque) / this.outputInertia) * dt;
					} else {
						this.outputSpeed += (-loadTorque / this.outputInertia) * dt;
					}
					this.inputSpeed +=
						((T - synchroTorque - 0.25 * clamp(this.inputSpeed, -4, 4)) / inputInertia) * dt;
				}
			} else if (this.type === "dct") {
				const ratioA = this.ratioOf(this.gearA);
				const ratioB = this.ratioOf(this.gearB);
				const outputInertia = this.outputInertia + this.inputInertia * 2 * ratioA * ratioA;
				let torqueA = this.clutchTorque || 0;
				let torqueB = this.clutchTorque2 || 0;
				const gripA = this.gripA;
				const gripB = this.gripB;
				for (let k = 0; k < 4; k++) {
					torqueA = gripA
						? clamp(
								((engine.speed - ratioA * this.outputSpeed) / dt +
									(engineTorque - torqueB) / engineInertia +
									(ratioA * (loadTorque - ratioB * torqueB)) / outputInertia) /
									(1 / engineInertia + (ratioA * ratioA) / outputInertia),
								-gripA,
								gripA,
							)
						: 0;
					torqueB = gripB
						? clamp(
								((engine.speed - ratioB * this.outputSpeed) / dt +
									(engineTorque - torqueA) / engineInertia +
									(ratioB * (loadTorque - ratioA * torqueA)) / outputInertia) /
									(1 / engineInertia + (ratioB * ratioB) / outputInertia),
								-gripB,
								gripB,
							)
						: 0;
				}
				this.slipPower =
					Math.abs(torqueA * (engine.speed - ratioA * this.outputSpeed)) +
					Math.abs(torqueB * (engine.speed - ratioB * this.outputSpeed));
				engine.speed += ((engineTorque - torqueA - torqueB) / engineInertia) * dt;
				this.outputSpeed +=
					((ratioA * torqueA + ratioB * torqueB - loadTorque) / outputInertia) * dt;
				this.clutchTorque = torqueA;
				this.clutchTorque2 = torqueB;
				this.inputSpeed =
					this.outputSpeed * (this.activeGear & 1 || this.activeGear < 0 ? ratioA : ratioB);
			} else {
				// torque converter: a pump throws oil at a turbine; a fixed wheel between them multiplies twist when slipping
				const cvt = this.type === "cvt";
				const engineSpeed = Math.max(engine.speed, 0.1);
				const fluidRatio = clamp(this.inputSpeed / engineSpeed, -0.5, 1.6);
				this.fluidRatio = fluidRatio;
				let pumpTorque;
				let multiplication;
				if (fluidRatio <= 1) {
					const q = Math.max(0, fluidRatio);
					const cf = 1 - Math.pow(q, 7);
					multiplication = q < 0.87 ? 2.05 - ((2.05 - 1) * q) / 0.87 : 1;
					pumpTorque = this.fluidConstant * (this.fluidDrag || 1) * engineSpeed * engineSpeed * cf;
				} else {
					pumpTorque =
						-this.fluidConstant *
						(this.fluidDrag || 1) *
						0.5 *
						engineSpeed *
						engineSpeed *
						Math.min(1, (fluidRatio - 1) * 6);
					multiplication = 1;
				}
				if (this.wantedGear === 0) {
					pumpTorque *= 0.15;
				}
				const lockTorque =
					this.lockUp > 0.01
						? clamp((engine.speed - this.inputSpeed) * 14, -1, 1) *
							this.peakTorqueGuess *
							2 *
							this.lockUp
						: 0;
				this.pumpTorque = pumpTorque;
				this.turbineTorque = pumpTorque * multiplication;
				const inputTorque = pumpTorque * multiplication + lockTorque;
				engine.speed += ((engineTorque - pumpTorque - lockTorque) / engineInertia) * dt;
				const ratioA = cvt ? this.ratio * (this.gear < 0 ? -1 : 1) : this.ratioOf(this.gearA);
				const ratioB = cvt ? 0 : this.ratioOf(this.gearB);
				const turbineInertia = this.turbineInertia;
				const outputInertia = this.outputInertia;
				let torqueA = this.clutchTorque || 0;
				let torqueB = this.clutchTorque2 || 0;
				const gripA = this.wantedGear === 0 ? 0 : this.gripA;
				const gripB = cvt || this.wantedGear === 0 ? 0 : this.gripB;
				for (let k = 0; k < 4; k++) {
					torqueA = gripA
						? clamp(
								((this.inputSpeed - ratioA * this.outputSpeed) / dt +
									(inputTorque - torqueB) / turbineInertia +
									(ratioA * (loadTorque - ratioB * torqueB)) / outputInertia) /
									(1 / turbineInertia + (ratioA * ratioA) / outputInertia),
								-gripA,
								gripA,
							)
						: 0;
					torqueB = gripB
						? clamp(
								((this.inputSpeed - ratioB * this.outputSpeed) / dt +
									(inputTorque - torqueA) / turbineInertia +
									(ratioB * (loadTorque - ratioA * torqueA)) / outputInertia) /
									(1 / turbineInertia + (ratioB * ratioB) / outputInertia),
								-gripB,
								gripB,
							)
						: 0;
				}
				this.inputSpeed +=
					((inputTorque -
						torqueA -
						torqueB -
						(this.wantedGear === 0 ? 0.02 * this.inputSpeed : 0)) /
						turbineInertia) *
					dt;
				this.outputSpeed +=
					((ratioA * torqueA + ratioB * torqueB - loadTorque) / outputInertia) * dt;
				this.clutchTorque = torqueA;
				this.clutchTorque2 = torqueB;
				this.slipPower = Math.abs(pumpTorque) * Math.abs(engine.speed - this.inputSpeed);
			}
			// engine at rest: static friction holds it
			if (
				!engine.starter &&
				Math.abs(engine.speed) < 0.5 &&
				Math.abs(engineTorque) < engine.frictionTorque + 4 &&
				Math.abs(this.clutchTorque) < engine.frictionTorque + 6
			) {
				engine.speed *= 0.98;
			}
			engine.energy.brake += this.clutchTorque * speedBefore * dt;
			// --- tyres
			const mass = cfg.mass;
			const weight = mass * G;
			const drivenLoad = this.drivenLoad();
			const v = this.carSpeed;
			const slipSpeedRoad = this.wheelSpeed * tyreRadius - v;
			const relaxation = 0.28;
			this.tyreStretch += (slipSpeedRoad - (Math.abs(v) * this.tyreStretch) / relaxation) * dt;
			if (this.tyreStretch > 0.35) {
				this.tyreStretch = 0.35;
			} else if (this.tyreStretch < -0.35) {
				this.tyreStretch = -0.35;
			}
			const tyreSlip = this.tyreStretch / relaxation;
			const gripCurve = Math.sin(1.55 * Math.atan(12 * tyreSlip));
			// The rubber also resists being stretched quickly, which stops it from bouncing. But
			// it can never push harder than its grip allows.
			const gripLimit = cfg.mu * drivenLoad;
			const stretchRate = slipSpeedRoad - (Math.abs(v) * this.tyreStretch) / relaxation;
			const tyreForce = clamp(gripLimit * gripCurve + 300 * stretchRate, -gripLimit, gripLimit);
			this.tyreForce = tyreForce;
			this.tyreSlip = tyreSlip;
			// Brakes on the driven wheels. Pressed all the way, they are stronger than the grip of
			// the tyres, as in a real car. So the anti-lock has to step in: when a wheel starts to
			// slide it eases the brake off, and when the tyre grips again it brings it back.
			const slides = tyreSlip < -0.13 && v > 1.5;
			this.antiLock = clamp(this.antiLock + (slides ? -ANTI_LOCK_SPEED : ANTI_LOCK_SPEED) * dt, 0.02, 1);
			const brakeTorque =
				this.brake * BRAKE_STRENGTH * cfg.mu * drivenLoad * tyreRadius * this.antiLock;
			const wheelTorque = wheelSideTorque - tyreForce * tyreRadius;
			const brakeStep = (brakeTorque / this.wheelInertia) * dt;
			let newWheelSpeed = this.wheelSpeed + (wheelTorque / this.wheelInertia) * dt;
			if (brakeTorque > 0) {
				newWheelSpeed =
					newWheelSpeed > brakeStep
						? newWheelSpeed - brakeStep
						: newWheelSpeed < -brakeStep
							? newWheelSpeed + brakeStep
							: 0;
			}
			this.wheelSpeed = newWheelSpeed;
			// the car
			const carForce =
				tyreForce -
				0.5 * AIR_DENSITY * cfg.cda * v * Math.abs(v) -
				weight * Math.sin(Math.atan(cfg.grade / 100));
			// the wheels that are not driven have to be spun up by the road
			const movingMass = mass + this.freeWheelInertia / (tyreRadius * tyreRadius);
			let newCarSpeed = v + (carForce / movingMass) * dt;
			const stop =
				((cfg.crr * weight + this.brake * cfg.mu * (weight - drivenLoad) * 0.95) / movingMass) * dt;
			newCarSpeed =
				newCarSpeed > stop ? newCarSpeed - stop : newCarSpeed < -stop ? newCarSpeed + stop : 0;
			const accelerationNow = (newCarSpeed - v) / dt;
			this.weightShift += (accelerationNow - this.weightShift) * 0.0006;
			this.acceleration += (accelerationNow - this.acceleration) * 0.002;
			this.carSpeed = newCarSpeed;
			this.distance += newCarSpeed * dt;
			// --- heat in the clutch, noise of gears and tyres
			if ((engine.sampleCount & 31) === 0) {
				this.clutchTemp +=
					(this.slipPower / (1400 + 7 * cfg.clutchNm) - (this.clutchTemp - 300) * 0.02) * 32 * dt;
				this.slip = Math.abs(tyreSlip) > 0.12 ? Math.min(1, Math.abs(slipSpeedRoad) / 8) : 0;
				this.squeal += (this.slip * Math.min(1, (drivenLoad * cfg.mu) / 6000) - this.squeal) * 0.02;
			}
			this.clunk *= 0.9993;
		}

		// Gear whine, teeth grinding, tyres, wind.
		noise(rng) {
			const load = clamp(Math.abs(this.clutchTorque) / (this.peakTorqueGuess + 1), 0, 1.3);
			const teeth = 27;
			this.toothAngle += Math.abs(this.inputSpeed) * teeth * this.dt;
			if (this.toothAngle > TAU) {
				this.toothAngle -= TAU;
			}
			const loudness =
				(this.type === "dogbox" ? 1 : this.gear < 0 ? 0.7 : this.type === "manual" ? 0.07 : 0.04) *
				(0.12 + load) *
				clamp(Math.abs(this.inputSpeed) / 300, 0, 1.6) *
				(this.gear === 0 ? 0.1 : 1);
			let sound =
				(Math.sin(this.toothAngle) + 0.45 * Math.sin(2 * this.toothAngle + 0.6)) * loudness * 0.5;
			if (this.grind > 0.01) {
				this.grindAngle +=
					(Math.abs(
						this.inputSpeed - this.outputSpeed * (this.syncRatio || this.ratioOf(this.wantedGear)),
					) *
						36 *
						this.dt) /
					TAU;
				const q = this.grindAngle - Math.floor(this.grindAngle);
				sound += this.grind * (q < 0.25 ? 1.6 : -0.5) * (0.6 + 0.5 * rng.g());
			}
			return sound;
		}
	}
	ES.Driveline = Driveline;
	if (typeof module !== "undefined") {
		module.exports = ES;
	}
})(typeof self !== "undefined" ? self : globalThis);
