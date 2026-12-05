// The displays as 88emuPlayer draws them, ported from gearmulator's 88emuplayer/ui/panel.cpp (the SC-88
// family's character panel, derived from Nuked-SC55) and ui/Emu88EditorLcd.h (the dot-matrix panels).
import { FONT, ROWS } from './gen/lcdfont.js';

// ---- the SC-88 family's character panel (sc88panel) ----

export const CHAR_W = 741;
export const CHAR_H = 268;

// A run of DDRAM cells (line * 40 + column) and where its first character goes: [ddram, count, row, column].
const TEXT_FIELDS = [
	[0, 3, 11, 34], [3, 16, 11, 153],
	[40, 3, 75, 34], [43, 3, 75, 153],
	[49, 3, 139, 34], [46, 3, 139, 153],
	[52, 3, 203, 34], [55, 3, 203, 153],
];
const LR_DDRAM = 58;			// the L/R lamp, bit 0 of this cell's glyph
const LEVEL_DDRAM = [20, 60];	// the two level meters, four cells each
const LR_GLYPH = [
	['11', '11', '11', '11', '11', '11', '11', '11', '11', '11', '11111111111', '11111111111'],
	['111111111', '1111111111', '11000000110', '11000000110', '11000000110', '1111111111', '111111111',
	 '1100000110', '11000000110', '11000000110', '11000000011', '11000000011'],
].map(g => g.map(r => r.padEnd(11, '0')));
const LR_POS = [[70, 264], [232, 264]];
// Lit dots black, unlit ones a faint shade (alpha 0x38).
const CHAR_ON = '#000';
const CHAR_OFF = 'rgba(0, 0, 0, 0.2196)';

// The layout above is in the 741 x 268 texture's pixels, as 88emuPlayer composes it. Like the dot-matrix panels
// below, the canvas holds the device pixels it covers on screen and every dot is drawn at that size: the texture
// scaled down by the browser kept some 1 px gaps and lost others, so the characters came out broken and uneven.
export class CharLcd {
	constructor(canvas) {
		this.canvas = canvas;
		this.ctx = canvas.getContext('2d');
		this.frame = null;	// the last [ddram, cgram], for redrawing at a new size
		this.fit();
	}

	// Sizes the canvas to the device pixels it shows (the texture's size while it has no layout yet) and fits the
	// texture in it as object-fit: contain did; true if the size changed.
	fit() {
		const r = this.canvas.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
		const pw = Math.round(r.width * dpr) || CHAR_W, ph = Math.round(r.height * dpr) || CHAR_H;
		if (this.scale && pw === this.canvas.width && ph === this.canvas.height) return false;
		this.canvas.width = pw;
		this.canvas.height = ph;
		this.scale = Math.min(pw / CHAR_W, ph / CHAR_H);
		this.ox = (pw - CHAR_W * this.scale) / 2;
		this.oy = (ph - CHAR_H * this.scale) / 2;
		return true;
	}

	// After the panel's scale changed: the last frame again, at the new size.
	refit() {
		if (!this.fit()) return;
		if (this.frame) this.render(this.frame[0], this.frame[1], false);
		else this.reset();
	}

	// Nothing drawn: the glass of the artwork shows through.
	reset() {
		this.frame = null;
		this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
	}

	render(ddram, cgram, blank) {
		if (blank) { this.reset(); return; }
		this.frame = [ddram, cgram];
		this.on = new Path2D();
		this.off = new Path2D();
		this.drawContents(ddram, cgram);
		const g = this.ctx;
		g.clearRect(0, 0, this.canvas.width, this.canvas.height);
		g.fillStyle = CHAR_OFF;
		g.fill(this.off);
		g.fillStyle = CHAR_ON;
		g.fill(this.on);
	}

	// A w x h block of texture pixels at (row, col), lit or unlit.
	put(row, col, w, h, lit) {
		const s = this.scale;
		(lit ? this.on : this.off).rect(this.ox + col * s, this.oy + row * s, w * s, h * s);
	}

	// A glyph's row bits: the SC-55 font from code 16 on, the eight user glyphs below it.
	row(ch, cgram, i) {
		return ch >= 16 ? FONT[(ch - 16) * ROWS + i] : cgram[(ch & 7) * 8 + i];
	}

