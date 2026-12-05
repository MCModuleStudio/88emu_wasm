// The running device's front panel, as 88emuPlayer shows it: gearmulator's 88emuplayer/assets/emu88Player.rml and
// .rcss (layout) and ui/Emu88Editor*.cpp, Emu88EditorBindings.h (switches, lamps, knobs, keys). Optional: the page
// imports this module only while the panel is switched on.
//
//   const panel = new Panel(host, api);
//   api: { send(msg), setVolume(v), togglePower(), openDeviceMenu(), addSongs(), dropSongs(files), player(op, args) }
//   panel.setModel(deviceId); panel.setPower(running); panel.update(state); panel.setVolume(v);
//   panel.setPlayer({ state, current, entries }, entriesChanged); panel.destroy();
import { ENUMS } from './gen/buttons.js';
import { CharLcd, GraphicLcd, geometryFor, isLaModel, M } from './lcd.js';

const ASSETS = new URL('./assets/', import.meta.url).href;
const SCREEN_GRAPHIC = 2, SCREEN_CHARACTER = 1;
const FLAG_ON = 1, FLAG_POWERED = 2, FLAG_SEGMENTS = 4;

// ---- device classes (emu88Lib deviceModel.h) ----

const SC55 = [M.Sc55Mk1, M.Sc55Mk2, M.Sc55St, M.Cm300, M.Scb55, M.Rlp3237, M.Sc155, M.Sc155Mk2, M.Scc1a];
const SC55_NO_PANEL = [M.Cm300, M.Scc1a, M.Sc55St, M.Scb55, M.Rlp3237];
const isSc55 = (m) => SC55.includes(m);
const isCm = (m) => m === M.Cm32p || m === M.Cm64 || m === M.Cm32l || m === M.Cm32ln;
const isGm = (m) => m === M.Nu10b || m === M.Nu20b || m === M.Miig5;
const hasLcd = (m) => m !== M.Xpgs && m !== M.VeGsPro && m !== M.Sc8820 && !isGm(m) && !SC55_NO_PANEL.includes(m);
const isStandby = (m) => [M.Sc55Mk1, M.Sc55Mk2, M.Sc155, M.Sc155Mk2, M.Sc88VL].includes(m);
const usesLaButtons = (m) => isLaModel(m) || m === M.Cm64;

const ARTWORK = new Map([
	[M.Sc88, 'sc88'], [M.Sc88VL, 'sc88vl'], [M.Sc88Pro, 'sc88pro'], [M.Sk88Pro, 'sc88pro'], [M.Sc8850, 'sc8850'],
	[M.Sc55Mk2, 'sc55mk2'], [M.Sc155Mk2, 'sc55mk2'], [M.Sc55Mk1, 'sc55'], [M.Sc155, 'sc55'], [M.Cm32p, 'cm32p'],
	[M.Cm32l, 'cm32l'], [M.Cm32ln, 'cm32l'], [M.Mt32Old, 'mt32'], [M.Mt32New, 'mt32'], [M.Cm64, 'cm64'],
	[M.Sc8820, 'sc8820'], [M.Sc880, 'sc880'], [M.Xpgs, 'sc88exp'], [M.VeGsPro, 'sc88exp'], [M.Nu10b, 'sc88exp'],
	[M.Nu20b, 'sc88exp'], [M.Miig5, 'sc88exp'], [M.Mv30, 'mv30'], [M.ProE, 'proe'], [M.Sc55St, 'sc55pc'],
	[M.Cm300, 'sc55pc'], [M.Scc1a, 'sc55pc'], [M.Scb55, 'sc55pc'], [M.Rlp3237, 'sc55pc'],
]);
const ORANGE_GLASS = new Set(['sc88', 'sc88vl', 'sc88pro', 'sc55', 'sc55mk2', 'sc8850']);

// ---- switch bindings: [element, button, key (KeyboardEvent.code), label] ----

