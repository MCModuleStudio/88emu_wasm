// The page: ROM files, device choice and power, Web MIDI inputs, output volume and buffering, and the optional
// front panel with the song player (panel/panel.js, imported only while it is switched on). The emulation and the
// song player run in emu-worker.js and the audio plays through emu-worklet.js.
const $ = (id) => document.getElementById(id);

// ---- settings (keys and values are stable ASCII ids) ----

const STORE = 'emu88web.settings';
const settings = Object.assign({ device: 'sc88pro', panel: true, volume: 100, buffer: 2048, songReset: 'gs',
	midi: { enabled: false, groups: {}, output: '' } },
	(() => { try { return JSON.parse(localStorage.getItem(STORE)) || {}; } catch { return {}; } })());
const save = () => { try { localStorage.setItem(STORE, JSON.stringify(settings)); } catch { } };
// Each input played one device input (-1: none) before it could play several part groups.
if (settings.midi.routes) {
	settings.midi.groups ??= Object.fromEntries(Object.entries(settings.midi.routes).map(([id, p]) => [id, p < 0 ? 0 : 1 << p]));
	delete settings.midi.routes;
}
settings.midi.groups ??= {};
settings.midi.output ??= '';

// ---- state ----

const worker = new Worker(new URL('./emu-worker.js', import.meta.url), { type: 'module' });
worker.onerror = (e) => status('The emulator failed to load' + (e.message ? ': ' + e.message : '') + '. Reload to try again.', 'bad');
// the module is about 2 MB: say so when a slow connection keeps it
const slowLoad = setTimeout(() => status('Still downloading the emulator (about 2 MB)…', 'warn'), 15000);
let devices = [];
let scanned = false;		// ROMs were chosen at least once
let runningId = null;		// the device that runs, or null
let bootingId = null;
let ac = null, outNode = null, gain = null, audioReady = null;
let panel = null, panelModule = null;
let midiAccess = null;
const stats = { queued: 0, underruns: 0, peak: 0, load: 0, rate: 0, deviceRate: 0 };
const player = { state: 0, current: -1, position: 0, entries: [] };

function status(text, kind = '') {
	const s = $('status');
	s.textContent = text;
	s.className = 'status ' + kind;
}

// ---- worker ----

worker.onmessage = (e) => {
	const d = e.data;
	switch (d.t) {
	case 'ready':
		clearTimeout(slowLoad);
		devices = d.devices;
		renderDevices();
		status(`Emulator ready (88emu ${d.version}). Choose your ROMs.`);
		break;
	case 'devices': {
		devices = d.devices;
		scanned = true;
		const ok = devices.filter((x) => x.ok);
		$('romInfo').textContent = `${d.files} files, ${ok.length} device${ok.length === 1 ? '' : 's'} available (${d.scanMs} ms)`;
		runningId = bootingId = null;
		renderDevices();
		updatePower();
		status(ok.length ? 'Choose a device and power it on'
			: 'No device has all its ROMs in these files; choose one to see which files it needs', ok.length ? '' : 'warn');
		break;
	}
	case 'booting':
		bootingId = d.id;
		updatePower();
		status(`Starting the ${deviceName(d.id)}… (its firmware takes a few seconds)`);
		break;
	case 'booted':
		bootingId = null;
		runningId = d.id;
		stats.rate = d.rate;
		stats.deviceRate = d.deviceRate;
		stats.underruns = 0;
		updatePower();
		renderMidi();
		status(`${deviceName(d.id)} running (started in ${(d.bootMs / 1000).toFixed(1)} s)`, 'ok');
		break;
	case 'off':
		runningId = bootingId = null;
		updatePower();
		if (!$('status').classList.contains('bad')) status('Powered off');
		break;
	case 'error':
		status(d.message, 'bad');
		break;
	case 'stats':
		stats.load = d.load;
		renderStats();
		break;
	case 'panel':
		panel?.update(d);
		break;
	case 'midiOut':
		sendMidiOut(d.data);
		break;
	case 'songs':
		if (d.errors.length) status(`${d.errors.length} file${d.errors.length === 1 ? '' : 's'} could not be read: ${d.errors.join('; ')}`, 'warn');
		else status(`${d.added} song${d.added === 1 ? '' : 's'} added to the playlist${runningId === null ? '. Power the device on to play them.' : ''}`);
		break;
	case 'player':
		player.state = d.state;
		player.current = d.current;
		player.position = d.position;
		if (d.entries) player.entries = d.entries;
		panel?.setPlayer(player, !!d.entries);
		break;
	}
};

