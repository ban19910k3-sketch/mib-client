package pl.mibclient.mod.core;

/**
 * Święta w menu pod prawym Shiftem i w menu Esc (od 1.4.0, „Girlanda i figurki” wybrane przez właściciela): girlanda u góry
 * ekranu, cząsteczki, śnieg na krawędzi okna, figurka w wolnym miejscu lewego menu, a w menu Esc pas ziemi i figurki po
 * bokach przycisków. Obrazki z textures/gui/holiday/&lt;święto&gt; robi mod/tools/holidays.js. Wszystko liczone w pikselach okna
 * (px = ile ich ma jednostka menu), więc jest ostre przy każdej skali interfejsu. Ekran tytułowy i ładowania: Holidays.
 */
public final class Festive {
	/** Wysokość klatki małej i dużej girlandy (w jej pikselach) i liczba klatek. */
	static final int SMALL = 22, BIG = 34, FRAMES = 8;
	private static final int[][] CONFETTI = {{0xFFFFFF, 0xDC143C, 0xFECDD3}, {0x22D3EE, 0xF472B6, 0xFACC15, 0xA3E635}, {0xA855F7, 0xFACC15, 0xF472B6, 0x22D3EE}};
	private static final int[] SPARKS = {0xFFD75E, 0x8FD0FF, 0xFF9ED0, 0xFFFFFF, 0xB9F27C};

	private Festive() {
	}

	/** Ile pikseli okna ma piksel ozdób: 1 do 539, 2 od 540, 3 na 1080, 4 na 1440. */
	static int texel(int windowH) {
		return Math.max(1, Math.round(windowH / 360f));
	}

	private static boolean snowy(String id) {
		return "boze".equals(id) || "sylwester".equals(id);
	}

	private static int garlandW(String id) {
		return "boze".equals(id) || "dziendziecka".equals(id) ? 400 : 320;
	}

	/** Miejsce nad oknem menu na girlandę (jednostki menu); poza świętem i w bardzo niskim oknie zwykły margines. */
	public static int margin(String id, int h, int px) {
		if (!Holidays.valid(id) || h < 300) return MenuLayout.MARGIN;
		int k = texel(h * px);
		return Math.max(MenuLayout.MARGIN, ((SMALL + (snowy(id) ? 3 : 1)) * k + px - 1) / px);
	}

	/** Menu pod prawym Shiftem: girlanda i cząsteczki za oknem menu. */
	public static void menu(String id, Canvas c, int w, int h, int px, long timeMs) {
		if (!Holidays.valid(id)) return;
		int k = texel(h * px);
		c.push(1f / px, 0, 0);
		particles(id, c, w * px, h * px, k, timeMs, null);
		if (h >= 300) garland(id, c, w * px, k, false, timeMs);
		c.pop();
	}

	/** Zimą śnieg na górnej krawędzi okna menu (po jego narysowaniu). */
	static void edge(String id, Canvas c, int[] panel, int h, int px) {
		if (!snowy(id) || h < 300) return;
		int k = texel(h * px), y = panel[1] * px - 2 * k;
		c.push(1f / px, 0, 0);
		tile(c, id + "/snow.png", (panel[0] + 2) * px, y, (panel[2] - 4) * px, 160, 8, 8, 0, 8, k);
		c.pop();
	}

	/** Figurka święta na kawałku ziemi w prostokącie (x, y, w, h) lewego menu. */
	static void spot(String id, Canvas c, int x, int y, int w, int h, int windowH, int px) {
		int k = texel(windowH * px), W = w * px, H = h * px, ground = Math.min(9 * k, H / 4), size = Math.min(W - 8 * px, H - ground + ground / 3 - 3 * px) / 4 * 4;
		if (size < 24) return;
		c.fill(x, y, x + w, y + h, Theme.alpha(Theme.AM, 0x1C));
		c.push(1f / px, 0, 0);
		tile(c, id + "/ground.png", x * px, y * px + H - ground, W, 64, 24, ground / k, 0, 24, k);
		c.figure(id + "/fig0.px", x * px + (W - size) / 2, y * px + H - ground + ground / 3 - size, size, false);
		c.pop();
	}