const E = ENUMS;
const bind = (table, rows) => rows.map(([el, name, key, label]) => {
	if (!(name in table)) throw new Error('unknown switch ' + name);
	return { el, button: table[name], key, label };
});
const SC88 = bind(E.Sc88ProButton, [
	['btAll', 'InstAll', 'KeyW', 'ALL'], ['btMute', 'InstMute', 'KeyE', 'MUTE'], ['btSc55Map', 'Sc55Map', 'Digit1', 'SC-55 MAP'],
	['btSc88Map', 'Sc88Map', 'Digit2', 'SC-88 MAP'], ['btUserInst', 'UserInst', 'Digit3', 'USER INST'],
	['btSelect', 'Select', 'Digit4', 'SELECT'], ['btPreview', 'Preview', 'Tab', 'PREVIEW'],
	['btPartL', 'PartL', 'KeyR', 'PART left'], ['btPartR', 'PartR', 'KeyT', 'PART right'],
	['btInstL', 'InstL', 'KeyY', 'INSTRUMENT left'], ['btInstR', 'InstR', 'KeyU', 'INSTRUMENT right'],
	['btKeyShiftL', 'KeyShiftL', 'KeyI', 'KEY SHIFT left'], ['btKeyShiftR', 'KeyShiftR', 'KeyO', 'KEY SHIFT right'],
	['btLevelL', 'LevelL', 'KeyP', 'LEVEL left'], ['btLevelR', 'LevelR', 'BracketLeft', 'LEVEL right'],
	['btMidiChL', 'MidiChL', 'KeyA', 'MIDI CH left'], ['btMidiChR', 'MidiChR', 'KeyS', 'MIDI CH right'],
	['btPanL', 'PanL', 'KeyD', 'PAN left'], ['btPanR', 'PanR', 'KeyF', 'PAN right'],
	['btReverbL', 'ReverbL', 'KeyG', 'REVERB left'], ['btReverbR', 'ReverbR', 'KeyH', 'REVERB right'],
	['btChorusL', 'ChorusL', 'KeyJ', 'CHORUS left'], ['btChorusR', 'ChorusR', 'KeyK', 'CHORUS right'],
	['btVibRateL', 'VibRateL', 'KeyZ', 'VIB RATE / EFX TYPE left'], ['btVibRateR', 'VibRateR', 'KeyX', 'VIB RATE / EFX TYPE right'],
	['btVibDepthL', 'VibDepthL', 'KeyC', 'VIB DEPTH / EFX PARAM left'], ['btVibDepthR', 'VibDepthR', 'KeyV', 'VIB DEPTH / EFX PARAM right'],
	['btVibDelayL', 'VibDelayL', 'KeyB', 'VIB DELAY / EFX VALUE left'], ['btVibDelayR', 'VibDelayR', 'KeyN', 'VIB DELAY / EFX VALUE right'],
]);
// The SK-88Pro on the SC-88Pro's artwork: the faces both have at its own matrix positions, its own switches on keys.
const SK88 = bind(E.Sk88ProButton, [
	['btAll', 'All', 'KeyW', 'ALL'], ['btMute', 'Mute', 'KeyE', 'MUTE'], ['btSc55Map', 'Sc55Map', 'Digit1', 'SC-55 MAP'],
	['btSc88Map', 'Sc88Map', 'Digit2', 'SC-88 MAP'], ['btUserInst', 'UserInst', 'Digit3', 'USER INST'],
	['btSelect', 'Select', 'Digit4', 'SELECT'], ['btPartL', 'PartL', 'KeyR', 'PART left'], ['btPartR', 'PartR', 'KeyT', 'PART right'],
	['btInstL', 'InstL', 'KeyY', 'INSTRUMENT left'], ['btInstR', 'InstR', 'KeyU', 'INSTRUMENT right'],
	['btKeyShiftL', 'KeyShiftL', 'KeyI', 'KEY SHIFT left'], ['btKeyShiftR', 'KeyShiftR', 'KeyO', 'KEY SHIFT right'],
	['btLevelL', 'LevelL', 'KeyP', 'LEVEL left'], ['btLevelR', 'LevelR', 'BracketLeft', 'LEVEL right'],
	['btMidiChL', 'MidiChL', 'KeyA', 'MIDI CH left'], ['btMidiChR', 'MidiChR', 'KeyS', 'MIDI CH right'],
	['btPanL', 'PanL', 'KeyD', 'PAN left'], ['btPanR', 'PanR', 'KeyF', 'PAN right'],
	['btReverbL', 'ReverbL', 'KeyG', 'REVERB left'], ['btReverbR', 'ReverbR', 'KeyH', 'REVERB right'],
	['btChorusL', 'ChorusL', 'KeyJ', 'CHORUS left'], ['btChorusR', 'ChorusR', 'KeyK', 'CHORUS right'],
	[null, 'Edit', 'KeyZ', 'EDIT'], [null, 'Util', 'KeyX', 'UTIL'], [null, 'Drum', 'KeyC', 'DRUM'],
	[null, 'Function', 'KeyV', 'FUNCTION'], [null, 'Local', 'KeyB', 'LOCAL'], [null, 'OctL', 'KeyN', 'OCTAVE down'],
	[null, 'OctR', 'KeyM', 'OCTAVE up'], [null, 'Shift', 'ShiftLeft', 'SHIFT'],
]);
const SC880 = bind(E.Sc880Button, [
	['bt880Perf', 'Perf', 'KeyP', 'PERFORM'], ['bt880Patch', 'Patch', 'KeyH', 'PATCH'], ['bt880Tone', 'Tone', 'KeyT', 'TONE'],
	['bt880Rhythm', 'Rhythm', 'KeyR', 'RHYTHM'], ['bt880Mfx', 'Mfx', 'KeyX', 'M-FX'], ['bt880System', 'System', 'KeyS', 'SYSTEM'],
	['bt880Utility', 'Utility', 'KeyU', 'UTILITY'], ['bt880Edit', 'Edit', 'KeyE', 'EDIT'], ['bt880Info', 'Info', 'KeyI', 'INFO'],
	['bt880Write', 'Write', 'KeyW', 'WRITE'], ['bt880Preview', 'Preview', 'Tab', 'PHRASE PREVIEW'],
	['bt880Enter', 'Enter', 'Enter', 'ENTER'], ['bt880Exit', 'Exit', 'Backspace', 'EXIT'],
	['bt880PartL', 'PartL', 'Comma', 'PART left'], ['bt880PartR', 'PartR', 'Period', 'PART right'],
	['bt880Left', 'Left', 'ArrowLeft', 'Cursor left'], ['bt880Right', 'Right', 'ArrowRight', 'Cursor right'],
	['bt880Up', 'Up', 'ArrowUp', 'Cursor up'], ['bt880Down', 'Down', 'ArrowDown', 'Cursor down'],
	[null, 'DialDec', 'Minus', 'VALUE dial down'], [null, 'DialInc', 'Equal', 'VALUE dial up'], [null, 'DialPush', 'Space', 'VALUE dial push'],
]);
const SC8850 = bind(E.Sc8850Button, [
	['bt8850Edit', 'Edit', 'KeyE', 'EDIT'], ['bt8850PartL', 'PartLeft', 'ArrowLeft', 'PART left'],
	['bt8850PartR', 'PartRight', 'ArrowRight', 'PART right'], ['bt8850Drum', 'Drum', 'KeyD', 'DRUM'],
	['bt8850Variation', 'Variation', 'KeyV', 'VARIATION'], ['bt8850Instrument', 'Instrument', 'KeyN', 'INSTRUMENT'],
	['bt8850Effects', 'Effects', 'KeyX', 'EFFECTS'], ['bt8850Exit', 'Exit', 'Backspace', 'EXIT'],
	['bt8850Enter', 'Enter', 'Enter', 'ENTER'], ['bt8850Shift', 'Shift', 'ShiftLeft', 'SHIFT'],
	['bt8850Solo', 'Solo', 'KeyS', 'SOLO'], ['bt8850Mute', 'Mute', 'KeyM', 'MUTE'], ['bt8850Dec', 'Dec', 'Minus', 'DEC'],
	['bt8850Inc', 'Inc', 'Equal', 'INC'], ['bt8850F1', 'F1', 'F1', 'F1'], ['bt8850F2', 'F2', 'F2', 'F2'],
	['bt8850F3', 'F3', 'F3', 'F3'], ['bt8850F4', 'F4', 'F4', 'F4'], ['bt8850InstMap', 'InstMap', 'KeyI', 'INST MAP'],
	['bt8850Value', 'ValuePush', 'Space', 'VALUE push'], ['bt8850Preview', 'PreviewPush', 'KeyP', 'PREVIEW'],
]);
// The MT-32's switches and the CM-32L family's matrix behind its bezel: keyboard only, MAME's keys.
const MT32 = bind(E.Mt32Button, [
	[null, 'Part1', 'Digit1', 'PART 1'], [null, 'Part2', 'Digit2', 'PART 2'], [null, 'Part3', 'Digit3', 'PART 3'],
	[null, 'Part4', 'Digit4', 'PART 4'], [null, 'Part5', 'Digit5', 'PART 5'], [null, 'Rhythm', 'KeyR', 'RHYTHM'],
	[null, 'SoundGroup', 'KeyG', 'SOUND GROUP'], [null, 'Sound', 'KeyS', 'SOUND'], [null, 'Volume', 'KeyV', 'VOLUME'],
	[null, 'MasterVolume', 'KeyM', 'MASTER VOLUME'],
]);
const MV30 = bind(E.Mv30Button, [
	[null, 'PatternEdit', 'KeyP', 'PATTERN EDIT'], [null, 'TrackEdit', 'KeyT', 'TRACK EDIT'],
	['btMv30System', 'System', 'KeyS', 'SYSTEM'], [null, 'Disk', 'KeyD', 'DISK'],
	['btMv30F1', 'F1', 'F1', 'F1'], ['btMv30F2', 'F2', 'F2', 'F2'], ['btMv30F3', 'F3', 'F3', 'F3'],
	['btMv30F4', 'F4', 'F4', 'F4'], ['btMv30F5', 'F5', 'F5', 'F5'],
	['btMv30Up', 'Up', 'ArrowUp', 'Cursor up'], ['btMv30Down', 'Down', 'ArrowDown', 'Cursor down'],
	['btMv30Left', 'Left', 'ArrowLeft', 'Cursor left'], ['btMv30Right', 'Right', 'ArrowRight', 'Cursor right'],
	[null, 'Enter', 'Enter', 'ENTER'], ['btMv30Exit', 'Exit', 'Escape', 'EXIT'], [null, 'Jump', 'Tab', 'JUMP'],
	['btMv30Shift', 'Shift', 'ShiftLeft', 'SHIFT'], [null, 'Insert', 'Insert', 'INS'], [null, 'Delete', 'Delete', 'DEL'],
	...[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => [null, 'Num' + n, 'Digit' + n, String(n)]),
	[null, 'StartStop', 'Space', 'START/STOP'],
	['btMv30Play', 'Play', null, 'PLAY'], ['btMv30TimbreEdit', 'TimbreEdit', null, 'TIMBRE EDIT'],
]);
const PROE = bind(E.ProEButton, [
	['btProEStartStop', 'StartStop', 'Space', 'START/STOP'], ['btProEIntroEnd', 'IntroEnd', 'KeyS', 'INTRO/END'],
	['btProEFillOrig', 'FillOriginal', 'KeyF', 'FILL IN ORIGINAL'], ['btProEFillVari', 'FillVariation', 'KeyD', 'FILL IN VARIATION'],
	['btProESyncStart', 'SyncStart', 'KeyC', 'SYNC START'], ['btProESyncStop', 'SyncStop', 'KeyX', 'SYNC STOP'],
	['btProEArrHold', 'ArrangerHold', 'KeyH', 'ARRANGER HOLD'], ['btProEAdvArr', 'AdvancedArranger', 'KeyG', 'ADVANCED ARRANGER'],
	['btProEVariation', 'Variation', 'KeyV', 'VARIATION'], ['btProETapTempo', 'TapTempo', 'KeyT', 'TAP TEMPO / BREAK'],
	['btProEFadeIn', 'FadeIn', 'KeyN', 'FADE IN'], ['btProEFadeOut', 'FadeOut', 'KeyM', 'FADE OUT'],
	['btProEStyle', 'Style', 'KeyJ', 'STYLE'], ['btProEGroup', 'GroupAB', 'KeyB', 'GROUP A/B'],
	...[1, 2, 3, 4, 5, 6, 7, 8].map((n) => ['btProEBank' + n, 'Bank' + n, 'F' + n, 'BANK ' + n]),
	...[1, 2, 3, 4, 5, 6, 7, 8].map((n) => ['btProENumber' + n, 'Number' + n, 'Digit' + n, 'NUMBER ' + n]),
	['btProERevOnOff', 'ReverbOnOff', 'KeyR', 'REVERB ON/OFF'], ['btProERevType', 'ReverbType', 'KeyK', 'REVERB TYPE'],
	['btProEMidiFnct', 'MidiFunction', 'KeyI', 'MIDI FUNCTION'], ['btProEParameter', 'Parameter', 'KeyP', 'PARAMETER'],
	['btProECursor', 'Cursor', 'ArrowRight', 'CURSOR'],
]);

