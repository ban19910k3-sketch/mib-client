#!/usr/bin/env node
/*
 * Obrazki świąt do menu pod prawym Shiftem i menu Esc (od 1.4.0, propozycja 6 wybrana przez właściciela; rysuje je
 * Festive.java): girlanda (mała i duża, 8 klatek kołysania), cząsteczki, ziemia, śnieg na krawędzi okna oraz przyciski
 * i suwaki gry w kolorach święta (paczki resourcepacks/<święto>; boze i halloween mają własne, wcześniejsze).
 * Te same przyciski w arkuszach gui/legacy/<święto> są dla 1.16.5–1.20.1 i Forge (układ jak w legacy_widgets.py).
 * Figurki fig0–fig3.px robi z modeli kosmetyków skrypt swieta-figurki/zrob.sh w folderze źródeł właściciela.
 * Uruchomienie: node mod/tools/holidays.js (bez dodatkowych bibliotek).
 */
'use strict';
const fs = require('fs'), path = require('path'), zlib = require('zlib');
const RES = path.join(__dirname, '..', 'fabric', 'src', 'main', 'resources');

class Img {
	constructor(w, h) { this.w = w; this.h = h; this.d = Buffer.alloc(w * h * 4); }
	set(x, y, [r, g, b], a = 1) {
		x = Math.round(x); y = Math.round(y);
		if (x < 0 || y < 0 || x >= this.w || y >= this.h || a <= 0) return;
		const o = (y * this.w + x) * 4, A = this.d[o + 3] / 255, n = a + A * (1 - a);
		[r, g, b].forEach((v, i) => { this.d[o + i] = Math.round((v * a + this.d[o + i] * A * (1 - a)) / n); });
		this.d[o + 3] = Math.round(n * 255);
	}
	/** Wycinek src (x, y, w) w miejscu (X, Y), rozciągnięty do szerokości W. */
	put(src, x, w, X, Y, W = w) {
		for (let j = 0; j < src.h; j++) for (let i = 0; i < W; i++) {
			const o = (j * src.w + x + Math.floor(i * w / W)) * 4;
			this.set(X + i, Y + j, [src.d[o], src.d[o + 1], src.d[o + 2]], src.d[o + 3] / 255);
		}
	}
	save(file) {
		const crc = b => { let c = ~0; for (const v of b) { c ^= v; for (let k = 0; k < 8; k++) c = c >>> 1 ^ (c & 1 ? 0xEDB88320 : 0); } return ~c >>> 0; };
		const chunk = (t, x) => { const b = Buffer.concat([Buffer.from(t, 'latin1'), x]), o = Buffer.alloc(b.length + 8); o.writeUInt32BE(x.length, 0); b.copy(o, 4); o.writeUInt32BE(crc(b), b.length + 4); return o; };
		const ih = Buffer.alloc(13); ih.writeUInt32BE(this.w, 0); ih.writeUInt32BE(this.h, 4); ih[8] = 8; ih[9] = 6;
		const raw = Buffer.alloc((this.w * 4 + 1) * this.h);
		for (let y = 0; y < this.h; y++) this.d.copy(raw, y * (this.w * 4 + 1) + 1, y * this.w * 4, (y + 1) * this.w * 4);
		fs.mkdirSync(path.dirname(file), { recursive: true });
		fs.writeFileSync(file, Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', ih), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]));
	}
}
const hex = h => { const n = parseInt(h.slice(1), 16); return [n >> 16, n >> 8 & 255, n & 255]; };
/** Kolor jaśniejszy (k > 1, w stronę bieli) albo ciemniejszy (k < 1). */
const tone = (h, k) => (typeof h === 'string' ? hex(h) : h).map(v => Math.max(0, Math.min(255, Math.round(k > 1 ? v + (255 - v) * (k - 1) : v * k))));
const rn = (i, k) => { const x = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return x - Math.floor(x); };

// kształty ozdób: kolor w punkcie (x, y) z zakresu -1..1 albo 0
const SH={
 bulb:(x,y,c)=>y<-.62?(Math.abs(x)<.3?'#c9a24a':0):(x*x/.62+(y-.2)*(y-.2)/.62<1?c:0),
 heart:(x,y,c)=>{const X=x*1.15,Y=-y*1.15+.1,a=X*X+Y*Y-.62;return a*a*a-X*X*Y*Y*Y*1.5<0?c:0},
 star:(x,y,c)=>{const a=Math.atan2(x,-y),r=Math.hypot(x,y),k=Math.abs(((a/(Math.PI*2)*5)%1+1)%1-.5)*2;return r<.42+.58*Math.pow(k,1.3)?c:0},
 egg:(x,y,c)=>{const w=.72-(y<0?.16*-y:0);return x*x/(w*w)+y*y<1?(Math.abs(y+.1)<.16?'#fff7e0':Math.abs(y-.42)<.14?'#f9a8d4':c):0},
 pen:(x,y,c)=>y>-.95&&Math.abs(x)<(1-y)/2+.02?(y<-.66?'#ffffff':c):0,
 flagpl:(x,y)=>Math.abs(x)<.95&&y>-.75&&y<.7?(y<0?'#f4f2ee':'#d2173a'):0,
 diamond:(x,y,c)=>Math.abs(x)*1.25+Math.abs(y)<1?c:0,
 pumpkin:(x,y)=>y<-.6?(Math.abs(x-.05)<.16?'#4d7c2a':0):x*x/1+(y-.15)*(y-.15)/.68<1?((Math.abs(Math.abs(x)-.38)<.16&&y>-.2&&y<.1)||(Math.abs(y-.48)<.13&&Math.abs(x)<.5)?'#ffe27a':Math.abs(Math.abs(x)-.62)<.07?'#c65a0e':'#f0801e'):0,
 bat:(x,y)=>{const a=Math.abs(x);return (a<.24&&y>-.55&&y<.4)||(a<1&&y>-.35+.3*a&&y<.25-.3*Math.abs(Math.sin(a*6.3)))?(a<.16&&a>.05&&y<-.12&&y>-.35?'#ffcf5a':'#5b3a78'):0},
 cube:(x,y)=>{const a=Math.abs(x);return a<.9&&y>-.95+.45*a&&y<.95-.45*a?(y<-.02-.45*a+.02?'#7cc142':y<.24-.45*a+.02&&((x*7|0)%2)?'#6ab036':x<0?'#8a5c38':'#6b4428'):0},
 balloon:(x,y,c)=>y>.62?(Math.abs(x)<.12?'#e5e7eb':0):x*x/.6+(y+.18)*(y+.18)/.62<1?(x<-.25&&x>-.5&&y<-.3&&y>-.65?'#ffffff':c):0,
 shell:(x,y,c)=>{const r=Math.hypot(x,y-.7),a=Math.atan2(x,.7-y);return r<1.45&&r>.1&&Math.abs(a)<.72?(Math.abs(Math.sin(a*7))<.3?'#fff1e0':c):0},
 flake:(x,y)=>{const r=Math.hypot(x,y),a=Math.abs(x),b=Math.abs(y);return r<1&&(a<.13||b<.13||(Math.abs(a-b)<.1&&r<.85))?'#eaf4ff':0},
 gift:(x,y,c)=>y<-.45?(Math.abs(Math.abs(x)-.28)<.2&&y>-.95?'#ffd75e':0):Math.abs(x)<.85&&y<.95?(Math.abs(x)<.17||Math.abs(y+.1)<.1?'#ffd75e':c):0,
 flower:(x,y,c)=>{const r=Math.hypot(x,y),a=Math.atan2(y,x);return r<.3?'#ffd75e':r<.5+.46*Math.abs(Math.cos(a*2))?c:0},
 rose:(x,y)=>{const r=Math.hypot(x,y);return r<.3?'#f4f2ee':r<.66?'#d2173a':r<.97?'#f4f2ee':0},
 smile:(x,y)=>Math.hypot(x,y)<.97?((Math.abs(Math.abs(x)-.36)<.13&&y>-.45&&y<-.05)||(Math.abs(Math.hypot(x,y-.05)-.56)<.1&&y>.2)?'#1b2140':'#ffd23f'):0,
 fly:(x,y,c)=>Math.abs(x)<.1?(Math.abs(y)<.7?'#3b2a20':0):Math.hypot(Math.abs(x)-.5,y+.3)<.5||Math.hypot(Math.abs(x)-.42,y-.45)<.36?c:0,
 sun:(x,y)=>{const r=Math.hypot(x,y),a=Math.atan2(y,x);return r<.58?'#ffd23f':r<1&&r>.7&&Math.cos(a*8)>.35?'#ff9f3f':0}};
SH.bubble = (x, y) => { const r = Math.hypot(x, y); return r < .98 && r > .7 || Math.hypot(x + .35, y + .35) < .2 ? '#c9f4fb' : 0; };

/** Ozdoba w×h pikseli: światło z lewej góry, ciemniejszy obrys. */
function sprite(img, s, c, w, h, ox, oy, o = {}) {
	const at = (i, j) => i < 0 || j < 0 || i >= w || j >= h ? 0 : SH[s]((i + .5) / w * 2 - 1, (j + .5) / h * 2 - 1, c);
	for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
		const v = at(i, j);
		if (!v) continue;
		const edge = !at(i + 1, j) || !at(i, j + 1), lit = !at(i - 1, j) || !at(i, j - 1), n = -((i + .5) / w * 2 - 1) - ((j + .5) / h * 2 - 1);
		const flat = s === 'flake' || s === 'bubble';
		let q = flat ? 1 : n > .75 ? 1.22 : n > .1 ? 1.06 : n > -.6 ? .95 : .8;
		if (w > 8 && !flat) { if (edge) q = .58; else if (lit) q = Math.min(1.45, q + .16); }
		img.set(ox + i + (o.sway ? o.sway * j / h : 0), oy + j, tone(tone(v, q), o.lit || 1), o.alpha || 1);
	}
}