	// 5x7 cell on a 6 px pitch, each dot a 5x5 block.
	drawChar(row, col, ch, cgram) {
		for (let i = 0; i < 7; i++) {
			const bits = this.row(ch, cgram, i);
			for (let j = 0; j < 5; j++) this.put(row + i * 6, col + j * 6, 5, 5, bits & (1 << (4 - j)));
		}
	}

	// A level-meter segment: 8 rows of `width` big 9x24 blocks.
	drawLevel(row, col, ch, cgram, width) {
		for (let i = 0; i < 8; i++) {
			const bits = this.row(ch, cgram, i);
			for (let j = 0; j < width; j++) this.put(row + i * 11, col + j * 26, 24, 9, bits & (1 << (4 - j)));
		}
	}

	drawLr(ch, cgram) {
		const lit = this.row(ch, cgram, 0) & 1;
		for (let g = 0; g < 2; g++)
			for (let i = 0; i < 12; i++)
				for (let j = 0; j < 11; j++)
					if (LR_GLYPH[g][i][j] === '1') this.put(i + LR_POS[g][0], j + LR_POS[g][1], 1, 1, lit);
	}

	drawContents(ddram, cgram) {
		for (const [start, count, row, column] of TEXT_FIELDS)
			for (let i = 0; i < count; i++) this.drawChar(row, column + i * 35, ddram[start + i], cgram);
		this.drawLr(ddram[LR_DDRAM], cgram);
		// Two 4-segment meters; the last segment of each is the 1-dot peak marker.
		for (let ch = 0; ch < 2; ch++)
			for (let seg = 0; seg < 4; seg++)
				this.drawLevel(71 + ch * 88, 293 + seg * 130, ddram[LEVEL_DDRAM[ch] + seg], cgram, seg === 3 ? 1 : 5);
	}
}

// ---- the dot-matrix panels ----

// Each snapshot pixel owns a pitch x pitch square of the texture and a dot fills `dot` of it. cellW/cellH
// are a character cell in snapshot pixels whose last column and row are the gap to the next (0: every pixel
// is a dot). texW/texH 0 is the grid's own size at the pitch; otherwise the texture covers the whole window and
// the dots start at ox/oy. winW/winH is the window in dp for its inner shadows (0: none).
const STYLES = {
	// The SC-8850: lit dots straight onto the orange glass, edge to edge.
	sc8850: { glass: 0xff6f0f, off: 0xff6f0f, on: 0x000000, pitch: 4, dot: 4, cellW: 0, cellH: 0, texW: 0, texH: 0, ox: 0, oy: 0, winW: 0, winH: 0 },
	// The CM-32P's 218 x 41 dp window: yellow-green backlight, black lit and green unlit dots, 6x9 HD44780 cells.
	cm32p: { glass: 0x51be03, off: 0x00b578, on: 0x000000, pitch: 8, dot: 6, cellW: 6, cellH: 9, texW: 800, texH: 150, ox: 25, oy: 11, winW: 218, winH: 41 },
	// The CM-32L's (and the MT-32s') 218 x 20 dp window, its SED1200's 20 columns.
	cm32l: { glass: 0x51be03, off: 0x00b578, on: 0x000000, pitch: 8, dot: 6, cellW: 6, cellH: 9, texW: 1000, texH: 92, ox: 20, oy: 10, winW: 218, winH: 20 },
	// The MV-30's 240 x 64 module: grey-green glass, dark dots, unlit dots invisible.
	mv30: { glass: 0x9fb486, off: 0x9fb486, on: 0x22292b, pitch: 5, dot: 5, cellW: 0, cellH: 0, texW: 1238, texH: 332, ox: 19, oy: 6, winW: 291, winH: 78 },
	// The SC-880's 136 x 32 dots, dark blue on pale blue, under its row of segment digits.
	sc880: { glass: 0x7cc8f0, off: 0x6fbbe6, on: 0x0b2340, pitch: 6, dot: 5, cellW: 0, cellH: 0, texW: 880, texH: 320, ox: 32, oy: 76, winW: 0, winH: 0 },
};