const bit = (n) => 1n << BigInt(n);
const maskOf = (rows) => rows.reduce((m, r) => m | bit(r.button), 0n);
const MT32_MASK = maskOf(MT32);
const SC880_MASK = maskOf(SC880);
const PROE_MASK = bit(E.ProEButton.Count) - 1n;
const B = E.Button;
const SC55_MASK = ['Power', 'InstL', 'InstR', 'InstMute', 'InstAll', 'MidiChL', 'MidiChR', 'ChorusL', 'ChorusR', 'PanL', 'PanR',
	'PartL', 'PartR', 'KeyShiftL', 'KeyShiftR', 'ReverbL', 'ReverbR', 'LevelL', 'LevelR'].reduce((m, n) => m | bit(B[n]), 0n);
const POWER = E.Sc88ProButton.Power;

// The switches a board has, of a set in its own numbering (panelButtonsForDevice).
function panelButtons(model, set) {
	if (model === M.ProE) return set & PROE_MASK;
	if (usesLaButtons(model)) return set & MT32_MASK;
	if (model === M.Xpgs || model === M.VeGsPro || model === M.Sc8820 || isCm(model) || isGm(model) || model === M.Mv30) return 0n;
	if (model === M.Sc88Pro) return set & ~bit(POWER);
	if (model === M.Sk88Pro) return set & ~(bit(E.Sk88ProButton.Unused28) | bit(E.Sk88ProButton.Unused29));
	if (model === M.Sc880) return set & SC880_MASK;
	if (model === M.Sc88VL) return set & ~bit(E.Sc88ProButton.Preview);
	if (isSc55(model)) return SC55_NO_PANEL.includes(model) ? 0n : set & SC55_MASK;
	return set;
}
const ALL = (1n << 64n) - 1n;
const artworkHasSwitches = (m) => !usesLaButtons(m) && panelButtons(m, ALL) !== 0n;

// The lamps in each board's bit order (refreshLedElements).
function ledElements(model) {
	if (model === M.Sc8850) return ['bt8850Edit', 'bt8850Drum', 'bt8850Effects', 'bt8850Shift', 'bt8850Solo', 'bt8850Mute'];
	if (model === M.Sc880) return ['bt880Utility', 'bt880System', 'bt880Edit', 'bt880Mfx', 'bt880Perf', 'bt880Patch', 'bt880Tone',
		'bt880Rhythm', 'bt880Write', 'bt880Info'];
	if (isSc55(model)) return ['btAll', 'btMute'];
	if (isCm(model) || model === M.Mt32Old || model === M.Mt32New) return ['ledCmMidi'];
	if (model === M.ProE) return ['btProEStartStop', 'btProEIntroEnd', 'btProESyncStart', 'btProESyncStop', 'btProEArrHold',
		'btProEAdvArr', 'btProEVariation', 'btProEFadeIn', 'btProEFadeOut', 'btProEStyle', 'btProEGroup',
		'ledProEBeat1', 'ledProEBeat2', 'ledProEBeat3', 'ledProEBeat4', 'btProERevOnOff', 'btProEMidiFnct', 'btProEParameter'];
	return ['btAll', 'btMute', 'btSc55Map', 'btSc88Map', 'ledSelectBottom', 'ledSelectMiddle', 'ledSelectTop', 'ledEfx'];
}

// ---- layout (emu88Player.rml), in dp ----

