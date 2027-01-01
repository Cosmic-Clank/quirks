// worker.js: runs the whole simulation in the background and sends back sound and
// picture data.
//
// A "worker" is a script that runs next to the page instead of inside it, so heavy
// maths here can't make the page stutter.
//
// The sound sets the pace. The speakers need 48,000 samples a second, so the page
// keeps asking for the next block of samples, and the simulation takes exactly that
// many steps. While the sound is off, a timer sets the pace instead.
//
// Messages are small objects. Their "t" says what they are: the list is at the bottom.
importScripts("config.js", "engine.js", "driveline.js", "sound.js");

(function (root) {
	"use strict";
	const ES = root.ES;
	const SAMPLE_RATE = 48000;
	let cfg; // the settings of the car being simulated
	let engine;
	let driveline;
	let sound;
	let scale = 1; // speed of time: 1 is normal, 0.05 is slow motion
	let stepsOwed = 0; // in slow motion, a fraction of a step builds up here
	let simT = 0; // simulated seconds since the start
	let load = 0; // share of one processor core the physics needs
	const previous = [0, 0]; // the last two sound samples (left, right), to blend in slow motion
	const current = [0, 0];
	let paused = false;
	const remembered = {}; // options that have to survive a change of engine
	const inputs = { pedal: 0, brake: 0, clutch: 0 };

	// Make a new car. With soft = true, parts are being swapped on a running engine, so
	// its speed, temperature and gear carry over.
	function build(newCfg, soft) {
		const oldEngine = engine;
		const oldDriveline = driveline;
		const oldSound = sound;
		cfg = ES.fixCfg(newCfg);
		engine = new ES.Engine(cfg, SAMPLE_RATE, (Math.random() * 1e9) | 0);
		driveline = new ES.Driveline(cfg, SAMPLE_RATE, engine);
		sound = new ES.Sound(cfg, SAMPLE_RATE, engine, driveline);
		engine.noDamage = !!remembered.noDamage;
		if (oldDriveline) {
			driveline.assist = oldDriveline.assist;
			driveline.auto = oldDriveline.auto;
			driveline.tractionControl = oldDriveline.tractionControl;
		}
		if (oldSound) {
			sound.mic(oldSound.mk);
			sound.user = oldSound.user;
		}
		if (oldEngine && soft && oldEngine.ignitionOn && oldEngine.speed <= 20 && oldEngine.starter) {
			engine.ignitionOn = true;
			engine.starter = true;
		}
		if (oldEngine && soft && oldEngine.ignitionOn && oldEngine.speed > 20) {
			engine.starter = oldEngine.starter && !oldEngine.running;
			engine.ignitionOn = true;
			engine.running = oldEngine.running;
			engine.sync = 20;
			engine.speed = Math.min(oldEngine.speed, cfg.redline / 9.55);
			if (oldEngine.running) {
				// The old engine may have idled too slowly for this one to keep going.
				engine.speed = Math.max(engine.speed, (cfg.idle * 1.3) / 9.55);
			}
			engine.oilTemp = oldEngine.oilTemp;
			driveline.carSpeed = oldDriveline.carSpeed;
			driveline.wheelSpeed = oldDriveline.carSpeed / cfg.tyreR;
			driveline.outputSpeed = driveline.wheelSpeed * cfg.final;
			driveline.distance = oldDriveline.distance;
			driveline.hold = oldDriveline.hold;
			const gear = Math.min(oldDriveline.gear, driveline.gearCount);
			if (driveline.manual) {
				if (oldDriveline.manual) {
					driveline.gear = driveline.wantedGear = gear;
				} else {
					driveline.gear = driveline.wantedGear =
						oldDriveline.wantedGear > 0 && oldDriveline.carSpeed > 1 ? Math.max(1, gear) : 0;
				}
				driveline.inputSpeed = driveline.outputSpeed * driveline.ratioOf(driveline.gear);
			} else {
				const wanted = oldDriveline.manual
					? oldDriveline.gear > 0 || oldDriveline.carSpeed > 1
						? 1
						: 0
					: oldDriveline.wantedGear;
				if (wanted > 0) {
					let best = 1;
					if (driveline.type !== "cvt") {
						while (
							best < driveline.gearCount &&
							driveline.outputSpeed * driveline.ratios[best - 1] * 9.55 > cfg.redline * 0.7
						) {
							best++;
						}
					}
					driveline.gear = driveline.wantedGear = driveline.activeGear = best;
				} else {
					driveline.gear = driveline.wantedGear = Math.min(wanted, 0);
					driveline.activeGear = wanted || 0;
				}
			}
		} else if (!driveline.manual) {
			driveline.wantedGear = 0;
			driveline.gear = 0;
		}
		applyInputs();
		post({
			t: "built",
			cfg,
			lay: engine.layout,
			vd: engine.displacement,
			pipes: engine.probes.map(probe => ({
				kind: probe.p.kind,
				L: probe.p.length,
				D: probe.p.diameter,
				group: probe.p.group,
				port: probe.p.port,
				n: probe.n,
				o: probe.o,
			})),
			pbN: engine.probeCount,
			tails: engine.tails.map(t => t.pan),
			cam:
				engine.camLo === engine.camHi
					? [cam(engine.camLo)]
					: [cam(engine.camLo), cam(engine.camHi)],
			tV: Array.from(engine.volumeTable.slice(0, 1440)),
			cyc: engine.cycleDegrees,
			jt: driveline.wheelInertia,
		});
	}

	// The page only needs every fourth point of the cam curves to draw them.
	const cam = c => ({
		in: Float32Array.from(c.in.filter((_, i) => i % 4 === 0)),
		ex: Float32Array.from(c.ex.filter((_, i) => i % 4 === 0)),
		ivo: c.ivo,
		ivc: c.ivc,
		evo: c.evo,
		evc: c.evc,
	});

	// One step of everything: 1/48,000 of a second.
	function one() {
		simT += 1 / SAMPLE_RATE;
		engine.step();
		driveline.step();
		sound.step();
	}

	// Fill two lists with the next samples of sound. In slow motion, every simulated step
	// is stretched over several samples, blending from one to the next.
	function fill(left, right, count) {
		if (paused) {
			for (let i = 0; i < count; i++) {
				left[i] = previous[0] *= 0.999;
				right[i] = previous[1] *= 0.999;
			}
			return;
		}
		if (scale >= 0.999) {
			for (let i = 0; i < count; i++) {
				one();
				left[i] = sound.L;
				right[i] = sound.R;
			}
			previous[0] = current[0] = sound.L;
			previous[1] = current[1] = sound.R;
			return;
		}
		for (let i = 0; i < count; i++) {
			stepsOwed += scale;
			if (stepsOwed >= 1) {
				stepsOwed -= 1;
				previous[0] = current[0];
				previous[1] = current[1];
				one();
				current[0] = sound.L;
				current[1] = sound.R;
			}
			left[i] = previous[0] + (current[0] - previous[0]) * stepsOwed;
			right[i] = previous[1] + (current[1] - previous[1]) * stepsOwed;
		}
	}

	function applyInputs() {
		driveline.pedal = inputs.pedal;
		driveline.brake = inputs.brake;
		driveline.clutch = inputs.clutch;
	}

	// Everything the page needs to draw one frame. With full = true it also gets the
	// recordings of the last engine cycle, which are bigger.
	function snapshot(full) {
		const message = {
			t: "s",
			crankAngle: engine.crankAngle,
			speed: engine.speed,
			rpm: engine.rpm,
			running: engine.running,
			ignitionOn: engine.ignitionOn,
			starter: engine.starter,
			blown: engine.blown,
			pedal: engine.pedal,
			throttle: engine.throttleTarget / engine.fullThrottleArea,
			intakePressure: engine.throttlePerCylinder ? engine.intakePressureAvg : engine.plenumPressure,
			boost: (engine.turboSpec ? engine.chargePressure : engine.plenumPressure) - 101325,
			chargeTemp: engine.chargeTemp,
			turboRpm: engine.turboSpeed * 9.55,
			exhaustTemp: engine.headerTempAvg,
			lambda: engine.lambda,
			fuelCut: engine.fuelCut,
			sparkCut: engine.sparkCut,
			limiting: engine.limiting,
			wildCamOn: engine.wildCamOn || 0,
			camShift: engine.camShift,
			knockRetard: engine.knockRetard,
			knockLevel: engine.knockLevel,
			flame: engine.flame,
			afterfireCount: engine.afterfireCount,
			oilTemp: engine.oilTemp,
			fillRatio: engine.fillNow(),
			torque: engine.outputTorqueAvg,
			gasTorque: engine.gasTorqueAvg,
			friction: engine.frictionTorque,
			airFlow: engine.airFlow,
			surge: engine.surge,
			dumpValveOpen: engine.dumpValveOpen,
			overrun: engine.overrun,
			idleTarget: engine.idleTarget,
			tractionCut: driveline.tractionCut,
			P: Array.from(engine.pressure),
			T: Array.from(engine.temp),
			sparkAdvance: Array.from(engine.sparkAdvance),
			residualShare: Array.from(engine.residualShare),
			lean: 0,
			misfires: engine.misfires | 0,
			peakPressure: Array.from(engine.peakPressure),
			meanPressure: Array.from(engine.meanPressure),
			gear: driveline.gear,
			wantedGear: driveline.wantedGear,
			activeGear: driveline.activeGear,
			inputSpeed: driveline.inputSpeed,
			outputSpeed: driveline.outputSpeed,
			wheelSpeed: driveline.wheelSpeed,
			carSpeed: driveline.carSpeed,
			distance: driveline.distance,
			acceleration: driveline.acceleration,
			slip: driveline.slip,
			tyreSlip: driveline.tyreSlip || 0,
			clutchTorque: driveline.clutchTorque + (driveline.clutchTorque2 || 0),
			clutchGrip: driveline.clutchGrip,
			clutchPedal: driveline.clutchPedalShown,
			clutchTemp: driveline.clutchTemp,
			gripA: driveline.gripA,
			gripB: driveline.gripB,
			gearA: driveline.gearA,
			gearB: driveline.gearB,
			shiftTime: driveline.shiftTime,
			lockUp: driveline.lockUp,
			fluidRatio: driveline.fluidRatio,
			pumpTorque: driveline.pumpTorque,
			turbineTorque: driveline.turbineTorque,
			ratio: driveline.ratio,
			grind: driveline.grind,
			squeal: driveline.squeal,
			tyreForce: driveline.tyreForce,
			shaftTorque: driveline.shaftTorque,
			shaftTwist: driveline.shaftTwist,
			syncing: !!driveline.syncRatio,
			clunk: driveline.clunk,
			bus: sound.bus.slice(),
			energyAvg: Object.assign({}, engine.energyAvg),
			blowerPower: engine.blowerTorque * engine.speed,
			events: driveline.events.splice(0),
			load,
			simT,
			timeScale: scale,
		};
		if (engine.event) {
			message.events.push(engine.event);
			engine.event = null;
		}

		// "Transferring" hands a list over to the page without copying it.
		const transfer = [];
		if (full) {
			message.pressureMap = engine.recording.P.slice();
			message.tempMap = engine.recording.T.slice();
			message.burntMap = engine.recording.x.slice();
			message.waves = engine.probeBuffer.slice();
			transfer.push(
				message.pressureMap.buffer,
				message.tempMap.buffer,
				message.burntMap.buffer,
				message.waves.buffer,
			);
		}
		return [message, transfer];
	}

	function post(message, transfer) {
		root.postMessage(message, transfer || []);
	}

	// The starter motor lets go as soon as the engine runs by itself.
	function releaseStarter() {
		if (engine.starter && engine.running) {
			engine.starter = false;
		}
	}

	// Simulate and return the next n samples, and keep track of how long that took.
	function makeSamples(n) {
		const left = new Float32Array(n);
		const right = new Float32Array(n);
		const startedAt = performance.now();
		lastRequest = startedAt;
		if (engine) {
			fill(left, right, n);
			releaseStarter();
		}
		const took = performance.now() - startedAt;
		load += (took / ((n / SAMPLE_RATE) * 1000) - load) * 0.05;
		return [left, right];
	}

	let dynoJob = null;
	let lastRequest = -1e9; // when the page last asked for sound
	let lastTick = performance.now();
	const sink = new Float32Array(4800); // samples nobody will hear go here

	// No sound yet, or it is switched off: keep time with a clock instead.
	setInterval(() => {
		const now = performance.now();
		const passed = Math.min(60, now - lastTick);
		lastTick = now;
		if (!engine || now - lastRequest < 300) {
			return;
		}
		const n = Math.min(4800, (passed * 48) | 0);
		fill(sink, sink, n);
		load += ((performance.now() - now) / Math.max(1, passed) - load) * 0.05;
		releaseStarter();
	}, 16);

	// The power graph: hold a fresh copy of the engine at 14 speeds in turn, flat out, and
	// measure its average twist. Same physics, as fast as the computer allows.
	function dyno(cfg, id) {
		cfg = ES.fixCfg(cfg);
		const lowRpm = Math.max(500, Math.round((cfg.redline * 0.14) / 100) * 100);
		const pointCount = 14;
		const points = [];
		let index = 0;
		dynoJob = id;
		const next = () => {
			if (dynoJob !== id) {
				return;
			}
			if (index >= pointCount) {
				post({ t: "dyno", id, done: 1, pts: points });
				return;
			}
			const rpm = lowRpm + ((cfg.redline - lowRpm) * index) / (pointCount - 1);
			const engine = new ES.Engine(cfg, SAMPLE_RATE, 7);
			const speed = rpm / 9.5493;
			engine.cfg = Object.assign({}, cfg, { redline: 99999 });
			engine.ignitionOn = true;
			engine.sync = 99;
			engine.running = true;
			engine.oilTemp = 365;
			engine.noDamage = true;
			engine.pedal = 1;
			engine.speed = speed;
			if (engine.turboSpec) {
				engine.turboSpeed = 250 / engine.turboSpec.wheelRadius;
				engine.chargePressure = engine.plenumPressure = 101325 + cfg.boostBar * 5e4;
			}
			const cycleSamples = Math.round((engine.cycleAngle / speed) * SAMPLE_RATE);
			// let it settle first, longer if a turbo has to spin up
			const warmCycles = Math.max(
				engine.turboSpec ? Math.round((SAMPLE_RATE * 0.9) / cycleSamples) : 7,
				7,
			);
			const measureCycles = 7;
			let torqueSum = 0;
			let airSum = 0;
			for (let i = 0; i < (warmCycles + measureCycles) * cycleSamples; i++) {
				engine.step();
				engine.speed = speed;
				if (i >= warmCycles * cycleSamples) {
					torqueSum += engine.netTorque;
					airSum += engine.airFlow;
				}
			}
			torqueSum /= measureCycles * cycleSamples;
			airSum /= measureCycles * cycleSamples;
			points.push({
				rpm,
				nm: torqueSum,
				hp: (torqueSum * speed) / 745.7,
				ve: airSum / ((speed / 6.2832) * engine.airPerTurn * 1.184),
				kr: engine.knockRetard,
			});
			index++;
			post({ t: "dyno", id, done: 0, pts: points });
			setTimeout(next, 0);
		};
		next();
	}

	// --- Messages from the page ---------------------------------------------------
	//   cfg    build this car            inp    pedals moved
	//   gear   pick a gear, or up/down   key    ignition on or off
	//   start  starter motor             opt    clutch help, auto shifting, ...
	//   mic    where to listen from      mix    volume of each sound source
	//   scale  speed of time             pause  stop time
	//   live   a setting that can change without rebuilding the car
	//   dyno   measure a power curve     snap   send data for the next picture
	//   port   a direct line to the audio thread, which asks for sound itself
	//   block  one block of sound, for browsers where that doesn't work
	root.onmessage = ev => {
		const m = ev.data;
		switch (m.t) {
			case "cfg":
				build(m.cfg, m.soft);
				break;
			case "inp":
				Object.assign(inputs, m.v);
				if (driveline) {
					applyInputs();
				}
				break;
			case "gear":
				if (m.up) {
					driveline.up();
				} else if (m.down) {
					driveline.down();
				} else {
					if (!driveline.manual && m.g > 0 && driveline.wantedGear <= 0) {
						driveline.wantedGear = 1;
					} else {
						driveline.request(m.g);
					}
				}
				break;
			case "key":
				engine.ignitionOn = m.on;
				if (!m.on) {
					engine.starter = false;
				}
				break;
			case "start":
				if (m.on) {
					engine.ignitionOn = true;
					if (engine.rpm < cfg.idle * 0.5) {
						engine.starter = true;
					}
				} else {
					engine.starter = false;
				}
				break;
			case "opt":
				if ("assist" in m) {
					driveline.assist = m.assist;
				}
				if ("auto" in m) {
					driveline.auto = m.auto;
				}
				if ("tc" in m) {
					driveline.tractionControl = m.tc;
				}
				if ("hold" in m) {
					driveline.hold = m.hold ? 1 : 0;
				}
				if ("noDamage" in m) {
					engine.noDamage = m.noDamage;
					remembered.noDamage = m.noDamage;
				}
				break;
			case "mic":
				sound.mic(m.k);
				break;
			case "mix":
				sound.user = Object.assign(sound.user, m.v);
				break;
			case "scale":
				scale = m.v;
				break;
			case "pause":
				paused = m.v;
				break;
			case "live":
				Object.assign(cfg, m.v);
				Object.assign(engine.cfg, m.v);
				break;
			case "dyno":
				dyno(m.cfg, m.id);
				break;
			case "block": {
				const [L, R] = makeSamples(m.n);
				post({ t: "a", L, R }, [L.buffer, R.buffer]);
				break;
			}
			case "port": {
				const port = ev.ports[0];
				port.onmessage = request => {
					const [L, R] = makeSamples(request.data.n);
					port.postMessage({ L, R }, [L.buffer, R.buffer]);
				};
				break;
			}
			case "snap": {
				const [message, transfer] = snapshot(m.full);
				post(message, transfer);
				break;
			}
		}
	};
})(typeof self !== "undefined" ? self : globalThis);
