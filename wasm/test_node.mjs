// Drives build-web/emu88.js from Node: lists the devices, boots one, plays a chord, renders.
//
//   node wasm/test_node.mjs --rom DIR [--rom DIR ...] [--deep] [--device KEY|ID] [--seconds N]
//                           [--wav out.wav] [--raw out.f32] [--module build-web/site/emu88.js]
//
// ROM images under each DIR (top level; --deep for subfolders too) are copied into the module's
// file system, the library identifies them by content.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const args = process.argv.slice(2);
const opt = { rom: [], deep: false, device: null, seconds: 3, wav: null,
	module: path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1')), '../build-web/site/emu88.js') };
for (let i = 0; i < args.length; i++) {
	const a = args[i];
	if (a === '--rom') opt.rom.push(args[++i]);
	else if (a === '--deep') opt.deep = true;
	else if (a === '--device') opt.device = args[++i];
	else if (a === '--seconds') opt.seconds = Number(args[++i]);
	else if (a === '--wav') opt.wav = args[++i];
	else if (a === '--raw') opt.raw = args[++i];
	else if (a === '--module') opt.module = path.resolve(args[++i]);
	else throw new Error('unknown argument ' + a);
}

const { default: createEmu88 } = await import(pathToFileURL(opt.module).href);
const m = await createEmu88();

const cstr = (s) => { const n = m.lengthBytesUTF8(s) + 1; const p = m._malloc(n); m.stringToUTF8(s, p, n); return p; };
const text = (fn) => { const n = fn(0, 0); const p = m._malloc(n + 1); fn(p, n + 1); const s = m.UTF8ToString(p); m._free(p); return s; };

// ROM images: anything from 32 KiB to 64 MiB that looks like a dump.
const ROM_EXT = /\.(bin|rom|ic\d+|u\d+|mid|syx|img|dat|)$/i;
let copied = 0, bytes = 0;
m.FS.mkdir('/roms');
function addDir(dir, depth) {
	for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
		const p = path.join(dir, e.name);
		if (e.isDirectory()) { if (opt.deep && depth < 3) addDir(p, depth + 1); continue; }
		if (!ROM_EXT.test(e.name)) continue;
		const size = fs.statSync(p).size;
		if (size < 32 * 1024 || size > 64 * 1024 * 1024) continue;
		const data = fs.readFileSync(p);
		m.FS.writeFile(`/roms/${copied}_${e.name.replace(/[^\w.\-]/g, '_')}`, data);
		copied++; bytes += size;
	}
}
for (const d of opt.rom) addDir(d, 0);
console.log(`library ${m.UTF8ToString(m._emu88_get_library_version_string())}, ${copied} images (${(bytes / 1048576).toFixed(1)} MiB) in /roms`);

let t0 = performance.now();
const p = cstr('/roms'); m._emu88_set_rom_path(p); m._free(p);
console.log(`rom scan ${(performance.now() - t0).toFixed(0)} ms`);

const devices = [];
for (let i = 0; i < m._emu88_get_device_count(); i++) {
	const id = m._emu88_get_device_id(i);
	devices.push({ id, key: m.UTF8ToString(m._emu88_get_device_key(id)), name: m.UTF8ToString(m._emu88_get_device_name(id)),
		ok: !!m._emu88_is_device_available(id) });
}
for (const d of devices) console.log(`  ${d.ok ? '*' : ' '} ${String(d.id).padStart(2)} ${d.key.padEnd(10)} ${d.name}`);
if (opt.device === null) process.exit(0);

const dev = devices.find(d => d.key === opt.device || String(d.id) === opt.device);
if (!dev) throw new Error('no device ' + opt.device);
if (!dev.ok) {
	console.log(text((b, n) => m._emu88_describe_device_roms(dev.id, b, n)));
	process.exit(1);
}

const ctx = m._emu88_create_context();
m._emu88_select_device(ctx, dev.id);
t0 = performance.now();
const rc = m._emu88_open_synth(ctx);
const bootMs = performance.now() - t0;
const rate = m._emu88_get_actual_stereo_output_samplerate(ctx);
console.log(`open ${dev.key}: rc ${rc}, boot ${(bootMs / 1000).toFixed(2)} s, ${rate} Hz, ${m._emu88_get_midi_port_count(ctx)} port(s)`);
if (rc !== 0) process.exit(1);

// A chord on the device's first channel, then a snare on 10, released after half the time.
const ch = m._emu88_get_device_first_midi_channel(dev.id);
const msg = (st, d1, d2) => m._emu88_play_msg(ctx, st | (d1 << 8) | (d2 << 16));
for (const n of [60, 64, 67]) msg(0x90 | ch, n, 100);
msg(0x99, 38, 110);

const frames = Math.round(opt.seconds * rate);
const block = 512;
const buf = m._malloc(block * 2 * 4);
const out = new Float32Array(frames * 2);
let rendered = 0, released = false;
t0 = performance.now();
while (rendered < frames) {
	if (!released && rendered >= frames / 2) {
		for (const n of [60, 64, 67]) msg(0x80 | ch, n, 0);
		released = true;
	}
	const n = Math.min(block, frames - rendered);
	m._emu88_render_float(ctx, buf, n);
	out.set(m.HEAPF32.subarray(buf >> 2, (buf >> 2) + n * 2), rendered * 2);
	rendered += n;
}
const renderMs = performance.now() - t0;
m._free(buf);

let sl = 0, sr = 0, pk = 0;
for (let i = 0; i < frames; i++) { sl += out[2 * i] ** 2; sr += out[2 * i + 1] ** 2; pk = Math.max(pk, Math.abs(out[2 * i]), Math.abs(out[2 * i + 1])); }
const db = (x) => (20 * Math.log10(Math.sqrt(x / frames) + 1e-12)).toFixed(1);
console.log(`render ${opt.seconds} s in ${(renderMs / 1000).toFixed(2)} s (${(opt.seconds * 1000 / renderMs).toFixed(2)}x realtime), RMS L ${db(sl)} dB R ${db(sr)} dB, peak ${pk.toFixed(3)}`);
const lcd = text((b, n) => m._emu88_get_display_text(ctx, 0, b, n));
if (lcd) console.log('display:\n' + lcd);

if (opt.wav) {
	const pcm = Buffer.alloc(44 + frames * 4);
	pcm.write('RIFF', 0); pcm.writeUInt32LE(36 + frames * 4, 4); pcm.write('WAVEfmt ', 8);
	pcm.writeUInt32LE(16, 16); pcm.writeUInt16LE(1, 20); pcm.writeUInt16LE(2, 22); pcm.writeUInt32LE(rate, 24);
	pcm.writeUInt32LE(rate * 4, 28); pcm.writeUInt16LE(4, 32); pcm.writeUInt16LE(16, 34);
	pcm.write('data', 36); pcm.writeUInt32LE(frames * 4, 40);
	for (let i = 0; i < frames * 2; i++) pcm.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(out[i] * 32767))), 44 + i * 2);
	fs.writeFileSync(opt.wav, pcm);
	console.log('wrote ' + opt.wav);
}
if (opt.raw) fs.writeFileSync(opt.raw, Buffer.from(out.buffer));	// interleaved float32, as tools/emu88render writes
m._emu88_free_context(ctx);