const deviceName = (id) => devices.find((x) => x.id === id)?.name ?? '?';
const selectedId = () => Number($('device').value);

// Devices without their ROMs can be chosen too, to see which files they still need; they cannot be powered on.
function renderDevices() {
	const sel = $('device');
	sel.textContent = '';
	if (!scanned) {
		sel.appendChild(document.createElement('option')).textContent = 'Choose ROMs first';
		sel.disabled = true;
		renderMissing();
		panel?.setModel(currentModel());
		return;
	}
	for (const d of devices) {
		const o = document.createElement('option');
		o.value = d.id;
		o.textContent = d.ok ? d.name : `${d.name} (ROMs missing)`;
		sel.appendChild(o);
	}
	const ok = devices.filter((x) => x.ok);
	const pick = ok.find((x) => x.key === settings.device) || ok[0] || devices.find((x) => x.key === settings.device) || devices[0];
	if (pick) sel.value = pick.id;
	sel.disabled = false;
	renderMissing();
	panel?.setModel(currentModel());
}

const selectedDevice = () => devices.find((x) => x.id === selectedId());

// The chosen device's missing ROMs, from the library's report: a component's line reads "<component> — <status>"
// and the "Filename:" lines below it are the names it is looked for under; the CM-64's two boards each start
// with "== <board> ==".
function missingRoms(report) {
	const items = [];
	let board = '', cur = null;
	for (const line of report.split('\n')) {
		const half = line.match(/^== (.*) ==$/);
		if (half) { board = half[1] + ': '; cur = null; continue; }
		const head = line.match(/^(.+) — (Missing|Found|Found \(unverified\)|Available from a compatible image)$/);
		if (head) {
			cur = head[2] === 'Missing' ? { name: board + head[1], files: [] } : null;
			if (cur) items.push(cur);
		} else if (!line.trim()) cur = null;
		else if (cur && line.startsWith('Filename: ')) cur.files.push(line.slice(10));
	}
	return items;
}

function renderMissing() {
	const d = selectedDevice(), row = $('romMissing');
	row.hidden = !scanned || !d || d.ok;
	if (row.hidden) return;
	const list = $('romMissingList');
	list.textContent = '';
	for (const { name, files } of missingRoms(d.roms)) {
		const li = document.createElement('li');
		li.append(name + ': ');
		const names = files;
		if (!names.length) li.append('a dump with one of the known checksums (no standard filename)');
		names.forEach((n, i) => {
			if (i) li.append(' or ');
			const m = n.match(/^(\S+) \((\d+) bytes \/ (\d+) KiB\)$/);
			const code = document.createElement('code');
			code.textContent = m ? m[1] : n;
			li.append(code);
			if (m) li.append(` (${m[3]} KiB)`);
		});
		list.appendChild(li);
	}
	if (!list.children.length) {
		const li = document.createElement('li');
		li.textContent = 'Its ROM set is incomplete; see the full report.';
		list.appendChild(li);
	}
	$('romReport').textContent = d.roms;
}

function currentModel() {
	if (runningId !== null) return runningId;
	const sel = $('device');
	// the SC-88Pro's artwork until there is a choice (an empty select's value is '', which Number() makes 0)
	return sel.disabled || sel.value === '' ? 2 : Number(sel.value);
}

