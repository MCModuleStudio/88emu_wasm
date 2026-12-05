// The page: ROM files, device choice and power, Web MIDI inputs, output volume and buffering, and the optional
// front panel (panel/panel.js, imported only while it is switched on). The emulation runs in emu-worker.js and its
// audio plays through emu-worklet.js.
const $ = (id) => document.getElementById(id);

// ---- settings (keys and values are stable ASCII ids) ----

const STORE = 'emu88web.settings';
const settings = Object.assign({ device: 'sc88pro', panel: true, volume: 100, buffer: 2048, midi: { enabled: false, routes: {} } },
	(() => { try { return JSON.parse(localStorage.getItem(STORE)) || {}; } catch { return {}; } })());
const save = () => { try { localStorage.setItem(STORE, JSON.stringify(settings)); } catch { } };

// ---- state ----

const worker = new Worker(new URL('./emu-worker.js', import.meta.url), { type: 'module' });
let devices = [];
let runningId = null;		// the device that runs, or null
let bootingId = null;
let ac = null, outNode = null, gain = null, audioReady = null;
let panel = null, panelModule = null;
let midiAccess = null;
const stats = { queued: 0, underruns: 0, peak: 0, load: 0, rate: 0, deviceRate: 0 };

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
		devices = d.devices;
		renderDevices();
		status(`模拟器已就绪（88emu ${d.version}），请选择 ROM`);
		break;
	case 'devices': {
		devices = d.devices;
		const ok = devices.filter((x) => x.ok);
		$('romInfo').textContent = `${d.files} 个文件，识别出 ${ok.length} 个可用机型（${d.scanMs} ms）`;
		runningId = bootingId = null;
		renderDevices();
		updatePower();
		status(ok.length ? '选择机型后开机' : '这些文件里没有认出可用的机型', ok.length ? '' : 'warn');
		break;
	}
	case 'booting':
		bootingId = d.id;
		updatePower();
		status(`正在启动 ${deviceName(d.id)}…（运行固件需要几秒）`);
		break;
	case 'booted':
		bootingId = null;
		runningId = d.id;
		stats.rate = d.rate;
		stats.deviceRate = d.deviceRate;
		stats.underruns = 0;
		updatePower();
		renderMidiInputs();
		status(`${deviceName(d.id)} 运行中（启动用了 ${(d.bootMs / 1000).toFixed(1)} 秒）`, 'ok');
		break;
	case 'off':
		runningId = bootingId = null;
		updatePower();
		if (!$('status').classList.contains('bad')) status('已关机');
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
	}
};

const deviceName = (id) => devices.find((x) => x.id === id)?.name ?? '?';
const selectedId = () => Number($('device').value);

function renderDevices() {
	const sel = $('device');
	sel.textContent = '';
	for (const d of devices) {
		const o = document.createElement('option');
		o.value = d.id;
		o.textContent = d.ok ? d.name : `${d.name}（缺少 ROM）`;
		o.disabled = !d.ok;
		if (!d.ok) o.title = d.roms;
		sel.appendChild(o);
	}
	const ok = devices.filter((x) => x.ok);
	const pick = ok.find((x) => x.key === settings.device) || ok[0];
	if (pick) sel.value = pick.id;
	sel.disabled = !ok.length;
	panel?.setModel(currentModel());
}

function currentModel() {
	if (runningId !== null) return runningId;
	const id = selectedId();
	return Number.isFinite(id) ? id : 2;	// the SC-88Pro's artwork until there is a choice
}

function updatePower() {
	const p = $('power'), on = runningId !== null || bootingId !== null;
	p.disabled = $('device').disabled || bootingId !== null;
	p.textContent = bootingId !== null ? '启动中…' : on ? '关机' : '开机';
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
	const dev = stats.deviceRate && stats.deviceRate !== stats.rate ? `（设备 ${stats.deviceRate} Hz）` : '';
	$('stats').textContent = `输出 ${stats.rate} Hz${dev} · 缓冲 ${ms(stats.queued)} ms + 声卡 ${lat} ms · 欠载 ${stats.underruns}`
		+ ` · 模拟占用 ${Math.round(stats.load * 100)}% · 峰值 ${stats.peak.toFixed(2)}`;
}

async function powerOn(id) {
	await ensureAudio();
	await ac.resume();
	worker.postMessage({ t: 'boot', id, sampleRate: ac.sampleRate });
}