const GAR={boze:[['bulb','#e23b3b'],['star','#ffc83d'],['bulb','#3b8de2'],['gift','#2fa35a'],['bulb','#ffc83d']],sylwester:[['star','#ffc83d'],['bulb','#e8e6f2'],['star','#8fb4ff'],['bulb','#ffc83d']],walentynki:[['heart','#ee3f63'],['heart','#ff9db4'],['heart','#c11f4a'],['flower','#ffb3c7']],wielkanoc:[['egg','#6fc2ee'],['flower','#ffd0e0'],['egg','#f5a3cc'],['egg','#8fd46a']],primaaprilis:[['diamond','#22c5e0'],['smile',''],['diamond','#f472b6'],['diamond','#a3e635']],urodzinymc:[['cube',''],['pen','#58a52e'],['diamond','#4de0d6'],['pen','#8a5c38']],dziendziecka:[['balloon','#ef4444'],['balloon','#facc15'],['balloon','#38bdf8'],['balloon','#22c55e'],['balloon','#a855f7']],wakacje:[['shell','#ff9f8a'],['sun',''],['shell','#7fd6e0'],['star','#ffb35c']],urodzinymib:[['pen','#a855f7'],['pen','#facc15'],['pen','#f472b6'],['pen','#22c5e0']],halloween:[['pumpkin',''],['bat',''],['pumpkin',''],['star','#ffb347']],niepodleglosc:[['flagpl',''],['rose','']]};
const GR={boze:['#f4f8ff','#8a5c38',1],sylwester:['#dfe8fb','#4c4a5e',1],walentynki:['#6fae3c','#8a5c38',0,'#ff9db4'],wielkanoc:['#7cc142','#8a5c38',0,'#ffe27a'],primaaprilis:['#7cc142','#8a5c38',0,'#22d3ee'],urodzinymc:['#6ab036','#8a5c38'],dziendziecka:['#7cc142','#8a5c38',0,'#ffffff'],wakacje:['#f0dca0','#d9bf7c'],urodzinymib:['#a678de','#6c46a8'],halloween:['#6a7a30','#5a3f28',0,'#f0801e'],niepodleglosc:['#8a9a3a','#8a5c38',0,'#d2173a']};