function updatePower() {
	const p = $('power'), on = runningId !== null || bootingId !== null;
	p.disabled = $('device').disabled || bootingId !== null || (!on && !selectedDevice()?.ok);
	p.textContent = bootingId !== null ? 'Starting…' : on ? 'Power off' : 'Power on';
	p.classList.toggle('on', on);
	$('reset').disabled = $('silence').disabled = runningId === null;
	if (panel) { panel.setModel(currentModel()); panel.setPower(runningId !== null); }
}

// ---- audio ----

// The audio graph, made on the first click (browsers start audio only from a user gesture). The worker's blocks go
// straight to the worklet over a channel of their own.
function ensureAudio() {
	if (audioReady) return audioReady;
	audioReady = (async () => {
		ac = new AudioContext({ latencyHint: 'interactive' });
		await ac.audioWorklet.addModule(new URL('./emu-worklet.js', import.meta.url));
		outNode = new AudioWorkletNode(ac, 'emu88-output', { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [2] });
		gain = new GainNode(ac, { gain: settings.volume / 100 });
		outNode.connect(gain).connect(ac.destination);
		const ch = new MessageChannel();
		worker.postMessage({ t: 'init', audio: ch.port1 }, [ch.port1]);
		outNode.port.postMessage({ emu: ch.port2 }, [ch.port2]);
		outNode.port.onmessage = (e) => {
			stats.queued = e.data.queued;
			stats.underruns = e.data.underruns;
			stats.peak = Math.max(stats.peak * 0.7, e.data.peak);
		};
		worker.postMessage({ t: 'target', frames: settings.buffer });
	})();
	return audioReady;
}

function renderStats() {
	if (runningId === null || !ac) { $('stats').textContent = ''; return; }
	const ms = (f) => Math.round(f / ac.sampleRate * 1000);
	const lat = Math.round(((ac.baseLatency || 0) + (ac.outputLatency || 0)) * 1000);
	const dev = stats.deviceRate && stats.deviceRate !== stats.rate ? ` (device ${stats.deviceRate} Hz)` : '';
	$('stats').textContent = `Output ${stats.rate} Hz${dev} · buffer ${ms(stats.queued)} ms + audio device ${lat} ms`
		+ ` · underruns ${stats.underruns} · emulation load ${Math.round(stats.load * 100)}% · peak ${stats.peak.toFixed(2)}`;
}

async function powerOn(id) {
	await ensureAudio();
	await ac.resume();
	worker.postMessage({ t: 'boot', id, sampleRate: ac.sampleRate });
}

$('power').onclick = () => {
	if (runningId !== null) { worker.postMessage({ t: 'off' }); return; }
	powerOn(selectedId()).catch((e) => status('Audio could not start: ' + e.message, 'bad'));
};
$('device').onchange = () => {
	const d = selectedDevice();
	if (d?.ok) { settings.device = d.key; save(); }
	renderMissing();
	if (runningId !== null && d?.ok) powerOn(selectedId());
	else panel?.setModel(currentModel());
	updatePower();
	renderMidi();
};
$('reset').onclick = () => worker.postMessage({ t: 'reset' });
$('silence').onclick = () => worker.postMessage({ t: 'silence' });

function setVolume(v) {
	settings.volume = v;
	save();
	$('volume').value = v;
	$('volumeText').textContent = v + '%';
	if (gain) gain.gain.setTargetAtTime(v / 100, ac.currentTime, 0.02);
	panel?.setVolume(v);
}
$('volume').oninput = () => setVolume(Number($('volume').value));

$('buffer').value = String(settings.buffer);
$('buffer').onchange = () => {
	settings.buffer = Number($('buffer').value);
	save();
	worker.postMessage({ t: 'target', frames: settings.buffer });
};
// The song player's reset before each song: emu88_player.h's EMU88_SONG_RESET_* (synthLib::midi::ResetMode).
const SONG_RESET = { off: 0, gm: 1, gs: 2, mt32: 3, gm2: 4 };
function applySongReset() {
	if (!(settings.songReset in SONG_RESET)) settings.songReset = 'gs';
	$('songReset').value = settings.songReset;
	worker.postMessage({ t: 'songReset', mode: SONG_RESET[settings.songReset] });
}
$('songReset').onchange = () => {
	settings.songReset = $('songReset').value;
	save();
	applySongReset();
};