const svg = (name) => ({ img: name });
const LEGACY = [
	['btAll', 'modeButton', 420, 14, 'ALL (W)', 'button_all.svg', 'button_led_on.svg'],
	['btMute', 'modeButton', 420, 40, 'MUTE (E)', 'button_round.svg', 'button_led_on.svg'],
	['btSc55Map', 'modeButton modelMap', 420, 66, 'SC-55 MAP (1)', 'button_round.svg', 'button_led_on.svg'],
	['btSc88Map', 'modeButton modelMap', 420, 92, 'SC-88 MAP (2)', 'button_round.svg', 'button_led_on.svg'],
	['btPreview', 'preview modelPreview', 116, 78, 'PREVIEW (Tab)', 'preview.svg'],
	['btUserInst', 'rocker modelExtended', 311, 166, 'USER INST (3)', 'button_plain.svg'],
	['btSelect', 'rocker modelExtended', 339, 166, 'SELECT (4)', 'button_plain.svg'],
	['btPartL', 'partRound', 472, 14, 'PART left (R)', 'button_part_left.svg'],
	['btPartR', 'partRound', 500, 14, 'PART right (T)', 'button_part_right.svg'],
	...[['Inst', 538, 17, 'INSTRUMENT', 'Y', 'U'], ['Level', 465, 43, 'LEVEL', 'P', '['], ['Pan', 538, 43, 'PAN', 'D', 'F'],
		['Reverb', 465, 69, 'REVERB', 'G', 'H'], ['Chorus', 538, 69, 'CHORUS', 'J', 'K'], ['KeyShift', 465, 95, 'KEY SHIFT', 'I', 'O'],
		['MidiCh', 538, 95, 'MIDI CH', 'A', 'S'], ['VibRate', 392, 166, 'VIB RATE / EFX TYPE', 'Z', 'X', true],
		['VibDepth', 465, 166, 'VIB DEPTH / EFX PARAM', 'C', 'V', true], ['VibDelay', 538, 166, 'VIB DELAY / EFX VALUE', 'B', 'N', true]]
		.flatMap(([n, x, y, label, kl, kr, ext]) => [
			['bt' + n + 'L', 'rocker' + (ext ? ' modelExtended' : ''), x, y, `${label} left (${kl})`, 'button_left.svg'],
			['bt' + n + 'R', 'rocker' + (ext ? ' modelExtended' : ''), x + 28, y, `${label} right (${kr})`, 'button_right.svg']]),
];
const SC8850_KEYS = [
	['bt8850Edit', 400, 20, 'EDIT (E)', true], ['bt8850PartL', 439, 20, 'PART left (←)'], ['bt8850PartR', 478, 20, 'PART right (→)'],
	['bt8850Drum', 400, 46, 'DRUM (D)', true], ['bt8850Variation', 439, 46, 'VARIATION (V)'], ['bt8850Instrument', 478, 46, 'INSTRUMENT (N)'],
	['bt8850Effects', 400, 72, 'EFFECTS (X)', true], ['bt8850Exit', 439, 72, 'EXIT (Backspace)'], ['bt8850Enter', 478, 72, 'ENTER (Return)'],
	['bt8850Shift', 400, 102, 'SHIFT (Shift)', true], ['bt8850Solo', 439, 102, 'SOLO (S)', true], ['bt8850Mute', 478, 102, 'MUTE (M)', true],
	['bt8850Dec', 517, 102, 'DEC (-)'], ['bt8850Inc', 556, 102, 'INC (=/+)'], ['bt8850F1', 178, 149, 'F1'], ['bt8850F2', 222, 149, 'F2'],
	['bt8850F3', 266, 149, 'F3'], ['bt8850F4', 310, 149, 'F4'], ['bt8850InstMap', 354, 149, 'INST MAP (I)'],
];
// sc8850_assets.png, 162 x 213 at 3x: [x, y, w, h] crops, and where each face sits in its 17 dp switch.
const SC8850_SHEET = [162, 213];
const SC8850_FACE = { rect: [108, 66, 50, 51], box: [2, 0.6, 16.667, 17] };
const SC8850_LED_OFF = { rect: [14, 159, 51, 49], box: [1.667, 1.2, 17, 16.333] };
const SC8850_LED_ON = { rect: [96, 149, 63, 64], box: [-2, -3.133, 21, 21.333] };
const SC8850_PREVIEW = { rect: [0, 54, 78, 79], box: [0.5, -0.3, 26, 26.333] };
const SC880_KEYS = [
	['bt880PartL', 381, 30, 'PART left (,)'], ['bt880PartR', 425, 30, 'PART right (.)'], ['bt880Up', 403, 48, 'Cursor up (↑)'],
	['bt880Left', 381, 62, 'Cursor left (←)'], ['bt880Down', 403, 62, 'Cursor down (↓)'], ['bt880Right', 425, 62, 'Cursor right (→)'],
	['bt880Perf', 497, 30, 'PERFORM (P)', true], ['bt880Patch', 523, 30, 'PATCH (H)', true], ['bt880Tone', 549, 30, 'TONE (T)', true],
	['bt880Rhythm', 575, 30, 'RHYTHM (R)', true], ['bt880Mfx', 497, 50, 'M-FX (X)', true], ['bt880Edit', 523, 50, 'EDIT (E)', true],
	['bt880System', 549, 50, 'SYSTEM (S)', true], ['bt880Utility', 575, 50, 'UTILITY (U)', true], ['bt880Write', 549, 72, 'WRITE (W)', true],
	['bt880Info', 575, 72, 'INFO (I)', true], ['bt880Enter', 549, 92, 'ENTER (Return)'], ['bt880Exit', 575, 92, 'EXIT (Backspace)'],
];
// mv30_assets.png, 162 x 722 at 3x: each face crop, drawn at a third.
const MV30_SHEET = [162, 722];
const MV30_KEYS = [
	['btMv30Shift', 'mv30Key', 100, 106, 0, 0, 'SHIFT (Shift)'], ['btMv30F1', 'mv30Key', 160, 106, 0, 45, 'F1'],
	['btMv30F2', 'mv30Key', 220, 106, 0, 90, 'F2'], ['btMv30F3', 'mv30Key', 280, 106, 0, 135, 'F3'],
	['btMv30F4', 'mv30Key', 340, 106, 0, 180, 'F4'], ['btMv30F5', 'mv30Key', 400, 106, 0, 225, 'F5'],
	['btMv30Exit', 'mv30Key', 461, 106, 0, 270, 'EXIT (Esc)'], ['btMv30Play', 'mv30Key', 533, 23, 0, 315, 'PLAY'],
	['btMv30TimbreEdit', 'mv30Key', 533, 43, 0, 360, 'TIMBRE EDIT'], ['btMv30System', 'mv30Key', 533, 63, 0, 405, 'SYSTEM (S)'],
	['btMv30Inc', 'mv30Small', 495, 74, 0, 450, 'VALUE + (Page Up, =)'], ['btMv30Dec', 'mv30Small', 465, 74, 0, 495, 'VALUE - (Page Down, -)'],
	['btMv30Up', 'mv30Arrow', 478.667, 23, 0, 598, 'Cursor up (↑)', 18.667, 10],
	['btMv30Left', 'mv30Arrow', 467, 35.333, 0, 540, 'Cursor left (←)', 10, 18.333],
	['btMv30Right', 'mv30Arrow', 499, 35.333, 0, 631, 'Cursor right (→)', 10, 18.333],
	['btMv30Down', 'mv30Arrow', 478.667, 55, 0, 689, 'Cursor down (↓)', 18.667, 10],
];
const PROE_KEYS = [
	...[1, 2, 3, 4, 5, 6, 7, 8].flatMap((n) => [
		['btProEBank' + n, 396 + 25 * (n - 1), 13, 22, 11, String(n), `BANK ${n} (F${n})`],
		['btProENumber' + n, 396 + 25 * (n - 1), 35, 22, 11, String(n), `NUMBER ${n} (${n})`]]),
	['btProEStyle', 396, 54, 38, 15, 'STYLE', 'STYLE (J)', true], ['btProEGroup', 437, 54, 38, 15, 'GROUP A/B', 'GROUP A/B (B)', true],
	['btProEVariation', 478, 54, 38, 15, 'VARIATION', 'VARIATION (V)', true], ['btProEAdvArr', 519, 54, 38, 15, 'ADV ARR', 'ADVANCED ARRANGER (G)', true],
	['btProEArrHold', 560, 54, 38, 15, 'ARR HOLD', 'ARRANGER HOLD (H)', true],
	['btProEFillOrig', 396, 74, 38, 15, 'FILL ORIG', 'FILL IN ORIGINAL (F)'], ['btProEFillVari', 437, 74, 38, 15, 'FILL VARI', 'FILL IN VARIATION (D)'],
	['btProETapTempo', 478, 74, 38, 15, 'TAP/BREAK', 'TAP TEMPO / BREAK (T)'], ['btProEFadeIn', 519, 74, 38, 15, 'FADE IN', 'FADE IN (N)', true],
	['btProEFadeOut', 560, 74, 38, 15, 'FADE OUT', 'FADE OUT (M)', true],
	['btProEIntroEnd', 396, 94, 38, 15, 'INTRO/END', 'INTRO/END (S)', true], ['btProESyncStart', 437, 94, 38, 15, 'SYNC START', 'SYNC START (C)', true],
	['btProESyncStop', 478, 94, 38, 15, 'SYNC STOP', 'SYNC STOP (X)', true], ['btProEStartStop', 519, 94, 79, 15, 'START/STOP', 'START/STOP (Space)', true],
	['btProEMidiFnct', 162, 94, 38, 15, 'MIDI FNCT', 'MIDI FUNCTION (I)', true], ['btProEParameter', 203, 94, 38, 15, 'PARAMETER', 'PARAMETER (P)', true],
	['btProECursor', 244, 94, 38, 15, 'CURSOR', 'CURSOR (→)'], ['btProERevOnOff', 301, 94, 38, 15, 'ON/OFF', 'REVERB ON/OFF (R)', true],
	['btProERevType', 342, 94, 38, 15, 'TYPE', 'REVERB TYPE (K)'],
];
const PROE_CAPTIONS = [['BANK', 396, 5], ['NUMBER', 396, 27], ['REVERB', 301, 86], ['BEAT', 396, 140],
	['1', 398, 157], ['2', 410, 157], ['3', 422, 157], ['4', 434, 157]];

