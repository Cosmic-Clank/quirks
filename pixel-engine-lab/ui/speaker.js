// speaker.js: runs on the browser's audio thread, the one that feeds the speakers.
//
// It talks straight to the simulation worker, so a busy page can't make the sound
// stutter. It keeps a small stock of finished sound and asks the worker for more
// whenever that runs low. If it ever runs out anyway, it keeps a bigger stock from
// then on, and slowly goes back to a smaller one (less delay) when all is calm.
const BLOCK = 384; // samples to ask for at a time. 48,000 samples are one second.

class Speaker extends AudioWorkletProcessor {
	constructor() {
		super();
		this.simulation = null; // the line to the worker
		this.queue = []; // blocks of sound waiting to be played
		this.offset = 0; // how far into the first block we are
		this.stock = 0; // samples waiting in the queue
		this.ordered = 0; // samples asked for but not here yet
		this.target = 3072; // how much stock to aim for
		this.calls = 0;
		this.calm = 0; // calls since the last time we ran out
		this.playing = false;
		this.lastSample = 0;
		this.port.onmessage = event => {
			if (!event.data.port) {
				return;
			}
			this.simulation = event.data.port;
			this.simulation.onmessage = answer => {
				this.queue.push(answer.data);
				this.stock += answer.data.L.length;
				this.ordered -= answer.data.L.length;
			};
		};
	}

	// The browser calls this about 375 times a second for the next 128 samples.
	process(_inputs, outputs) {
		const left = outputs[0][0];
		const right = outputs[0][1] || left;
		const count = left.length;
		if (!this.simulation) {
			return true;
		}
		this.calls++;
		while (this.stock + this.ordered < this.target) {
			this.ordered += BLOCK;
			this.simulation.postMessage({ t: "block", n: BLOCK });
		}

		if (this.stock < count) {
			// Ran out. Fade to silence, which is less ugly than a click.
			if (this.playing) {
				this.playing = false;
				this.calm = 0;
				if (this.calls > 750 && this.target < 9000) {
					this.target += 768;
				}
				this.port.postMessage({ miss: 1, target: this.target });
			}
			for (let i = 0; i < count; i++) {
				this.lastSample *= 0.98;
				left[i] = this.lastSample;
				right[i] = this.lastSample;
			}
			return true;
		}

		this.playing = true;
		for (let i = 0; i < count; i++) {
			const block = this.queue[0];
			left[i] = block.L[this.offset];
			right[i] = block.R[this.offset];
			this.offset++;
			if (this.offset >= block.L.length) {
				this.queue.shift();
				this.offset = 0;
			}
		}
		this.stock -= count;
		this.lastSample = left[count - 1];
		this.calm++;
		if (this.calm > 3000 && this.target > 2304) {
			this.target -= BLOCK;
			this.calm = 0;
		}
		return true; // keep going
	}
}
registerProcessor("speaker", Speaker);
