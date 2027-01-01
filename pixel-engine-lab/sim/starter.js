// starter.js: the electric motor that gets the engine going.
//
// An engine can't start by itself. It has to be turned until the first cylinders fire. So:
// 1. You turn the key. An electromagnet (the solenoid) pulls a plunger, which pushes a tiny
//    gear into the big toothed ring around the flywheel. Clack.
// 2. At the end of its travel the plunger closes a thick switch, and the battery feeds the
//    motor hundreds of amps.
// 3. Every cylinder that squeezes its air slows the motor down, and then it speeds up again.
//    That is the "ruh-ruh-ruh".
// 4. The engine fires and runs away. A clutch that only grips one way lets it, or the
//    engine would spin the little motor to pieces.
// 5. You let go of the key: the gear jumps back, and the motor whirrs to a stop.
//
// Everything is measured at the crank, as if there were no gears in between. So torques are
// bigger and speeds lower than in the motor itself.
(function (root) {
	"use strict";
	const ES = (root.ES = root.ES || {});
	const TAU = Math.PI * 2;

	const BATTERY = 12.6; // volts
	const FREE_SPEED = 29; // rad/s of the crank if nothing held it back, about 280 rpm
	const SPIN_UP_TIME = 0.035; // seconds the motor needs to get going without a load
	const MOTOR_DRAG = 0.03; // bearings and brushes, as a share of the strongest twist

	// The plunger of the solenoid
	const TRAVEL = 0.01; // metres
	const PLUNGER_MASS = 0.12; // kg, with the little gear it pushes
	const MAGNET_FORCE = 160; // newtons
	const MAGNET_DELAY = 0.01; // seconds for the magnet to build up
	const SPRING_FORCE = 45; // newtons, pulling it back
	const BOUNCE = 0.25; // how much speed is left after hitting the end

	// Gears
	const RING_TEETH = 132; // around the flywheel
	const PINION_TEETH = 10; // on the little gear
	const INNER_GEAR = 4.2; // newer motors spin faster and have a small gearbox inside
	const SUN_TEETH = 11; // the middle gear of that gearbox
	const BRUSH_BARS = 23; // copper strips that slide along the brushes

	class Starter {
		// strength: the twist at the crank when it can't turn (N·m). crankInertia: how heavy the
		// engine is to spin up. direct: an old one, without the gearbox inside. dt: length of a step.
		constructor(strength, crankInertia, direct, dt) {
			this.dt = dt;
			this.strength = strength;
			this.innerGear = direct ? 1 : INNER_GEAR;
			// A motor is also a generator: the faster it spins, the more it pushes back against
			// the battery. At full speed it pushes back just as hard, and no current flows.
			this.voltsPerSpeed = BATTERY / FREE_SPEED;
			this.resistance = (BATTERY * this.voltsPerSpeed) / strength; // ohms, motor and cables
			this.inertia = (strength * SPIN_UP_TIME) / FREE_SPEED;
			// The gears and shafts give a little. At full twist they bend by half a degree.
			this.stiffness = strength / 0.0087;
			const both = (this.inertia * crankInertia) / (this.inertia + crankInertia);
			this.damping = 0.3 * Math.sqrt(this.stiffness * both);

			this.magnet = 0; // 0 to 1
			this.plunger = 0; // 0: rest, 1: gear fully in
			this.plungerSpeed = 0; // m/s
			this.speed = 0; // of the motor, seen from the crank
			this.bend = 0; // of the gears and shafts, in radians
			this.torque = 0; // on the crank
			this.current = 0; // amps
			this.knock = 0; // the plunger just hit something, at this speed (m/s)
			this.ringAngle = 0;
			this.sunAngle = 0;
			this.brushAngle = 0;
		}

		// One step in time. on: is the key turned? Returns the twist on the crank.
		step(on, crankSpeed) {
			const dt = this.dt;
			this.knock = 0;
			if (!on && this.plunger === 0 && this.speed === 0) {
				this.torque = 0;
				return 0;
			}
			this.movePlunger(on);
			const gearIsIn = this.plunger > 0.7;
			const switchClosed = this.plunger > 0.97;

			this.current = switchClosed
				? (BATTERY - this.voltsPerSpeed * this.speed) / this.resistance
				: 0;
			const motorTorque = this.voltsPerSpeed * this.current;

			// The one-way clutch: it can push the crank, but the crank can never push the motor.
			this.torque = 0;
			if (gearIsIn) {
				const faster = this.speed - crankSpeed;
				this.bend = Math.max(0, this.bend + faster * dt);
				if (this.bend > 0) {
					this.torque = Math.max(0, this.stiffness * this.bend + this.damping * faster);
				}
			} else {
				this.bend = 0;
			}

			const drag = this.strength * MOTOR_DRAG;
			this.speed += ((motorTorque - this.torque - drag) / this.inertia) * dt;
			if (this.speed < 0 && !switchClosed) {
				this.speed = 0;
			}
			return this.torque;
		}

		movePlunger(on) {
			const dt = this.dt;
			this.magnet += ((on ? 1 : 0) - this.magnet) * (dt / MAGNET_DELAY);
			const force = MAGNET_FORCE * this.magnet - SPRING_FORCE;
			this.plungerSpeed += (force / PLUNGER_MASS) * dt;
			this.plunger += (this.plungerSpeed * dt) / TRAVEL;
			const end = this.plunger >= 1 ? 1 : this.plunger <= 0 ? 0 : -1;
			if (end >= 0) {
				this.plunger = end;
				const hit = Math.abs(this.plungerSpeed);
				if (hit > 0.05) {
					this.knock = hit;
					this.plungerSpeed *= -BOUNCE;
				} else {
					this.plungerSpeed = 0;
				}
			}
		}

		// The sound of the gears and brushes. How fast the teeth meet sets the notes, and how hard
		// they push sets the loudness. Both come from the motor above. How much of it a real
		// starter lets you hear is a rule of thumb.
		noise(random) {
			if (this.speed === 0) {
				return 0;
			}
			const dt = this.dt;
			const pinion = (this.speed * RING_TEETH) / PINION_TEETH;
			const rotor = pinion * this.innerGear;
			const turn = (angle, speed) => (angle + speed * dt) % TAU;
			this.ringAngle = turn(this.ringAngle, this.speed * RING_TEETH);
			this.sunAngle = turn(this.sunAngle, (rotor - pinion) * SUN_TEETH);
			this.brushAngle = turn(this.brushAngle, rotor * BRUSH_BARS);

			const push = this.torque / this.strength;
			const spin = Math.min(1, this.speed / FREE_SPEED);
			const teeth = // not a pure note: teeth bump into each other
				Math.sin(this.ringAngle) +
				0.6 * Math.sin(2 * this.ringAngle + 0.7) +
				0.35 * Math.sin(3 * this.ringAngle + 1.9) +
				0.2 * Math.sin(5 * this.ringAngle + 0.4);
			const inner = this.innerGear > 1 ? Math.sin(this.sunAngle) : 0;
			const brushes = Math.sin(this.brushAngle) * 0.5 + random.g() * 0.5;
			return (
				teeth * push * spin +
				inner * (0.05 + 0.4 * push) * spin +
				brushes * 0.12 * spin * (0.3 + push)
			);
		}
	}

	ES.Starter = Starter;
	if (typeof module !== "undefined") {
		module.exports = ES;
	}
})(typeof self !== "undefined" ? self : globalThis);
