// The emulation: emu88.wasm in a worker, so that booting a device (seconds of firmware) and rendering never block the
// page. Audio goes straight to the AudioWorklet over a MessagePort; everything else is a message to or from the page.
//
// page -> worker  { t: 'init', audio: MessagePort }   { t: 'roms', files: [File] }   { t: 'boot', id, sampleRate }
//                 { t: 'off' }  { t: 'midi', groups, data }  { t: 'midiOut', on }  { t: 'reset' }  { t: 'silence' }
//                 { t: 'target', frames }
//                 { t: 'panel', on }  { t: 'buttons', lo, hi }  { t: 'mv30', lo, hi, foot }  { t: 'encoder', d }
//                 { t: 'songs', files: [File] }  { t: 'player', op: play|toggle|stop|remove|move|clear, index, from, to }
//                 { t: 'songReset', mode }
// worker -> page  { t: 'ready', version, devices }  { t: 'devices', devices, files }  { t: 'booting', id }
//                 { t: 'booted', ... }  { t: 'off' }  { t: 'error', message }  { t: 'stats', load, buffered }
//                 { t: 'panel', leds, screens }  { t: 'midiOut', data }  { t: 'songs', added, errors }
//                 { t: 'player', state, current, position, entries? }
import createEmu88 from './emu88.js';

const BLOCK = 256;				// frames per rendered block
const DOTS = 64 * 1024;			// the largest dot grid is the MV-30's 240 x 64
const SCREEN_SIZE = 4 * 4 + 80 + 64 + 28;	// sizeof(emu88_screen)
const MIDI_OUT = 64 * 1024;		// takes any message emu88_read_midi_out() keeps

let m = null, out = null;
const S = { ctx: 0, id: -1, epoch: 0, sent: 0, played: 0, target: 2048, running: false, rate: 0, ports: 1 };
let blockPtr = 0, msgPtr = 0, msgSize = 0, screenPtr = 0, dotsPtr = 0, midiOutPtr = 0;
let midiOutOn = false;			// the page sends the device's MIDI OUT somewhere
let panelTimer = 0, lastRevision = -1;
let busy = 0, statFrom = performance.now(), statTimer = 0;
let player = 0, songSeq = 0, playlistRevision = -1, statusRevision = -1;

const ready = createEmu88().then((mod) => {
	m = mod;
	blockPtr = m._malloc(BLOCK * 2 * 4);
	screenPtr = m._malloc(SCREEN_SIZE);
	dotsPtr = m._malloc(DOTS);
	midiOutPtr = m._malloc(MIDI_OUT);
	try { m.FS.mkdir('/roms'); } catch { }
	m.FS.mkdir('/songs');
	player = m._emu88_player_create();
	setInterval(pollPlayer, 100);
	post({ t: 'ready', version: m.UTF8ToString(m._emu88_get_library_version_string()), devices: devices() });
}, (e) => post({ t: 'error', message: 'The emulator failed to load: ' + e }));

self.onmessage = (e) => ready.then(() => { if (m) handle(e.data); });

function post(msg, transfer) { self.postMessage(msg, transfer || []); }

function cstr(s) {
	const n = m.lengthBytesUTF8(s) + 1, p = m._malloc(n);
	m.stringToUTF8(s, p, n);
	return p;
}
function text(fn) {
	const n = fn(0, 0), p = m._malloc(n + 1);
	fn(p, n + 1);
	const s = m.UTF8ToString(p);
	m._free(p);
	return s;
}

function devices() {
	const list = [];
	for (let i = 0; i < m._emu88_get_device_count(); i++) {
		const id = m._emu88_get_device_id(i), ok = !!m._emu88_is_device_available(id);
		list.push({
			id, ok,
			key: m.UTF8ToString(m._emu88_get_device_key(id)),
			name: m.UTF8ToString(m._emu88_get_device_name(id)),
			ports: m._emu88_get_device_midi_port_count(id),
			roms: ok ? '' : text((b, n) => m._emu88_describe_device_roms(id, b, n)),
		});
	}
	return list;
}