// Device ids, as emu88_get_device_id() reports them (emu88Lib::DeviceModel).
export const M = {
	Sc88: 0, Sc88VL: 1, Sc88Pro: 2, Sc8850: 3, Sc55Mk2: 4, Sc55Mk1: 5, Sc55St: 6, Cm300: 7, Scb55: 8, Rlp3237: 9,
	Sc155: 10, Sc155Mk2: 11, Xpgs: 12, Sc8820: 13, Cm32p: 14, VeGsPro: 15, Scc1a: 16, Cm64: 17, Cm32l: 18, Nu10b: 19,
	Miig5: 20, Mt32Old: 21, Mt32New: 22, Cm32ln: 23, Mv30: 24, Sk88Pro: 25, Sc880: 26, ProE: 27, Nu20b: 28,
};
export const isLaModel = (m) => m === M.Mt32Old || m === M.Mt32New || m === M.Cm32l || m === M.Cm32ln;

// What display `screen` of a model is drawn as: null for the character panel, else { style, w, h }.
export function geometryFor(model, screen) {
	const g = (style, w, h) => ({ style: STYLES[style], w, h });
	if (model === M.Cm64) return screen === 0 ? g('cm32p', 96, 18) : g('cm32l', 120, 9);
	if (screen) return null;
	if (model === M.Cm32p || model === M.ProE) return g('cm32p', 96, 18);
	if (isLaModel(model)) return g('cm32l', 120, 9);
	if (model === M.Sc8850) return g('sc8850', 160, 64);
	if (model === M.Mv30) return g('mv30', 240, 64);
	if (model === M.Sc880) return g('sc880', 136, 32);
	return null;
}

const css = (c) => '#' + c.toString(16).padStart(6, '0');

// erf, Abramowitz and Stegun 7.1.26 (error below 1.5e-7): plenty for an 8-bit shadow.
function erf(x) {
	const s = Math.sign(x), a = Math.abs(x), t = 1 / (1 + 0.3275911 * a);
	const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-a * a);
	return s * y;
}

// The styles above are in texture pixels, as 88emuPlayer composes them. Here the canvas holds the device pixels it
// covers on screen and the dots are drawn at that size: a texture-sized canvas left to the browser to scale lost the
// 1 px gaps' proportion, so a stroke two dots wide fell apart into two thin lines with the glass between them.
export class GraphicLcd {
	constructor(canvas, geometry) {
		const { style, w, h } = geometry;
		this.style = style;
		this.w = w;
		this.h = h;
		this.texW = style.texW || w * style.pitch;
		this.texH = style.texH || h * style.pitch;
		this.canvas = canvas;
		this.ctx = canvas.getContext('2d');
		this.shadow = style.winW ? this.makeShadow() : null;
		this.base = null;
		this.dots = null;
		this.segments = undefined;
		this.fit();
	}

	// Sizes the canvas to the device pixels it shows (the texture's size while it has no layout yet); true if
	// that changed.
	fit() {
		const r = this.canvas.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
		const pw = Math.round(r.width * dpr) || this.texW, ph = Math.round(r.height * dpr) || this.texH;
		if (this.base && pw === this.canvas.width && ph === this.canvas.height) return false;
		this.canvas.width = pw;
		this.canvas.height = ph;
		this.sx = pw / this.texW;
		this.sy = ph / this.texH;
		this.base = this.makeBase();
		return true;
	}

	// After the panel's scale changed: the last frame again, at the new size.
	refit() { if (this.fit()) this.render(this.dots, this.segments); }

	isDot(x, y) {
		const s = this.style;
		return s.cellW === 0 || (x % s.cellW < s.cellW - 1 && y % s.cellH < s.cellH - 1);
	}

	// The dots for which `test` holds, each a dot x dot square at its place on the pitch, in canvas pixels.
	dotPath(test) {
		const s = this.style, p = new Path2D(), dw = s.dot * this.sx, dh = s.dot * this.sy;
		for (let y = 0; y < this.h; y++)
			for (let x = 0; x < this.w; x++)
				if (test(x, y)) p.rect((s.ox + x * s.pitch) * this.sx, (s.oy + y * s.pitch) * this.sy, dw, dh);
		return p;
	}

	// The glass with its unlit dots.
	makeBase() {
		const c = document.createElement('canvas');
		c.width = this.canvas.width;
		c.height = this.canvas.height;
		const g = c.getContext('2d');
		g.fillStyle = css(this.style.glass);
		g.fillRect(0, 0, c.width, c.height);
		if (this.style.off !== this.style.glass) {
			g.fillStyle = css(this.style.off);
			g.fill(this.dotPath((x, y) => this.isDot(x, y)));
		}
		return c;
	}

