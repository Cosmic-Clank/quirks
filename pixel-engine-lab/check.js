// check.js: makes sure the simulation still behaves. Not part of the page.
//
// Run it with: node check.js
// It checks several engines at the same time and takes about two minutes. For just one engine:
// node check.js muscle
//
// 1. Runs every engine that follows a real one flat out, and compares its power and
//    twist with the published figures, and its 0 to 100 km/h time with magazine tests.
// 2. Checks that the laws of physics hold: every joule of fuel is accounted for, as much
//    gas comes out as went in, and the tyres never push harder than their grip.
// 3. Drives every engine with every gearbox, then brakes to a stop, and makes sure it
//    neither stalls nor breaks.
const { spawn } = require("child_process");
const os = require("os");
const ES = require("./sim/config.js");
require("./sim/starter.js");
require("./sim/engine.js");
require("./sim/driveline.js");

const RATE = 48000; // steps per second
const GEARBOXES = ["manual", "dogbox", "robot", "dct", "auto", "cvt"];
const ONE_BAR = 1e5;

// Average twist and power at one engine speed, with the gas floored.
function measure(cfg, rpm) {
	const engine = new ES.Engine(cfg, RATE, 7);
	const speed = rpm / 9.5493;
	engine.cfg = Object.assign({}, cfg, { redline: 99999 }); // no rev limiter in the way
	engine.ignitionOn = true;
	engine.running = true;
	engine.sync = 99;
	engine.oilTemp = 365;
	engine.noDamage = true;
	engine.pedal = 1;
	if (engine.turboSpec) {
		engine.turboSpeed = 300 / engine.turboSpec.wheelRadius;
		engine.chargePressure = engine.plenumPressure = 101325 + cfg.boostBar * 0.8 * ONE_BAR;
	}
	const settle = (engine.turboSpec ? 1.2 : 0.5) * RATE; // let it settle before measuring
	const cycles = 8;
	const samples = Math.round((engine.cycleAngle / speed) * RATE) * cycles;
	let sum = 0;
	for (let i = 0; i < settle + samples; i++) {
		engine.speed = speed;
		engine.step();
		if (i >= settle) {
			sum += engine.netTorque;
		}
	}
	const torque = sum / samples;
	return { torque, power: (torque * speed) / 745.7 };
}

// A car with its engine idling.
function startCar(cfg) {
	const engine = new ES.Engine(cfg, RATE, 5);
	const driveline = new ES.Driveline(cfg, RATE, engine);
	const drive = seconds => {
		for (let i = 0; i < seconds * RATE; i++) {
			engine.step();
			driveline.step();
		}
	};
	driveline.brake = 1;
	if (!driveline.manual) {
		driveline.wantedGear = 0;
		driveline.gear = 0;
	}
	engine.ignitionOn = true;
	engine.starter = true;
	for (let i = 0; i < 400 && !engine.running; i++) {
		drive(0.01);
	}
	engine.starter = false;
	drive(1.2);
	return { engine, driveline, drive };
}

// Launch like a test driver: get the revs up first, then go. Change up near the redline.
function accelerate(cfg, car, seconds) {
	const { engine, driveline, drive } = car;
	driveline.request(1);
	drive(0.4);
	if (driveline.manual) {
		driveline.clutch = 1;
		const launchRpm = Math.min(cfg.redline * 0.6, 4500);
		for (let i = 0; i < 150; i++) {
			driveline.pedal = engine.rpm < launchRpm ? 1 : 0;
			drive(0.01);
		}
	} else {
		driveline.pedal = 1; // foot on the brake and the gas
		drive(1.5);
	}
	driveline.brake = 0;
	driveline.clutch = 0;
	driveline.pedal = 1;
	let timeTo100 = 0;
	for (let time = 0; time < seconds && !timeTo100; time += 0.01) {
		drive(0.01);
		if (driveline.carSpeed * 3.6 >= 100) {
			timeTo100 = time;
		}
		const inGear = driveline.gear === driveline.wantedGear;
		const geared = driveline.inputSpeed * 9.55;
		if (
			driveline.manual &&
			inGear &&
			engine.rpm > cfg.redline * 0.975 &&
			geared > cfg.redline * 0.9 &&
			driveline.gear < driveline.gearCount
		) {
			driveline.up();
		}
	}
	return timeTo100;
}

// Compare one engine with the real one it follows.
function compare(cfg) {
	let power = 0;
	let torque = 0;
	for (let share = 0.25; share <= 1.001; share += 0.05) {
		const point = measure(cfg, cfg.redline * share);
		power = Math.max(power, point.power);
		torque = Math.max(torque, point.torque);
	}
	const time = cfg.ref.t100 ? accelerate(cfg, startCar(cfg), 15).toFixed(1) : "-";
	const pair = (sim, real) => `${sim} / ${real || "-"}`.padEnd(13);
	console.log(
		cfg.name.padEnd(27) +
			pair(Math.round(power), cfg.ref.hp) +
			pair(Math.round(torque), cfg.ref.nm) +
			pair(time, cfg.ref.t100),
	);
}

