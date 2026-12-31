package pl.mibclient.mod.core.modules;

import java.util.Arrays;

/**
 * Emotki postaci: lista (do ustawień i koła wyboru pod B) i ułożenie ciała w chwili t (sekundy od startu).
 * Poza to 18 kątów w radianach: głowa, tułów, prawa ręka, lewa ręka, prawa noga, lewa noga — po {X, Y, Z}.
 * NaN = zostaje ruch z gry (np. nogi przy chodzeniu). Kąty jak w modelu Minecrafta: X ujemny = do przodu
 * (ręka -π/2 przed siebie, -π w górę), Z dodatni przesuwa dół ręki i nogi w prawo postaci (prawa ręka od ciała,
 * lewa do ciała), głowa X dodatni = w dół, Y dodatni = obrót w prawo.
 */
public final class Emotes {
	private Emotes() {
	}

	/** Darmowe emotki (każdy gracz ma je od razu). */
	public static final String[] IDS = {"wave", "dance", "clap", "point", "cheer", "dab", "take_l", "floss", "facepalm", "zombie"};
	/** Emotki ze sklepu MiB (od 1.2.0): kosmetyk „emote_<id>” w bazie; gracz ma je w cosmetics.json (pole emotes). */
	public static final String[] SHOP = {"salute", "heart", "shrug", "think", "robot", "laugh"};
	public static final String[] PL = {"Machanie", "Taniec", "Klaskanie", "Wskazywanie", "Radość", "Dab", "Take the L", "Floss", "Facepalm", "Zombie",
			"Salut", "Serce", "Wzruszenie ramion", "Myślenie", "Robot", "Śmiech"};
	public static final String[] EN = {"Wave", "Dance", "Clap", "Point", "Cheer", "Dab", "Take the L", "Floss", "Facepalm", "Zombie",
			"Salute", "Heart", "Shrug", "Think", "Robot", "Laugh"};

	public static final int HEAD = 0, BODY = 3, RIGHT_ARM = 6, LEFT_ARM = 9, RIGHT_LEG = 12, LEFT_LEG = 15;
	private static final float N = Float.NaN;

	public static String label(String id, boolean pl) {
		int i = Arrays.asList(IDS).indexOf(id);
		if (i < 0 && (i = Arrays.asList(SHOP).indexOf(id)) >= 0) i += IDS.length;
		return i < 0 ? id : (pl ? PL : EN)[i];
	}

	/** Czy to emotka ze sklepu (trzeba ją mieć). */
	public static boolean shop(String id) {
		return Arrays.asList(SHOP).contains(id);
	}

	/** Emotki gracza: darmowe i kupione (owned — id bez „emote_”, w kolejności sklepu). */
	public static String[] available(java.util.Collection<String> owned) {
		java.util.List<String> out = new java.util.ArrayList<String>(Arrays.asList(IDS));
		if (owned != null) for (String id : SHOP) if (owned.contains(id)) out.add(id);
		return out.toArray(new String[0]);
	}

	private static float[] keep() {
		float[] p = new float[18];
		Arrays.fill(p, N);
		return p;
	}

	private static void set(float[] p, int part, double x, double y, double z) {
		p[part] = (float) x;
		p[part + 1] = (float) y;
		p[part + 2] = (float) z;
	}

	/** Ręce {prawa X, prawa Z, lewa X, lewa Z}, reszta ciała jak w grze. */
	private static float[] arms(double rx, double rz, double lx, double lz) {
		float[] p = keep();
		set(p, RIGHT_ARM, rx, 0, rz);
		set(p, LEFT_ARM, lx, 0, lz);
		return p;
	}