function handle(d) {
	switch (d.t) {
	case 'init':
		out = d.audio;
		out.onmessage = (e) => {
			if (e.data.e !== S.epoch) return;	// a count of an earlier run
			S.played = e.data.played;
			pump();
		};
		break;
	case 'roms': mountRoms(d.files); break;
	case 'boot': boot(d.id, d.sampleRate); break;
	case 'off': powerOff(); post({ t: 'off' }); break;
	case 'target': S.target = d.frames; pump(); break;
	case 'midi': if (S.ctx && S.running) midi(d.groups, d.data); break;
	case 'midiOut':
		midiOutOn = !!d.on;
		if (S.ctx) m._emu88_read_midi_out(S.ctx, midiOutPtr, MIDI_OUT);	// what came before is not sent
		break;
	case 'reset': if (S.ctx) m._emu88_play_device_reset(S.ctx); break;
	case 'silence': if (S.ctx) m._emu88_play_silence(S.ctx); break;
	case 'buttons': if (S.ctx) m._emu88_set_panel_buttons_wide(S.ctx, d.lo >>> 0, d.hi >>> 0); break;
	case 'mv30': if (S.ctx) m._emu88_set_mv30_panel(S.ctx, d.lo >>> 0, d.hi >>> 0, d.foot ? 1 : 0); break;
	case 'encoder': if (S.ctx) m._emu88_turn_panel_encoder(S.ctx, d.d | 0); break;
	case 'songs': addSongs(d.files); break;
	case 'player': playerCommand(d); break;
	case 'songReset': m._emu88_player_set_reset_mode(player, d.mode | 0); break;
	case 'panel':
		clearInterval(panelTimer);
		lastRevision = -1;
		if (d.on) panelTimer = setInterval(pollPanel, 33);
		break;
	}
}

// The user's ROM files, mounted where the library looks; they are read when needed, not copied. Each keeps its own
// name, which the library matches against the boards' standard filenames (a named, correctly sized image counts as
// that board's ROM even when its hash is unknown); a name seen before goes in a folder of its own.
function mountRoms(files) {
	powerOff();
	try { m.FS.unmount('/roms'); } catch { }
	const seen = new Map();
	const blobs = files.map((f) => {
		const n = seen.get(f.name) || 0;
		seen.set(f.name, n + 1);
		return { name: n ? `dup${n}/${f.name}` : f.name, data: f };
	});
	m.FS.mount(m.WORKERFS, { blobs }, '/roms');
	const p = cstr('/roms');
	const t0 = performance.now();
	m._emu88_set_rom_path(p);
	m._free(p);
	post({ t: 'devices', devices: devices(), files: files.length, scanMs: Math.round(performance.now() - t0) });
}

function powerOff() {
	S.running = false;
	if (player) m._emu88_player_stop(player);
	if (out) out.postMessage({ stop: S.epoch });
	if (S.ctx) m._emu88_free_context(S.ctx);
	S.ctx = 0;
	S.id = -1;
	clearInterval(statTimer);
}

function boot(id, sampleRate) {
	powerOff();
	post({ t: 'booting', id });
	const ctx = m._emu88_create_context();
	m._emu88_select_device(ctx, id);
	m._emu88_player_set_device(player, id);
	m._emu88_set_stereo_output_samplerate(ctx, sampleRate);
	const t0 = performance.now();
	const rc = m._emu88_open_synth(ctx);
	if (rc !== 0) {
		m._emu88_free_context(ctx);
		post({ t: 'error', message: `Power-on failed (code ${rc})`, id });
		post({ t: 'off' });
		return;
	}
	S.ctx = ctx;
	S.id = id;
	S.rate = m._emu88_get_actual_stereo_output_samplerate(ctx);
	S.ports = m._emu88_get_midi_port_count(ctx);
	S.epoch++;
	S.sent = S.played = 0;
	S.running = true;
	lastRevision = -1;
	out.postMessage({ reset: S.epoch, prime: S.target });
	post({ t: 'booted', id, bootMs: Math.round(performance.now() - t0), rate: S.rate,
		deviceRate: m._emu88_get_device_samplerate(ctx), ports: S.ports });
	busy = 0;
	statFrom = performance.now();
	statTimer = setInterval(stats, 1000);
	pump();
}

// Renders until the worklet holds `target` frames.
function pump() {
	if (!S.running || !out) return;
	const t0 = performance.now();
	while (S.sent - S.played < S.target) {
		m._emu88_player_render_float(player, S.ctx, blockPtr, BLOCK);
		const b = m.HEAPF32.slice(blockPtr >> 2, (blockPtr >> 2) + BLOCK * 2);
		out.postMessage({ e: S.epoch, b }, [b.buffer]);
		S.sent += BLOCK;
	}
	// the device's MIDI OUT, read even while it goes nowhere so that it never backs up
	const n = m._emu88_read_midi_out(S.ctx, midiOutPtr, MIDI_OUT);
	if (n && midiOutOn) {
		const data = m.HEAPU8.slice(midiOutPtr, midiOutPtr + n);
		post({ t: 'midiOut', data }, [data.buffer]);
	}
	busy += performance.now() - t0;
}

