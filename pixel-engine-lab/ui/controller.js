// controller.js: driving with a gamepad, and feeling the car through it.
//
// Two jobs:
// 1. Read the sticks, triggers and buttons, and turn them into pedals, gears and so on.
// 2. Turn what the simulation is doing into things you can feel. Nothing here is a canned
//    effect that plays at set moments. The beat at idle is the real firing order, the
//    brake shakes when the anti-lock really lets go, and so on.
//
// Every controller gets rumble. Xbox controllers also have small motors in the triggers.
// A DualSense gets triggers that push back, and lights that show the revs (dualsense.js).
(function () {
	"use strict";
	const { COLOR } = window.PX;
	const clamp = (x, low, high) => (x < low ? low : x > high ? high : x);
	const mod = (a, b) => ((a % b) + b) % b;

	// Numbers the browser gives to the buttons, the same for every common controller.
	const BUTTON = {
		south: 0, // A or cross
		east: 1, // B or circle
		west: 2, // X or square
		north: 3, // Y or triangle
		leftBumper: 4,
		rightBumper: 5,
		leftTrigger: 6,
		rightTrigger: 7,
		view: 8,
		menu: 9,
		rightStick: 11,
		up: 12,
		down: 13,
		left: 14,
		right: 15,
		touchpad: 17,
	};

	const NAMES = {
		xbox: {
			south: "A",
			east: "B",
			west: "X",
			north: "Y",
			leftBumper: "LB",
			rightBumper: "RB",
			leftTrigger: "LT",
			rightTrigger: "RT",
		},
		playstation: {
			south: "Cross",
			east: "Circle",
			west: "Square",
			north: "Triangle",
			leftBumper: "L1",
			rightBumper: "R1",
			leftTrigger: "L2",
			rightTrigger: "R2",
		},
	};

	// Rev lights: the color on screen, and the red, green and blue for the real light bar.
	const LIGHTS = {
		off: { color: COLOR.slate, rgb: [0, 0, 24] },
		calm: { color: COLOR.blue, rgb: [0, 40, 160] },
		green: { color: COLOR.green, rgb: [0, 200, 20] },
		amber: { color: COLOR.amber, rgb: [255, 110, 0] },
		red: { color: COLOR.red, rgb: [255, 0, 0] },
		flash: { color: COLOR.cream, rgb: [200, 200, 255] },
	};

	// --- How the pedals feel: stiffness in each tenth of the travel, 0 to 8 -----------------
	const GAS_SPRING = [0, 1, 1, 1, 2, 2, 2, 3, 3, 3];
	const GAS_KICKDOWN = [0, 1, 1, 1, 2, 2, 2, 3, 7, 4]; // automatics have a click near the floor
	const BRAKE = [1, 2, 2, 3, 4, 5, 6, 7, 8, 8];
	const BRAKE_NO_SERVO = [4, 5, 6, 7, 8, 8, 8, 8, 8, 8]; // engine off: no help from the engine
	// A clutch spring gets stiffer up to the point where the plates bite, and then gives way.
	const CLUTCH = [2, 3, 4, 6, 8, 7, 5, 3, 3, 3];

	const STICK_OUT = 0.65; // how far to push the gear stick before it counts
	const STICK_BACK = 0.35; // and how far back before it can count again

	class Controller {
		// actions: what the buttons can do, as functions. See app.js.
		constructor(options, actions) {
			this.options = options;
			this.actions = actions;
			this.dualsense = new window.DualSense();
			this.pad = null;
			this.wasPressed = [];
			this.pedals = { gas: 0, brake: 0, clutch: 0 };
			this.button = 0; // how far the button has pressed its pedal
			this.stickReady = true;
			this.lastRumbleAt = 0;
			this.last = null; // the last news from the simulation
			this.beat = 0; // strength of the latest bangs, fading fast
			this.thump = 0; // gear changes, backfires and other single knocks
			this.rough = 0; // teeth grinding
			this.feel = this.nothing();
			if (window.DualSense.supported) {
				// Pick up a DualSense you allowed before, now or when you plug it back in.
				const reconnect = () =>
					this.dualsense
						.connect(false)
						.then(() => this.actions.dualsenseChanged())
						.catch(() => {});
				navigator.hid.addEventListener("connect", reconnect);
				navigator.hid.addEventListener("disconnect", e => {
					this.dualsense.disconnected(e.device);
					this.actions.dualsenseChanged();
				});
				reconnect();
			}
		}

		nothing() {
			return {
				strong: 0,
				weak: 0,
				left: null,
				right: null,
				light: LIGHTS.off.rgb,
				lightColor: LIGHTS.off.color,
				leds: 0,
			};
		}

		get isPlayStation() {
			return !!this.pad && /054c|dualsense|dualshock/i.test(this.pad.id); // 054c is Sony's number
		}

		// The PlayStation 5 one. Older PlayStation controllers have ordinary triggers.
		get isDualSense() {
			return !!this.pad && /0ce6|0df2|dualsense/i.test(this.pad.id);
		}

		get names() {
			return NAMES[this.isPlayStation ? "playstation" : "xbox"];
		}

		// The left trigger is the clutch, because that is the pedal you need to move gradually.
		// The brake is on the left stick and a button. There is a setting to swap the two.
		get clutchOnTrigger() {
			return this.options.leftPedal !== "brake";
		}

		// --- Reading ---------------------------------------------------------------------
		findPad() {
			if (this.dualsense.pad && performance.now() - this.dualsense.padAt < 500) {
				return this.dualsense.pad;
			}
			const pads = navigator.getGamepads ? [...navigator.getGamepads()] : [];
			// Some headsets say they are a controller too, because of their volume buttons. Real
			// ones have sticks. Take one whose buttons the browser knows, if there is one.
			const real = pads.filter(p => p && p.connected && p.buttons.length > 7 && p.axes.length > 1);
			return real.find(p => p.mapping === "standard") || real[0] || null;
		}

		// Call this for every frame. clutchTime is how long the clutch takes to come up after
		// you let go of a button. Returns how far down each pedal is.
		update(dt, cfg, clutchTime) {
			const pad = this.findPad();
			const isNew = pad && !this.pad;
			const isGone = !pad && this.pad;
			this.pad = pad;
			if (isNew || isGone) {
				this.wasPressed = [];
				this.actions.changed(!!pad);
			}
			if (!pad) {
				this.pedals = { gas: 0, brake: 0, clutch: 0 };
				return this.pedals;
			}
			const value = name => (pad.buttons[BUTTON[name]] || { value: 0 }).value;
			const pedals = this.pedals;
			pedals.gas = value("rightTrigger");
			// One pedal is on the left trigger. The other one has two ways to press it: pull the
			// left stick down for just a bit, or hold the button to press it all the way. A button
			// is only on or off, so it moves the pedal quickly but not in an instant.
			const [onTrigger, other] = this.clutchOnTrigger ? ["clutch", "brake"] : ["brake", "clutch"];
			const [down, up] = other === "brake" ? [0.2, 0.1] : [0.07, clutchTime];
			this.button += clamp(value("south") - this.button, -dt / up, dt / down);
			const stick = clamp(((pad.axes[1] || 0) - 0.12) / 0.83, 0, 1);
			pedals[onTrigger] = value("leftTrigger");
			pedals[other] = Math.max(this.button, stick);
			this.pressButtons(pad);
			this.moveGearStick(pad, cfg);
			return pedals;
		}

		pressButtons(pad) {
			const does = {
				rightBumper: "gearUp", // like the paddles behind a steering wheel
				leftBumper: "gearDown",
				east: "neutral",
				rightStick: "neutral",
				north: "startStop",
				menu: "startStop",
				west: "nextMic",
				touchpad: "nextMic",
				view: "showControls",
				up: "zoom",
				down: "slowMotion",
				left: "previousCar",
				right: "nextCar",
			};
			for (const name in does) {
				const i = BUTTON[name];
				const pressed = !!(pad.buttons[i] && pad.buttons[i].pressed);
				if (pressed && this.wasPressed[i] === false) {
					this.actions[does[name]]();
				}
				this.wasPressed[i] = pressed;
			}
		}

		// The right stick is the gear lever. In a manual it follows the H on the gear knob:
		// left-up is first, left-down second, straight up third, and so on. In other boxes,
		// pull back for a higher gear and push forward for a lower one, like in a race car.
		// Reverse is one gear down from neutral, on the button.
		moveGearStick(pad, cfg) {
			const x = pad.axes[2] || 0;
			const y = pad.axes[3] || 0;
			if (Math.abs(y) < STICK_BACK) {
				this.stickReady = true;
				return;
			}
			if (!this.stickReady || Math.abs(y) < STICK_OUT || !cfg) {
				return;
			}
			this.stickReady = false;
			const isUp = y < 0;
			if (cfg.box !== "manual") {
				this.actions[isUp ? "gearDown" : "gearUp"]();
				return;
			}
			const column = x < -0.4 ? 0 : x > 0.4 ? 2 : 1;
			const gear = column * 2 + (isUp ? 1 : 2);
			if (gear <= cfg.ratios.length) {
				this.actions.pickGear(gear);
			}
		}

		// --- Feeling ---------------------------------------------------------------------
		// News from the simulation. Small things can happen between two frames, so the
		// knocks are collected here, and fade away in makeFeel().
		news(message, built) {
			const before = this.last;
			this.last = message;
			if (!before || !built) {
				return;
			}
			this.beat = Math.min(1, this.beat + this.countBangs(before, message, built));
			for (const event of message.events) {
				if (event === "shift") {
					this.thump = Math.max(this.thump, 0.6);
				} else if (event === "grind" || event === "missed") {
					this.thump = 1;
				} else if (event === "blown") {
					this.thump = 3; // stays at full strength for a while
				}
			}
			if (message.afterfireCount > before.afterfireCount) {
				this.thump = Math.max(this.thump, 0.5 + 0.5 * message.flame);
			}
			if (before.running && !message.running && message.ignitionOn) {
				this.thump = Math.max(this.thump, 1); // stalled
			}
			this.rough = Math.max(this.rough, message.grind);
		}

		// Which cylinders fired since the last news? Going by the real firing angles, a
		// Harley goes potato-potato in your hands, and a V12 is a smooth hum.
		countBangs(before, now, built) {
			const cycle = built.lay.cycle;
			const from = (before.crankAngle * 180) / Math.PI;
			const turned = mod((now.crankAngle * 180) / Math.PI - from, cycle);
			if (now.speed < 2) {
				return 0;
			}
			const bangs = built.lay.cyl.filter(c => mod(c.fire - from, cycle) < turned).length;
			const litresEach = (built.vd * 1000) / built.lay.n;
			const push = now.running ? 0.35 + 0.65 * now.pedal : 0.25; // softer with the starter
			return bangs * 0.55 * Math.sqrt(litresEach) * push;
		}

		makeFeel(dt, cfg, redline) {
			const s = this.last;
			const feel = this.nothing();
			if (!s || !cfg) {
				return feel;
			}
			const fade = time => Math.exp(-dt / time);
			this.beat *= fade(0.035);
			this.thump = this.thump > 1 ? this.thump - dt * 2 : this.thump * fade(0.07);
			this.rough *= fade(0.05);

			const revs = clamp(s.rpm / redline, 0, 1.1);
			const skid = clamp(s.squeal * 1.5, 0, 1);
			const antiLockWorks = this.pedals.brake > 0.1 && s.antiLock < 0.95 && s.carSpeed > 2;
			const clutchSlips =
				s.gear !== 0 && Math.abs(s.clutchTorque) > 15 && Math.abs(s.speed - s.inputSpeed) > 12;

			// The heavy motor: bangs and knocks. Fast bangs blur together, as they do in a car,
			// and turn into a hum in the light motor instead.
			const slowEnough = clamp(1.25 - revs * 1.6, 0.12, 1);
			feel.strong = Math.max(this.beat * slowEnough, this.thump, this.rough * 0.6);
			feel.weak = Math.max(
				s.running ? 0.05 + 0.3 * revs * (0.3 + 0.7 * s.pedal) : 0,
				skid * (0.35 + 0.25 * Math.random()),
				this.rough * (0.5 + 0.5 * Math.random()),
				s.knockLevel * 0.8,
				s.limiting ? 0.7 : 0,
				clutchSlips ? 0.18 : 0,
				this.thump > 1 ? 1 : 0,
			);

			// With the brake on the stick, the anti-lock can't push back against your finger. So
			// you feel it in the grips, harder the more it lets go of the brakes.
			if (antiLockWorks && this.clutchOnTrigger) {
				feel.strong = Math.max(feel.strong, 1.5 * (1 - s.antiLock));
			}

			// The gas pedal
			if (s.limiting && s.running) {
				feel.right = { zones: Array(10).fill(8), hz: 22 }; // hammering on the limiter
			} else if (s.running && s.pedal > 0.05 && (skid > 0.25 || s.tractionCut > 0.08)) {
				feel.right = { zones: Array(10).fill(3 + Math.round(3 * skid)), hz: 45 };
			} else if (s.running) {
				const clicks = cfg.box === "auto" || cfg.box === "cvt" || cfg.box === "dct";
				feel.right = { zones: clicks ? GAS_KICKDOWN : GAS_SPRING, hz: 0 };
			} // with the engine off, the pedal is limp

			// The left pedal
			const hasClutchPedal = cfg.box === "manual" || cfg.box === "dogbox";
			if (this.clutchOnTrigger && !hasClutchPedal) {
				feel.left = null; // nothing there to press
			} else if (this.clutchOnTrigger) {
				const grinds = this.rough > 0.1;
				feel.left = grinds
					? { zones: Array(10).fill(7), hz: 30 }
					: clutchSlips && s.carSpeed < 8
						? { zones: [0, 0, 1, 2, 3, 3, 2, 1, 0, 0], hz: 18 } // the plates judder as they bite
						: { zones: CLUTCH, hz: 0 };
			} else if (antiLockWorks) {
				feel.left = { zones: Array(10).fill(7), hz: 14 };
			} else {
				feel.left = { zones: s.running ? BRAKE : BRAKE_NO_SERVO, hz: 0 };
			}

			this.setLights(feel, s, revs);
			const amount = this.options.rumble;
			feel.strong = clamp(feel.strong * amount, 0, 1);
			feel.weak = clamp(feel.weak * amount, 0, 1);
			for (const side of ["left", "right"]) {
				if (feel[side] && feel[side].hz && amount === 0) {
					feel[side] = null; // rumble is off, so no shaking triggers either
				}
			}
			return feel;
		}

		// Shift lights: the five small ones fill up as the revs rise, and the big one goes
		// from green to red. At the limiter everything flashes.
		setLights(feel, s, revs) {
			let light = LIGHTS.off;
			if (s.running) {
				const lit = Math.ceil(clamp((revs - 0.5) / 0.47, 0, 1) * 5);
				feel.leds = (1 << lit) - 1;
				light = revs > 0.93 ? LIGHTS.red : revs > 0.8 ? LIGHTS.amber : revs > 0.5 ? LIGHTS.green : LIGHTS.calm;
				if (s.limiting || revs > 0.98) {
					const on = performance.now() % 120 < 60;
					light = on ? LIGHTS.flash : LIGHTS.red;
					feel.leds = on ? 31 : 0;
				}
			}
			feel.light = light.rgb;
			feel.lightColor = light.color;
		}

		// Work out what to feel and send it to the controller.
		play(dt, cfg) {
			if (!this.pad) {
				return;
			}
			this.feel = this.makeFeel(dt, cfg, cfg ? cfg.redline : 1);
			if (this.dualsense.connected) {
				this.dualsense.send(this.feel);
				return;
			}
			this.rumble(this.feel);
		}

		// The way that works in every browser: "rumble like this for a moment". We ask again
		// 20 times a second, before the last moment is over.
		rumble(feel) {
			const motors = this.pad.vibrationActuator;
			const now = performance.now();
			if (!motors || !motors.playEffect || now - this.lastRumbleAt < 50) {
				return;
			}
			this.lastRumbleAt = now;
			const effect = {
				duration: 120,
				strongMagnitude: feel.strong,
				weakMagnitude: feel.weak,
			};
			const shake = trigger =>
				trigger && trigger.hz ? (Math.max(...trigger.zones) / 8) * this.options.rumble : 0;
			const hasTriggers = motors.effects && motors.effects.includes("trigger-rumble");
			if (hasTriggers) {
				effect.leftTrigger = clamp(shake(feel.left), 0, 1);
				effect.rightTrigger = clamp(shake(feel.right), 0, 1);
			}
			const playing = motors.playEffect(hasTriggers ? "trigger-rumble" : "dual-rumble", effect);
			if (playing && playing.catch) {
				playing.catch(() => {}); // not every controller can, and that is fine
			}
		}

		// Nobody is looking: let go of everything, or it would keep shaking on the table.
		quiet() {
			this.beat = this.thump = this.rough = 0;
			this.feel = this.nothing();
			if (this.dualsense.connected) {
				this.dualsense.busy = false;
				this.dualsense.send(this.feel);
			} else if (this.pad && this.pad.vibrationActuator && this.pad.vibrationActuator.reset) {
				this.pad.vibrationActuator.reset();
			}
		}
	}

	window.Controller = Controller;
})();