function labelBuffers() {
	const rate = ac ? ac.sampleRate : 48000;
	for (const o of $('buffer').options) o.textContent = `${o.textContent.replace(/ \(.*/, '')} (${Math.round(o.value / rate * 1000)} ms)`;
}

// ---- files: ROMs, and songs for the player ----

// The smallest image the library knows is the MV-30's 1 KiB LCD font (romRegistry.h); the scan itself only reads files of a size it knows.
const MIN_ROM = 1024, MAX_ROM = 64 * 1024 * 1024;
const SONG = /\.(mid|midi|kar|rcp|r36|g36)$/i;

// Songs go to the playlist; everything else of a ROM's size is offered to the ROM scan, which replaces the ROMs.
function useFiles(list) {
	const songs = list.filter((f) => SONG.test(f.name));
	const roms = list.filter((f) => !SONG.test(f.name) && f.size >= MIN_ROM && f.size <= MAX_ROM);
	if (songs.length) addSongs(songs);
	if (roms.length) {
		$('romInfo').textContent = `Identifying ${roms.length} files…`;
		worker.postMessage({ t: 'roms', files: roms });
	} else if (!songs.length) {
		$('romInfo').textContent = 'None of these files has the size of a ROM (1 KiB to 64 MiB)';
	}
}

function addSongs(files) {
	worker.postMessage({ t: 'songs', files });
	if (!settings.panel) setPanel(true);	// the player is on the panel
}

$('pickFolder').onclick = () => $('folderInput').click();
$('pickFiles').onclick = () => $('filesInput').click();
$('folderInput').onchange = (e) => { useFiles([...e.target.files]); e.target.value = ''; };
$('filesInput').onchange = (e) => { useFiles([...e.target.files]); e.target.value = ''; };
$('songsInput').onchange = (e) => { const f = [...e.target.files].filter((x) => SONG.test(x.name)); if (f.length) addSongs(f); e.target.value = ''; };

// Dropped files and folders, folders walked to any depth.
async function entryFiles(entry, out) {
	if (entry.isFile) {
		out.push(await new Promise((ok, fail) => entry.file(ok, fail)));
	} else if (entry.isDirectory) {
		const reader = entry.createReader();
		for (;;) {
			const batch = await new Promise((ok, fail) => reader.readEntries(ok, fail));
			if (!batch.length) break;
			for (const e of batch) await entryFiles(e, out);
		}
	}
}
let dragDepth = 0;
window.addEventListener('dragenter', (e) => { if (e.dataTransfer?.types.includes('Files')) { dragDepth++; document.body.classList.add('dragging'); } });
window.addEventListener('dragleave', () => { if (--dragDepth <= 0) { dragDepth = 0; document.body.classList.remove('dragging'); } });
window.addEventListener('dragover', (e) => e.preventDefault());
// captured, so the outline goes also when the playlist takes the drop (it stops it there)
window.addEventListener('drop', () => { dragDepth = 0; document.body.classList.remove('dragging'); }, true);
window.addEventListener('drop', async (e) => {
	e.preventDefault();
	const entries = [...(e.dataTransfer?.items || [])].map((i) => i.webkitGetAsEntry?.()).filter(Boolean);
	const files = [];
	if (entries.length) for (const en of entries) await entryFiles(en, files);
	else files.push(...(e.dataTransfer?.files || []));
	useFiles(files);
});

// ---- Web MIDI ----
// As 88emuPlayer's MIDI settings: the output the device's MIDI OUT goes to, and every input with the part groups it
// plays, A to D (the device's MIDI inputs: IN A/B, the SC-8850's USB cables). No group lit: the input is closed, as
// every input starts. A group the device does not have stays selectable, dimmed; its messages are dropped. A lamp
// before each input's name lights with the messages that reach the device.