// cząsteczki: kształt i kolor każdej odmiany, rozmiar bliskiej i dalekiej, czy macha skrzydłami
const PART = {
	boze: [[['flake', '']], 11, 7], walentynki: [[['heart', '#ee3f63'], ['heart', '#ff9db4']], 11, 7],
	wielkanoc: [[['fly', '#c4b5fd'], ['flower', '#fde68a'], ['fly', '#ffc2d6'], ['flower', '#ffd0e0']], 11, 7],
	urodzinymc: [[['cube', ''], ['diamond', '#4de0d6']], 11, 7],
	dziendziecka: [[['balloon', '#ef4444'], ['balloon', '#facc15'], ['balloon', '#38bdf8'], ['balloon', '#a855f7'], ['balloon', '#22c55e']], 16, 12],
	wakacje: [[['sun', ''], ['bubble', ''], ['bubble', ''], ['bubble', ''], ['bubble', ''], ['bubble', '']], 11, 7],
	halloween: [[['bat', ''], ['pumpkin', '']], 12, 8]
};
const FRAMES = 8;

function garland(id, big) {
	const L = GAR[id], n = L.length === 5 ? 5 : 4, per = big ? 3 : 4, w = 80 * n, count = per * n, gap = 80 / per, size = big ? 17 : 12, sag = big ? 11 : 5;
	const fh = big ? 34 : 22, y0 = 2, img = new Img(w, fh * FRAMES);
	const rope = x => { const u = (x % 80) / 80 * 2 - 1; return Math.round(y0 + (1 - u * u) * sag); };
	for (let f = 0; f < FRAMES; f++) {
		const top = f * fh;
		for (let x = 0; x < w; x++) {
			const y = rope(x);
			if (id === 'boze') for (let k = 0; k < 4; k++) {
				const r = rn(x * 4 + k, 3), c = hex(['#1c5a31', '#2b7a42', '#3f9a56', '#16452a'][k]), yy = Math.max(0, y - 2 + Math.round(r * 4));
				img.set(x, top + yy, c);
				if (r > .5) img.set(x, top + yy + 1, c);
			} else img.set(x, top + y, hex(id === 'halloween' ? '#3b2a1c' : id === 'urodzinymc' ? '#5e3a1a' : '#e9dcc6'));
		}
		for (let i = 0; i < count; i++) {
			const x = (i + .5) * gap, y = rope(Math.floor(x)), [s, c] = L[i % L.length], flag = s === 'flagpl', sw = flag ? size + 3 : size, sh = flag ? size - 2 : size;
			const sway = Math.sin(f / FRAMES * Math.PI * 2 + i * 2 * Math.PI * 3 / count) * 1.3, lamp = s === 'bulb' && (i + (f >> 2)) % 2 === 0;
			img.set(x, top + y + 1, [0, 0, 0], .45);
			sprite(img, s, c, sw, sh, Math.round(x - sw / 2), top + y + 2, { sway, lit: lamp ? 1.3 : 1 });
		}
	}
	return img;
}

