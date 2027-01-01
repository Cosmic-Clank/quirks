// engine.js: the engine itself.
//
// One call to step() moves time on by one sound sample, 1/48,000 of a second. The same
// numbers turn the crank, draw the picture and make the sound.
//
// The three big ideas:
// - Each cylinder is a pocket of gas with a mass, a temperature and a mix of fresh air,
//   fuel and burnt gas. We count its energy: pushing the piston costs some, the walls
//   soak some up, burning fuel adds some, and gas through the valves carries some along.
// - Each pipe carries a pressure wave in each direction, like an echo in a corridor.
//   Strong waves travel faster than weak ones, so loud pulses sharpen into shocks by the
//   time they reach the tailpipe, as they do in real exhausts.
// - A valve joins the two. The flow through it has to agree with the gas on both sides
//   at the same instant. That gives an equation with an exact answer (flowIntoPipe and
//   flowFromPipe), which is why header length, cam timing and mufflers really matter.
//
// Units are plain physics ones: metres, kilograms, seconds, pascals (100,000 = 1 bar),
// kelvin (273 = freezing), joules, and radians per second for turning.
(function (root) {
	"use strict";
	const ES = (root.ES = root.ES || {});
	const R = 287; // gas constant of air: pressure = mass * R * temperature / volume
	const P0 = 101325; // pressure of the air outside
	const T0 = 298; // temperature of the air outside, 25°C
	const CP = 1005; // energy to warm 1 kg of air by 1 degree
	const LHV = 43.5e6; // energy in 1 kg of fuel
	const TAU = Math.PI * 2; // one full turn, in radians
	const DEG = Math.PI / 180; // multiply degrees by this to get radians
	const AFR = { otto: 14.6, diesel: 14.5 }; // kg of air needed to burn 1 kg of fuel

	// When the crank starts turning, the engine computer doesn't know where it is. It needs about
	// one turn to find the gap in a toothed wheel, and another to tell the strokes apart. Only
	// then can it light the fuel. Old engines need about as long to fill up with fuel and air.
	const SYNC_ANGLE = 2 * TAU;

	const BLOWER_INLET_VOLUME = 2e-3; // m³ between the throttle and the supercharger

	// Hot gas takes more energy to warm further: CVA + CVB * temperature, per kg and degree.
	// uOf turns a temperature into energy per kg, and Tof goes back.
	const CVA = 680;
	const CVB = 0.2;
	const uOf = T => (CVA + 0.5 * CVB * T) * T;
	const Tof = u => (Math.sqrt(CVA * CVA + 2 * CVB * u) - CVA) / CVB;
	const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
	const mod = (a, b) => ((a % b) + b) % b;
	ES.K = { R, P0, T0, LHV };

	// Random numbers from a seed, so the same engine always behaves the same way.
	// u() gives 0 to 1. g() gives a bell curve around 0.
	function Rng(s) {
		this.s = s >>> 0 || 1;
	}
	Rng.prototype.u = function () {
		let x = this.s;
		x ^= x << 13;
		x >>>= 0;
		x ^= x >>> 17;
		x ^= x << 5;
		this.s = x >>> 0;
		return this.s / 4294967296;
	};
	Rng.prototype.g = function () {
		return (this.u() + this.u() + this.u() + this.u() - 2) * 1.732;
	};
	ES.Rng = Rng;

	// --- Pipes ---------------------------------------------------------------------
	// A pipe is two lists of past pressures, one for the wave going forward and one for the
	// wave going backward. To know what arrives at the far end now, look up what was sent
	// in a little while ago: the time sound needs to travel the length of the pipe.
	//
	// A pipe resists flow: pressure = impedance * flow. Admittance is 1 / impedance.
	const PIPE_COOLING = 45; // heat through the pipe wall to the air outside, W per m² and degree
	const PIPE_FRICTION = 0.025; // Darcy friction factor of slightly rough steel tube
	const BUF = 2048; // how many past samples to remember
	const MSK = BUF - 1; // "n & MSK" wraps around at the end of the list
	class Pipe {
		constructor(name, L, D, fs, o = {}) {
			this.name = name;
			this.length = Math.max(0.03, L);
			this.diameter = D;
			this.fs = fs;
			this.area = (Math.PI / 4) * D * D;
			this.forward = new Float64Array(BUF);
			this.backward = new Float64Array(BUF);
			this.damping = o.damp == null ? 0.12 : o.damp; // treble loss per trip (rises for packed mufflers)
			this.gain = o.gain == null ? 0.985 : o.gain; // overall loss per trip
			this.steepen = o.nl == null ? 1 : o.nl; // wave steepening on or off
			this.smoothForward = 0;
			this.smoothBackward = 0;
			this.meanForward = 0;
			this.meanBackward = 0;
			this.meanReflected = 0;
			this.arrivedAtEnd = 0;
			this.arrivedAtStart = 0;
			this.sentFromStart = 0;
			this.sentFromEnd = 0;
			this.temp = o.T || T0;
			this.startAt = 0; // metres of pipe between the valves and here
			this.shockGain = 0;
			this.coolingLength = 5;
			this.kind = o.kind || "pipe";
			this.group = o.group || 0;
			this.port = o.port == null ? -1 : o.port;
			this.setTemp(this.temp);
			this.delay = this.targetDelay;
			this.impedance = this.targetImpedance;
			this.admittance = 1 / this.impedance;
		}

		setTemp(T) {
			this.temp = T;
			this.soundSpeed = Math.sqrt(1.36 * R * T);
			this.targetImpedance = this.soundSpeed / this.area;
			const density = P0 / (R * T);
			this.rubbing =
				(0.25 * PIPE_FRICTION * this.length) / (this.diameter * density * this.area * this.area);
			this.targetDelay = clamp((this.length / this.soundSpeed) * this.fs, 1.05, BUF - 8);
		}

		// What arrives at each end now.
		read(sample) {
			this.delay += (this.targetDelay - this.delay) * 0.002;
			if (this.impedance !== this.targetImpedance) {
				this.impedance += (this.targetImpedance - this.impedance) * 0.004;
				this.admittance = 1 / this.impedance;
			}
			const delay = this.delay;
			let wave;
			if (this.steepen) {
				// strong waves run faster: speed = c(1 + 0.86 p/p0)
				wave = tap(this.forward, sample, delay);
				let stretched = delay / (1 + clamp(wave * 8.49e-6, -0.25, 0.9));
				wave = tap(this.forward, sample, stretched < 1 ? 1 : stretched);
				stretched = delay / (1 + clamp(wave * 8.49e-6, -0.25, 0.9));
				wave = tap(this.forward, sample, stretched < 1 ? 1 : stretched);
				// A shock loses energy but never gas. Whatever this stretching adds or removes
				// on average is put back, so that as much gas comes out as went in.
				this.shockGain += (wave - tap(this.forward, sample, delay) - this.shockGain) * 0.001;
				wave -= this.shockGain;
			} else {
				wave = tap(this.forward, sample, delay);
			}
			this.smoothForward += (wave - this.smoothForward) * (1 - this.damping);
			this.meanForward += (this.smoothForward - this.meanForward) * 0.0015;
			this.arrivedAtEnd = this.meanForward + (this.smoothForward - this.meanForward) * this.gain; // losses act on the waves, not on the steady flow
			wave = tap(this.backward, sample, delay);
			this.smoothBackward += (wave - this.smoothBackward) * (1 - this.damping);
			this.meanBackward += (this.smoothBackward - this.meanBackward) * 0.0015;
			this.arrivedAtStart =
				this.meanBackward + (this.smoothBackward - this.meanBackward) * this.gain;
			// Gas rubs along the wall. The pressure lost that way grows with the square of the
			// flow (Darcy and Weisbach's formula). Half is taken from each wave.
			const flow = (this.smoothForward - this.smoothBackward) * this.admittance;
			const drop = clamp(this.rubbing * flow * Math.abs(flow), -2e4, 2e4);
			this.arrivedAtEnd -= drop;
			this.arrivedAtStart += drop;
		}

		write(sample) {
			this.forward[sample & MSK] = this.sentFromStart;
			this.backward[sample & MSK] = this.sentFromEnd;
		}

		// Pressure above the air outside, somewhere along the pipe (0 = start, 1 = end).
		probe(sample, fraction) {
			const delay = this.delay;
			return (
				tap(this.forward, sample, 1 + fraction * (delay - 1)) +
				tap(this.backward, sample, 1 + (1 - fraction) * (delay - 1))
			);
		}
	}

	// Look up a value some samples ago. Delays are rarely whole numbers, so blend two.
	function tap(buffer, sample, delay) {
		const whole = delay | 0;
		const part = delay - whole;
		const newer = buffer[(sample - whole) & MSK];
		return newer + (buffer[(sample - whole - 1) & MSK] - newer) * part;
	}

	// A place where pipe ends meet. end: [pipe, 0|1] with 0 = start of pipe, 1 = far end.
	class Node {
		constructor(ends, o = {}) {
			this.pipes = ends.map(e => e[0]);
			this.ends = ends.map(e => e[1]);
			this.count = ends.length;
			this.source = 0;
			this.resistance = o.zeta || 0;
			this.flowAvg = 0;
			this.upstreamCount = o.up == null ? 1 : o.up;
			this.reflectLoss = this.upstreamCount > 1 ? 0.6 : 1;
		}

		step() {
			const pipes = this.pipes;
			const ends = this.ends;
			const count = this.count;
			let waveSum = 0;
			let admittanceSum = 0;
			let upstreamAdmittance = 0;
			for (let i = 0; i < count; i++) {
				const pipe = pipes[i];
				const wave = ends[i] ? pipe.arrivedAtEnd : pipe.arrivedAtStart;
				waveSum += 2 * pipe.admittance * wave;
				admittanceSum += pipe.admittance;
				if (i < this.upstreamCount) {
					upstreamAdmittance += pipe.admittance;
				}
			}
			let pressureDrop = 0;
			if (this.resistance) {
				pressureDrop = this.resistance * this.flowAvg * Math.abs(this.flowAvg);
				pressureDrop = clamp(pressureDrop, -6e4, 6e4);
				waveSum -= upstreamAdmittance * pressureDrop;
			}
			const pressure = (waveSum + this.source) / admittanceSum;
			let flow = 0;
			for (let i = 0; i < count; i++) {
				const pipe = pipes[i];
				const endPressure = pressure + (i < this.upstreamCount ? pressureDrop : 0);
				if (ends[i]) {
					const arriving = pipe.arrivedAtEnd;
					const reflected = endPressure - arriving;
					if (this.reflectLoss < 1) {
						pipe.meanReflected += (reflected - pipe.meanReflected) * 0.0015;
						pipe.sentFromEnd =
							pipe.meanReflected + (reflected - pipe.meanReflected) * this.reflectLoss;
					} else {
						pipe.sentFromEnd = reflected;
					}
					if (i < this.upstreamCount) {
						flow += (arriving - pipe.sentFromEnd) * pipe.admittance;
					}
				} else {
					pipe.sentFromStart = endPressure - pipe.arrivedAtStart;
				}
			}
			this.flowAvg += (flow - this.flowAvg) * 0.004;
			this.source = 0;
			this.pressure = pressure;
		}
	}
	// Open end: most of the wave turns back upside down, the rest becomes sound.
	class Tail {
		constructor(pipe, pan, o = {}) {
			this.pipe = pipe;
			this.pan = pan;
			this.smoothWave = 0;
			this.lastFlow = 0;
			this.sound = 0;
			this.smoothNoise = 0;
			this.atStart = !!o.start;
			this.flowAvg = 0;
		}

		step(noise) {
			const pipe = this.pipe;
			const wave = this.atStart ? pipe.arrivedAtStart : pipe.arrivedAtEnd;
			const cutoff = (0.32 * pipe.soundSpeed) / pipe.diameter; // where the opening stops reflecting
			const smoothing = 1 - Math.exp((-TAU * cutoff) / pipe.fs);
			this.smoothWave += (wave - this.smoothWave) * (smoothing > 0.95 ? 0.95 : smoothing);
			const mach = clamp((Math.abs(this.flowAvg) * pipe.impedance) / 1.36e5, 0, 0.6);
			const reflected = -(0.97 - 0.5 * mach) * this.smoothWave;
			if (this.atStart) {
				pipe.sentFromStart = reflected;
			} else {
				pipe.sentFromEnd = reflected;
			}
			const flow = (wave - reflected) * pipe.admittance;
			this.flowAvg += (flow - this.flowAvg) * 0.002;
			// jet noise: turbulence grows steeply with flow speed
			const machNow = (flow * pipe.impedance) / 1.36e5; // Mach number
			this.smoothNoise += (noise - this.smoothNoise) * 0.45;
			const jet = this.smoothNoise * machNow * Math.abs(machNow) * pipe.area * 1.5e5;
			this.sound = (flow - this.lastFlow) * pipe.fs + jet;
			this.lastFlow = flow;
			return this.sound;
		}
	}

	// --- Where a valve meets a pipe --------------------------------------------------
	// Gas flows from high to low pressure, faster the bigger the difference, until it
	// reaches the speed of sound in the gap. From then on it is "choked": lowering the
	// pressure on the far side changes nothing. Meanwhile the flow itself changes the
	// pressure at the end of the pipe. Together that makes one quadratic equation.
	//
	// opening = area of the gap / sqrt(R * temperature). Both functions return the flow,
	// and leave the pressure at the end of the pipe in _p.
	let _p = 0;

	// While gas flows into a closed space, the pressure in there rises and pushes back. If a
	// pipe only feels that one step later, the push always comes a little late, like pushing a
	// swing at just the right moment. Then waves that should fade keep ringing forever. So we
	// count half a step of that push as extra resistance at the end of the pipe.
	const pushBack = (temp, volume, dt) => (0.5 * 1.4 * R * temp * dt) / volume;

	function flowIntoPipe(fromPressure, pipePressure, impedance, opening) {
		const KC = impedance * opening;
		const chokedFlow = 0.7071 * opening * fromPressure;
		if (pipePressure + impedance * chokedFlow <= 0.5 * fromPressure) {
			_p = pipePressure + impedance * chokedFlow;
			return chokedFlow;
		}
		const q = KC * KC;
		const b = pipePressure + q * fromPressure;
		const a = 1 + 2 * q;
		const d = b * b - a * pipePressure * pipePressure;
		_p = d > 0 ? (b + Math.sqrt(d)) / a : pipePressure;
		if (_p > fromPressure) {
			_p = fromPressure;
		}
		return (_p - pipePressure) / impedance;
	}
	function flowFromPipe(pipePressure, impedance, toPressure, opening) {
		const chokedPressure = pipePressure / (1 + 0.7071 * opening * impedance);
		if (chokedPressure > 2 * toPressure) {
			_p = chokedPressure;
			return 0.7071 * opening * chokedPressure;
		}
		const h = opening * opening * toPressure * impedance;
		const flow =
			Math.sqrt(h * h + 2 * opening * opening * toPressure * (pipePressure - toPressure)) - h;
		_p = pipePressure - impedance * flow;
		return flow;
	}

	// The simple case: a hole between two volumes, with no pipe involved.
	function orifice(fromPressure, toPressure, opening) {
		const lowSide = toPressure < 0.5 * fromPressure ? 0.5 * fromPressure : toPressure;
		return opening * Math.sqrt(2 * lowSide * (fromPressure - lowSide));
	}

	// --- Engine --------------------------------------------------------------------
	const MAX_ROD_STRESS = 4e6; // where connecting rods let go, in newtons per m² of bore
	const MAX_SEAL_SPEED = 58; // where rotor tip seals give up, m/s
	const BLOWBY_AREA = 4.5e-6; // gap in the piston rings, m² per metre of bore
	// The lowest note a round chamber rings at, sloshing side to side, in radians per second
	// for a speed of sound of 1 m/s and a bore of 1 m.
	const KNOCK_MODE = 3.68;
	const NL = 1440; // points per cycle in the look-up tables

	// Lists such as gasMass and temp have one number per cylinder.
	// "Phase" is where a cylinder is in its cycle. 0 is the top of the bang stroke.
	class Engine {
		constructor(cfg, fs, seed) {
			this.cfg = cfg;
			this.fs = fs;
			this.dt = 1 / fs;
			this.random = new Rng(seed || 12345);
			const lay = (this.layout = ES.buildLayout(cfg.layout, cfg.bank));
			this.cylinderCount = lay.n;
			this.cycleAngle = lay.cycle * DEG;
			this.cycleDegrees = lay.cycle;
			this.wankel = lay.family === "wankel";
			this.diesel = cfg.kind === "diesel";
			this.displacement = ES.displacement(cfg, lay); // of all cylinders together
			this.cylinderVolume = this.wankel
				? this.displacement / lay.slices
				: this.displacement / this.cylinderCount;
			this.airPerTurn = this.wankel ? this.displacement : this.displacement / 2; // air swept per turn
			this.inertia = cfg.inertia;
			this.turningInertia = cfg.inertia;
			this.tables();
			this.buildIntake();
			this.buildExhaust();
			const n = this.cylinderCount;
			for (const k of [
				"gasMass",
				"airMass",
				"fuelMass",
				"burntMass",
				"temp",
				"pressure",
				"volume",
				"phase",
				"backflowMass",
				"burnDelay",
				"burnStart",
				"burnDuration",
				"burnFuel",
				"burnedShare",
				"knockProgress",
				"sealedPressure",
				"sealedVolume",
				"sealedTemp",
				"wallHeat",
				"pressureStep",
				"knockRing",
				"exhaustFlow",
				"intakeFlow",
				"peakSoFar",
				"peakPressure",
				"usualBurn",
				"premixedShare",
				"backflowTemp",
				"portTemp",
				"sparkAdvance",
				"meanPressure",
				"cycleWork",
				"trappedAir",
				"burnQuality",
				"residualShare",
			]) {
				this[k] = new Float64Array(n);
			}
			this.fireState = new Uint8Array(n); // 0 waiting, 1 burning, 2 burnt
			this.hasKnocked = new Float64Array(n);
			this.crankAngle = this.wankel ? 1.1 : 0.9;
			this.speed = 0;
			this.sampleCount = 0;
			for (let i = 0; i < n; i++) {
				this.temp[i] = 330;
				const ph = mod(this.crankAngle - lay.cyl[i].fire * DEG, this.cycleAngle);
				this.phase[i] = ph;
				const V = this.volumeAt(ph);
				this.volume[i] = V;
				this.gasMass[i] = (P0 * V) / (R * 330);
				this.airMass[i] = this.gasMass[i];
				this.pressure[i] = P0;
				this.sparkAdvance[i] = 20;
				this.burnQuality[i] = 1;
			}
			// plenum etc
			this.plenumPressure = P0;
			this.plenumTemp = T0;
			this.blowerInletPressure = P0;
			this.chargePressure = P0;
			this.chargeTemp = T0;
			this.compressorFlow = 0;
			this.turboSpeed = 0;
			this.wastegate = 0;
			this.boosterAngle = 0;
			this.dumpValveOpen = 0;
			this.turbineInletPressure = P0;
			this.surge = 0;
			// controls
			this.pedal = 0;
			this.ignitionOn = false;
			this.starter = false;
			this.running = false;
			this.gasWasPressed = false; // since it started
			this.rpmTrend = 0;
			this.lastRpm = 0;
			this.rpm = 0;
			this.smoothRpm = 0;
			this.throttleTarget = 0;
			this.throttleArea = 0;
			this.idlePressure = clamp(0.3 + 0.0035 * Math.max(0, cfg.ivo + cfg.evc), 0.3, 0.6);
			this.fuelCut = 0;
			this.sparkCut = 0;
			this.limiting = 0;
			this.knockRetard = 0;
			this.camShift = 0;
			this.lambda = 1;
			this.sync = 0;
			this.oilTemp = 330; // oil and coolant share one temperature here
			this.wallTemp = 400; // inside of the cylinders
			this.dieselFuel = 0;
			this.governorTrim = 0;
			this.sparkIdle = 0;
			this.sparkPull = 0; // degrees taken off by the traction control
			this.torqueTrim = 1;
			this.cutTimer = 0;
			this.exhaustFuel = 0;
			this.exhaustAir = 0;
			this.afterfire = 0;
			this.afterfireTime = 0;
			this.afterfireDuration = 1;
			this.afterfireHeat = 0;
			this.afterfireJoint = null;
			this.flame = 0;
			this.afterfireCount = 0;
			this.blown = 0;
			this.damage = 0;
			// running averages (watts)
			this.energy = {
				fuel: 0,
				wall: 0,
				exh: 0,
				fric: 0,
				pump: 0,
				brake: 0,
				ind: 0,
				unb: 0,
				blowby: 0,
			};
			this.energyAvg = {
				fuel: 0,
				wall: 0,
				exh: 0,
				fric: 0,
				pump: 0,
				brake: 0,
				ind: 0,
				unb: 0,
				blowby: 0,
				blower: 0,
			};
			this.netTorque = 0;
			this.gasTorqueAvg = 0;
			this.outputTorqueAvg = 0;
			this.peakPressureAvg = 0;
			this.airFlow = 0;
			this.intakePressureAvg = P0;
			this.headerTempAvg = 400;
			this.knockLevel = 0;
			// sound taps
			this.soundLeft = 0;
			this.soundRight = 0;
			this.soundIntake = 0;
			this.soundBlock = 0;
			this.soundTurbo = 0;
			this.soundDumpValve = 0;
			this.click = 0;
			this.recording = {
				P: new Float32Array(n * 360),
				T: new Float32Array(n * 360),
				x: new Float32Array(n * 360),
				intakeSpeed: new Float32Array(n * 360), // of the gas, in m/s. Above 0: into the cylinder
				exhaustSpeed: new Float32Array(n * 360), // above 0: out of the cylinder
				bin: new Int32Array(n).fill(-1),
			};
			this.buildProbes();
			this.fitStarter();
			this.step = this.step.bind(this);
		}

		// Look-up tables for chamber volume, valve openings and wall area against crank angle.
		tables() {
			const cfg = this.cfg;
			const D = this.cycleDegrees;
			const turnDegrees = D / 2;
			const strokeDegrees = D / 4;
			const N = NL + 2;
			const volume = (this.volumeTable = new Float64Array(N));
			const volumeSlope = (this.volumeSlopeTable = new Float64Array(N));
			const wallArea = (this.wallAreaTable = new Float64Array(N));
			const pistonSpeed = (this.pistonSpeedTable = new Float64Array(N));
			const pistonInertia = (this.pistonInertiaTable = new Float64Array(N));
			const clearance = this.cylinderVolume / (cfg.cr - 1);
			const crankRadius = cfg.stroke / 2000;
			const rodLength = cfg.rod / 1000;
			const B = cfg.bore / 1000;
			const pistonArea = (Math.PI / 4) * B * B;
			const pistonPos = a =>
				crankRadius * (1 - Math.cos(a)) +
				rodLength -
				Math.sqrt(rodLength * rodLength - crankRadius * crankRadius * Math.sin(a) ** 2);
			for (let i = 0; i < N; i++) {
				const ph = (i / NL) * D * DEG;
				if (this.wankel) {
					const k = 2 / 3;
					volume[i] = clearance + (this.cylinderVolume / 2) * (1 - Math.cos(k * ph));
					volumeSlope[i] = (this.cylinderVolume / 2) * k * Math.sin(k * ph);
					const Rr = B;
					const w = rodLength;
					wallArea[i] = 1.9 * ((2 * volume[i]) / w + Rr * 1.73 * w * 2);
				} else {
					const h = 1e-4;
					const x = pistonPos(ph);
					const x1 = (pistonPos(ph + h) - pistonPos(ph - h)) / (2 * h);
					const x2 = (pistonPos(ph + h) - 2 * x + pistonPos(ph - h)) / (h * h);
					volume[i] = clearance + pistonArea * x;
					volumeSlope[i] = pistonArea * x1;
					wallArea[i] = 2.25 * pistonArea + Math.PI * B * (x + clearance / pistonArea);
					pistonSpeed[i] = x1 * x1;
					pistonInertia[i] = x1 * x2;
				}
			}
			this.stroke = cfg.stroke / 1000;
			this.boreMetres = B;
			// cam profiles: effective flow area against cycle angle
			const valveProfile = (a, b, lift, d, nv, amax) => {
				const t = new Float64Array(N);
				for (let i = 0; i < N; i++) {
					const ph = (i / NL) * D;
					let x = (ph - a) / (b - a);
					if (x < 0) {
						x = (ph + D - a) / (b - a);
					}
					if (x > 1 && ph - D >= a) {
						x = (ph - D - a) / (b - a);
					}
					if (x <= 0 || x >= 1) {
						continue;
					}
					if (this.wankel) {
						const ramp = (Math.min(x, 1 - x) * (b - a)) / 55;
						t[i] = amax * Math.min(1, ramp) * cfg.flow;
						continue;
					}
					const L = (lift * Math.pow(1 - Math.pow(Math.abs(2 * x - 1), 2.6), 2.3)) / 1000;
					const Av = (Math.PI / 4) * d * d * 1e-6;
					const ld = L / (d / 1000);
					t[i] = nv * Av * amax * cfg.flow * Math.tanh((2.45 * ld) / amax);
				}
				return t;
			};
			const evo = k => strokeDegrees - k.evo;
			const evc = k => turnDegrees + k.evc;
			const ivo = k => turnDegrees - k.ivo;
			const ivc = k => 3 * strokeDegrees + k.ivc;
			const intakeCurtain = this.wankel
				? 1.0e-3 * (this.cylinderVolume / 654e-6) * 1.04
				: cfg.nIn > 1
					? 0.72
					: 0.66;
			const exhaustCurtain = this.wankel ? 0.62e-3 * (this.cylinderVolume / 654e-6) : 0.68;
			const makeCam = k => ({
				in: valveProfile(ivo(k), ivc(k), k.liftIn, cfg.dIn, cfg.nIn, intakeCurtain),
				ex: valveProfile(evo(k), evc(k), k.liftEx, cfg.dEx, cfg.nEx, exhaustCurtain),
				ivc: ivc(k),
				evo: evo(k),
				ivo: ivo(k),
				evc: evc(k),
			});
			this.camLo = makeCam(cfg);
			this.camHi =
				cfg.vtec && !this.wankel
					? makeCam(
							Object.assign(
								{},
								cfg,
								cfg.camHi || {
									liftIn: cfg.liftIn * 1.35,
									liftEx: cfg.liftEx * 1.35,
									ivo: cfg.ivo + 20,
									ivc: cfg.ivc + 20,
									evo: cfg.evo + 16,
									evc: cfg.evc + 16,
								},
							),
						)
					: this.camLo;
		}

		volumeAt(ph) {
			const x = (ph / this.cycleAngle) * NL;
			const i = x | 0;
			return this.volumeTable[i] + (this.volumeTable[i + 1] - this.volumeTable[i]) * (x - i);
		}

		buildIntake() {
			const cfg = this.cfg;
			const fs = this.fs;
			const portCount = this.layout.ports;
			this.throttlePerCylinder = cfg.intake === "itb";
			this.runners = [];
			for (let i = 0; i < portCount; i++) {
				this.runners.push(
					new Pipe(
						"runner",
						(cfg.runnerL / 1000) * (1 + 0.02 * (((i * 7) % 3) - 1)) + 0.06,
						cfg.runnerD / 1000,
						fs,
						{ damp: 0.16, gain: 1, nl: 0, T: 310, kind: "runner", port: i },
					),
				);
			}
			this.fullThrottleArea = (Math.PI / 4) * (cfg.throttleD / 1000) ** 2;
			this.plenumVolume = Math.max(0.4, cfg.plenum) * 1e-3;
			this.snorkel = this.throttlePerCylinder
				? null
				: new Pipe("snorkel", 0.45, (cfg.throttleD / 1000) * 1.1, fs, {
						damp: 0.2,
						gain: 0.99,
						nl: 0,
						kind: "snorkel",
					});
			this.mouth = this.throttlePerCylinder ? null : new Tail(this.snorkel, 0, { start: true });
			this.throttleFlows = new Float64Array(portCount);
		}

		buildExhaust() {
			const cfg = this.cfg;
			const fs = this.fs;
			const layout = this.layout;
			const pipes = (this.pipes = []);
			const joints = (this.nodes = []);
			const tails = (this.tails = []);
			const add = (...a) => {
				const p = new Pipe(...a);
				pipes.push(p);
				return p;
			};
			const headerWidth = cfg.primD / 1000;
			const pipeWidth = cfg.pipeD / 1000;
			this.headers = [];
			for (let i = 0; i < layout.ports; i++) {
				const cy = layout.cyl[this.wankel ? i * 3 : i];
				let k = 1 + 0.035 * (((i * 5) % 4) / 1.5 - 1);
				if (cfg.uel) {
					const odd = layout.family === "flat" ? cy.side : i % 2;
					if (odd) {
						k *= 1 + 1.1 * cfg.uel;
					}
				}
				this.headers.push(
					add("primary", (cfg.primL / 1000) * k + 0.07, headerWidth, fs, {
						T: 420,
						kind: "primary",
						port: i,
						group: cy.side,
						damp: 0.16,
						gain: 0.95,
					}),
				);
			}
			this.collectorJoints = [];
			const muffler = (p, grp) => {
				// returns the last pipe of the chain
				let last = p;
				const addSection = (L, Dm, o) => {
					const q = add(
						"muffler",
						L,
						Dm,
						fs,
						Object.assign({ kind: "muffler", group: grp, T: 400, nl: 0 }, o),
					);
					joints.push(
						new Node(
							[
								[last, 1],
								[q, 0],
							],
							{
								zeta: o.z
									? (0.5 * o.z) / (0.5 * ((Math.PI / 4) * p.diameter * p.diameter) ** 2)
									: 0,
							},
						),
					);
					last = q;
				};
				const d = p.diameter;
				if (cfg.muffler === "glasspack") {
					addSection(0.45, d * 1.4, { damp: 0.55, gain: 0.94, z: 1.0 });
				} else if (cfg.muffler === "chambered") {
					addSection(0.3, d * 2.3, { damp: 0.28, gain: 0.96, z: 2.2 });
					addSection(0.1, d, { damp: 0.1, gain: 0.99 });
					addSection(0.19, d * 2.3, { damp: 0.28, gain: 0.96 });
				} else if (cfg.muffler === "stock") {
					addSection(0.35, d * 1.5, { damp: 0.62, gain: 0.94, z: 1.5 });
					addSection(0.3, d, { damp: 0.1, gain: 0.99 });
					addSection(0.36, d * 2.9, { damp: 0.45, gain: 0.95, z: 2.5 });
					addSection(0.16, d * 0.85, { damp: 0.1, gain: 0.99 });
					addSection(0.24, d * 2.9, { damp: 0.45, gain: 0.95 });
				}
				return last;
			};
			const finish = (p, pan, grp, len) => {
				const m = muffler(p, grp);
				let t = m;
				if (m !== p) {
					t = add("tailpipe", Math.max(0.12, len * 0.18), p.diameter * 1.02, fs, {
						kind: "tail",
						group: grp,
						T: 420,
					});
					joints.push(
						new Node([
							[m, 1],
							[t, 0],
						]),
					);
				}
				tails.push(new Tail(t, pan));
			};
			if (cfg.header === "stacks" && cfg.boost !== "turbo") {
				const stackCount = this.headers.length;
				this.headers.forEach((p, i) =>
					finish(
						p,
						stackCount === 1
							? 0
							: layout.family === "radial" ||
								  this.wankel ||
								  layout.groups.length === 1 ||
								  stackCount === 2
								? ((i / (stackCount - 1)) * 2 - 1) * 0.6
								: layout.cyl[i].side
									? 0.75
									: -0.75,
						i,
						Math.max(0.5, cfg.pipeL),
					),
				);
				this.collectorJoints = null;
			} else {
				const collectors = [];
				layout.groups.forEach((g, gi) => {
					let ends = g.map(i => [this.headers[i], 1]);
					if (cfg.header === "4-2-1" && g.length >= 4 && g.length % 2 === 0) {
						// pair the cylinders that fire farthest apart
						const s = g.slice().sort((a, b) => layout.cyl[a].fire - layout.cyl[b].fire);
						const h = s.length / 2;
						const sec = [];
						for (let k = 0; k < h; k++) {
							const q = add("secondary", (cfg.primL / 1000) * 0.75, headerWidth * 1.18, fs, {
								kind: "secondary",
								group: gi,
								T: 420,
							});
							joints.push(
								new Node(
									[
										[this.headers[s[k]], 1],
										[this.headers[s[k + h]], 1],
										[q, 0],
									],
									{ up: 2 },
								),
							);
							sec.push([q, 1]);
						}
						ends = sec;
					}
					const collectorWidth =
						layout.groups.length > 1
							? Math.max(pipeWidth, headerWidth * 1.15)
							: Math.max(pipeWidth, headerWidth * 1.25);
					const collector = add(
						"collector",
						cfg.boost === "turbo" ? 0.16 : 0.45,
						cfg.boost === "turbo" ? headerWidth * 1.25 : collectorWidth,
						fs,
						{ kind: "collector", group: gi, T: 420 },
					);
					joints.push(new Node(ends.concat([[collector, 0]]), { up: ends.length }));
					this.collectorJoints.push(joints[joints.length - 1]);
					collectors.push(collector);
				});
				const rest = Math.max(0.3, cfg.pipeL - 0.5);
				if (cfg.boost === "turbo") {
					const downpipe = add("downpipe", Math.max(0.3, rest * 0.7), pipeWidth, fs, {
						kind: "mid",
						T: 420,
						damp: 0.2,
					});
					this.turboPipes = { up: collectors, dn: downpipe };
					finish(downpipe, 0.25, 0, rest);
				} else if (collectors.length === 1) {
					const m = add("mid", rest * 0.7, pipeWidth, fs, { kind: "mid", T: 420 });
					joints.push(
						new Node(
							[
								[collectors[0], 1],
								[m, 0],
							],
							{ zeta: cfg.muffler === "stock" ? (0.5 * 2.0) / (0.5 * m.area * m.area) : 0 },
						),
					);
					finish(m, 0.25, 0, rest);
				} else if (cfg.cross === "merge") {
					const m = add("mid", rest * 0.7, pipeWidth * 1.25, fs, { kind: "mid", T: 420 });
					joints.push(
						new Node(
							[
								[collectors[0], 1],
								[collectors[1], 1],
								[m, 0],
							],
							{ up: 2 },
						),
					);
					finish(m, 0.2, 0, rest);
				} else {
					const a = add("mid", rest * 0.7, pipeWidth, fs, { kind: "mid", group: 0, T: 420 });
					const b = add("mid", rest * 0.7 * 1.03, pipeWidth, fs, { kind: "mid", group: 1, T: 420 });
					if (cfg.cross === "X") {
						joints.push(
							new Node(
								[
									[collectors[0], 1],
									[collectors[1], 1],
									[a, 0],
									[b, 0],
								],
								{ up: 2 },
							),
						);
					} else if (cfg.cross === "H") {
						const h = add("hpipe", 0.25, pipeWidth * 0.75, fs, { kind: "hpipe", T: 420 });
						joints.push(
							new Node([
								[collectors[0], 1],
								[a, 0],
								[h, 0],
							]),
						);
						joints.push(
							new Node([
								[collectors[1], 1],
								[b, 0],
								[h, 1],
							]),
						);
					} else {
						joints.push(
							new Node([
								[collectors[0], 1],
								[a, 0],
							]),
						);
						joints.push(
							new Node([
								[collectors[1], 1],
								[b, 0],
							]),
						);
					}
					finish(a, -0.75, 0, rest);
					finish(b, 0.75, 1, rest);
				}
			}
			// sizes for the turbo, matched to what the engine can breathe
			const mMax =
				((this.airPerTurn * 1.18 * cfg.redline) / 60) *
				0.9 *
				(cfg.boost === "na" ? 1 : 1 + cfg.boostBar * 0.85);
			this.maxAirFlow = mMax;
			if (cfg.boost === "turbo") {
				const s = cfg.turboSize;
				const mr = mMax * 0.95 * s;
				this.turboSpec = {
					wheelRadius: 0.0275 * Math.sqrt(mr / 0.2),
					wheelInertia: 2.6e-5 * Math.pow(mr / 0.2, 2.1),
					ratedFlow: mr * (this.diesel ? 0.4 : 0.4),
					nozzleArea: 2.05e-3 * mr * (this.diesel ? 1.05 : 1),
					ratedTipSpeed: 430,
				};
			}
			if (cfg.boost === "super") {
				const s = 1 + cfg.boostBar;
				this.blowerSpec = { ratio: 2, V: (this.airPerTurn * s * 0.95) / 2, lobes: 4 };
			}
			// How far down the line each pipe begins. A joint starts where the pipes before it end.
			for (let pass = 0; pass < 8; pass++) {
				for (const node of joints) {
					const end = Math.max(
						...node.pipes.slice(0, node.upstreamCount).map(p => p.startAt + p.length),
					);
					for (const p of node.pipes.slice(node.upstreamCount)) {
						p.startAt = end;
					}
				}
				if (this.turboPipes) {
					const before = this.turboPipes.up[0];
					this.turboPipes.dn.startAt = before.startAt + before.length;
				}
			}
			this.exhaustVolume = pipes.reduce((a, p) => a + p.area * p.length, 0);
		}

		buildProbes() {
			// points along the exhaust for the pressure-wave picture
			this.probes = this.pipes.map(p => ({ p, n: clamp(Math.round(p.length / 0.07), 3, 20) }));
			let o = 0;
			for (const q of this.probes) {
				q.o = o;
				o += q.n;
			}
			this.probeCount = o;
			this.probeBuffer = new Float32Array(o * 120);
			this.probeFrame = -1;
		}

		// --- Things that change slowly: 1500 times a second ----------------------------
		control() {
			const cfg = this.cfg;
			const dt = 32 * this.dt;
			const rpm = this.speed * 9.5493;
			this.rpm = rpm;
			this.smoothRpm += (rpm - this.smoothRpm) * 0.06;
			const pedal = this.pedal;
			// warm-up
			this.warmUp(dt);
			this.limitRevs(rpm, dt);
			this.checkOverrun(rpm, pedal);
			// crank sync, running flag
			if (this.ignitionOn && !this.blown && rpm > 20) {
				this.sync += this.speed * dt;
			} else {
				this.sync = 0;
			}
			if (rpm > cfg.idle * 0.62 && this.ignitionOn) {
				this.running = true;
			}
			if (rpm < 40 || !this.ignitionOn) {
				this.running = false;
			}
			// throttle
			const idleTarget = this.idleTarget;
			const idleError = (idleTarget - rpm) / idleTarget;
			this.rpmTrend += ((rpm - this.lastRpm) / dt / idleTarget - this.rpmTrend) * 0.012;
			this.lastRpm = rpm;
			this.moveThrottle(rpm, pedal, idleError, dt);
			this.meterFuel(rpm, pedal, idleError, dt);
			this.moveCams(rpm, pedal);
			// knock sensor
			this.knockRetard = Math.max(0, this.knockRetard - dt * 1.6);
			this.knockLevel *= 0.985;
			this.flame *= 0.975;
			this.click *= 0.9;
			this.updateFriction(rpm);
			const flow = this.heatPipes();
			this.lightAfterfire(rpm, flow, dt);
			this.controlBoost(rpm, pedal, dt);
			this.averageEnergy(rpm, dt);
			// Too fast: see rodStress below.
			if (this.rodStress() > (this.wankel ? MAX_SEAL_SPEED : MAX_ROD_STRESS)) {
				this.damage += dt * 2.5;
				if (this.damage > 1 && !this.noDamage) {
					this.blown = 1;
					this.event = "blown";
				}
			} else {
				this.damage = Math.max(0, this.damage - dt * 0.2);
			}
		}

		// Cut the fuel or the spark above the redline, and for a moment during some shifts.
		limitRevs(rpm, dt) {
			const cfg = this.cfg;
			// rev limiter
			const limit = cfg.redline + (this.diesel ? 50 : 120);
			if (rpm > limit) {
				this.limiting = 1;
			} else if (rpm < limit - 180) {
				this.limiting = 0;
			}
			this.fuelCut = 0;
			this.sparkCut = 0;
			if (this.limiting) {
				if (cfg.limiter === "spark" && !this.diesel) {
					this.sparkCut = 1;
				} else {
					this.fuelCut = 1;
				}
			}
			if (this.cutTimer > 0) {
				this.cutTimer -= dt;
				if (cfg.limiter === "spark" && !this.diesel) {
					this.sparkCut = 1;
				} else {
					this.fuelCut = 1;
				}
			}
		}

		// What breaks an over-revved engine: at the top of each stroke the rod has to yank the
		// piston to a stop and back down. That force grows with the square of the speed, with
		// the weight of the piston and with the length of the stroke. Returns it per area of
		// the bore, since bigger pistons come with thicker rods. A rotary has no rods. There,
		// the seals at the tips of the rotor slide too fast.
		rodStress() {
			const cfg = this.cfg;
			const speed = this.speed;
			if (this.wankel) {
				return (Math.abs(speed) / 3) * this.boreMetres + Math.abs(speed) * (cfg.stroke / 1000);
			}
			const radius = this.stroke / 2;
			const acceleration = radius * speed * speed * (1 + radius / (cfg.rod / 1000));
			return (cfg.recMass * acceleration) / (this.boreMetres * this.boreMetres);
		}

		// Oil, coolant and metal warm up from the heat the engine really loses. Above 88°C the
		// thermostat opens and the radiator gets rid of the rest.
		warmUp(dt) {
			const litres = this.displacement * 1000;
			const heatCapacity = 25000 + 42000 * litres; // joules per degree
			const fullHeat = this.maxAirFlow * 5e5; // about what it loses flat out, in watts
			const heatIn = Math.max(0, this.energyAvg.wall + this.energyAvg.fric);
			const open = clamp((this.oilTemp - 361) / 8, 0, 1);
			const radiator = ((1.6 * fullHeat) / 70) * open + 4 * litres;
			this.oilTemp += ((heatIn - radiator * (this.oilTemp - T0)) / heatCapacity) * dt;
			// The inside of the cylinder is hotter, the more heat has to get through the metal.
			const wall = this.oilTemp + 25 + 75 * clamp(this.energyAvg.wall / fullHeat, 0, 1.5);
			this.wallTemp += (wall - this.wallTemp) * clamp(dt / 2, 0, 1);
		}

		// "Overrun" is foot off the gas while the car keeps the engine spinning. Engines
		// either shut the fuel off then, or keep feeding a little for pops and bangs.
		checkOverrun(rpm, pedal) {
			const cfg = this.cfg;
			// overrun
			const idleTarget = cfg.idle * (1 + 0.28 * clamp((340 - this.oilTemp) / 40, 0, 1));
			this.idleTarget = idleTarget;
			if (pedal < 0.02) {
				if (!this.overrun && rpm > idleTarget + 900) {
					this.overrun = 1;
				} else if (this.overrun && rpm < idleTarget + 450) {
					this.overrun = 0;
				}
			} else {
				this.overrun = 0;
			}
			// The revs also jump up for a moment right after starting. That isn't lifting off the
			// gas, so no pops until the gas was pressed.
			if (!this.running) {
				this.gasWasPressed = false;
			} else if (pedal > 0.02) {
				this.gasWasPressed = true;
			}
			this.popsOn = 0;
			if (this.overrun && !this.diesel) {
				if (cfg.overrun === "pops" && this.gasWasPressed && rpm > idleTarget + 1100) {
					this.popsOn = 1;
				} else {
					this.fuelCut = 1;
				}
			}
			if (this.overrun && this.diesel) {
				this.fuelCut = 1;
			}
		}

		// How far open the throttle plate should be. Off the gas, this is also what keeps
		// the engine idling.
		moveThrottle(rpm, pedal, idleError, dt) {
			const idleTarget = this.idleTarget;
			if (this.diesel) {
				this.throttleTarget = this.fullThrottleArea * 0.9;
			} else {
				const plateAngle = pedal * 78 * DEG;
				const open = 1 - Math.cos(plateAngle) / 1;
				let area = this.fullThrottleArea * open * 0.88;
				// idle: the computer picks how much air pressure the intake should have, then cracks the throttle to hold it there.
				// air is slow (the box has to fill), so the spark does the quick corrections
				const flowPerRpm =
					(4.67e-3 * this.airPerTurn) / 60 / (this.throttlePerCylinder ? this.layout.ports : 1);
				const boxVolume = this.throttlePerCylinder ? 0 : this.plenumVolume;
				let idleArea;
				if (pedal < 0.02 && this.running) {
					if (!this.overrun) {
						this.idlePressure = clamp(
							this.idlePressure +
								clamp(idleError, -0.3, 0.3) * dt * (rpm < idleTarget ? 0.3 : 0.16),
							0.16,
							0.8,
						);
					}
					const wantedPressure = this.overrun
						? Math.max(0.2, this.idlePressure * 0.85)
						: clamp(
								this.idlePressure +
									idleError * (idleError > 0 ? 0.55 : 0.35) -
									0.035 * clamp(this.rpmTrend, -6, 6),
								0.14,
								0.92,
							);
					idleArea =
						flowPerRpm * Math.max(rpm, idleTarget * 0.6) * wantedPressure +
						boxVolume * (wantedPressure - this.intakePressureAvg / 1e5) * 0.06;
					this.sparkIdle +=
						(clamp(idleError * 80 - this.rpmTrend * 2.5, -14, 13) - this.sparkIdle) * 0.3;
				} else {
					this.sparkIdle *= 0.9;
					idleArea = this.running
						? flowPerRpm * idleTarget * this.idlePressure
						: flowPerRpm * 260 * 2.2;
				}
				area +=
					clamp(idleArea, flowPerRpm * 60 * 0.3, this.fullThrottleArea * 0.3) *
					(this.popsOn ? 3.5 : 1);
				this.throttleTarget += (area - this.throttleTarget) * 0.03;
			}
		}

		// How much fuel to mix with the air.
		meterFuel(rpm, pedal, idleError, dt) {
			const cfg = this.cfg;
			const cylinderCount = this.cylinderCount;
			// fuel mixture
			const load =
				clamp((this.intakePressureAvg / P0 - 0.75) / 0.2, 0, 1) * clamp((pedal - 0.45) / 0.3, 0, 1);
			this.lambda = this.diesel ? 1.3 : 1 + (cfg.lambda - 1) * load;
			if (this.starter && !this.running) {
				this.lambda = 0.85;
			}
			if (this.diesel) {
				// a governor meters fuel for idle, the pedal asks for torque
				const safeSpeed = Math.max(rpm, 100) / 9.5493;
				const cap = Math.min(cfg.torqueCap || 1e9, ((cfg.powerCap || 1e9) * 1000) / safeSpeed);
				const torqueLimit = cap < 1e8 ? cap : this.displacement * 1e3 * 180;
				const wantedTorque = pedal * torqueLimit;
				const fuel =
					((wantedTorque + this.frictionTorque + 8) * 2 * TAU) / (0.455 * LHV * cylinderCount);
				this.torqueTrim = clamp(
					this.torqueTrim +
						(pedal > 0.95 && rpm < cfg.redline - 200 && rpm > 1200
							? (torqueLimit - this.outputTorqueAvg) / torqueLimit
							: 0) *
							dt *
							3,
					0.6,
					1.4,
				);
				if (pedal < 0.05) {
					this.governorTrim = clamp(this.governorTrim + idleError * dt * 5, -0.9, 6);
				}
				const idleFuel =
					((this.frictionTorque * 2 * TAU) / (0.38 * LHV * cylinderCount)) *
					clamp(1 + this.governorTrim + idleError * 9 - 0.25 * this.rpmTrend, 0, 9);
				const smokeLimit = this.trappedAirAvg / (14.5 * cfg.lambda);
				this.dieselFuel = this.fuelCut
					? 0
					: Math.min(
							pedal < 0.05 ? idleFuel : Math.max(idleFuel * 0.6, fuel * this.torqueTrim),
							smokeLimit || 1e-5,
						);
				if (this.starter && !this.running) {
					this.dieselFuel = ((this.cylinderVolume * 1.1) / 14.5) * 0.55;
				}
			}
		}

		// Variable cam timing, and switching to the wild cam.
		moveCams(rpm, pedal) {
			const cfg = this.cfg;
			// cams
			const s = clamp((this.smoothRpm - 1500) / (cfg.redline * 0.72 - 1500), 0, 1); // advance low down, retard up top
			this.camShift = cfg.vvt
				? cfg.vvt *
					(pedal < 0.05 && rpm < 1500 ? -0.35 : (0.55 - 1.0 * s) * clamp(0.2 + pedal * 1.6, 0, 1))
				: 0;
			this.camTableShift +=
				((this.camShift / this.cycleDegrees) * NL - (this.camTableShift || 0)) * 0.02;
			if (!(this.camTableShift === this.camTableShift)) {
				this.camTableShift = 0;
			}
			if (cfg.vtec) {
				if (!this.wildCamOn && rpm > cfg.vtec && pedal > 0.3) {
					this.wildCamOn = 1;
				} else if (this.wildCamOn && (rpm < cfg.vtec - 250 || pedal < 0.15)) {
					this.wildCamOn = 0;
				}
			} else {
				this.wildCamOn = 0;
			}
		}

		// How hard the engine is to turn by itself.
		updateFriction(rpm) {
			const cfg = this.cfg;
			// friction: grows with piston speed and cylinder pressure, and with cold oil
			const pistonSpeed = this.wankel
				? this.speed * 0.0115
				: (2 * this.stroke * Math.abs(rpm)) / 60;
			const coldOil = 1 + 0.9 * clamp((355 - this.oilTemp) / 60, 0, 1);
			const frictionPressure =
				(this.wankel
					? 0.62e5 + 0.045e5 * pistonSpeed + 0.003e5 * pistonSpeed * pistonSpeed
					: 0.32e5 +
						0.0045 * this.peakPressureAvg +
						0.042e5 * pistonSpeed +
						0.00135e5 * pistonSpeed * pistonSpeed) *
				cfg.fric *
				coldOil;
			this.frictionTorque =
				(frictionPressure * this.airPerTurn) / TAU + 1.5 + 900 * this.displacement; // plus alternator and water pump
		}

		// Pipes near the engine are hottest. Hot gas carries sound faster, so this matters
		// for both the tuning and the note. Returns how much gas is flowing.
		heatPipes() {
			// pipe temperatures follow the gas inside
			let portTemp = 0;
			for (let i = 0; i < this.headers.length; i++) {
				const p = this.headers[i];
				p.setTemp(clamp(this.portTemp[i] || 420, 300, 1500));
				portTemp += p.temp;
			}
			portTemp /= this.headers.length;
			this.headerTempAvg += (portTemp - this.headerTempAvg) * 0.05;
			const flow = Math.abs(this.airFlow) + 1e-4;
			// Hot gas loses heat through the wall of the pipe, and cools toward the temperature
			// outside. The faster it flows, the further it gets before it has cooled.
			let manifoldTemp = portTemp;
			for (const p of this.pipes) {
				const own = Math.abs(p.meanForward - p.meanBackward) * p.admittance;
				const coolingLength = (own * 1150) / (PIPE_COOLING * Math.PI * p.diameter) + 0.3;
				p.coolingLength += (coolingLength - p.coolingLength) * 0.01;
				if (p.kind !== "primary") {
					p.setTemp(T0 + (portTemp - T0) * Math.exp(-(p.startAt + p.length / 2) / p.coolingLength));
				}
				if (p.kind === "collector") {
					manifoldTemp = T0 + (portTemp - T0) * Math.exp(-(p.startAt + p.length) / p.coolingLength);
				}
			}
			this.exhaustTemp = manifoldTemp;
			return flow;
		}

		// Fuel that reaches a hot exhaust unburnt, together with some air, can go off there.
		lightAfterfire(rpm, flow, dt) {
			const cfg = this.cfg;
			// unburnt fuel in a hot exhaust
			const flushed = (dt * flow) / ((this.exhaustVolume * P0) / (R * 700) + 1e-9);
			this.exhaustFuel *= 1 - clamp(flushed * 0.6, 0, 0.5);
			this.exhaustAir *= 1 - clamp(flushed * 0.6, 0, 0.5);
			const mixedFuel = Math.min(this.exhaustFuel, this.exhaustAir / 14.6);
			const threshold = ((this.cylinderVolume * 1.15) / 15) * 0.3;
			if (
				!this.afterfire &&
				mixedFuel > threshold &&
				this.exhaustTemp > 560 &&
				(this.popsOn ||
					this.limiting ||
					this.cutTimer > 0 ||
					(this.overrun && rpm > cfg.idle * 2.5))
			) {
				if (this.random.u() < dt * (25 + 130 * clamp((this.exhaustTemp - 600) / 400, 0, 1))) {
					this.afterfire = 1;
					this.afterfireTime = 0;
					this.afterfireDuration = 0.0011 + 0.0022 * this.random.u();
					this.afterfireHeat = mixedFuel * LHV * 0.45 * (0.5 + 0.5 * this.random.u());
					this.exhaustFuel -= mixedFuel;
					this.exhaustAir -= mixedFuel * 14.6;
					const J =
						this.collectorJoints && this.collectorJoints.length ? this.collectorJoints : this.nodes;
					this.afterfireJoint = J.length ? J[(this.random.u() * J.length) | 0] : null;
					this.afterfireTail = this.tails[(this.random.u() * this.tails.length) | 0];
					this.flame = Math.min(1, this.flame + 0.35 + this.afterfireHeat / 400);
					this.afterfireCount++;
				}
			}
		}

		// The boost computer: how far to open the bypass around the turbo, and when the
		// dump valve should let squeezed air out.
		controlBoost(rpm, pedal, dt) {
			const cfg = this.cfg;
			// turbo control
			if (this.turboSpec) {
				const target =
					P0 +
					cfg.boostBar *
						1e5 *
						(this.diesel ? clamp(0.25 + pedal * 1.1, 0, 1) : clamp((pedal - 0.25) * 2, 0, 1));
				const e = (this.chargePressure - target) / 1e5;
				if (this.diesel) {
					const de = (e - (this.lastBoostError || 0)) / dt;
					this.lastBoostError = e;
					this.boostErrorTrend =
						(this.boostErrorTrend || 0) + (de - (this.boostErrorTrend || 0)) * 0.03;
					this.wastegateTrim = clamp((this.wastegateTrim || 0) + e * dt * 0.25, 0, 1);
					this.wastegate +=
						(clamp(this.wastegateTrim + e * 0.5 + this.boostErrorTrend * 0.1, 0, 1) -
							this.wastegate) *
						0.05;
				} else {
					this.wastegateTrim = clamp((this.wastegateTrim || 0) + e * dt * 5, 0, 1);
					this.wastegate += (clamp(this.wastegateTrim + e * 3.5, 0, 1) - this.wastegate) * 0.06;
				}
				if (this.diesel) {
					this.vaneOpening = 0.34 + 0.16 * clamp((rpm - 1600) / 1800, 0, 1) + 1.5 * this.wastegate;
				} // diesels close little vanes around the turbine instead of opening a bypass
				const over = this.chargePressure - this.plenumPressure;
				this.dumpValveOpen +=
					((cfg.bov !== "none" && !this.diesel && over > 0.32e5 && pedal < 0.35
						? 1
						: this.dumpValveOpen > 0.1 && over > 0.06e5 && pedal < 0.35
							? 1
							: 0) -
						this.dumpValveOpen) *
					0.06;
				if (this.dumpValveOpen < 1e-4) {
					this.dumpValveOpen = 0;
				}
			}
		}

		// Smooth out the energy flows, so the "Where the fuel goes" window is steady.
		averageEnergy(rpm, dt) {
			// averages for the energy picture
			const energy = this.energy;
			const average = this.energyAvg;
			const smoothing = 0.006 * clamp(2000 / (rpm + 300), 0.35, 3);
			for (const key in energy) {
				average[key] += (energy[key] / dt - average[key]) * smoothing;
				energy[key] = 0;
			}
		}

		// Light the fire in cylinder i.
		ignite(i) {
			const cfg = this.cfg;
			const mass = this.gasMass[i];
			const residual = this.burntMass[i] / mass;
			this.residualShare[i] = residual;
			this.trappedAir[i] = this.airMass[i];
			this.fireState[i] = 2;
			this.burnedShare[i] = 0;
			this.burnFuel[i] = 0;
			if (this.diesel) {
				if (!this.dieselFuel || this.sync < SYNC_ANGLE || !this.ignitionOn || this.blown) {
					return;
				}
				// The fuel arrives as a cold liquid. The gas already in there has to warm it up, so
				// the same energy is now shared by more mass.
				const before = this.gasMass[i];
				this.fuelMass[i] += this.dieselFuel;
				this.gasMass[i] += this.dieselFuel;
				this.temp[i] = Tof((uOf(this.temp[i]) * before) / this.gasMass[i]);
			}
			const lambda = this.airMass[i] / (AFR[cfg.kind] * this.fuelMass[i] + 1e-12);
			this.trappedAirAvg = (this.trappedAirAvg || 0) * 0.8 + this.airMass[i] * 0.2;
			if (!this.ignitionOn || this.blown || this.sync < SYNC_ANGLE) {
				return;
			}
			if (this.diesel) {
				// how long the squeezed air takes to light the spray
				const bar = Math.max(5, this.pressure[i] / 1e5);
				const delaySeconds =
					3.45e-3 * Math.pow(bar, -1.02) * Math.exp(2100 / Math.max(500, this.temp[i])); // Watson
				const delayDegrees = clamp((delaySeconds * this.speed) / DEG, 0.8, 25);
				this.burnDelay[i] = delayDegrees;
				const richness = clamp(1 / lambda, 0.05, 1);
				this.premixedShare[i] = clamp(
					1 - (0.8 * Math.pow(richness, 0.35)) / Math.pow(Math.max(0.3, delaySeconds * 1e3), 0.35),
					0.06,
					0.85,
				);
				this.burnDuration[i] =
					clamp(34 + 62 * richness, 30, 100) * clamp(Math.pow(this.rpm / 2000, 0.18), 0.8, 1.3);
				this.fireState[i] = 1;
				this.burnStart[i] = this.phase[i] / DEG;
				this.burnFuel[i] = this.fuelMass[i] * 0.985;
				return;
			}
			if (this.sparkCut || this.fuelMass[i] < 1e-9) {
				return;
			}
			if (this.popsOn && this.random.u() < 0.55) {
				return;
			}
			if (lambda > 1.75 || lambda < 0.5) {
				return;
			}
			// flame speed: slowed by leftover exhaust gas and by mixtures away from ideal
			const dilution = 1 - 2.06 * Math.pow(Math.min(residual, 0.42), 0.77);
			if (dilution < 0.1 + 0.05 * this.random.g()) {
				this.misfires = (this.misfires || 0) + 1;
				return;
			}
			const richness = 1 / lambda;
			const mixtureSpeed = clamp(1 - 2.2 * (richness - 1.08) * (richness - 1.08), 0.35, 1);
			const densityEffect = clamp(Math.pow(this.pressure[i] / 6e5, -0.08), 0.85, 1.25);
			const scatter = 0.045 + 0.22 * Math.max(0, residual - 0.07) + 0.03 * Math.max(0, lambda - 1);
			const randomA = this.random.g();
			const randomB = this.random.g();
			const duration =
				(((this.wankel ? 78 : 45) *
					Math.pow(Math.max(this.rpm, 300) / 3000, 0.16) *
					Math.pow(this.boreMetres / 0.086, 0.45) *
					Math.pow(dilution, -0.55) *
					1.13) /
					Math.pow(mixtureSpeed, 0.6)) *
				densityEffect;
			const delay =
				7.5 * Math.pow(Math.max(this.rpm, 300) / 3000, 0.25) * Math.pow(dilution, -0.45) * 0.9;
			this.burnDuration[i] = Math.max(14, duration * (1 + scatter * 1.0 * randomA));
			this.burnDelay[i] = Math.max(1, delay * (1 + scatter * 1.6 * randomB));
			this.usualBurn[i] = duration * 0.517 + delay;
			this.fireState[i] = 1;
			this.burnStart[i] = this.phase[i] / DEG;
			this.knockProgress[i] = 0;
			this.burnQuality[i] = 1 - Math.abs(scatter * 0.35 * randomA);
			this.burnFuel[i] =
				Math.min(
					this.fuelMass[i],
					(this.airMass[i] / 14.6) * (1 + 0.38 * clamp(richness - 1, 0, 0.3)),
				) *
				0.98 *
				this.burnQuality[i];
		}

		// One step of time. In order: what arrives at the ends of the pipes, every cylinder
		// (valves, fire, heat), the pipes again, and the forces on the crank.
		step() {
			const dt = this.dt;
			const cylinderCount = this.cylinderCount;
			const sample = this.sampleCount;
			const cycleAngle = this.cycleAngle;
			const cfg = this.cfg;
			const slotsPerRadian = NL / cycleAngle;
			if ((sample & 31) === 0) {
				this.control();
			}
			const pipes = this.pipes;
			const runners = this.runners;
			const headers = this.headers;
			const random = this.random;
			const energy = this.energy;
			for (let i = 0; i < pipes.length; i++) {
				pipes[i].read(sample);
			}
			for (let i = 0; i < runners.length; i++) {
				runners[i].read(sample);
			}
			if (this.snorkel) {
				this.snorkel.read(sample);
			}
			const speed = this.speed;
			const turned = speed * dt;
			this.crankAngle += turned;
			if (this.crankAngle >= cycleAngle) {
				this.crankAngle -= cycleAngle;
			} else if (this.crankAngle < 0) {
				this.crankAngle += cycleAngle;
			}
			const cam = this.wildCamOn ? this.camHi : this.camLo;
			const intakeTable = cam.in;
			const exhaustTable = cam.ex;
			const volumeTable = this.volumeTable;
			const slopeTable = this.volumeSlopeTable;
			const wallTable = this.wallAreaTable;
			const hasPistons = !this.wankel;
			// how much of what flows in through the intake is fuel
			const fuelPerAir =
				this.fuelCut || this.diesel || !this.ignitionOn ? 0 : 1 / (14.6 * this.lambda);
			const fuelShare = fuelPerAir / (1 + fuelPerAir);
			const pistonSpeed = this.wankel
				? 0.02 * Math.abs(speed) * 1.6
				: (this.stroke * Math.abs(speed)) / Math.PI;
			for (let i = 0; i < headers.length; i++) {
				headers[i].sentFromStart = headers[i].arrivedAtStart;
			} // closed valve: wave bounces back
			for (let i = 0; i < runners.length; i++) {
				runners[i].sentFromEnd = runners[i].arrivedAtEnd;
			}
			let gasTorque = 0;
			let inertiaTorque = 0;
			let pistonInertia = 0; // what the moving pistons add to the flywheel right now
			let blockSound = 0;
			let airIn = 0;
			let pumpWork = 0;
			let totalWork = 0;
			const camOffset = this.camTableShift || 0;
			const cylinders = this.layout.cyl;
			for (let i = 0; i < cylinderCount; i++) {
				const cylinder = cylinders[i];
				const port = hasPistons ? i : cylinder.port;
				let phase = this.crankAngle - cylinder.fire * DEG;
				if (phase < 0) {
					phase += cycleAngle;
				}
				const lastPhase = this.phase[i];
				this.phase[i] = phase;
				const tablePos = phase * slotsPerRadian;
				const slot = tablePos | 0;
				const blend = tablePos - slot;
				const volume = volumeTable[slot] + (volumeTable[slot + 1] - volumeTable[slot]) * blend;
				const volumeSlope = slopeTable[slot] + (slopeTable[slot + 1] - slopeTable[slot]) * blend;
				const lastVolume = this.volume[i];
				const volumeChange = volume - lastVolume;
				let pressure = this.pressure[i];
				let temp = this.temp[i];
				let mass = this.gasMass[i];
				let airMass = this.airMass[i];
				let fuelMass = this.fuelMass[i];
				let burntMass = this.burntMass[i];
				// pushing the piston costs energy, squeezing the gas gives energy
				// (gamma estimates the pressure halfway through the step)
				const gamma = 1 + R / (CVA + CVB * temp);
				const work = pressure * (1 - (0.5 * gamma * volumeChange) / lastVolume) * volumeChange;
				let heat = -work;
				// --- valves: how far open, from the cam tables
				const exhaustArea =
					exhaustTable[slot] + (exhaustTable[slot + 1] - exhaustTable[slot]) * blend;
				let intakePos = tablePos + camOffset;
				if (intakePos < 0) {
					intakePos += NL;
				} else if (intakePos >= NL) {
					intakePos -= NL;
				}
				const intakeSlot = intakePos | 0;
				const intakeArea =
					intakeTable[intakeSlot] +
					(intakeTable[intakeSlot + 1] - intakeTable[intakeSlot]) * (intakePos - intakeSlot);
				let exhaustFlow = 0;
				let intakeFlow = 0;
				if (exhaustArea > 1e-8) {
					const pipe = headers[port];
					const wave = pipe.arrivedAtStart;
					const pipePressure = P0 + 2 * wave;
					if (pressure > pipePressure) {
						exhaustFlow = flowIntoPipe(
							pressure,
							pipePressure,
							pipe.impedance,
							exhaustArea / Math.sqrt(R * temp),
						);
						const moved = Math.min(exhaustFlow * dt, mass * 0.3);
						const share = moved / mass;
						heat -= moved * (uOf(temp) + R * temp);
						energy.exh += moved * (uOf(temp) + R * temp);
						this.exhaustFuel += fuelMass * share;
						this.exhaustAir += airMass * share;
						energy.unb += fuelMass * share * LHV;
						airMass -= airMass * share;
						fuelMass -= fuelMass * share;
						burntMass -= burntMass * share;
						mass -= moved;
						// roar of gas tearing past the valve edge
						const noise =
							exhaustFlow *
							random.g() *
							pipe.impedance *
							0.005 *
							clamp((pressure - pipePressure) / pressure, 0, 0.6);
						pipe.sentFromStart = _p - P0 + noise - wave;
						const portTemps = this.portTemp;
						const portGas = (P0 / (R * 700)) * pipe.area * pipe.length;
						portTemps[port] +=
							(temp * 0.96 - 25 - portTemps[port]) * clamp(moved / portGas, 0, 0.2);
					} else {
						const pipeTemp = this.portTemp[port] || 420;
						exhaustFlow = -flowFromPipe(
							pipePressure,
							pipe.impedance,
							pressure,
							exhaustArea / Math.sqrt(R * pipeTemp),
						);
						const moved = -exhaustFlow * dt;
						heat += moved * (uOf(pipeTemp) + R * pipeTemp);
						energy.exh -= moved * (uOf(pipeTemp) + R * pipeTemp);
						burntMass += moved;
						mass += moved;
						pipe.sentFromStart = _p - P0 - wave;
					}
				}
				if (intakeArea > 1e-8) {
					const pipe2 = runners[port];
					const wave = pipe2.arrivedAtEnd;
					const pipePressure2 = P0 + 2 * wave;
					if (pipePressure2 > pressure) {
						// air comes in
						const freshTemp = (this.freshAirTemp || T0) + 5;
						const backflow = this.backflowMass[i];
						const airTemp = backflow > 0 ? this.backflowTemp[i] : freshTemp;
						intakeFlow = flowFromPipe(
							pipePressure2,
							pipe2.impedance + pushBack(airTemp, volume, dt),
							pressure,
							intakeArea / Math.sqrt(R * airTemp),
						);
						const moved = intakeFlow * dt;
						pipe2.sentFromEnd = wave - pipe2.impedance * intakeFlow;
						heat += moved * (uOf(airTemp) + R * airTemp);
						energy.exh -= moved * (uOf(airTemp) + R * airTemp);
						if (backflow > 0) {
							this.backflowMass[i] = backflow > moved ? backflow - moved : 0;
							burntMass += moved;
						} else {
							airMass += moved * (1 - fuelShare);
							fuelMass += moved * fuelShare;
							energy.fuel += moved * fuelShare * LHV;
							airIn += moved * (1 - fuelShare);
						}
						mass += moved;
					} else {
						// exhaust gas pushes back up the intake
						intakeFlow = -flowIntoPipe(
							pressure,
							pipePressure2,
							pipe2.impedance + pushBack(temp, volume, dt),
							intakeArea / Math.sqrt(R * temp),
						);
						const moved = Math.min(-intakeFlow * dt, mass * 0.3);
						const share = moved / mass;
						pipe2.sentFromEnd = wave - pipe2.impedance * intakeFlow;
						heat -= moved * (uOf(temp) + R * temp);
						energy.exh += moved * (uOf(temp) + R * temp);
						const burntPart = burntMass / mass;
						if (burntPart > 0.5) {
							this.backflowTemp[i] =
								this.backflowMass[i] > 0
									? (this.backflowTemp[i] * this.backflowMass[i] + temp * moved) /
										(this.backflowMass[i] + moved)
									: temp;
							this.backflowMass[i] += moved;
							this.backflowTemp[i] += (600 - this.backflowTemp[i]) * 0.002;
						} else {
							airIn -= airMass * share;
							energy.fuel -= fuelMass * share * LHV;
						}
						airMass -= airMass * share;
						fuelMass -= fuelMass * share;
						burntMass -= burntMass * share;
						mass -= moved;
					}
				}
				if (pressure > P0 * 1.1) {
					// A little gas always leaks past the piston rings. Singles and twins also have a
					// valve that lets some pressure out while the starter is turning them.
					const moved = Math.min(
						orifice(
							pressure,
							P0,
							(cylinderCount < 3 &&
							speed < 32 &&
							this.starter &&
							phase > cycleAngle * 0.5 &&
							phase < cycleAngle * 0.97
								? (2.2e-8 / 1e-3) * clamp(this.cylinderVolume / 5e-4, 0.5, 2) * 0.35
								: BLOWBY_AREA * this.boreMetres) / Math.sqrt(R * temp),
						) * dt,
						mass * 0.2,
					);
					const share = moved / mass;
					heat -= moved * (uOf(temp) + R * temp);
					energy.blowby += moved * (uOf(temp) + R * temp) + fuelMass * share * LHV;
					airMass -= airMass * share;
					fuelMass -= fuelMass * share;
					burntMass -= burntMass * share;
					mass -= moved;
				}
				if (lastPhase > phase + 1) {
					// new cycle begins (top of the burn stroke)
					this.peakPressure[i] = this.peakSoFar[i];
					this.peakSoFar[i] = 0;
					this.peakPressureAvg +=
						((this.peakPressure[i] - this.peakPressureAvg) * 0.3) / cylinderCount;
					this.meanPressure[i] = this.cycleWork[i] / this.cylinderVolume;
					this.cycleWork[i] = 0;
				}
				// --- fire
				const advance = this.chooseSpark(i);
				this.sparkAdvance[i] = advance;
				const sparkPhase = advance >= 0 ? cycleAngle - advance * DEG : -advance * DEG;
				if (
					speed > 0 &&
					this.fireState[i] !== 1 &&
					((lastPhase < sparkPhase && phase >= sparkPhase && phase - sparkPhase < 1) ||
						(lastPhase > phase + 1 && (sparkPhase > lastPhase || sparkPhase <= phase)))
				) {
					this.gasMass[i] = mass;
					this.airMass[i] = airMass;
					this.fuelMass[i] = fuelMass;
					this.burntMass[i] = burntMass;
					this.pressure[i] = pressure;
					this.ignite(i);
					fuelMass = this.fuelMass[i];
					mass = this.gasMass[i];
					temp = this.temp[i];
					energy.fuel += this.diesel && this.fireState[i] === 1 ? this.dieselFuel * LHV : 0;
				}
				// 0 = waiting for the spark, 1 = burning, 2 = burnt
				if (this.fireState[i] === 1) {
					let burnAngle = phase / DEG - this.burnStart[i];
					if (burnAngle < -1) {
						burnAngle += this.cycleDegrees;
					}
					burnAngle -= this.burnDelay[i];
					if (burnAngle > 0) {
						const duration = this.burnDuration[i];
						let burned;
						if (this.diesel) {
							const a = burnAngle / 9;
							const buffer = burnAngle / duration;
							const premixed = this.premixedShare[i];
							burned =
								premixed *
									(a < 1 ? 1 - Math.pow(1 - a * a * (3 - 2 * a) * 0.5 - 0.5 * a, 1.6) : 1) +
								(1 - premixed) * (1 - Math.exp(-5 * Math.pow(buffer, 1.55)));
						} else {
							const progress = burnAngle / duration;
							burned = this.wankel
								? 1 - Math.exp(-5 * Math.pow(progress, 2.5))
								: 1 - Math.exp(-5 * progress * progress * progress);
						}
						const newlyBurned = burned - this.burnedShare[i];
						if (newlyBurned > 0) {
							const fuelBurnt = this.burnFuel[i] * newlyBurned;
							const airUsed = Math.min(airMass, fuelBurnt * 14.6);
							heat += fuelBurnt * LHV;
							this.burnedShare[i] = burned;
							fuelMass -= fuelBurnt;
							airMass -= airUsed;
							burntMass += fuelBurnt + airUsed;
							if (fuelMass < 0) {
								fuelMass = 0;
							}
						}
						if (
							burnAngle > duration * 1.35 ||
							(phase / DEG > cam.evo && phase / DEG < cam.evo + 90)
						) {
							this.fireState[i] = 2;
						}
					}
					this.checkKnock(i, pressure, sample, dt);
				} else if (phase > cam.evo * DEG && phase < cam.evo * DEG + 1) {
					this.fireState[i] = 0;
				}
				if (lastPhase < cam.ivc * DEG && phase >= cam.ivc * DEG) {
					this.sealedPressure[i] = pressure;
					this.sealedVolume[i] = volume;
					this.sealedTemp[i] = temp;
					this.click += 1;
				}
				if (lastPhase < cam.evc * DEG && phase >= cam.evc * DEG) {
					this.click += 0.7;
				}
				// --- heat to the walls (Woschni), refreshed every 4th sample
				if (((sample + i) & 3) === 0) {
					const valvesShut = phase < cam.evo * DEG || phase > cam.ivc * DEG;
					let gasSpeed = valvesShut ? 2.28 * pistonSpeed : 6.18 * pistonSpeed;
					if (phase < cam.evo * DEG && this.sealedPressure[i] > 0) {
						const motoredPressure =
							this.sealedPressure[i] * Math.pow(this.sealedVolume[i] / volume, 1.32);
						gasSpeed +=
							((3.24e-3 * this.cylinderVolume * this.sealedTemp[i]) /
								(this.sealedPressure[i] * this.sealedVolume[i])) *
							Math.max(0, pressure - motoredPressure);
					}
					const heatTransfer =
						3.26 *
						Math.exp(0.8 * Math.log(pressure * 1e-3 * (gasSpeed + 0.5)) - 0.55 * Math.log(temp)) *
						(this.wankel ? 0.5 : 1) *
						Math.pow(this.boreMetres, -0.2);
					const wallArea = wallTable[slot];
					this.wallHeat[i] = heatTransfer * wallArea * (temp - this.wallTemp);
				}
				const heatLost = this.wallHeat[i] * dt;
				heat -= heatLost;
				energy.wall += heatLost;
				if (mass < 1e-8) {
					mass = 1e-8;
				}
				// the new energy gives the new temperature, and that gives the new pressure
				const energyBefore = this.gasMass[i] * uOf(temp);
				const energyPerKg = (energyBefore + heat) / mass;
				temp = Tof(energyPerKg > 8e4 ? energyPerKg : 8e4);
				const newPressure = (mass * R * temp) / volume;
				// knock makes the chamber ring like a bell, about 6 kHz
				if (this.knockRing[i] > 1) {
					this.knockRing[i] *= 0.9965;
				}
				const pressureStep = newPressure - pressure;
				blockSound +=
					pressureStep * (exhaustArea > 1e-8 || intakeArea > 1e-8 ? 0.15 : 1) +
					(this.knockRing[i] > 1
						? this.knockRing[i] *
							0.1 *
							Math.sin(KNOCK_MODE * (Math.sqrt(1.3 * R * 2200) / this.boreMetres) * sample * dt)
						: 0);
				this.pressureStep[i] = pressureStep;
				pressure = newPressure;
				this.pressure[i] = pressure;
				this.temp[i] = temp;
				this.gasMass[i] = mass;
				this.airMass[i] = airMass;
				this.fuelMass[i] = fuelMass;
				this.burntMass[i] = burntMass;
				this.volume[i] = volume;
				this.exhaustFlow[i] = exhaustFlow;
				this.intakeFlow[i] = intakeFlow;
				if (pressure > this.peakSoFar[i]) {
					this.peakSoFar[i] = pressure;
				}
				const torque = (pressure - P0) * volumeSlope;
				gasTorque += torque;
				const workDone = (pressure - P0) * volumeChange;
				this.cycleWork[i] += workDone;
				if (hasPistons) {
					pistonInertia +=
						cfg.recMass *
						(this.pistonSpeedTable[slot] +
							(this.pistonSpeedTable[slot + 1] - this.pistonSpeedTable[slot]) * blend);
					inertiaTorque -=
						cfg.recMass *
						(this.pistonInertiaTable[slot] +
							(this.pistonInertiaTable[slot + 1] - this.pistonInertiaTable[slot]) * blend) *
						speed *
						speed;
				}
				if (phase > cycleAngle / 4 && phase < cycleAngle * 0.75) {
					pumpWork -= workDone;
				}
				totalWork += workDone;
				// remember this moment for the strobe view
				const bin = ((phase / cycleAngle) * 360) | 0;
				// (when it stands still, keep going: the gas still cools down and comes to rest)
				if (bin !== this.recording.bin[i] || Math.abs(speed) < 1) {
					this.recording.bin[i] = bin;
					const spot = i * 360 + (bin > 359 ? 359 : bin);
					this.recording.P[spot] = pressure;
					this.recording.T[spot] = temp;
					this.recording.x[spot] = burntMass / mass;
					this.recording.intakeSpeed[spot] =
						(intakeFlow * R * this.freshAirTemp) / (P0 * runners[port].area);
					this.recording.exhaustSpeed[spot] =
						(exhaustFlow * R * temp) / (P0 * headers[port].area);
				}
			}
			this.turningInertia = this.inertia + pistonInertia;
			energy.pump += pumpWork;
			energy.ind += totalWork;
			this.burnInExhaust(dt);
			// --- exhaust plumbing
			for (let i = 0; i < this.nodes.length; i++) {
				this.nodes[i].step();
			}
			if (this.turboSpec) {
				this.turbo(dt);
			}
			let left = 0;
			let right = 0;
			for (let i = 0; i < this.tails.length; i++) {
				const tail = this.tails[i];
				const heard = tail.step(random.g());
				left += heard * (0.5 - 0.5 * tail.pan);
				right += heard * (0.5 + 0.5 * tail.pan);
			}
			this.soundLeft = left;
			this.soundRight = right;
			// --- intake plumbing
			this.intake(dt, random);
			for (let i = 0; i < pipes.length; i++) {
				pipes[i].write(sample);
			}
			for (let i = 0; i < runners.length; i++) {
				runners[i].write(sample);
			}
			if (this.snorkel) {
				this.snorkel.write(sample);
			}
			this.soundBlock = blockSound;
			this.airFlow += (airIn / dt - this.airFlow) * 0.0004;
			this.intakePressureAvg +=
				((this.throttlePerCylinder
					? P0 + runners[0].arrivedAtStart + runners[0].sentFromStart
					: this.plenumPressure) -
					this.intakePressureAvg) *
				0.001;
			this.addUpTorque(gasTorque, inertiaTorque, dt);
			this.recordWaves(sample, cycleAngle);
			this.sampleCount = sample + 1;
		}

		// When to light the fire, in degrees before the piston reaches the top. Burning
		// takes time, so the spark has to come early.
		chooseSpark(i) {
			const cfg = this.cfg;
			let advance;
			if (this.diesel) {
				advance = 7 + 9 * clamp(this.rpm / 4000, 0, 1.2);
			} else {
				advance =
					(this.usualBurn[i] || 30) -
					(this.wankel ? 22 : 8) +
					cfg.sparkTrim -
					this.knockRetard -
					this.sparkPull +
					this.sparkIdle;
				if (this.popsOn) {
					advance = -32;
				} else if (this.pedal < 0.02) {
					advance = Math.min(advance + this.knockRetard, (this.wankel ? 32 : 17) + this.sparkIdle);
				}
				if (advance > 0) {
					advance *= clamp((this.rpm / cfg.idle) * 1.3 - 0.1, 0.1, 1);
				}
				if (this.starter && !this.running) {
					advance = Math.min(advance, this.cylinderCount < 3 ? -4 : 4);
				}
				if (advance > 58) {
					advance = 58;
				}
			}
			return advance;
		}

		// Knock: the last of the mixture, squeezed and heated by the flame, explodes before
		// the flame gets there. Every moment uses up a bit of its patience, faster when it
		// is hotter and more squeezed (the Douaud and Eyzat formula).
		checkKnock(i, pressure, sample, dt) {
			const cfg = this.cfg;
			// will the last of the mixture explode before the flame gets there? (Douaud-Eyzat)
			if (
				!this.diesel &&
				(sample + i) % 4 === 0 &&
				this.burnedShare[i] < 0.9 &&
				this.knockProgress[i] < 1
			) {
				const unburntTemp = this.sealedTemp[i] * Math.pow(pressure / this.sealedPressure[i], 0.252);
				const knockDelay =
					0.0285 *
					Math.pow(cfg.octane / 100, 3.402) *
					Math.pow(pressure / P0, -1.7) *
					Math.exp(3800 / unburntTemp);
				this.knockProgress[i] += (4 * dt) / knockDelay;
				if (this.knockProgress[i] >= 1) {
					const unburnt = 1 - this.burnedShare[i];
					if (unburnt > 0.08 && this.running && this.pedal > 0.04) {
						this.knockRing[i] = unburnt * pressure * 0.35;
						this.knockRetard = Math.min(20, this.knockRetard + 0.7 + 3 * unburnt);
						this.knockLevel = Math.min(1, this.knockLevel + unburnt * 2);
						this.hasKnocked[i] = 1;
						this.knockCount = (this.knockCount || 0) + 1;
					}
				}
			}
		}

		// An afterfire that has been lit: push its expanding gas into the exhaust pipes.
		burnInExhaust(dt) {
			// --- afterfire in the exhaust
			if (this.afterfire) {
				this.afterfireTime += dt;
				const progress = this.afterfireTime / this.afterfireDuration;
				if (progress >= 1) {
					this.afterfire = 0;
				} else {
					const strength =
						(this.afterfireHeat / this.afterfireDuration) * 2 * Math.sin(Math.PI * progress) ** 2;
					const soundSpeed2 = 1.36 * R * this.exhaustTemp;
					const extraFlow = (0.36 * strength) / soundSpeed2;
					if (this.afterfireJoint) {
						this.afterfireJoint.source += extraFlow * 2;
					}
					if (this.afterfireTail) {
						this.afterfireSound = extraFlow;
					}
				}
			}
		}

		// Pick a starter that is strong enough, like the people who design engines do. It has to
		// beat the friction on a cold morning, and squeeze the air in the cylinders.
		fitStarter() {
			this.updateFriction(0);
			const coldFriction = this.frictionTorque * 1.4;
			const squeeze =
				this.cylinderVolume *
				1e5 *
				Math.pow(this.cfg.cr, 1.25) *
				(this.cylinderCount > 2 ? 0.17 : 0.13) *
				(this.wankel ? 0.6 : 1);
			const strength = coldFriction * 1.3 + 8 + squeeze;
			this.starterMotor = new ES.Starter(
				strength,
				this.cfg.inertia,
				this.cfg.starter === "direct",
				this.dt,
			);
		}

		// Everything that turns the crank, minus everything that holds it back.
		addUpTorque(gasTorque, inertiaTorque, dt) {
			const cfg = this.cfg;
			const speed = this.speed;
			// --- turning forces
			const direction = clamp(speed / 2, -1, 1);
			let dragTorque = this.frictionTorque * direction;
			this.energy.fric += dragTorque * speed * dt;
			const starterTorque = this.starterMotor.step(this.starter && !this.blown, speed);
			this.blowerTorque = 0;
			if (this.blowerSpec) {
				const strength = this.blowerSpec;
				this.blowerTorque = strength.torque || 0;
			}
			if (this.blown) {
				dragTorque += this.frictionTorque * 12 * direction + 60 * direction;
			}
			this.netTorque = gasTorque + inertiaTorque - dragTorque - this.blowerTorque + starterTorque;
			const smoothing = 0.0006;
			this.gasTorqueAvg += (gasTorque - this.gasTorqueAvg) * smoothing;
			this.outputTorqueAvg +=
				(gasTorque + inertiaTorque - dragTorque - this.blowerTorque - this.outputTorqueAvg) *
				smoothing;
		}

		// Save the pressure along every exhaust pipe, 120 times per cycle, for the
		// "Exhaust pressure waves" window.
		recordWaves(sample, cycleAngle) {
			// --- snapshot of the waves in the exhaust
			const frame = ((this.crankAngle / cycleAngle) * 120) | 0;
			if (frame !== this.probeFrame && frame < 120) {
				this.probeFrame = frame;
				const buffer = this.probeBuffer;
				for (const strength of this.probes) {
					const first = frame * this.probeCount + strength.o;
					for (let j = 0; j < strength.n; j++) {
						buffer[first + j] = strength.p.probe(sample, (j + 0.5) / strength.n);
					}
				}
			}
		}

		intake(dt, random) {
			const runners = this.runners;
			const dischargeLoss = 0.86;
			let sound = 0;
			if (this.throttlePerCylinder) {
				// one throttle plate per cylinder, open to the sky
				this.throttleArea += (this.throttleTarget - this.throttleArea) * 0.012;
				const opening = (this.throttleArea * dischargeLoss) / Math.sqrt(R * T0);
				this.freshAirTemp = T0;
				for (let i = 0; i < runners.length; i++) {
					const pipe = runners[i];
					const wave = pipe.arrivedAtStart;
					const pipePressure = P0 + 2 * wave;
					let flow;
					if (P0 > pipePressure) {
						flow = flowIntoPipe(P0, pipePressure, pipe.impedance, opening);
					} else {
						flow = -flowFromPipe(pipePressure, pipe.impedance, P0, opening);
					}
					pipe.sentFromStart = _p - P0 - wave + 0;
					const noise = random.g() * flow * Math.abs(flow) * pipe.impedance * 0.05;
					sound -= (flow - this.throttleFlows[i]) * this.fs - noise;
					this.throttleFlows[i] = flow;
				}
				this.plenumPressure = P0;
				this.soundIntake = sound;
				return;
			}
			// runners meet the box
			let heatOut = 0;
			const boxPressure = this.plenumPressure;
			const boxTemp = this.plenumTemp;
			this.freshAirTemp = boxTemp;
			// All runners fill and empty the box together, so they share its push back.
			const boxPush = pushBack(boxTemp, this.plenumVolume, dt);
			let arriving = 0;
			let admittance = 0;
			for (const runner of runners) {
				arriving += 2 * runner.arrivedAtStart * runner.admittance;
				admittance += runner.admittance;
			}
			const settledPressure = (boxPressure - P0 + boxPush * arriving) / (1 + boxPush * admittance);
			for (let i = 0; i < runners.length; i++) {
				const pipe2 = runners[i];
				const wave = pipe2.arrivedAtStart;
				let endPressure = settledPressure;
				const roughFlow = (endPressure - 2 * wave) * pipe2.admittance;
				if (roughFlow > 0) {
					endPressure -=
						((0.35 * roughFlow * roughFlow * pipe2.impedance * pipe2.impedance) /
							(1.4 * boxPressure)) *
						0.5;
				}
				pipe2.sentFromStart = endPressure - wave;
				const flow = (pipe2.sentFromStart - wave) * pipe2.admittance;
				heatOut += flow * (flow > 0 ? boxTemp : 312);
			}
			const snorkel = this.snorkel;
			const snorkelWave = snorkel.arrivedAtEnd;
			const snorkelPressure = P0 + 2 * snorkelWave;
			let throttleFlow;
			const boxVolume = this.plenumVolume;
			const gammaR = 1.4 * R;
			if (this.turboSpec) {
				// compressor pulls from the snorkel, fills the charge pipe, throttle feeds the box
				const compressorFlow = this.compressorFlow;
				const p1 = snorkelPressure - snorkel.impedance * compressorFlow;
				snorkel.sentFromEnd = p1 - P0 - snorkelWave;
				this.compressorInletPressure = p1;
				this.throttleArea += (this.throttleTarget - this.throttleArea) * 0.012;
				const C = (this.throttleArea * dischargeLoss) / Math.sqrt(R * this.chargeTemp);
				throttleFlow =
					this.chargePressure > boxPressure
						? orifice(this.chargePressure, boxPressure, C)
						: -orifice(boxPressure, this.chargePressure, C);
				const dumpFlow = this.dumpValveOpen
					? orifice(
							Math.max(this.chargePressure, P0),
							P0,
							(this.dumpValveOpen * 7e-4 * (this.maxAirFlow / 0.25)) /
								Math.sqrt(R * this.chargeTemp),
						)
					: 0;
				const chargeVolume = 6e-3 * Math.max(0.5, this.maxAirFlow / 0.25);
				this.chargePressure +=
					(gammaR / chargeVolume) *
					(compressorFlow * (compressorFlow > 0 ? this.chargeTemp : this.chargeTemp) -
						throttleFlow * this.chargeTemp -
						dumpFlow * this.chargeTemp) *
					dt;
				if (this.chargePressure < 3e4) {
					this.chargePressure = 3e4;
				}
				this.soundDumpValve =
					this.cfg.bov === "atmo"
						? dumpFlow * dumpFlow * random.g() * 9e3
						: dumpFlow * dumpFlow * random.g() * 900;
				const mouthSound = this.mouth.step(random.g());
				this.soundIntake = mouthSound;
			} else {
				this.throttleArea += (this.throttleTarget - this.throttleArea) * 0.012;
				const C = (this.throttleArea * dischargeLoss) / Math.sqrt(R * T0);
				const target = this.blowerSpec ? this.blowerInletPressure : boxPressure;
				const resistance =
					snorkel.impedance +
					(this.blowerSpec ? pushBack(T0, BLOWER_INLET_VOLUME, dt) : boxPush);
				if (snorkelPressure > target) {
					throttleFlow = flowFromPipe(snorkelPressure, resistance, target, C);
				} else {
					throttleFlow = -flowIntoPipe(target, snorkelPressure, resistance, C);
				}
				// air hissing past the throttle plate
				const hiss =
					random.g() *
					Math.abs(throttleFlow) *
					snorkel.impedance *
					0.012 *
					clamp(Math.abs(snorkelPressure - target) / P0, 0, 0.5);
				snorkel.sentFromEnd = snorkelWave - snorkel.impedance * throttleFlow + hiss;
				this.soundIntake = this.mouth.step(random.g());
				this.soundDumpValve = 0;
				if (this.blowerSpec) {
					// positive displacement blower: so much air per turn, no matter what
					const blower = this.blowerSpec;
					const blowerTurns = (this.speed / TAU) * blower.ratio;
					const pressureRatio = boxPressure / this.blowerInletPressure;
					const bypass = clamp(1 - (this.pedal - 0.1) * 3, 0, 1);
					let blowerFlow =
						((blowerTurns * blower.V * this.blowerInletPressure) / (R * T0)) *
						clamp(0.97 - 0.07 * (pressureRatio - 1) - 0.02, 0.3, 1);
					if (blowerFlow < 0) {
						blowerFlow = 0;
					}
					const outletTemp = T0 * (1 + (Math.pow(Math.max(1, pressureRatio), 0.286) - 1) / 0.62);
					blower.torque =
						this.speed > 5
							? (blowerTurns *
									blower.V *
									Math.max(0, boxPressure - this.blowerInletPressure) *
									1.25) /
									this.speed +
								0.5
							: 0;
					// The bypass joins two closed spaces. Never move more in one step than half of what
					// would make them equal, or the air would jump back and forth between them.
					const difference = boxPressure - this.blowerInletPressure;
					const bypassArea = 1.2e-3 / Math.sqrt(R * boxTemp);
					const mostFlow =
						Math.abs(difference) / (4 * (boxPush + pushBack(T0, BLOWER_INLET_VOLUME, dt)));
					const bypassFlow =
						bypass *
						Math.sign(difference) *
						Math.min(
							mostFlow,
							difference > 0
								? orifice(boxPressure, this.blowerInletPressure, bypassArea)
								: orifice(this.blowerInletPressure, boxPressure, bypassArea),
						);
					this.blowerInletPressure +=
						((gammaR * T0) / BLOWER_INLET_VOLUME) * (throttleFlow - blowerFlow + bypassFlow) * dt;
					if (this.blowerInletPressure < 1e4) {
						this.blowerInletPressure = 1e4;
					}
					this.boosterAngle += blowerTurns * blower.lobes * dt;
					if (this.boosterAngle > 1) {
						this.boosterAngle -= 1;
					}
					const ph = this.boosterAngle;
					this.soundTurbo =
						(Math.sin(TAU * ph) + 0.5 * Math.sin(2 * TAU * ph) + 0.3 * Math.sin(3 * TAU * ph)) *
						clamp(blowerTurns / 60, 0, 3) *
						(0.25 + Math.max(0, pressureRatio - 1)) *
						14;
					throttleFlow = blowerFlow - bypassFlow;
					this.blowerOutletTemp = outletTemp * 0.55 + 318 * 0.45;
				}
			}
			// the box itself
			const inletTemp = this.turboSpec
				? this.chargeTemp
				: this.blowerSpec
					? this.blowerOutletTemp
					: T0;
			this.plenumPressure +=
				(gammaR / boxVolume) *
				(throttleFlow * (throttleFlow > 0 ? inletTemp : boxTemp) - heatOut) *
				dt;
			if (this.plenumPressure < 4e3) {
				this.plenumPressure = 4e3;
			}
			const mass = (this.plenumPressure * boxVolume) / (R * boxTemp);
			if (throttleFlow > 0) {
				this.plenumTemp += (inletTemp + 3 - boxTemp) * clamp((throttleFlow * dt) / mass, 0, 0.1);
			}
		}

		/* exhaust gas spins a wheel, the wheel squeezes intake air. Surge comes out of the equations
     by itself (Greitzer's model): if air can't leave, flow reverses through the compressor. */
		turbo(dt) {
			const spec = this.turboSpec;
			const pipes = this.turboPipes;
			const downpipe = pipes.dn;
			let waveSum = 0;
			let admittance = 0;
			for (const p of pipes.up) {
				waveSum += 2 * p.admittance * p.arrivedAtEnd;
				admittance += p.admittance;
			}
			const upstreamPressure = P0 + waveSum / admittance;
			const impedance = 1 / admittance;
			const downstreamPressure = P0 + 2 * downpipe.arrivedAtStart;
			const gasTemp = this.exhaustTemp;
			const nozzleArea = this.diesel
				? spec.nozzleArea * (this.vaneOpening || 0.3)
				: spec.nozzleArea;
			const flowArea = this.diesel
				? nozzleArea
				: nozzleArea + this.wastegate * spec.nozzleArea * 1.35;
			const C = flowArea / Math.sqrt(R * gasTemp);
			let flow = (0.7071 * C * upstreamPressure) / (1 + 0.7071 * C * impedance); // choked nozzle
			if (
				downstreamPressure + downpipe.impedance * flow >
				0.5 * (upstreamPressure - impedance * flow)
			) {
				const D = upstreamPressure - downstreamPressure;
				const S = impedance + downpipe.impedance;
				const h = 2 * C * C;
				if (D <= 0) {
					flow = 0;
				} else {
					const qa = 1 + h * downpipe.impedance * S;
					const qb = h * (downstreamPressure * S - downpipe.impedance * D);
					flow = (-qb + Math.sqrt(qb * qb + 4 * qa * h * downstreamPressure * D)) / (2 * qa);
				}
			}
			const inletPressure = upstreamPressure - impedance * flow;
			const outletPressure = downstreamPressure + downpipe.impedance * flow;
			this.turbineInletPressure += (inletPressure - this.turbineInletPressure) * 0.002;
			for (const p of pipes.up) {
				p.sentFromEnd = inletPressure - P0 - p.arrivedAtEnd;
			}
			downpipe.sentFromStart = outletPressure - P0 - downpipe.arrivedAtStart;
			const tipSpeed = this.turboSpeed * spec.wheelRadius;
			const flowRatio = this.compressorFlow / (spec.ratedFlow * clamp(tipSpeed / 330, 0.08, 1.6));
			if ((this.sampleCount & 3) === 0) {
				const pr = Math.max(1, inletPressure / outletPressure);
				const jetSpeed = Math.sqrt(2 * 1150 * gasTemp * Math.max(1e-6, 1 - Math.pow(pr, -0.25)));
				const speedRatio = (tipSpeed * 0.92) / (jetSpeed + 1);
				const efficiency = clamp(0.7 * (1 - Math.pow((speedRatio - 0.68) / 0.75, 2)), 0.12, 0.72);
				const share = nozzleArea / flowArea;
				this.turbinePower = flow * share * 1150 * gasTemp * (1 - Math.pow(pr, -0.25)) * efficiency;
				const bestRatio = Math.pow(1 + (0.72 * tipSpeed * tipSpeed) / (CP * T0), 3.5);
				this.maxPressureRatio = bestRatio;
				const compressorEfficiency = clamp(
					0.77 - 0.16 * (flowRatio - 1.25) * (flowRatio - 1.25),
					0.4,
					0.77,
				);
				const boostRatio = Math.max(1, this.chargePressure / (this.compressorInletPressure || P0));
				const tempRise = (T0 * (Math.pow(boostRatio, 0.286) - 1)) / compressorEfficiency;
				this.chargeTemp += (T0 + 12 + tempRise * 0.28 - this.chargeTemp) * 0.001;
				this.compressorPower =
					Math.abs(this.compressorFlow) * CP * tempRise +
					0.6e-3 * this.turboSpeed * this.turboSpeed * 0.0009 * spec.wheelRadius * 1000;
				const speedChange =
					(this.turbinePower - this.compressorPower) /
					(spec.wheelInertia * Math.max(this.turboSpeed, 800));
				this.turboSpeed = clamp(this.turboSpeed + speedChange * 4 * dt, 0, 480 / spec.wheelRadius);
				if (!this.running && this.rpm < 100) {
					this.turboSpeed *= 0.9999;
				}
			}
			// compressor curve: rises, peaks, falls. Left of the peak it is unstable.
			let curve;
			if (flowRatio < 0) {
				curve = 0.74 + 1.6 * flowRatio * flowRatio;
			} else if (flowRatio < 1) {
				const z = 1 - flowRatio;
				curve = 1 - 0.26 * z * z * (3 - 2 * z);
			} else {
				const z = (flowRatio - 1) / 1.75;
				curve = 1 - 0.55 * z * z - 0.45 * z * z * z * z;
			}
			if (curve < -3) {
				curve = -3;
			}
			const outletTarget =
				(this.compressorInletPressure || P0) * (1 + ((this.maxPressureRatio || 1) - 1) * curve) -
				(flowRatio > 0 ? 1 : -1) * flowRatio * flowRatio * 0.02e5;
			this.compressorFlow +=
				(((outletTarget - this.chargePressure) * (0.0019 * (spec.ratedFlow / 0.12))) / 0.55) *
				dt *
				1.0;
			const flowLimit = spec.ratedFlow * 4;
			this.compressorFlow = clamp(this.compressorFlow, -flowLimit * 0.5, flowLimit);
			this.surge += ((this.compressorFlow < 0 ? 1 : 0) - this.surge) * 0.0003;
			this.boosterAngle += (this.turboSpeed / TAU) * dt;
			if (this.boosterAngle > 1) {
				this.boosterAngle -= 1;
			}
			const ph = this.boosterAngle;
			const turnsPerSecond = this.turboSpeed / TAU;
			const a = clamp(turnsPerSecond / 1500, 0, 2);
			this.soundTurbo =
				Math.sin(TAU * ph) * 0.7 * a * a * 1.1 +
				this.random.g() * this.compressorFlow * this.compressorFlow * 30;
		}

		fillNow() {
			const r = (this.speed / TAU) * this.airPerTurn * 1.184;
			return r > 1e-4 ? this.airFlow / r : 0;
		}
	}
	ES.Engine = Engine;
	ES.Pipe = Pipe;
	if (typeof module !== "undefined") {
		module.exports = ES;
	}
})(typeof self !== "undefined" ? self : globalThis);