const GROUP_NAMES = ['A', 'B', 'C', 'D'];
let midiPorts = '';		// the ports the list was made for

function devicePorts() {
	const d = devices.find((x) => x.id === (runningId ?? selectedId()));
	return Math.max(1, d?.ports || 1);
}

const inputGroups = (input) => settings.midi.groups[input.id] ?? 0;

async function enableMidi() {
	const msg = $('midiMsg');
	if (!navigator.requestMIDIAccess) { msg.textContent = 'This browser has no Web MIDI (Chrome and Edge do)'; return; }
	try {
		midiAccess = await navigator.requestMIDIAccess({ sysex: true });
	} catch {
		try { midiAccess = await navigator.requestMIDIAccess(); }
		catch (e) { msg.textContent = 'MIDI access was not granted: ' + e.message; return; }
	}
	settings.midi.enabled = true;
	save();
	msg.textContent = '';
	$('midiEnable').hidden = true;
	$('midiMain').hidden = false;
	// opening and closing ports also fires this: the list is made again only when ports come or go
	midiAccess.onstatechange = () => { if (portsKey() !== midiPorts) renderMidi(); };
	renderMidi();
}
$('midiEnable').onclick = enableMidi;

const portsKey = () => [...midiAccess.inputs.values(), ...midiAccess.outputs.values()]
	.map((p) => p.type + p.id + p.name + p.state).join('|');

// An input with groups lit is open and plays them; one with none is closed, so that other programs can have it.
function connectInput(input, lamp) {
	const groups = inputGroups(input);
	if (!groups) {
		input.onmidimessage = null;
		input.close().catch(() => { });
		lamp.classList.remove('act');
		return;
	}
	let blink = 0;
	input.onmidimessage = (e) => {
		if (runningId === null) return;
		const groups = inputGroups(input);
		worker.postMessage({ t: 'midi', groups, data: e.data });
		// note and controller traffic for a group the device has lights the lamp; clock and active sensing do not
		if (e.data[0] < 0xf8 && groups & ((1 << devicePorts()) - 1)) {
			lamp.classList.add('act');
			clearTimeout(blink);
			blink = setTimeout(() => lamp.classList.remove('act'), 120);
		}
	};
}

function renderMidi() {
	if (!midiAccess) return;
	midiPorts = portsKey();
	renderMidiOutput();
	const box = $('midiInputs');
	box.textContent = '';
	const inputs = [...midiAccess.inputs.values()];
	if (!inputs.length) {
		box.appendChild(Object.assign(document.createElement('div'), { className: 'midiEmpty', textContent: 'No MIDI input devices available' }));
		return;
	}
	const ports = devicePorts();
	for (const input of inputs) {
		const row = document.createElement('div');
		row.className = 'midiIn';
		const lamp = document.createElement('span');
		lamp.className = 'dot';
		const name = document.createElement('span');
		name.className = 'name';
		name.textContent = input.name || input.id;
		name.title = [input.manufacturer, input.name].filter(Boolean).join(' · ');
		const seg = document.createElement('div');
		seg.className = 'groups';
		const buttons = GROUP_NAMES.map((g, i) => {
			const b = document.createElement('button');
			b.type = 'button';
			b.textContent = g;
			b.title = i < ports ? `Play part group ${g}` : `Part group ${g}: not on this device`;
			b.classList.toggle('unavailable', i >= ports);
			b.onclick = () => {
				settings.midi.groups[input.id] = inputGroups(input) ^ (1 << i);
				save();
				connectInput(input, lamp);
				show();
			};
			seg.appendChild(b);
			return b;
		});
		const show = () => buttons.forEach((b, i) => {
			const on = (inputGroups(input) >> i & 1) === 1;
			b.classList.toggle('on', on);
			b.setAttribute('aria-pressed', String(on));
		});
		show();
		row.append(lamp, name, seg);
		box.appendChild(row);
		connectInput(input, lamp);
	}
}