// Do the books balance? Hold the engine flat out at one speed for a while and add up
// everything that goes in and comes out.
function checkPhysics(cfg) {
	const engine = new ES.Engine(cfg, RATE, 7);
	const speed = (cfg.redline * 0.65) / 9.5493;
	engine.cfg = Object.assign({}, cfg, { redline: 99999 });
	engine.ignitionOn = true;
	engine.running = true;
	engine.sync = 99;
	engine.oilTemp = 365;
	engine.noDamage = true;
	engine.pedal = 1;

	// The engine empties its energy counters 1,500 times a second. Listen in on that.
	const total = { fuel: 0, ind: 0, wall: 0, exh: 0, unb: 0, blowby: 0 };
	const original = engine.averageEnergy;
	let counting = false;
	engine.averageEnergy = function (rpm, dt) {
		for (const key in total) {
			total[key] += counting ? this.energy[key] : 0;
		}
		original.call(this, rpm, dt);
	};
	// Turbos take a while to settle.
	const settle = (cfg.boost === "turbo" ? 4 : 1.5) * RATE;
	// whole engine cycles only, or a bang at the very end would count half
	const cycle = Math.round((engine.cycleAngle / speed) * RATE);
	const samples = Math.round(((cfg.boost === "turbo" ? 4 : 1) * RATE) / cycle) * cycle;
	let gasIn = 0;
	let gasOut = 0;
	for (let i = 0; i < settle + samples; i++) {
		counting = i >= settle;
		engine.speed = speed;
		engine.step();
		if (counting) {
			gasIn += engine.airFlow / RATE;
			for (const tail of engine.tails) {
				gasOut += tail.lastFlow / RATE;
			}
		}
	}
	gasIn += total.fuel / ES.K.LHV;
	const accounted = total.ind + total.wall + total.exh + total.unb + total.blowby;
	const energy = (accounted / total.fuel) * 100;
	const gas = (gasOut / gasIn) * 100;

	// Floor it without traction control and watch the tyres.
	const car = startCar(cfg);
	car.driveline.tractionControl = false;
	car.driveline.request(1);
	car.driveline.brake = 0;
	car.driveline.pedal = 1;
	let grip = 0;
	for (let i = 0; i < 3 * RATE; i++) {
		car.engine.step();
		const limit = cfg.mu * car.driveline.drivenLoad();
		car.driveline.step();
		grip = Math.max(grip, (Math.abs(car.driveline.tyreForce) / limit) * 100);
	}

	const fine = Math.abs(energy - 100) < 1.5 && Math.abs(gas - 99) < 4 && grip < 101;
	console.log(
		`  ${fine ? "ok" : "PROBLEM"}  ${cfg.name}: energy ${energy.toFixed(1)}%, ` +
			`gas out / in ${gas.toFixed(1)}%, most grip used ${grip.toFixed(0)}%`,
	);
	if (!fine) {
		process.exitCode = 1;
	}
}

// Drive and stop with every gearbox.
function tryGearboxes(id) {
	for (const box of GEARBOXES) {
		const cfg = ES.fixCfg(Object.assign({}, ES.PRESETS[id], { box }));
		const car = startCar(cfg);
		accelerate(cfg, car, 3);
		const moved = car.driveline.distance;
		car.driveline.pedal = 0;
		car.driveline.brake = 1;
		car.drive(4);
		if (!(moved > 1) || !car.engine.running || !Number.isFinite(car.engine.rpm)) {
			console.log(`PROBLEM: ${id} with ${box}: moved ${moved} m, ${car.engine.rpm} rpm`);
			process.exitCode = 1;
		}
	}
}

function checkOne(id) {
	const cfg = ES.fixCfg(ES.PRESETS[id]);
	if (cfg.ref) {
		compare(cfg);
	}
	checkPhysics(cfg);
	tryGearboxes(id);
}

// Start this same script once per engine, on most of the processor's cores.
function checkAll() {
	console.log("Engine                     power (hp)   twist (N·m)  0-100 km/h (s)");
	console.log("                           sim / real   sim / real   sim / real");
	const waiting = ES.PRESET_ORDER.slice();
	let running = 0;
	let problems = 0;
	const startNext = () => {
		if (!waiting.length) {
			if (!running) {
				console.log(
					problems
						? problems + " engines had problems."
						: "Every engine drives and stops with every gearbox.",
				);
			}
			return;
		}
		running++;
		const job = spawn(process.execPath, [__filename, waiting.shift()], { stdio: "inherit" });
		job.on("exit", code => {
			running--;
			if (code) {
				problems++;
			}
			startNext();
		});
	};
	const atOnce = Math.max(1, Math.floor(os.cpus().length * 0.7));
	for (let i = 0; i < atOnce; i++) {
		startNext();
	}
}

const chosen = process.argv[2];
if (chosen) {
	checkOne(chosen);
} else {
	checkAll();
}
