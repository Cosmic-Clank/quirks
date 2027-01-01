// audio.js: gets the sound from the simulation to your speakers.
//
// The best way is speaker.js, which runs on the browser's own audio thread. If the
// browser won't allow that, we schedule blocks of sound by hand from here.
//
// On the way out the sound passes through a few stages:
//   input -> dry -----------> compressor -> volume -> speakers
//         -> echo -> wet ---/           \-> analyser (for the Sound window)
// With a PlayStation 5 controller on a cable, it can also come out of the controller.
(function () {
	"use strict";
	const SAMPLE_RATE = 48000;

	// How each place sounds: how long the echo lasts, how loud it is, and where its treble ends (Hz).
	const ROOMS = {
		open: { seconds: 0.5, echo: 0.06, treble: 3000 },
		garage: { seconds: 1.1, echo: 0.28, treble: 5200 },
		tunnel: { seconds: 3.2, echo: 0.42, treble: 3200 },
	};

	// The speaker in a controller is tiny. Deep notes only make it rattle, so leave them out (Hz).
	const CONTROLLER_LOWEST = 180;

	class AudioOut {
		constructor(worker) {
			this.worker = worker;
			this.on = false;
			this.vol = 0.8;
			this.room = "open";
			this.mode = "none"; // "speaker" or "basic", once started
			this.place = "computer"; // or "controller", or "both"
		}

		// Browsers only allow sound after a click or key press, so this is called then.
		async start() {
			if (this.ctx) {
				await this.ctx.resume();
				this.on = true;
				return;
			}
			const Context = window.AudioContext || window.webkitAudioContext;
			if (!Context) {
				throw new Error("no audio");
			}
			try {
				this.ctx = new Context({ sampleRate: SAMPLE_RATE, latencyHint: "interactive" });
			} catch (e) {
				this.ctx = new Context();
			}
			this.connectStages();
			this.setRoom(this.room);
			if (!(await this.startSpeaker())) {
				this.mode = "basic";
				this.nextStart = 0; // when the next block should begin to play
				this.ordered = 0; // blocks asked for but not here yet
				setInterval(() => this.pump(), 15);
			}
			await this.ctx.resume();
			this.on = true;
		}

		connectStages() {
			const ctx = this.ctx;
			this.input = ctx.createGain();
			this.dry = ctx.createGain();
			this.wet = ctx.createGain();
			this.echo = ctx.createConvolver();
			// The compressor turns loud moments down, so backfires don't hurt.
			this.compressor = ctx.createDynamicsCompressor();
			this.compressor.threshold.value = -10;
			this.compressor.ratio.value = 5;
			this.compressor.attack.value = 0.004;
			this.compressor.release.value = 0.16;
			this.output = ctx.createGain();
			this.output.gain.value = this.vol;
			this.analyser = ctx.createAnalyser();
			this.analyser.fftSize = 8192;
			this.analyser.smoothingTimeConstant = 0.55;
			this.analyser.minDecibels = -105;
			this.analyser.maxDecibels = -18;

			this.input.connect(this.dry);
			this.input.connect(this.echo);
			this.echo.connect(this.wet);
			this.dry.connect(this.compressor);
			this.wet.connect(this.compressor);
			this.compressor.connect(this.analyser);
			this.compressor.connect(this.output);
			this.computer = ctx.createGain();
			this.output.connect(this.computer);
			this.computer.connect(ctx.destination);
		}

		// Can this browser send sound to a speaker of our choice?
		static get canChoosePlace() {
			return "setSinkId" in HTMLMediaElement.prototype && !!navigator.mediaDevices;
		}

		// Find the controller among the speakers. Browsers only tell a page which speakers
		// there are after you allow the microphone. We don't need it, so it is switched off
		// again at once.
		async findController() {
			const look = async () => {
				const devices = await navigator.mediaDevices.enumerateDevices();
				return devices.find(
					d =>
						d.kind === "audiooutput" &&
						!["default", "communications"].includes(d.deviceId) &&
						/054c|dualsense|wireless controller/i.test(d.label) &&
						!/xbox/i.test(d.label),
				);
			};
			const found = await look();
			if (found) {
				return found;
			}
			const microphone = await navigator.mediaDevices.getUserMedia({ audio: true });
			microphone.getTracks().forEach(track => track.stop());
			return look();
		}

		// place is "computer", "controller" or "both". Needs start() first. Returns false if the
		// controller's speaker isn't there.
		async playFrom(place) {
			if (place !== "computer" && !(await this.connectController())) {
				return false;
			}
			this.place = place;
			this.computer.gain.value = place === "controller" ? 0 : 1;
			if (this.controller) {
				if (place === "computer") {
					this.controller.pause();
				} else {
					await this.controller.play();
				}
			}
			return true;
		}

		async connectController() {
			const device = await this.findController();
			if (!device) {
				return false;
			}
			if (!this.controller) {
				const ctx = this.ctx;
				// There is one speaker, so mix left and right together.
				const mono = ctx.createGain();
				mono.channelCount = 1;
				mono.channelCountMode = "explicit";
				const noBass = ctx.createBiquadFilter();
				noBass.type = "highpass";
				noBass.frequency.value = CONTROLLER_LOWEST;
				// Our sound can only go to one place, so a second player takes a copy of it.
				const copy = ctx.createMediaStreamDestination();
				this.output.connect(mono);
				mono.connect(noBass);
				noBass.connect(copy);
				this.controller = new Audio();
				this.controller.srcObject = copy.stream;
			}
			await this.controller.setSinkId(device.deviceId);
			return true;
		}

		// Try the good way. Returns false if this browser can't do it.
		async startSpeaker() {
			const ctx = this.ctx;
			if (!ctx.audioWorklet || ctx.sampleRate !== SAMPLE_RATE) {
				return false;
			}
			try {
				await ctx.audioWorklet.addModule("ui/speaker.js");
				const speaker = new AudioWorkletNode(ctx, "speaker", {
					numberOfInputs: 0,
					outputChannelCount: [2],
				});
				// A channel is a private line with two ends: one for the audio thread,
				// one for the simulation.
				const line = new MessageChannel();
				speaker.port.postMessage({ port: line.port1 }, [line.port1]);
				this.worker.postMessage({ t: "port" }, [line.port2]);
				speaker.connect(this.input);
				this.mode = "speaker";
				return true;
			} catch (e) {
				return false;
			}
		}

		// The other way: keep about a tenth of a second of sound scheduled ahead.
		pump() {
			if (this.ctx.state !== "running") {
				return;
			}
			const size = 1024;
			const ahead = this.nextStart - this.ctx.currentTime + (this.ordered * size) / SAMPLE_RATE;
			if (ahead < 0.11 && this.ordered < 6) {
				this.ordered++;
				this.worker.postMessage({ t: "block", n: size });
				if (ahead < 0.06) {
					this.ordered++;
					this.worker.postMessage({ t: "block", n: size });
				}
			}
		}

		// A block we asked for has arrived: play it right after the one before.
		block(message) {
			if (this.mode !== "basic") {
				return;
			}
			this.ordered--;
			const ctx = this.ctx;
			const buffer = ctx.createBuffer(2, message.L.length, SAMPLE_RATE);
			buffer.copyToChannel(message.L, 0);
			buffer.copyToChannel(message.R, 1);
			const player = ctx.createBufferSource();
			player.buffer = buffer;
			player.connect(this.input);
			if (this.nextStart < ctx.currentTime + 0.01) {
				this.nextStart = ctx.currentTime + 0.04; // we fell behind, so catch up
			}
			player.start(this.nextStart);
			this.nextStart += buffer.duration;
		}

		async stop() {
			if (this.ctx) {
				await this.ctx.suspend();
			}
			this.on = false;
		}

		volume(value) {
			this.vol = value;
			if (this.output) {
				this.output.gain.setTargetAtTime(value, this.ctx.currentTime, 0.03);
			}
		}

		// Echoes, without any recordings. Clap in a tunnel and you hear thousands of
		// reflections fading away, which is just noise that gets quieter. So that is what
		// we make: fading noise with the treble taken off.
		setRoom(name) {
			this.room = name;
			if (!this.ctx) {
				return;
			}
			const room = ROOMS[name];
			const rate = this.ctx.sampleRate;
			const length = (room.seconds * rate) | 0;
			const buffer = this.ctx.createBuffer(2, length, rate);
			const smoothing = 1 - Math.exp((-6.283 * room.treble) / rate);
			for (let channel = 0; channel < 2; channel++) {
				const samples = buffer.getChannelData(channel);
				let smooth = 0;
				for (let i = 0; i < length; i++) {
					const t = i / rate;
					let x = (Math.random() * 2 - 1) * Math.exp((-t * 6.9) / room.seconds);
					if (name === "open") {
						// outdoors there are only a few things to bounce off
						x *= Math.random() < 0.04 ? 5 : 0.3;
					} else if (t < 0.05 && Math.random() < 0.01) {
						// the first bounces off the walls are the loudest
						x *= 8;
					}
					smooth += (x - smooth) * smoothing;
					samples[i] = smooth;
				}
			}
			this.echo.normalize = true;
			this.echo.buffer = buffer;
			this.wet.gain.value = room.echo * 2.2;
			this.dry.gain.value = 1 - room.echo * 0.5;
		}

		// How loud each note is right now, from low to high, or null without sound.
		fft() {
			if (!this.analyser || !this.on) {
				return null;
			}
			this.spectrum = this.spectrum || new Uint8Array(this.analyser.frequencyBinCount);
			this.analyser.getByteFrequencyData(this.spectrum);
			return this.spectrum;
		}
	}
	window.AudioOut = AudioOut;
})();