	/** Mała figurka obok logo na pasku menu (size w jednostkach menu). */
	static void badge(String id, Canvas c, int x, int y, int size, int px) {
		c.push(1f / px, 0, 0);
		c.figure(id + "/fig1.px", x * px, y * px, size * px, false);
		c.pop();
	}

	/** Wysokość girlandy w menu Esc (jednostki interfejsu): duża, gdy nad przyciskami zostaje miejsce na logo. */
	public static int pauseTop(String id, int h, int px, int buttonsTop) {
		if (!Holidays.valid(id)) return 0;
		int k = texel(h * px);
		return (big(h, px, buttonsTop) ? BIG : SMALL) * k / px;
	}

	private static boolean big(int h, int px, int buttonsTop) {
		return buttonsTop - BIG * texel(h * px) / px >= 38;
	}

	/** Menu Esc: cząsteczki omijające przyciski (środkową kolumnę od buttonsTop), girlanda, pas ziemi i figurki po bokach. */
	public static void pause(String id, Canvas c, int w, int h, int px, int buttonsTop, long timeMs) {
		if (!Holidays.valid(id)) return;
		int W = w * px, H = h * px, k = texel(H);
		c.push(1f / px, 0, 0);
		particles(id, c, W, H, k, timeMs, new int[] {W / 2 - 104 * px, (buttonsTop - 2) * px, W / 2 + 104 * px, (buttonsTop + 126) * px});
		garland(id, c, W, k, big(h, px, buttonsTop), timeMs);
		int g = Math.max(1, Math.round(H / 180f)), ground = Math.min(12 * g, Math.max(4 * g, H - (buttonsTop + 122) * px)), foot = H - ground + 2 * g;
		tile(c, id + "/ground.png", 0, H - ground, W, 64, 24, (ground + g - 1) / g, 0, 24, g);
		int side = W / 2 - 106 * px;
		float s = Math.min(H / 720f, side / 346f);
		if (s >= 0.55f * H / 720f) {
			figure(c, id, 0, 14 * s, foot, 210 * s, W, false);
			figure(c, id, 1, 190 * s, foot, 150 * s, W, false);
			figure(c, id, 2, 178 * s, foot, 160 * s, W, true);
			figure(c, id, 3, 14 * s, foot, 190 * s, W, true);
		} else if (side >= 40) {
			float one = Math.min(210 * H / 720f, side - 6);
			figure(c, id, 0, 3, foot, one, W, false);
			figure(c, id, 3, 3, foot, one, W, true);
		}
		c.pop();
	}

	/** Figurka stojąca na foot, x od lewej albo (right) od prawej krawędzi; rozmiar co 4 piksele, żeby tekstur było mało. */
	private static void figure(Canvas c, String id, int i, float x, int foot, float size, int w, boolean right) {
		int s = (int) size / 4 * 4;
		if (s >= 16) c.figure(id + "/fig" + i + ".px", right ? w - Math.round(x) - s : Math.round(x), foot - s, s, right);
	}

	private static void garland(String id, Canvas c, int w, int k, boolean big, long timeMs) {
		int fh = big ? BIG : SMALL, f = (int) (timeMs / 520 % FRAMES);
		tile(c, id + (big ? "/garland_big.png" : "/garland.png"), 0, 0, w, garlandW(id), fh * FRAMES, fh, f * fh, fh, k);
	}

	/** Pas szerokości w z obrazka tw×th (wiersze v do v + rows) powtarzanego w poziomie, piksel obrazka = k pikseli okna. */
	private static void tile(Canvas c, String file, int x, int y, int w, int tw, int th, int rows, int v, int max, int k) {
		int h = Math.min(rows, max) * k;
		for (int i = 0; i < w; i += tw * k) c.art(file, x + i, y, Math.min(tw * k, w - i), h, 0, v * k, tw * k, th * k);
	}

	// ===== Cząsteczki: liczone z czasu i numeru (bez stanu), jak w Holidays =====

	/** Ile odmian (kolumn) ma particles.png święta; 0 = konfetti albo fajerwerki. */
	static int kinds(String id) {
		return "boze".equals(id) ? 1 : "walentynki".equals(id) || "urodzinymc".equals(id) || "halloween".equals(id) ? 2 : "wielkanoc".equals(id) ? 4
				: "dziendziecka".equals(id) ? 5 : "wakacje".equals(id) ? 6 : 0;
	}

