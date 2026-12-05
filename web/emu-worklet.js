// Plays what the emulation worker renders. The worker sends interleaved stereo blocks over a MessagePort of its own
// ({ e: epoch, b: Float32Array }); this side tells it how many frames it has played ({ e, played }), and the worker
// keeps the queue at its target from that. An empty queue plays silence and, while a device runs, counts an underrun.
// The epoch, raised by the worker at every boot, keeps blocks and counts of an earlier run apart.
class Emu88Output extends AudioWorkletProcessor {
	constructor() {
		super();
		this.queue = [];
		this.pos = 0;		// frames of queue[0] already played
		this.queued = 0;	// frames waiting
		this.epoch = -1;
		this.played = 0;
		this.running = false;
		this.underruns = 0;
		this.peak = 0;
		this.quanta = 0;
		this.stat = 0;
		this.fed = false;	// the queue was primed since the reset: from then on it plays, and silence is an underrun
		this.prime = 0;
		this.port.onmessage = (e) => {
			if (e.data.emu) {
				this.emu = e.data.emu;
				this.emu.onmessage = (ev) => this.fromEmu(ev.data);
			}
		};
	}

	fromEmu(d) {
		if (d.reset !== undefined) {
			this.epoch = d.reset;
			this.queue.length = 0;
			this.pos = this.queued = this.played = 0;
			this.running = true;
			this.fed = false;
			this.prime = d.prime || 0;
		} else if (d.stop !== undefined) {
			this.running = false;
			this.queue.length = 0;
			this.pos = this.queued = 0;
		} else if (d.e === this.epoch && this.running) {
			this.queue.push(d.b);
			this.queued += d.b.length >> 1;
			// start once the worker has rendered the whole target: the first blocks after a boot are the slowest
			if (this.queued >= this.prime) this.fed = true;
		}
	}

	process(inputs, outputs) {
		const out = outputs[0], L = out[0], R = out[1] || out[0], n = L.length;
		let i = 0;
		while (this.fed && i < n && this.queue.length) {
			const b = this.queue[0], avail = (b.length >> 1) - this.pos, take = Math.min(avail, n - i);
			for (let k = 0, s = this.pos * 2; k < take; k++, s += 2) {
				L[i + k] = b[s];
				R[i + k] = b[s + 1];
			}
			i += take;
			this.pos += take;
			this.queued -= take;
			if (this.pos * 2 >= b.length) { this.queue.shift(); this.pos = 0; }
		}
		for (let k = 0; k < i; k++) {
			const a = Math.max(Math.abs(L[k]), Math.abs(R[k]));
			if (a > this.peak) this.peak = a;
		}
		if (i < n) {
			L.fill(0, i); R.fill(0, i);
			if (this.running && this.fed) this.underruns++;
		}
		if (this.running && this.fed) {
			this.played += n;
			if ((++this.quanta & 1) === 0 && this.emu) this.emu.postMessage({ e: this.epoch, played: this.played });
		}
		// a few times a second, for the page's status line
		if (++this.stat >= 128) {
			this.stat = 0;
			this.port.postMessage({ queued: this.queued, underruns: this.underruns, peak: this.peak });
			this.peak = 0;
		}
		return true;
	}
}

registerProcessor('emu88-output', Emu88Output);