	// ===== emotki ze sklepu (ruchy od 1.3.0; te same liczby w EMOTE_KEYS i EMOTE_ROBOT w lib/profile.js launchera) =====
	// Klatki: czas, głowa XYZ, tułów XYZ, prawa ręka XYZ, lewa ręka XYZ; nogi zostają z gry.
	/** Wyprostowanie, dłoń szybko do skroni, trzymanie, energiczne opuszczenie. */
	private static final double[][] SALUTE = {
			{0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0},
			{0.15, 0.06, 0, 0, 0, 0, 0, 0, 0.1, 0, 0, 0, 0.05},
			{0.34, -0.16, 0, 0, -0.04, 0, 0, -2.47, -0.15, 0, 0, 0, -0.03},
			{0.46, -0.1, 0, 0, -0.03, 0, 0, -2.39, -0.19, 0, 0, 0, 0},
			{1.75, -0.1, 0, 0, -0.03, 0, 0, -2.39, -0.19, 0, 0, 0, 0},
			{1.95, 0.1, 0, 0, 0.03, 0, 0, -0.5, 0.1, 0, 0, 0, 0},
			{2.1, 0.02, 0, 0, 0, 0, 0, 0.12, 0.1, 0, 0, 0, 0},
			{2.25, 0, 0, 0, 0, 0, 0, 0, 0.1, 0, 0, 0, 0},
			{2.6, 0, 0, 0, 0, 0, 0, 0, 0.1, 0, 0, 0, 0.05},
	};
	/** Dłonie na piersi, dwa podwójne uderzenia serca, potem szeroko otwarte ręce. */
	private static final double[][] HEART = {
			{0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0},
			{0.3, 0.22, 0, 0.1, 0.02, 0, 0, -1.35, -0.83, 0, -1.1, 0.83, 0},
			{0.42, 0.12, 0, 0.1, -0.05, 0, 0, -1.42, -0.31, 0, -1.19, 0.31, 0},
			{0.56, 0.22, 0, 0.1, 0.02, 0, 0, -1.35, -0.83, 0, -1.1, 0.83, 0},
			{0.68, 0.14, 0, 0.1, -0.05, 0, 0, -1.42, -0.31, 0, -1.19, 0.31, 0},
			{0.86, 0.22, 0, 0.1, 0.02, 0, 0, -1.35, -0.83, 0, -1.1, 0.83, 0},
			{1.3, 0.22, 0, -0.1, 0.02, 0, 0, -1.35, -0.83, 0, -1.1, 0.83, 0},
			{1.42, 0.12, 0, -0.1, -0.05, 0, 0, -1.42, -0.31, 0, -1.19, 0.31, 0},
			{1.56, 0.22, 0, -0.1, 0.02, 0, 0, -1.35, -0.83, 0, -1.1, 0.83, 0},
			{1.68, 0.14, 0, -0.1, -0.05, 0, 0, -1.42, -0.31, 0, -1.19, 0.31, 0},
			{1.86, 0.22, 0, 0, 0.05, 0, 0, -1.35, -0.83, 0, -1.1, 0.83, 0},
			{2.2, -0.15, 0, 0, -0.08, 0, 0, -1.98, 0.71, 0, -1.98, -0.71, 0},
			{2.8, -0.18, 0, 0.08, -0.08, 0, 0, -2.07, 0.86, 0, -2.07, -0.86, 0},
			{3.3, 0.22, 0, 0.1, 0.02, 0, 0, -1.35, -0.83, 0, -1.1, 0.83, 0},
	};
	/** „nie wiem”: głowa raz na jedną, raz na drugą stronę i kręcenie głową. */
	private static final double[][] SHRUG = {
			{0, 0, 0, 0, 0, 0, 0, 0, 0.9, 0, 0, -0.9, 0},
			{0.18, 0.05, 0, 0.28, -0.04, 0, 0, -1.47, 0.86, 0, -1.47, -0.86, 0},
			{0.32, 0.05, 0, 0.24, -0.03, 0, 0, -1.31, 0.86, 0, -1.31, -0.86, 0},
			{0.6, 0.05, 0.25, 0.24, -0.03, 0, 0, -1.31, 0.86, 0, -1.31, -0.86, 0},
			{0.85, 0.05, -0.25, 0.24, -0.03, 0, 0, -1.31, 0.86, 0, -1.31, -0.86, 0},
			{1.1, 0.05, 0, 0.2, -0.03, 0, 0, -1.31, 0.86, 0, -1.31, -0.86, 0},
			{1.4, 0, 0, 0, 0, 0, 0, 0, 0.9, 0, 0, -0.9, 0},
			{1.6, 0, 0, 0, 0, 0, 0, 0, 0.9, 0, 0, -0.9, 0},
			{1.78, 0.05, 0, -0.28, -0.04, 0, 0, -1.47, 0.86, 0, -1.47, -0.86, 0},
			{1.92, 0.05, 0, -0.24, -0.03, 0, 0, -1.31, 0.86, 0, -1.31, -0.86, 0},
			{2.2, 0.05, -0.25, -0.24, -0.03, 0, 0, -1.31, 0.86, 0, -1.31, -0.86, 0},
			{2.45, 0.05, 0.25, -0.24, -0.03, 0, 0, -1.31, 0.86, 0, -1.31, -0.86, 0},
			{2.7, 0.05, 0, -0.2, -0.03, 0, 0, -1.31, 0.86, 0, -1.31, -0.86, 0},
			{3, 0, 0, 0, 0, 0, 0, 0, 0.9, 0, 0, -0.9, 0},
			{3.2, 0, 0, 0, 0, 0, 0, 0, 0.9, 0, 0, -0.9, 0},
	};
	/** Dłoń pod brodą, postukiwanie, rozglądanie się i pomysł — ręka w górę. */
	private static final double[][] THINK = {
			{0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0},
			{0.35, 0.12, 0.1, 0.14, 0, 0, 0, -1.66, -0.7, 0, -1.13, 1.01, 0},
			{0.8, 0.12, 0.1, 0.14, 0, 0, 0, -1.66, -0.7, 0, -1.13, 1.01, 0},
			{0.92, 0.14, 0.1, 0.14, 0, 0, 0, -1.55, -0.7, 0, -1.13, 1.01, 0},
			{1.04, 0.12, 0.1, 0.14, 0, 0, 0, -1.66, -0.7, 0, -1.13, 1.01, 0},
			{1.16, 0.14, 0.1, 0.14, 0, 0, 0, -1.55, -0.7, 0, -1.13, 1.01, 0},
			{1.28, 0.12, 0.1, 0.14, 0, 0, 0, -1.66, -0.7, 0, -1.13, 1.01, 0},
			{1.8, -0.22, -0.4, 0.1, 0, 0, 0, -1.66, -0.7, 0, -1.13, 1.01, 0},
			{2.4, -0.22, -0.4, 0.1, 0, 0, 0, -1.66, -0.7, 0, -1.13, 1.01, 0},
			{2.9, -0.2, 0.4, -0.08, 0, 0, 0, -1.66, -0.7, 0, -1.13, 1.01, 0},
			{3.3, -0.2, 0.4, -0.08, 0, 0, 0, -1.66, -0.7, 0, -1.13, 1.01, 0},
			{3.45, 0.15, 0, 0, 0.03, 0, 0, -1.12, -0.24, 0, -1.13, 1.01, 0},
			{3.62, -0.2, 0, 0, -0.05, 0, 0, -2.95, -0.1, 0, -0.1, 0, -0.1},
			{3.74, -0.14, 0, 0, -0.04, 0, 0, -2.8, -0.1, 0, -0.1, 0, -0.1},
			{4.45, -0.14, 0, 0.05, -0.04, 0, 0, -2.8, -0.1, 0, -0.1, 0, -0.1},
			{4.68, 0.05, 0, 0.05, 0, 0, 0, -1.03, -0.24, 0, -0.5, 0.4, 0},
			{5, 0.12, 0.1, 0.14, 0, 0, 0, -1.66, -0.7, 0, -1.13, 1.01, 0},
	};
	/** Ręce na brzuchu i głowa w tył, potem zgięcie do przodu i klepanie się po udzie. */
	private static final double[][] LAUGH = {
			{0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0},
			{0.25, -0.4, 0, 0.05, -0.08, 0, 0, -0.93, -0.73, 0, -0.93, 0.73, 0},
			{0.9, -0.45, 0, -0.08, -0.1, 0, 0, -0.93, -0.73, 0, -0.93, 0.73, 0},
			{1.5, -0.4, 0, 0.08, -0.08, 0, 0, -0.93, -0.73, 0, -0.93, 0.73, 0},
			{1.8, 0.45, 0, 0.06, 0.18, 0, 0, -1.5, 0, 0, -0.93, 0.73, 0},
			{1.95, 0.45, 0, 0.06, 0.18, 0, 0, -0.45, 0, 0, -0.93, 0.73, 0},
			{2.15, 0.38, 0, -0.06, 0.18, 0, 0, -1.4, 0, 0, -0.93, 0.73, 0},
			{2.3, 0.45, 0, 0.06, 0.18, 0, 0, -0.45, 0, 0, -0.93, 0.73, 0},
			{2.5, 0.38, 0, 0.06, 0.18, 0, 0, -1.4, 0, 0, -0.93, 0.73, 0},
			{2.65, 0.45, 0, 0.06, 0.18, 0, 0, -0.45, 0, 0, -0.93, 0.73, 0},
			{3, 0.3, 0, 0, 0.1, 0, 0, -0.93, -0.73, 0, -0.93, 0.73, 0},
			{3.4, -0.4, 0, 0.05, -0.08, 0, 0, -0.93, -0.73, 0, -0.93, 0.73, 0},
	};
	/** Robot: 8 póz (głowa, tułów, prawa i lewa ręka) co 0,45 s. */
	private static final double[][] ROBOT = {
			{0, 0.6, 0, 0, 0.15, 0, -1.57, 0, 0, 0, 0, 0},
			{0, -0.6, 0, 0, -0.15, 0, 0, 0, 0, -1.57, 0, 0},
			{0, 0, 0, 0, 0, 0, -1.57, 0, 0, -1.57, 0, 0},
			{0, 0, 0.3, 0, 0, 0, -1.57, 1.57, 0, -1.57, -1.57, 0},
			{0, 0.6, 0, 0, 0.15, 0, -3.14, 0, 0, 0, 0, 0},
			{0, -0.6, 0, 0, -0.15, 0, 0, 0, 0, -3.14, 0, 0},
			{0, 0, -0.3, 0, 0, 0, -1.57, 1.57, 0, -1.57, -1.57, 0},
			{0.35, 0, 0, 0, 0, 0, -0.4, 0, 0, -0.4, 0, 0},
	};