	// The CM windows' two inner shadows: black at 30 % offset by (+2, +2) dp and at 15 % by (-2, -2) dp, each
	// blurred by a 1 dp Gaussian, which has a closed form over the window's offset copy.
	makeShadow() {
		const c = document.createElement('canvas');
		c.width = this.texW;
		c.height = this.texH;
		const g = c.getContext('2d'), img = g.createImageData(this.texW, this.texH), d = img.data;
		const ww = this.style.winW, wh = this.style.winH, scale = 1 / Math.SQRT2;
		const covered = (p, lo, hi) => 0.5 * (erf((hi - p) * scale) - erf((lo - p) * scale));
		for (let y = 0; y < this.texH; y++) {
			const py = (y + 0.5) * wh / this.texH;
			for (let x = 0; x < this.texW; x++) {
				const px = (x + 0.5) * ww / this.texW;
				const tl = 0.30 * (1 - covered(px, 2, ww + 2) * covered(py, 2, wh + 2));
				const br = 0.15 * (1 - covered(px, -2, ww - 2) * covered(py, -2, wh - 2));
				d[(y * this.texW + x) * 4 + 3] = Math.round(255 * (1 - (1 - tl) * (1 - br)));
			}
		}
		g.putImageData(img, 0, 0);
		return c;
	}

	// dots: w * h bytes, nonzero lit, or null for all unlit. segments: the SC-880's 25 digits, or null for dark
	// ones; undefined draws no digit row at all.
	render(dots, segments) {
		this.dots = dots;
		this.segments = segments;
		const g = this.ctx;
		g.drawImage(this.base, 0, 0);
		if (dots) {
			g.fillStyle = css(this.style.on);
			g.fill(this.dotPath((x, y) => dots[y * this.w + x]));
		}
		if (this.shadow) g.drawImage(this.shadow, 0, 0, this.canvas.width, this.canvas.height);
		if (segments !== undefined) this.drawSegments(segments);
	}

	// The SC-880's 25 seven-segment digits over the dots, slanted like the glass's (the point is not drawn).
	drawSegments(seg) {
		const s = this.style, g = this.ctx;
		const DIGITS = 25, span = this.w * s.pitch, pitch = span / (DIGITS + 0.5);
		const digitW = pitch * 0.66, digitH = 45, digitTop = 20, thick = 4, half = thick / 2, gap = 1, slant = 0.2;
		const left = half, right = digitW - half, mid = digitH / 2, top = half, bottom = digitH - half;
		const poly = (pts) => { const p = new Path2D(); pts.forEach(([x, y], i) => i ? p.lineTo(x, y) : p.moveTo(x, y)); p.closePath(); return p; };
		const horizontal = (x0, x1, x2, yy) => { const y = digitTop + yy; return poly([[x0 + x1 + gap, y], [x0 + x1 + gap + half, y - half],
			[x0 + x2 - gap - half, y - half], [x0 + x2 - gap, y], [x0 + x2 - gap - half, y + half], [x0 + x1 + gap + half, y + half]]); };
		const vertical = (x0, x, ya, yb) => { const y1 = digitTop + ya, y2 = digitTop + yb; return poly([[x0 + x, y1 + gap], [x0 + x + half, y1 + gap + half],
			[x0 + x + half, y2 - gap - half], [x0 + x, y2 - gap], [x0 + x - half, y2 - gap - half], [x0 + x - half, y1 + gap + half]]); };
		const segment = (x0, i) => [
			() => horizontal(x0, left, right, top), () => vertical(x0, right, top, mid), () => vertical(x0, right, mid, bottom),
			() => horizontal(x0, left, right, bottom), () => vertical(x0, left, mid, bottom), () => vertical(x0, left, top, mid),
			() => horizontal(x0, left, right, mid)][i]();
		g.save();
		g.scale(this.sx, this.sy);	// the digits are laid out in texture pixels
		// x' = x - slant * (y - (digitTop + digitH / 2)): the top leans right, the middle stays put.
		g.transform(1, 0, -slant, 1, slant * (digitTop + digitH / 2), 0);
		for (let slot = 0; slot < DIGITS; slot++) {
			const x0 = s.ox + pitch * (slot + 0.5) - digitW / 2;
			const lit = seg ? seg[slot] : 0;
			for (let i = 0; i < 7; i++) {
				g.fillStyle = css((lit >> i) & 1 ? s.on : s.off);
				g.fill(segment(x0, i));
			}
		}
		g.restore();
	}
}