/** Odmiany w kolumnach 16×16; wiersze: daleka, daleka ze złożonymi skrzydłami, bliska, bliska ze złożonymi. */
function particles([set, near, far]) {
	const img = new Img(16 * set.length, 64);
	set.forEach(([s, c], i) => [[far, .6], [near, .95]].forEach(([z, alpha], k) => [1, .6].forEach((q, f) => {
		const w = s === 'fly' || s === 'bat' ? Math.round(z * q) : z;
		sprite(img, s, c, w, z, i * 16 + Math.floor((16 - w) / 2), (k * 2 + f) * 16 + Math.floor((16 - z) / 2), { alpha });
	})));
	return img;
}

function ground(id) {
	const [t, d, , fl] = GR[id], img = new Img(64, 24);
	for (let x = 0; x < 64; x++) {
		const deep = 4 + Math.floor(rn(x, 1) * 3);
		for (let y = 0; y < 24; y++) img.set(x, y, tone(y < deep ? t : d, (y < deep ? y === 0 ? 1.14 : .9 : .82) + rn(x * 3 + y * 71, 2) * .2 - (y > 15 ? .1 : 0)));
		if (fl && rn(x, 5) > .9) { img.set(x, 1, hex(fl)); img.set(x + 1, 2, hex(fl)); }
	}
	return img;
}