const VOLUME_MAX = 200, VOLUME_UNITY = 100;
const PUSH_PULSE_MS = 80, PUSH_RADIUS = 3, DRAG_PER_DETENT = 7;

function node(tag, cls, parent, style) {
	const e = document.createElement(tag);
	if (cls) e.className = cls;
	if (style) Object.assign(e.style, style);
	if (parent) parent.appendChild(e);
	return e;
}
const px = (v) => v + 'px';

// A crop of a sprite sheet drawn into an element of w x h dp: `contain` keeps the crop's aspect, otherwise it is
// stretched to the box.
function sprite(e, url, sheet, [sx, sy, sw, sh], w, h, contain) {
	let kx = w / sw, ky = h / sh, ox = 0, oy = 0;
	if (contain) {
		const k = Math.min(kx, ky);
		ox = (w - sw * k) / 2; oy = (h - sh * k) / 2; kx = ky = k;
	}
	Object.assign(e.style, { backgroundImage: `url(${url})`, backgroundRepeat: 'no-repeat',
		backgroundSize: `${sheet[0] * kx}px ${sheet[1] * ky}px`, backgroundPosition: `${ox - sx * kx}px ${oy - sy * ky}px` });
}

export class Panel {
	constructor(host, api) {
		this.api = api;
		this.model = M.Sc88Pro;
		this.running = false;
		this.volume = VOLUME_UNITY;
		this.els = new Map();
		this.pointer = 0n; this.keyboard = 0n; this.sent = -1n;
		this.mv30Pointer = 0n; this.mv30Keys = 0n; this.mv30Sent = -1n; this.footswitch = false; this.footSent = null;
		this.mv30Repeat = 0; this.mv30Timer = 0;
		this.buttonEls = new Map();	// bit -> element, for the board that runs
		this.leds = [];
		this.ac = new AbortController();

		this.wrap = node('div', 'p88wrap', host);
		this.root = node('div', 'p88', this.wrap);
		this.build();
		const resize = () => {
			const k = Math.min(this.wrap.clientWidth / 612, 3);
			this.root.style.transform = `scale(${k})`;
			this.wrap.style.height = px(187 * k);
			// the dot-matrix panels draw at the size they show
			this.lcd?.refit?.();
			this.lcd2?.refit?.();
		};
		this.resizeObserver = new ResizeObserver(resize);
		this.resizeObserver.observe(this.wrap);
		resize();

		const sig = { signal: this.ac.signal };
		window.addEventListener('pointerup', () => this.releasePointer(), sig);
		window.addEventListener('pointercancel', () => this.releasePointer(), sig);
		window.addEventListener('keydown', (e) => this.onKey(e, true), sig);
		window.addEventListener('keyup', (e) => this.onKey(e, false), sig);
		window.addEventListener('blur', () => { this.keyboard = 0n; this.mv30Keys = 0n; this.footswitch = false; this.sendButtons(); this.updateButtonVisuals(); }, sig);
		this.setModel(this.model);
	}

	destroy() {
		this.menu?.remove();
		this.ac.abort();
		this.resizeObserver.disconnect();
		clearInterval(this.mv30Timer);
		this.wrap.remove();
	}

	add(id, e) { this.els.set(id, e); e.dataset.id = id; return e; }
	get(id) { return this.els.get(id); }

	hit(parent, id, cls, x, y, title, w, h) {
		const e = this.add(id, node('div', 'hit ' + cls, parent, { left: px(x), top: px(y) }));
		if (w !== undefined) Object.assign(e.style, { width: px(w), height: px(h) });
		e.title = title;
		return e;
	}

