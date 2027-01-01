// dualsense.js: talks straight to a PlayStation 5 controller.
//
// Browsers let any page read a controller and make it rumble. But the best parts of a
// DualSense, the triggers that push back and the lights, are not covered by that. So we
// use WebHID, which can send raw bytes to a device. It only exists in Chrome, Edge and
// other Chromium browsers on a computer, and the browser asks you first.
//
// Everything goes into one block of 47 bytes: how hard the motors spin, what each trigger
// should do, and the colors of the lights. Sony doesn't document it. The layout here
// follows the PlayStation driver in the Linux kernel (hid-playstation.c), and the trigger
// effects follow Nielk1's notes:
// https://gist.github.com/Nielk1/6d54cc2c00d2201ccb8c2720ad7538db
(function () {
	"use strict";

	const SONY = 0x054c;
	const MODELS = [0x0ce6, 0x0df2]; // DualSense, DualSense Edge

	// Where things sit in the block.
	const SETTINGS = 47;
	const AT = {
		motorFlags: 0,
		lightFlags: 1,
		weakMotor: 2,
		strongMotor: 3,
		speakerVolume: 5,
		soundPath: 7,
		rightTrigger: 10,
		leftTrigger: 21,
		speakerBoost: 37,
		setupFlags: 38,
		lightSetup: 41,
		smallLights: 43,
		lightBar: 44,
	};

	// A cable and Bluetooth use different kinds of messages ("reports").
	const USB_OUT = 0x02;
	const BLUETOOTH = 0x31;
	const BLUETOOTH_SIZE = 77;

	// Where the controller plays sound it gets over the cable.
	const TO_HEADPHONES = 0x00;
	const TO_SPEAKER = 0x30;
	const SPEAKER_VOLUME = 0x64; // the loudest it goes
	const SPEAKER_BOOST = 2; // two steps, about 6 dB

	// --- Trigger effects -----------------------------------------------------------------
	// A trigger's travel is split into 10 zones, from barely touched to fully pressed. Each
	// zone has a strength from 0 (nothing) to 8 (very stiff).

	// Pack a strength per zone: one bit says whether a zone does anything, three bits how much.
	function packZones(mode, zones) {
		let active = 0;
		let strengths = 0;
		zones.forEach((strength, i) => {
			if (strength > 0) {
				active |= 1 << i;
				strengths |= (strength - 1) << (3 * i);
			}
		});
		return [
			mode,
			active & 255,
			active >> 8,
			strengths & 255,
			(strengths >> 8) & 255,
			(strengths >> 16) & 255,
			(strengths >> 24) & 255,
			0,
			0,
			0,
			0,
		];
	}

	// effect: { zones: [10 strengths], hz: 0 }. With hz, the trigger shakes instead of pushing.
	function triggerBytes(effect) {
		if (!effect || !effect.zones.some(z => z > 0)) {
			return [0x05, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]; // let go
		}
		const bytes = packZones(effect.hz ? 0x26 : 0x21, effect.zones);
		bytes[9] = effect.hz || 0;
		return bytes;
	}

	// Bluetooth messages end with a checksum (CRC-32), or the controller ignores them.
	function checksum(bytes) {
		let crc = 0xffffffff;
		for (const byte of bytes) {
			crc ^= byte;
			for (let bit = 0; bit < 8; bit++) {
				crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
			}
		}
		return ~crc >>> 0;
	}

	class DualSense {
		constructor() {
			this.device = null;
			this.pad = null; // what is pressed, in the same form the browser uses
			this.padAt = -1e9;
			this.sequence = 0;
			this.lastSent = "";
			this.busy = false;
			this.speakerOn = false;
			this.headphones = false; // is something plugged into the controller?
			this.soundChanged = false; // do we need to tell it where to play sound?
		}

		static get supported() {
			return "hid" in navigator;
		}

		get connected() {
			return !!(this.device && this.device.opened);
		}

		// ask = true shows the browser's own pop-up, which is only allowed after a click.
		// Without it, we only pick up a controller you allowed on an earlier visit.
		async connect(ask) {
			if (!DualSense.supported || this.connected) {
				return this.connected;
			}
			const filters = MODELS.map(productId => ({ vendorId: SONY, productId }));
			const found = ask
				? await navigator.hid.requestDevice({ filters })
				: await navigator.hid.getDevices();
			const device = found.find(d => d.vendorId === SONY && MODELS.includes(d.productId));
			if (!device) {
				return false;
			}
			if (!device.opened) {
				await device.open();
			}
			this.device = device;
			this.lastSent = "";
			this.wireless = device.collections.some(c =>
				(c.outputReports || []).some(r => r.reportId === BLUETOOTH),
			);
			device.addEventListener("inputreport", event => this.read(event));
			if (this.wireless) {
				// Over Bluetooth the controller starts in a simple mode. Asking for its
				// calibration data switches it to the full one.
				try {
					await device.receiveFeatureReport(0x05);
				} catch (e) {
					// it may have been switched already
				}
				await this.stopBlueIntro();
			}
			return true;
		}

		disconnected(device) {
			if (device === this.device) {
				this.device = null;
				this.pad = null;
			}
		}

		// The speaker in the controller is off until you ask for it. This only opens the way.
		// The sound itself goes there like to any other speaker, see audio.js.
		setSpeaker(on) {
			this.speakerOn = on;
			this.soundChanged = true;
		}

		// Sticks, triggers and buttons. Once we use the full mode, some browsers lose track
		// of the controller over Bluetooth, so we read it ourselves.
		read(event) {
			let start = 0;
			if (event.reportId === BLUETOOTH) {
				start = 1;
			} else if (this.wireless || event.reportId !== 0x01) {
				return;
			}
			const data = event.data;
			if (data.byteLength < start + 10) {
				return;
			}
			const byte = i => data.getUint8(start + i);
			const axis = i => (byte(i) - 127.5) / 127.5;
			const [first, second, third] = [byte(7), byte(8), byte(9)];
			// The arrow pad is one number: 0 is up, then clockwise in eighths. 8 is nothing.
			const arrows = first & 15;
			const on = pressed => ({ pressed: !!pressed, value: pressed ? 1 : 0 });
			const trigger = i => ({ pressed: byte(i) > 30, value: byte(i) / 255 });
			this.pad = {
				id: "DualSense",
				axes: [axis(0), axis(1), axis(2), axis(3)],
				buttons: [
					on(first & 32), // cross
					on(first & 64), // circle
					on(first & 16), // square
					on(first & 128), // triangle
					on(second & 1), // L1
					on(second & 2), // R1
					trigger(4), // L2
					trigger(5), // R2
					on(second & 16), // create
					on(second & 32), // options
					on(second & 64), // left stick
					on(second & 128), // right stick
					on([7, 0, 1].includes(arrows)),
					on([3, 4, 5].includes(arrows)),
					on([5, 6, 7].includes(arrows)),
					on([1, 2, 3].includes(arrows)),
					on(third & 1), // PS button
					on(third & 2), // touchpad
				],
			};
			this.padAt = performance.now();
			if (data.byteLength > start + 53) {
				const headphones = (byte(53) & 1) === 1;
				if (headphones !== this.headphones) {
					this.headphones = headphones;
					this.soundChanged = this.soundChanged || this.speakerOn;
				}
			}
		}

		// feel: { strong, weak, left, right, light: [red, green, blue], leds }
		// Motors go from 0 to 1. leds has one bit for each of the five small lights.
		send(feel) {
			if (!this.connected || this.busy) {
				return;
			}
			const block = new Uint8Array(SETTINGS);
			// These flags say which parts of the block the controller should listen to.
			block[AT.motorFlags] = 0x01 | 0x02 | 0x04 | 0x08; // both motors, both triggers
			block[AT.lightFlags] = 0x04 | 0x10; // light bar, small lights
			block[AT.weakMotor] = Math.round(feel.weak * 255);
			block[AT.strongMotor] = Math.round(feel.strong * 255);
			block.set(triggerBytes(feel.right), AT.rightTrigger);
			block.set(triggerBytes(feel.left), AT.leftTrigger);
			block[AT.smallLights] = feel.leds | 0x20; // 0x20: switch at once, don't fade
			block.set(feel.light, AT.lightBar);
			if (this.soundChanged) {
				this.soundChanged = false;
				this.addSoundSettings(block);
			}
			this.write(block);
		}

		// Sent only when something changes, not with every message. With headphones plugged in,
		// the sound goes there, like you would expect.
		addSoundSettings(block) {
			block[AT.motorFlags] |= 0x20 | 0x80; // listen to the volume and the path
			block[AT.lightFlags] |= 0x80; // and to the boost
			block[AT.speakerVolume] = SPEAKER_VOLUME;
			block[AT.soundPath] = this.speakerOn && !this.headphones ? TO_SPEAKER : TO_HEADPHONES;
			block[AT.speakerBoost] = SPEAKER_BOOST;
		}

		// Before it listens to our colors, a wireless DualSense wants its start-up light off.
		stopBlueIntro() {
			const block = new Uint8Array(SETTINGS);
			block[AT.setupFlags] = 0x02;
			block[AT.lightSetup] = 0x02;
			return this.write(block);
		}

		async write(block) {
			const text = block.join();
			if (text === this.lastSent) {
				return; // nothing new to say
			}
			this.lastSent = text;
			this.busy = true;
			try {
				if (this.wireless) {
					const message = new Uint8Array(BLUETOOTH_SIZE);
					message[0] = this.sequence << 4;
					message[1] = 0x10;
					message.set(block, 2);
					this.sequence = (this.sequence + 1) % 16;
					// 0xa2 isn't sent, but the controller counts it in the checksum
					const sum = checksum([0xa2, BLUETOOTH, ...message.subarray(0, BLUETOOTH_SIZE - 4)]);
					new DataView(message.buffer).setUint32(BLUETOOTH_SIZE - 4, sum, true);
					await this.device.sendReport(BLUETOOTH, message);
				} else {
					await this.device.sendReport(USB_OUT, block);
				}
			} catch (e) {
				this.lastSent = ""; // try again next time
				this.soundChanged = this.speakerOn;
			}
			this.busy = false;
		}
	}

	window.DualSense = DualSense;
})();