function snow() {
	const img = new Img(160, 8);
	for (let x = 0; x < 160; x++) {
		const d = 3 + Math.round(rn(x >> 1, 8) * 3);
		for (let y = 0; y < d; y++) img.set(x, y, hex('#f4f8ff'));
		img.set(x, d, hex('#c3d3ec'));
	}
	return img;
}

// przyciski gry: kolor i ramka przycisku pod kursorem
const BUTTONS = { niepodleglosc: ['#7a1f33', '#fecdd3'], sylwester: ['#3a3160', '#fde68a'], walentynki: ['#8a1634', '#fda4af'], wielkanoc: ['#17603a', '#bbf7d0'],
	primaaprilis: ['#0f4d63', '#a5f3fc'], urodzinymc: ['#345c1a', '#c5ec9f'], dziendziecka: ['#0a4470', '#bae6fd'], wakacje: ['#0d5566', '#a5f3fc'], urodzinymib: ['#4c1f8f', '#d6b0ff'] };
function button(w, base, border, k, sunk) {
	const img = new Img(w, 20);
	for (let y = 0; y < 20; y++) for (let x = 0; x < w; x++) {
		const e = x === 0 || y === 0 || x === w - 1 || y === 19;
		let q = k * (1.08 - y / 20 * .2);
		if (!sunk) q *= y === 1 ? 1.45 : y >= 17 ? .68 : x === 1 ? 1.14 : x === w - 2 ? .86 : 1;
		else if (y === 1) q *= .7;
		img.set(x, y, e ? hex(border) : hex(base).map(v => Math.min(255, Math.round(v * q))));
	}
	return img;
}

const only = process.argv[2];
for (const id of Object.keys(GAR)) {
	if (only && only !== id) continue;
	const dir = path.join(RES, 'assets/mibclient/textures/gui/holiday', id);
	garland(id, false).save(path.join(dir, 'garland.png'));
	garland(id, true).save(path.join(dir, 'garland_big.png'));
	ground(id).save(path.join(dir, 'ground.png'));
	if (PART[id]) particles(PART[id]).save(path.join(dir, 'particles.png'));
	if (GR[id][2]) snow().save(path.join(dir, 'snow.png'));
	if (!BUTTONS[id]) continue;
	const [base, hi] = BUTTONS[id], pack = path.join(RES, 'resourcepacks', id, 'assets/minecraft/textures/gui/sprites/widget');
	const files = { button: button(200, base, '#08060a', 1), button_highlighted: button(200, base, hi, 1.25), button_disabled: button(200, base, '#08060a', .42, true),
		slider: button(200, base, '#08060a', .5, true), slider_highlighted: button(200, base, hi, .6, true), slider_handle: button(8, base, '#08060a', 1.1), slider_handle_highlighted: button(8, base, hi, 1.35) };
	for (const [n, img] of Object.entries(files)) {
		img.save(path.join(pack, n + '.png'));
		if (!n.includes('handle')) fs.writeFileSync(path.join(pack, n + '.png.mcmeta'), '{"gui": {"scaling": {"type": "nine_slice", "width": 200, "height": 20, "border": 3}}}');
	}
	const old = path.join(RES, 'assets/mibclient/textures/gui/legacy', id), widgets = new Img(256, 256), slider = new Img(256, 256);
	[['button_disabled', 46], ['button', 66], ['button_highlighted', 86]].forEach(([n, y]) => widgets.put(files[n], 0, 200, 0, y));
	widgets.save(path.join(old, 'widgets.png'));
	slider.put(files.slider, 0, 200, 0, 0);
	slider.put(files.slider_highlighted, 0, 200, 0, 20);
	[['slider_handle', 40], ['slider_handle_highlighted', 60]].forEach(([n, y]) => {
		slider.put(files[n], 0, 4, 0, y);
		slider.put(files[n], 3, 2, 4, y, 192);
		slider.put(files[n], 4, 4, 196, y);
	});
	slider.save(path.join(old, 'slider.png'));
}
console.log('ok');