	build() {
		const r = this.root;
		this.art = node('img', 'art', r);
		this.art.alt = '';
		this.art.draggable = false;

		// displays: the canvas, the standby cover, the power-off glass; the CM-64's second window
		this.lcdBox = node('div', 'lcd screen', r);
		this.lcdCanvas = node('canvas', 'lcdCanvas', this.lcdBox);
		node('div', 'lcd powerOffPanel lcdUnlit', r);
		node('div', 'lcd powerOffDisplay', r).textContent = 'Power Off';
		this.lcd2Box = node('div', 'lcdSecond screen', r);
		this.lcd2Canvas = node('canvas', 'lcdCanvas', this.lcd2Box);
		node('div', 'lcdSecond powerOffPanel', r);

		this.volumeKnob = node('div', 'volumeKnob', r);
		this.volumeKnob.title = 'Volume: drag or scroll, double-click for 100 %';
		this.wireVolume(this.volumeKnob);
		const dev = node('div', 'deviceSelect', r);
		dev.title = 'Choose the device';
		dev.addEventListener('click', () => this.api.openDeviceMenu?.());
		this.buildPlayer(r);

		// SC-88 / SC-55 family
		const legacy = node('div', 'modelLegacy', r);
		for (const [id, cls, x, y, title, face, faceOn] of LEGACY) {
			const e = this.hit(legacy, id, cls, x, y, title);
			node('img', 'face', e).src = ASSETS + face;
			if (faceOn) node('img', 'faceOn', e).src = ASSETS + faceOn;
		}
		for (const [id, y] of [['ledSelectBottom', 132], ['ledSelectMiddle', 143], ['ledSelectTop', 154]]) {
			const e = this.add(id, node('div', 'panelLed selectorLed modelExtended', legacy, { left: '378.25px', top: px(y) }));
			node('img', 'ledOff', e).src = ASSETS + 'selector_led_off.svg';
			node('img', 'ledOn', e).src = ASSETS + 'selector_led_on.svg';
		}
		const efx = this.add('ledEfx', node('div', 'panelLed efxLed modelExtended', legacy, { left: '287.5px', top: '165.5px' }));
		for (const [cls, f] of [['ledOff', 'efx_led_off'], ['ledOn', 'efx_led_on'], ['ledGreen', 'efx_led_green'], ['ledAmber', 'efx_led_amber']])
			node('img', cls, efx).src = ASSETS + f + '.svg';

		// SC-8850
		const g8850 = node('div', 'model8850', r);
		const sheet8850 = ASSETS + 'sc8850_assets.png';
		const face8850 = (parent, f, cls) => {
			const [x, y, w, h] = f.box;
			sprite(node('div', cls, parent, { left: px(x), top: px(y), width: px(w), height: px(h) }), sheet8850, SC8850_SHEET, f.rect, w, h, true);
		};
		for (const [id, x, y, title, led] of SC8850_KEYS) {
			const e = this.hit(g8850, id, 'sc8850PanelButton' + (led ? ' sc8850LedButton' : ''), x, y, title);
			if (led) { face8850(e, SC8850_LED_OFF, 'face'); face8850(e, SC8850_LED_ON, 'faceOn'); }
			else face8850(e, SC8850_FACE, 'face');
		}
		face8850(this.hit(g8850, 'bt8850Preview', 'sc8850Preview', 114, 76, 'PREVIEW (P)'), SC8850_PREVIEW, 'face');
		this.encoder(g8850, 'bt8850Value', 517, 17, 76, E.Sc8850Button.ValuePush, 'VALUE: drag or scroll to turn, click to push (Space)');

		// SC-880
		const g880 = node('div', 'model880', r);
		for (const [id, x, y, title, lamp] of SC880_KEYS) {
			const e = this.hit(g880, id, 'sc880Key' + (lamp ? ' sc880LampKey' : ''), x, y, title);
			node('img', 'face', e).src = ASSETS + 'sc880_key.svg';
			if (lamp) node('img', 'faceOn', e).src = ASSETS + 'sc880_key_lit.svg';
		}
		node('img', 'face', this.hit(g880, 'bt880Preview', 'preview', 116, 74, 'PHRASE PREVIEW (Tab)')).src = ASSETS + 'preview.svg';
		this.encoder(g880, 'bt880Value', 444, 32, 44, E.Sc880Button.DialPush, 'VALUE: drag or scroll to turn, click to push (Space)');
		const overlay = node('img', 'overlay', g880);
		overlay.src = ASSETS + 'sc880_overlay.png';
		overlay.alt = '';

		// the CM bezel's MIDI MESSAGE lamp
		const cm = node('div', 'modelCmBezel', r);
		const midiLed = this.add('ledCmMidi', node('div', 'panelLed cmMidiLed', cm, { left: '461px', top: '116px' }));
		node('img', 'ledOn', midiLed).src = ASSETS + 'cm_led_on.png';

		// MV-30
		const mv = node('div', 'modelMv30Panel', r);
		for (const [id, cls, x, y, sx, sy, title, w, h] of MV30_KEYS) {
			const ww = w ?? (cls === 'mv30Key' ? 54 : 16), hh = h ?? 14;
			const e = this.hit(mv, id, cls, x, y, title, ww, hh);
			sprite(node('div', 'face', e), ASSETS + 'mv30_assets.png', MV30_SHEET, [sx, sy, ww * 3, hh * 3], ww, hh, false);
		}

		// PRO-E
		const pe = node('div', 'modelProEPanel', r);
		for (const [t, x, y] of PROE_CAPTIONS) node('div', 'proeCaption', pe, { left: px(x), top: px(y) }).textContent = t;
		const dial = node('div', 'proeCaption proeDialCaption', pe, { left: '470px', top: '151px' });
		dial.textContent = 'TEMPO / VALUE';
		for (const [id, x, y, w, h, label, title, lamp] of PROE_KEYS) {
			const e = this.hit(pe, id, 'proeKey' + (lamp ? ' proeLampKey' : ''), x, y, title, w, h);
			e.style.lineHeight = px(h);
			if (lamp) node('div', 'proeLamp', e);
			e.appendChild(document.createTextNode(label));
		}
		for (let n = 1; n <= 4; n++) this.add('ledProEBeat' + n, node('div', 'proeBeat', pe, { left: px(397 + 12 * (n - 1)), top: '149px' }));
		this.encoder(pe, 'btProEDial', 548, 136, 40, null, 'TEMPO / VALUE: drag or scroll to turn (↑ / ↓)');

		// the switches' presses
		for (const b of SC88) {
			this.get(b.el).addEventListener('pointerdown', (e) => {
				if (e.button !== 0) return;
				e.preventDefault();
				if (this.model !== M.Sk88Pro) return this.setPointerButton(b.button, true);
				const sk = SK88.find((s) => s.el === b.el);
				if (sk) this.setPointerButton(sk.button, true);
			});
		}
		for (const table of [SC8850, SC880, PROE])
			for (const b of table) {
				if (!b.el || b.el === 'bt8850Value') continue;
				this.get(b.el).addEventListener('pointerdown', (e) => { if (e.button === 0) { e.preventDefault(); this.setPointerButton(b.button, true); } });
			}
		for (const b of MV30) {
			if (!b.el) continue;
			this.get(b.el).addEventListener('pointerdown', (e) => {
				if (e.button !== 0) return;
				e.preventDefault();
				this.mv30Pointer |= bit(b.button);
				this.sendButtons(); this.updateButtonVisuals();
			});
		}
		for (const [id, detent] of [['btMv30Inc', 1], ['btMv30Dec', -1]])
			this.get(id).addEventListener('pointerdown', (e) => {
				if (e.button !== 0) return;
				e.preventDefault();
				this.api.send({ t: 'encoder', d: detent });
				this.startMv30Repeat(detent);
			});
	}

	// ---- knobs ----

	wireVolume(e) {
		let drag = null;
		e.addEventListener('pointerdown', (ev) => { ev.preventDefault(); e.setPointerCapture(ev.pointerId); drag = { y: ev.clientY, v: this.volume }; });
		e.addEventListener('pointermove', (ev) => {
			if (!drag) return;
			const k = this.scale();
			this.changeVolume(drag.v + (drag.y - ev.clientY) / k);
		});
		e.addEventListener('pointerup', () => { drag = null; });
		e.addEventListener('wheel', (ev) => { ev.preventDefault(); this.changeVolume(this.volume - Math.sign(ev.deltaY) * 5); }, { passive: false });
		e.addEventListener('dblclick', () => this.changeVolume(VOLUME_UNITY));
	}
	changeVolume(v) {
		v = Math.round(Math.min(VOLUME_MAX, Math.max(0, v)));
		if (v === this.volume) return;
		this.setVolume(v);
		this.api.setVolume?.(v);
	}
	setVolume(v) {
		this.volume = v;
		const frame = Math.round(v / VOLUME_MAX * 30);
		this.volumeKnob.style.backgroundPosition = `0 ${-frame * 28}px`;
	}
	scale() { return this.root.getBoundingClientRect().width / 612 || 1; }

	// An endless encoder: 32 detents a turn, four knurl images; a click that did not move pushes it (`push`, if any).
	encoder(parent, id, x, y, size, push, title) {
		const e = this.add(id, node('div', 'encoder', parent, { left: px(x), top: px(y), width: px(size), height: px(size),
			borderRadius: px(size / 2), backgroundSize: `${size}px ${size * 4}px` }));
		e.title = title;
		let value = 16, drag = null, acc = 0;
		const show = () => { e.style.backgroundPosition = `0 ${-(((value % 4) + 4) % 4) * size}px`; };
		const turn = (d) => { if (!d) return; value += d; show(); this.api.send({ t: 'encoder', d }); };
		e.addEventListener('pointerdown', (ev) => {
			if (ev.button !== 0) return;
			ev.preventDefault();
			e.setPointerCapture(ev.pointerId);
			drag = { x: ev.clientX, y: ev.clientY, lx: ev.clientX, ly: ev.clientY, moved: false };
			acc = 0;
			e.classList.add('pressed');
		});
		e.addEventListener('pointermove', (ev) => {
			if (!drag) return;
			const k = this.scale();
			acc += ((ev.clientX - drag.lx) - (ev.clientY - drag.ly)) / k;
			drag.lx = ev.clientX; drag.ly = ev.clientY;
			if (Math.hypot(ev.clientX - drag.x, ev.clientY - drag.y) / k > PUSH_RADIUS) drag.moved = true;
			const d = Math.trunc(acc / DRAG_PER_DETENT);
			if (d) { acc -= d * DRAG_PER_DETENT; turn(d); }
		});
		e.addEventListener('pointerup', () => {
			e.classList.remove('pressed');
			if (drag && !drag.moved && push !== null && this.running) {
				// after the window's pointerup has released the pointer switches
				setTimeout(() => this.setPointerButton(push, true), 1);
				setTimeout(() => this.setPointerButton(push, false), 1 + PUSH_PULSE_MS);
			}
			drag = null;
		});
		e.addEventListener('wheel', (ev) => { ev.preventDefault(); turn(ev.deltaY < 0 ? 1 : -1); }, { passive: false });
		show();
	}