// The output the device's MIDI OUT goes to, or <none>. A saved choice that is not there now shows <none> and comes
// back when the port does.
let midiOut = null;
function renderMidiOutput() {
	const sel = $('midiOutput');
	sel.textContent = '';
	sel.appendChild(new Option('<none>', ''));
	for (const o of midiAccess.outputs.values()) sel.appendChild(new Option(o.name || o.id, o.id));
	const want = settings.midi.output && midiAccess.outputs.get(settings.midi.output);
	sel.value = want ? want.id : '';
	useMidiOutput(want || null);
}
$('midiOutput').onchange = () => {
	settings.midi.output = $('midiOutput').value;
	save();
	useMidiOutput(midiAccess.outputs.get(settings.midi.output) || null);
};

function useMidiOutput(output) {
	if (output === midiOut) return;
	midiOut?.close().catch(() => { });
	midiOut = output;
	worker.postMessage({ t: 'midiOut', on: !!output });
}

// The worker's bytes are whole messages; each goes out on its own, SysEx only with the permission for it.
function sendMidiOut(data) {
	if (!midiOut) return;
	for (let i = 0; i < data.length;) {
		const st = data[i];
		let n;
		if (st === 0xf0) { n = data.indexOf(0xf7, i) - i + 1; if (n <= 0) break; }
		else n = st < 0x80 || st >= 0xf4 ? 1 : st === 0xf1 || st === 0xf3 || (st & 0xe0) === 0xc0 ? 2 : 3;
		const msg = data.subarray(i, i + n);
		i += n;
		if (st < 0x80 || (st === 0xf0 && !midiAccess.sysexEnabled)) continue;
		try { midiOut.send(msg); } catch { }
	}
}

// ---- the optional panel and its song player ----

const panelApi = {
	send: (msg) => worker.postMessage(msg),
	setVolume: (v) => setVolume(v),
	togglePower: () => $('power').click(),
	openDeviceMenu: () => { const s = $('device'); s.focus(); try { s.showPicker(); } catch { } },
	addSongs: () => $('songsInput').click(),
	dropSongs: (files) => { const f = files.filter((x) => SONG.test(x.name)); if (f.length) addSongs(f); },
	player: (op, args = {}) => worker.postMessage({ t: 'player', op, ...args }),
};

async function setPanel(on) {
	settings.panel = on;
	save();
	$('panelToggle').checked = on;
	if (on && !panel) {
		if (!document.getElementById('panelCss')) {
			const link = document.createElement('link');
			link.id = 'panelCss';
			link.rel = 'stylesheet';
			link.href = new URL('./panel/panel.css', import.meta.url).href;
			document.head.appendChild(link);
		}
		try {
			panelModule ??= await import('./panel/panel.js');
		} catch (e) {
			status('The panel failed to load: ' + e.message, 'bad');
			$('panelToggle').checked = settings.panel = false;
			return;
		}
		if (!settings.panel || panel) return;	// switched off again meanwhile
		$('panelSection').hidden = false;
		panel = new panelModule.Panel($('panelHost'), panelApi);
		panel.setModel(currentModel());
		panel.setPower(runningId !== null);
		panel.setVolume(settings.volume);
		panel.setPlayer(player, true);
		worker.postMessage({ t: 'panel', on: true });
	} else if (!on && panel) {
		worker.postMessage({ t: 'panel', on: false });
		panel.destroy();
		panel = null;
		$('panelSection').hidden = true;
	}
}
$('panelToggle').onchange = () => setPanel($('panelToggle').checked);

// ---- start ----

setVolume(settings.volume);
labelBuffers();
applySongReset();
setPanel(settings.panel);
if (settings.midi.enabled) enableMidi();
setInterval(renderStats, 500);
// the buffer labels in ms follow the real output rate once there is one
const relabel = setInterval(() => { if (ac) { labelBuffers(); clearInterval(relabel); } }, 500);

// for tests and the console
window.emu88 = { worker, settings, stats, player, get devices() { return devices; }, get runningId() { return runningId; },
	get panel() { return panel; }, get audio() { return ac; }, useFiles, powerOn: (id) => powerOn(id) };