	/** Poza między klatkami; po ostatniej ruch wraca do chwili loop. */
	private static float[] keys(double[][] k, double loop, double t) {
		double end = k[k.length - 1][0];
		if (t >= end) t = loop + (t - loop) % (end - loop);
		int i = 0;
		while (i < k.length - 2 && t >= k[i + 1][0]) i++;
		double u = Math.min(1, Math.max(0, (t - k[i][0]) / (k[i + 1][0] - k[i][0]))), e = u * u * (3 - 2 * u);
		float[] p = keep();
		for (int j = 0; j < 12; j++) p[j] = (float) (k[i][j + 1] + (k[i + 1][j + 1] - k[i][j + 1]) * e);
		return p;
	}

	/** Szybki skok do następnej pozy robota i małe drgnięcie po nim. */
	private static float[] robot(double t) {
		int n = (int) Math.floor(t / 0.45);
		double u = t / 0.45 - n, q = Math.min(1, u / 0.28);
		double e = u < 0.28 ? q * q * (3 - 2 * q) : 1 + 0.06 * Math.sin((u - 0.28) * 30) * Math.max(0, 1 - (u - 0.28) / 0.35);
		float[] p = keep();
		for (int j = 0; j < 12; j++) {
			double a = n == 0 ? 0 : ROBOT[(n + 7) % 8][j];
			p[j] = (float) (a + (ROBOT[n % 8][j] - a) * e);
		}
		return p;
	}