$('power').onclick = () => {
	if (runningId !== null) { worker.postMessage({ t: 'off' }); return; }
	powerOn(selectedId()).catch((e) => status('音频初始化失败：' + e.message, 'bad'));
};
$('device').onchange = () => {
	const d = devices.find((x) => x.id === selectedId());
	if (d) { settings.device = d.key; save(); }
	if (runningId !== null) powerOn(selectedId());
	else panel?.setModel(currentModel());
	renderMidiInputs();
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
function labelBuffers() {
	const rate = ac ? ac.sampleRate : 48000;
	for (const o of $('buffer').options) o.textContent = `${o.textContent.replace(/（.*/, '')}（${Math.round(o.value / rate * 1000)} ms）`;
}

// ---- ROM files ----

const MIN_ROM = 32 * 1024, MAX_ROM = 64 * 1024 * 1024;
function useFiles(list) {
	const files = list.filter((f) => f.size >= MIN_ROM && f.size <= MAX_ROM);
	if (!files.length) { $('romInfo').textContent = '没有找到大小像 ROM 的文件（32 KiB 到 64 MiB）'; return; }
	$('romInfo').textContent = `正在识别 ${files.length} 个文件…`;
	worker.postMessage({ t: 'roms', files });
}
$('pickFolder').onclick = () => $('folderInput').click();
$('pickFiles').onclick = () => $('filesInput').click();
$('folderInput').onchange = (e) => { useFiles([...e.target.files]); e.target.value = ''; };
$('filesInput').onchange = (e) => { useFiles([...e.target.files]); e.target.value = ''; };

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
window.addEventListener('drop', async (e) => {
	e.preventDefault();
	dragDepth = 0;
	document.body.classList.remove('dragging');
	const entries = [...(e.dataTransfer?.items || [])].map((i) => i.webkitGetAsEntry?.()).filter(Boolean);
	const files = [];
	if (entries.length) for (const en of entries) await entryFiles(en, files);
	else files.push(...(e.dataTransfer?.files || []));
	useFiles(files);
});

// ---- Web MIDI ----

const PORT_NAMES = ['A', 'B', 'C', 'D'];
function devicePorts() {
	const d = devices.find((x) => x.id === (runningId ?? selectedId()));
	return Math.max(1, d?.ports || 1);
}

async function enableMidi() {
	if (!navigator.requestMIDIAccess) { $('midiInputs').textContent = '这个浏览器不支持 Web MIDI（可以用 Chrome 或 Edge）'; return; }
	try {
		midiAccess = await navigator.requestMIDIAccess({ sysex: true });
	} catch {
		try { midiAccess = await navigator.requestMIDIAccess(); }
		catch (e) { $('midiInputs').textContent = '没有得到 MIDI 权限：' + e.message; return; }
	}
	settings.midi.enabled = true;
	save();
	$('midiEnable').hidden = true;
	midiAccess.onstatechange = renderMidiInputs;
	renderMidiInputs();
}
$('midiEnable').onclick = enableMidi;

// Each input: an activity lamp, its name, and the device input it plays (or none).
function renderMidiInputs() {
	if (!midiAccess) return;
	const box = $('midiInputs');
	box.textContent = '';
	const inputs = [...midiAccess.inputs.values()];
	if (!inputs.length) { box.textContent = '没有 MIDI 输入设备'; return; }
	const ports = devicePorts();
	for (const input of inputs) {
		const row = document.createElement('div');
		row.className = 'midiIn';
		const dot = document.createElement('span');
		dot.className = 'dot';
		const name = document.createElement('span');
		name.className = 'name';
		name.textContent = input.name || input.id;
		name.title = [input.manufacturer, input.name].filter(Boolean).join(' · ');
		const sel = document.createElement('select');
		const route = settings.midi.routes[input.id] ?? 0;
		sel.appendChild(new Option('不使用', '-1'));
		for (let p = 0; p < ports; p++) sel.appendChild(new Option(ports > 1 ? `输入 ${PORT_NAMES[p]}` : '使用', String(p)));
		sel.value = String(Math.min(route, ports - 1));
		sel.onchange = () => { settings.midi.routes[input.id] = Number(sel.value); save(); };
		row.append(dot, name, sel);
		box.appendChild(row);
		let blink = 0;
		input.onmidimessage = (e) => {
			const port = Number(sel.value);
			if (port < 0 || runningId === null) return;
			worker.postMessage({ t: 'midi', port, data: e.data });
			// note and controller traffic lights the lamp; clock and active sensing do not
			if (e.data[0] < 0xf8) {
				dot.classList.add('act');
				clearTimeout(blink);
				blink = setTimeout(() => dot.classList.remove('act'), 120);
			}
		};
	}
}

// ---- the optional panel ----

const panelApi = {
	send: (msg) => worker.postMessage(msg),
	setVolume: (v) => setVolume(v),
	togglePower: () => $('power').click(),
	openDeviceMenu: () => { const s = $('device'); s.focus(); try { s.showPicker(); } catch { } },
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
			status('面板加载失败：' + e.message, 'bad');
			$('panelToggle').checked = settings.panel = false;
			return;
		}
		if (!settings.panel || panel) return;	// switched off again meanwhile
		$('panelSection').hidden = false;
		panel = new panelModule.Panel($('panelHost'), panelApi);
		panel.setModel(currentModel());
		panel.setPower(runningId !== null);
		panel.setVolume(settings.volume);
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
setPanel(settings.panel);
if (settings.midi.enabled) enableMidi();
setInterval(renderStats, 500);
// the buffer labels in ms follow the real output rate once there is one
const relabel = setInterval(() => { if (ac) { labelBuffers(); clearInterval(relabel); } }, 500);

// for tests and the console
window.emu88 = { worker, settings, stats, get devices() { return devices; }, get runningId() { return runningId; },
	get panel() { return panel; }, get audio() { return ac; }, useFiles, powerOn: (id) => powerOn(id) };