	startMv30Repeat(detent) {
		// held: after 400 ms, 15 detents a second
		clearInterval(this.mv30Timer);
		this.mv30Repeat = detent;
		let ticks = 0;
		this.mv30Timer = setInterval(() => { if (++ticks > 6) this.api.send({ t: 'encoder', d: detent }); }, 1000 / 15);
		this.updateButtonVisuals();
	}

	// ---- switches ----

	releasePointer() {
		if (this.pointer === 0n && this.mv30Pointer === 0n && !this.mv30Repeat) return;
		this.pointer = 0n; this.mv30Pointer = 0n;
		this.mv30Repeat = 0;
		clearInterval(this.mv30Timer);
		this.sendButtons(); this.updateButtonVisuals();
	}

	setPointerButton(button, pressed) {
		const m = bit(button);
		if (panelButtons(this.model, m) === 0n) return;
		this.pointer = pressed ? this.pointer | m : this.pointer & ~m;
		this.sendButtons(); this.updateButtonVisuals();
	}

	setKeyboardButton(button, pressed) {
		const m = bit(button);
		if (panelButtons(this.model, m) === 0n) return;
		this.keyboard = pressed ? this.keyboard | m : this.keyboard & ~m;
		this.sendButtons(); this.updateButtonVisuals();
	}

	sendButtons() {
		if (!this.running) return;
		if (this.model === M.Mv30) {
			const set = this.mv30Pointer | this.mv30Keys;
			if (set !== this.mv30Sent || this.footswitch !== this.footSent) {
				this.mv30Sent = set; this.footSent = this.footswitch;
				this.api.send({ t: 'mv30', lo: Number(set & 0xffffffffn), hi: Number(set >> 32n), foot: this.footswitch });
			}
			return;
		}
		const set = panelButtons(this.model, this.pointer | this.keyboard);
		if (set === this.sent) return;
		this.sent = set;
		this.api.send({ t: 'buttons', lo: Number(set & 0xffffffffn), hi: Number(set >> 32n) });
	}

	tableFor(model) {
		if (model === M.Sc8850) return SC8850;
		if (usesLaButtons(model)) return MT32;
		if (model === M.Sc880) return SC880;
		if (model === M.ProE) return PROE;
		if (model === M.Sk88Pro) return SK88;
		if (model === M.Mv30) return MV30;
		return SC88;
	}

	refreshButtonElements() {
		this.buttonEls.clear();
		for (const e of this.els.values()) if (e.classList.contains('hit')) e.classList.remove('disabled');
		if (this.model === M.Sk88Pro)
			for (const b of SC88) this.get(b.el).classList.add('disabled');	// faces it has no switch for
		if (this.model === M.Mv30) return;
		for (const b of this.tableFor(this.model)) {
			const e = b.el && this.get(b.el);
			if (!e) continue;
			this.buttonEls.set(b.button, e);
			e.classList.toggle('disabled', panelButtons(this.model, bit(b.button)) === 0n);
		}
	}

	updateButtonVisuals() {
		if (this.model === M.Mv30) {
			const set = this.mv30Pointer | this.mv30Keys;
			for (const b of MV30) if (b.el) this.get(b.el).classList.toggle('pressed', (set & bit(b.button)) !== 0n);
			this.get('btMv30Inc').classList.toggle('pressed', this.mv30Repeat > 0 || (this.mv30DialKeys & 2) !== 0);
			this.get('btMv30Dec').classList.toggle('pressed', this.mv30Repeat < 0 || (this.mv30DialKeys & 1) !== 0);
			return;
		}
		const set = this.pointer | this.keyboard;
		for (const [b, e] of this.buttonEls) e.classList.toggle('pressed', (set & bit(b)) !== 0n);
	}