	/** Ułożenie ciała dla emotki id w chwili t albo null, gdy nie ma takiej emotki. */
	public static float[] pose(String id, double t) {
		t = Math.max(0, t); // zegar innego gracza może być chwilę do przodu
		double s = Math.sin(t * Math.PI * 4);
		// wejście w pozę w ułamku sekundy (tam, gdzie poza się nie powtarza)
		double in = Math.min(1, t / 0.2);
		if ("wave".equals(id)) return arms(-2.8, 0.3 + 0.35 * s, 0, 0);
		if ("dance".equals(id)) {
			double a = Math.sin(t * Math.PI * 3);
			return arms(-1.2 + 0.9 * a, 0.5, -1.2 - 0.9 * a, -0.5);
		}
		if ("clap".equals(id)) {
			double z = 0.35 + 0.25 * Math.abs(s);
			return arms(-1.4, -z, -1.4, z);
		}
		if ("point".equals(id)) return arms(-Math.PI / 2, 0, 0, 0);
		if ("cheer".equals(id)) return arms(-2.9 + 0.2 * s, 0.4, -2.9 + 0.2 * s, -0.4);
		if ("dab".equals(id)) {
			// prawa ręka wyciągnięta w górę w bok, lewa przez twarz w tę samą stronę, głowa schowana w łokieć
			float[] p = keep();
			set(p, RIGHT_ARM, 0, 0, 2.3 * in);
			set(p, LEFT_ARM, -0.6 * in, 0, 2.2 * in);
			set(p, HEAD, 0.55 * in, -0.25 * in, 0.15 * in);
			return p;
		}
		if ("take_l".equals(id)) {
			// „L” na czole prawą ręką, kopnięcia nogami na zmianę w bok, głowa kiwa się w rytm
			double b = Math.sin(t * Math.PI * 2 * 1.6), r = Math.max(0, b), l = Math.max(0, -b);
			float[] p = keep();
			set(p, RIGHT_ARM, -0.4 * in, 0, -2.58 * in);
			set(p, LEFT_ARM, 0.2 * Math.sin(t * Math.PI * 3.2), 0, -0.25);
			set(p, RIGHT_LEG, -0.3 * r, 0, 0.7 * r);
			set(p, LEFT_LEG, -0.3 * l, 0, -0.7 * l);
			set(p, HEAD, -0.1, 0.25 * Math.sin(t * Math.PI * 1.6), 0);
			return p;
		}
		if ("floss".equals(id)) {
			// proste ręce razem z boku na bok (ta przy ciele przechodzi z przodu), biodra w drugą stronę
			double a = Math.sin(t * Math.PI * 2 * 1.4);
			float[] p = keep();
			set(p, RIGHT_ARM, 0.55 * a, 0, 0.6 * a);
			set(p, LEFT_ARM, -0.55 * a, 0, 0.6 * a);
			set(p, BODY, 0, 0, -0.12 * a);
			set(p, RIGHT_LEG, 0, 0, 0.15 * a);
			set(p, LEFT_LEG, 0, 0, 0.15 * a);
			set(p, HEAD, 0, 0, 0.08 * a);
			return p;
		}
		if ("facepalm".equals(id)) {
			// dłoń na twarzy, głowa w dół i powolne kręcenie głową
			float[] p = keep();
			set(p, RIGHT_ARM, -0.48 * in, 0, -2.44 * in);
			set(p, LEFT_ARM, 0, 0, 0);
			set(p, HEAD, 0.45 * in, 0.18 * Math.sin(t * Math.PI * 1.6), 0);
			return p;
		}
		// ===== emotki ze sklepu =====
		if ("salute".equals(id)) return keys(SALUTE, 0.15, t);
		if ("heart".equals(id)) return keys(HEART, 0.3, t);
		if ("shrug".equals(id)) return keys(SHRUG, 0, t);
		if ("think".equals(id)) return keys(THINK, 0.35, t);
		if ("robot".equals(id)) return robot(t);
		if ("laugh".equals(id)) {
			// całe ciało trzęsie się ze śmiechu
			float[] p = keys(LAUGH, 0.25, t);
			double sh = 0.06 * Math.min(1, t / 0.25) * Math.sin(t * Math.PI * 9);
			p[HEAD] += sh;
			p[BODY] += sh / 3;
			p[RIGHT_ARM] += sh;
			p[LEFT_ARM] += sh;
			return p;
		}
		if ("zombie".equals(id)) {
			// ręce przed siebie jak zombie z Minecrafta, głowa przechylona
			double w = 0.08 * Math.sin(t * Math.PI * 2);
			float[] p = arms(-1.45 + w, -0.05, -1.45 - w, 0.05);
			set(p, HEAD, 0.1, 0, 0.2);
			return p;
		}
		return null;
	}
}