	private static void particles(String id, Canvas c, int w, int h, int k, long timeMs, int[] free) {
		double t = (timeMs % 3_600_000L) / 1000.0;
		int vw = w / k, vh = h / k, kinds = kinds(id);
		if ("sylwester".equals(id)) {
			fireworks(c, vw, vh, k, t, free);
			return;
		}
		boolean rise = "walentynki".equals(id) || "dziendziecka".equals(id) || "wakacje".equals(id), fly = "halloween".equals(id);
		int n = kinds == 0 ? 46 : "boze".equals(id) ? 42 : "wakacje".equals(id) ? 30 : rise || "wielkanoc".equals(id) ? 20 : 16;
		int[] cols = CONFETTI["niepodleglosc".equals(id) ? 0 : "primaaprilis".equals(id) ? 1 : 2];
		for (int i = 0; i < n; i++) {
			boolean near = i % 3 == 0;
			double v = (near ? 17 : 9) + Holidays.rnd(i, 2) * 6, travel = vh + 40, p = (t * v + Holidays.rnd(i, 1) * travel) % travel;
			double x = Holidays.rnd(i, 3) * vw + Math.sin(t * 0.7 + i) * 7, y = rise ? vh + 20 - p : p - 20;
			if (fly) {
				x = (Holidays.rnd(i, 3) * vw + t * v * 1.4) % (vw + 40) - 20;
				y = Holidays.rnd(i, 1) * vh * 0.8 + Math.sin(t * 2 + i) * 9;
			}
			int X = (int) Math.round(x) * k, Y = (int) Math.round(y) * k;
			if (kinds == 0) {
				double turn = Math.abs(Math.cos(t * 3 + i));
				int cw = (near ? 4 : 3) * k, ch = Math.max(1, (int) Math.round((near ? 5 : 3) * turn)) * k;
				if (!hits(free, X, Y, cw, ch)) c.fill(X, Y, X + cw, Y + ch, (near ? 0xF2 : 0x8C) << 24 | Theme.mix(0, cols[i % cols.length], turn > 0.5 ? 1 : 0.75));
				continue;
			}
			int s = 16 * k, row = (near ? 2 : 0) + (int) ((long) (t * 5 + i) % 2);
			if (!hits(free, X - s / 2, Y, s, s)) c.art(id + "/particles.png", X - s / 2, Y, s, s, i % kinds * s, row * s, kinds * s, 4 * s);
		}
	}

	private static boolean hits(int[] r, int x, int y, int w, int h) {
		return r != null && x + w > r[0] && x < r[2] && y + h > r[1] && y < r[3];
	}

	/** Fajerwerki: co 0,8 s wybuch z dwóch kręgów iskier ze smugą, opada i gaśnie w 2 s. */
	private static void fireworks(Canvas c, int w, int h, int k, double t, int[] free) {
		long slot = (long) Math.floor(t / 0.8);
		for (long s = slot - 2; s <= slot; s++) {
			double age = t - s * 0.8;
			if (age < 0 || age > 2) continue;
			double cx = w * (0.06 + 0.88 * Holidays.rnd((int) s, 7)), cy = h * (0.08 + 0.36 * Holidays.rnd((int) s, 8));
			int col = SPARKS[(int) Math.floorMod(s, (long) SPARKS.length)];
			for (int q = 0; q < 2; q++) for (int j = 0; j < 20; j++) {
				double a = j * Math.PI / 10 + q * 0.16, r = (q == 0 ? 1 : 0.55) * 58 * (1 - Math.exp(-2.4 * age));
				for (int i = 0; i < 3; i++) {
					double rr = r * (1 - i * 0.1);
					int alpha = (int) Math.round(255 * (1 - age / 2) * (1 - i * 0.3)), size = (i == 0 ? 2 : 1) * k;
					int x = (int) Math.round(cx + Math.cos(a) * rr) * k, y = (int) Math.round(cy + Math.sin(a) * rr + 9 * age * age) * k;
					if (alpha > 8 && !hits(free, x, y, size, size)) c.fill(x, y, x + size, y + size, alpha << 24 | (i == 0 ? 0xFFFFFF : col));
				}
			}
		}
	}
}