	// The computer keyboard, as the player maps it, while the panel shows and nothing else has the keys.
	// A held key repeats: harmless for a switch (its bit stays set), a detent per repeat for the dials, as in the
	// player; only the power key must not toggle again.
	onKey(e, down) {
		if (!this.running) return;
		const t = e.target;
		if (t && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
		if (e.metaKey || e.altKey || (e.ctrlKey && e.code !== 'ControlLeft')) return;
		if (e.repeat && e.code === 'KeyQ') { e.preventDefault(); return; }
		if (this.handleKey(e.code === 'ShiftRight' ? 'ShiftLeft' : e.code, down, e.shiftKey)) e.preventDefault();
	}

	handleKey(code, down, shift) {
		const model = this.model;
		if (model === M.Mv30) {
			const dial = { Minus: -1, Equal: 1, PageDown: -1, PageUp: 1 }[code];
			if (dial) {
				if (down) this.api.send({ t: 'encoder', d: dial });
				const b = dial > 0 ? 2 : 1;
				this.mv30DialKeys = down ? (this.mv30DialKeys | b) : (this.mv30DialKeys & ~b);
				this.updateButtonVisuals();
				return true;
			}
			if (code === 'ControlLeft') { this.footswitch = down; this.sendButtons(); return true; }
			const b = MV30.find((x) => x.key === code);
			if (!b) return false;
			this.mv30Keys = down ? this.mv30Keys | bit(b.button) : this.mv30Keys & ~bit(b.button);
			this.sendButtons(); this.updateButtonVisuals();
			return true;
		}
		if (code === 'KeyQ') {
			// POWER: held as long as Q is where the firmware reads the switch, else the supply (Shift+Q everywhere)
			if (!shift && isStandby(model)) this.setKeyboardButton(POWER, down);
			else if (down) this.api.togglePower?.();
			return true;
		}
		if ((model === M.Mt32Old || model === M.Mt32New || model === M.ProE) && (code === 'ArrowUp' || code === 'ArrowDown')) {
			if (down) this.api.send({ t: 'encoder', d: code === 'ArrowUp' ? 1 : -1 });
			return true;
		}
		const b = this.tableFor(model).find((x) => x.key === code);
		if (!b) return false;
		this.setKeyboardButton(b.button, down);
		return true;
	}

	// ---- the song player (emu88Player.rml's playlist and transport, Emu88EditorPlaylist.cpp) ----

	buildPlayer(r) {
		this.playlist = node('div', 'playlist', r);
		this.playlistEntries = node('div', 'playlistEntries', this.playlist);
		const add = node('div', 'hit playlistAdd', r);
		add.title = 'Add MIDI / RCP files';
		add.addEventListener('click', () => this.api.addSongs?.());
		const toggle = node('div', 'hit playerButton playerToggle', r);
		toggle.title = 'Play / pause';
		this.playGraphic = node('img', 'face', toggle);
		this.pauseGraphic = node('img', 'face hidden', toggle);
		toggle.addEventListener('click', () => this.api.player('toggle'));
		const stop = node('div', 'hit playerButton playerStop', r);
		stop.title = 'Stop';
		this.stopGraphic = node('img', 'face', stop);
		stop.addEventListener('click', () => this.api.player('stop'));
		for (const i of [this.playGraphic, this.pauseGraphic, this.stopGraphic]) { i.alt = ''; i.draggable = false; }

		// files dropped on the list are songs; a row dragged within it moves
		const pl = this.playlist;
		pl.addEventListener('dragover', (e) => { e.preventDefault(); pl.classList.add('dragover'); });
		pl.addEventListener('dragleave', () => pl.classList.remove('dragover'));
		pl.addEventListener('drop', (e) => {
			e.preventDefault();
			e.stopPropagation();
			pl.classList.remove('dragover');
			const row = e.dataTransfer.getData('application/x-emu88-row');
			if (row !== '') {
				const to = this.rowIndexAt(e.clientY);
				if (to !== Number(row)) this.api.player('move', { from: Number(row), to });
				return;
			}
			this.api.dropSongs?.([...e.dataTransfer.files]);
		});
		pl.addEventListener('contextmenu', (e) => { e.preventDefault(); this.openPlaylistMenu(e); });
		this.setPlayer({ state: 0, current: -1, entries: [] }, true);
	}

	rowIndexAt(y) {
		const rows = [...this.playlistEntries.querySelectorAll('.playlistEntry')];
		for (let i = 0; i < rows.length; i++) {
			const b = rows[i].getBoundingClientRect();
			if (y < b.top + b.height / 2) return i;
		}
		return Math.max(0, rows.length - 1);
	}

	setPlayer(p, entriesChanged) {
		if (entriesChanged) {
			const list = this.playlistEntries;
			list.textContent = '';
			if (!p.entries.length) node('div', 'playlistEmpty', list).textContent = 'Drop MIDI files here';
			p.entries.forEach((entry, i) => {
				const row = node('div', 'playlistEntry', list);
				row.draggable = true;
				const name = node('div', 'playlistEntryName', row);
				name.textContent = entry.name;
				const m = Math.floor(entry.duration / 60), s = Math.round(entry.duration % 60);
				row.title = `${entry.name} (${m}:${String(s).padStart(2, '0')})`;
				const remove = node('div', 'playlistRemove', row);
				remove.textContent = 'X';
				remove.title = 'Remove from playlist';
				remove.addEventListener('click', (e) => { e.stopPropagation(); this.api.player('remove', { index: i }); });
				row.addEventListener('click', () => this.api.player('play', { index: i }));
				row.addEventListener('dragstart', (e) => e.dataTransfer.setData('application/x-emu88-row', String(i)));
			});
		}
		[...this.playlistEntries.querySelectorAll('.playlistEntry')].forEach((row, i) => row.classList.toggle('current', i === p.current));
		const playing = p.state === 1;
		this.playGraphic.classList.toggle('hidden', playing);
		this.pauseGraphic.classList.toggle('hidden', !playing);
		this.hasSongs = p.entries.length > 0;
	}

	openPlaylistMenu(e) {
		this.menu?.remove();
		const menu = this.menu = node('div', 'p88menu', document.body, { left: e.clientX + 'px', top: e.clientY + 'px' });
		const item = node('div', 'p88menuItem' + (this.hasSongs ? '' : ' disabled'), menu);
		item.textContent = 'Clear Playlist';
		item.addEventListener('click', () => { if (this.hasSongs) this.api.player('clear'); menu.remove(); });
		const close = (ev) => { if (!menu.contains(ev.target)) { menu.remove(); window.removeEventListener('pointerdown', close, true); } };
		setTimeout(() => window.addEventListener('pointerdown', close, true), 0);
	}

	// ---- device state ----

	setModel(model) {
		this.model = model;
		this.pointer = this.keyboard = 0n; this.sent = -1n;
		this.mv30Pointer = this.mv30Keys = 0n; this.mv30Sent = -1n; this.mv30DialKeys = 0;
		const noPanel = !artworkHasSwitches(model);
		const cmBezel = isCm(model) || isLaModel(model);
		const mt32 = model === M.Mt32Old || model === M.Mt32New;
		this.art.src = ASSETS + ARTWORK.get(model) + '_panel.png';
		// the grey bezels get the darker transport faces; the MT-32's dark one keeps the light ones
		const dark = (cmBezel && !mt32) || model === M.Sc8850 || model === M.Sc8820 || model === M.ProE;
		for (const [img, name] of [[this.playGraphic, 'player_play'], [this.pauseGraphic, 'player_pause'], [this.stopGraphic, 'player_stop']])
			img.src = ASSETS + name + (dark ? '_dark' : '') + '.svg';
		const cls = {
			modelSc88: model === M.Sc88, modelSc88VL: model === M.Sc88VL, modelSc88Pro: model === M.Sc88Pro,
			modelSc8850: model === M.Sc8850, modelSc880: model === M.Sc880, modelSc55: isSc55(model) && !noPanel,
			modelCm: cmBezel, modelCm32l: cmBezel && model !== M.Cm32p && model !== M.Cm64, modelCm64: model === M.Cm64,
			modelMt32: mt32, modelSc8820: model === M.Sc8820, modelMv30: model === M.Mv30, modelProE: model === M.ProE,
			modelNoPanel: noPanel, modelNoDisplay: !hasLcd(model),
			// artwork with the lit orange glass printed in its window, which the power-off cover has to hide
			orangeGlass: ORANGE_GLASS.has(ARTWORK.get(model)),
		};
		for (const [k, v] of Object.entries(cls)) this.root.classList.toggle(k, v);
		this.get('btSc88Map').title = model === M.Sc88Pro || model === M.Sk88Pro ? 'SC-88 MAP (2)' : 'EQ (2)';
		this.leds = ledElements(model).map((id) => this.get(id));
		this.refreshButtonElements();
		this.resetLcds();
		this.updateLeds(0);
		this.updateButtonVisuals();
	}

	resetLcds() {
		const make = (canvas, screen) => {
			const g = geometryFor(this.model, screen);
			if (!hasLcd(this.model) || (screen && this.model !== M.Cm64)) return null;
			// a fresh canvas: a 2D context keeps its size and transform
			const c = canvas.cloneNode();
			canvas.replaceWith(c);
			if (screen) this.lcd2Canvas = c; else this.lcdCanvas = c;
			const lcd = g ? new GraphicLcd(c, g) : new CharLcd(c);
			if (g) lcd.render(null, this.model === M.Sc880 ? null : undefined);
			else lcd.reset();
			return lcd;
		};
		this.lcd = make(this.lcdCanvas, 0);
		this.lcd2 = make(this.lcd2Canvas, 1);
	}

	setPower(on) {
		this.running = on;
		this.root.classList.toggle('powerOff', !on);
		this.root.classList.remove('lcdUnpowered');
		if (!on) { this.resetLcds(); this.updateLeds(0); this.releasePointer(); this.keyboard = 0n; }
		this.sent = -1n; this.mv30Sent = -1n;
	}

	// state: { leds, screens: [{ type, flags, width, height, ddram, cgram, segments, dots }, ...] }
	update(state) {
		const s0 = state.screens[0];
		this.root.classList.toggle('lcdUnpowered', !!s0 && !(s0.flags & FLAG_POWERED));
		[this.lcd, this.lcd2].forEach((lcd, i) => {
			const s = state.screens[i];
			if (!lcd || !s) return;
			if (s.type === SCREEN_GRAPHIC && lcd instanceof GraphicLcd && s.width === lcd.w && s.height === lcd.h)
				lcd.render(s.flags & FLAG_ON ? s.dots : null, s.flags & FLAG_SEGMENTS ? s.segments : undefined);
			else if (s.type === SCREEN_CHARACTER && lcd instanceof CharLcd)
				lcd.render(s.ddram, s.cgram, !(s.flags & FLAG_ON));
		});
		this.updateLeds(state.leds);
	}

	updateLeds(v) {
		this.leds.forEach((e, i) => e && e.classList.toggle('on', (v & (1 << i)) !== 0));
		const efx = this.leds[7];
		if (efx && efx.dataset.id === 'ledEfx') {
			const pro = this.model === M.Sc88Pro || this.model === M.VeGsPro;
			efx.classList.toggle('green', pro && (v & 0x80) !== 0);
			efx.classList.toggle('red', pro && (v & 0x100) !== 0);
			if (pro) efx.classList.toggle('on', (v & 0x180) !== 0);
		}
	}
}