function stats() {
	const now = performance.now();
	post({ t: 'stats', load: busy / (now - statFrom), buffered: S.sent - S.played });
	busy = 0;
	statFrom = now;
}

// A message from a MIDI input to each part group it plays (bit n: group n). A device with fewer groups drops the
// others, as 88emuPlayer does.
function midi(groups, data) {
	if (data.length > msgSize) {
		if (msgPtr) m._free(msgPtr);
		msgSize = Math.max(256, data.length);
		msgPtr = m._malloc(msgSize);
	}
	m.HEAPU8.set(data, msgPtr);
	for (let port = 0; port < S.ports; port++)
		if (groups & (1 << port)) m._emu88_parse_stream_on_port(S.ctx, port, msgPtr, data.length);
}

// What the panel shows, when it changed.
function pollPanel() {
	if (!S.ctx || !S.running) return;
	const rev = m._emu88_get_display_revision(S.ctx);
	if (rev === lastRevision) return;
	lastRevision = rev;
	const screens = [], transfer = [];
	for (let i = 0; i < 2; i++) {
		const dots = m._emu88_get_screen(S.ctx, i, screenPtr, dotsPtr, DOTS);
		const u32 = m.HEAPU32, w = screenPtr >> 2, b = screenPtr + 16;
		const s = {
			type: u32[w], flags: u32[w + 1], width: u32[w + 2], height: u32[w + 3],
			ddram: m.HEAPU8.slice(b, b + 80), cgram: m.HEAPU8.slice(b + 80, b + 144), segments: m.HEAPU8.slice(b + 144, b + 169),
			dots: dots ? m.HEAPU8.slice(dotsPtr, dotsPtr + dots) : null,
		};
		if (s.dots) transfer.push(s.dots.buffer);
		screens.push(s);
	}
	post({ t: 'panel', leds: m._emu88_get_panel_leds(S.ctx), screens }, transfer);
}

// ---- the song player ----

// Each song in a folder of its own, so the playlist shows the file's own name.
function addSongs(files) {
	const reader = new FileReaderSync();
	let added = 0;
	const errors = [];
	for (const f of files) {
		const dir = `/songs/${songSeq++}`;
		m.FS.mkdir(dir);
		const path = `${dir}/${f.name.replace(/[\/]/g, '_')}`;
		m.FS.writeFile(path, new Uint8Array(reader.readAsArrayBuffer(f)));
		const p = cstr(path);
		if (m._emu88_player_add_file(player, p)) added++;
		else errors.push(text((b, n) => m._emu88_player_get_error(player, b, n)));
		m._free(p);
	}
	post({ t: 'songs', added, errors });
	pollPlayer();
}

function playerCommand(d) {
	switch (d.op) {
	case 'play': m._emu88_player_play(player, d.index); break;
	case 'toggle': m._emu88_player_toggle(player); break;
	case 'stop': m._emu88_player_stop(player); break;
	case 'remove': m._emu88_player_remove(player, d.index); break;
	case 'move': m._emu88_player_move(player, d.from, d.to); break;
	case 'clear': m._emu88_player_clear(player); break;
	}
	pollPlayer();
}

// The playlist when it changed, the state when that did.
function pollPlayer() {
	if (!player) return;
	const lr = m._emu88_player_get_playlist_revision(player), sr = m._emu88_player_get_status_revision(player);
	if (lr === playlistRevision && sr === statusRevision) return;
	const msg = { t: 'player', state: m._emu88_player_get_state(player), current: m._emu88_player_get_current(player),
		position: m._emu88_player_get_position(player) };
	if (lr !== playlistRevision) {
		msg.entries = [];
		for (let i = 0; i < m._emu88_player_get_count(player); i++)
			msg.entries.push({ name: text((b, n) => m._emu88_player_get_name(player, i, b, n)),
				duration: m._emu88_player_get_duration(player, i) });
	}
	playlistRevision = lr;
	statusRevision = sr;
	post(msg);
}
