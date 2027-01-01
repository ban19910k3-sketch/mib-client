package pl.mibclient.mod.core;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

/**
 * Układ menu (od 1.4.0: jedno okno) w jednostkach menu — okno gry podzielone przez scale(). U góry pasek z logo, zakładkami,
 * wyszukiwarką, językiem i krzyżykiem; pod nim na zakładce modułów lewe menu (włączone, ulubione, kategorie, „Ustaw HUD”),
 * przewijana siatka kafelków w grupach (do 5 kolumn) i — gdy otwarte są ustawienia modułu — panel po prawej.
 * Pozostałe zakładki mają całą szerokość okna.
 */
public final class MenuLayout {
	public static final int MARGIN = 10, TOP_H = 30, SIDEBAR = 114, PAD = 10, MAX_W = 900, MAX_H = 520;
	public static final int SEARCH_W = 148, SEARCH_H = 18, CARD_H = 70, CARD_MIN_W = 97, CARD_GAP = 5, GROUP_H = 18, DETAILS_W = 186;

	/**
	 * Ile pikseli okna przypada na jednostkę menu: całkowita, żeby ikony były ostre. Od 0.40.0 na dużych ekranach o stopień
	 * mniej (1920×1080: 2 zamiast 3, 2560×1440: 3 zamiast 4) — menu było za duże; do 1600×900 bez zmian.
	 */
	public static int scale(int windowW, int windowH) {
		int s = Math.max(1, Math.min(6, Math.min(windowW / 540, windowH / 320)));
		return s >= 3 ? Math.max(2, Math.round(s * 0.75f)) : s;
	}

	/**
	 * Prostokąty {x, y, w, h}: panel = całe okno, top = pasek u góry, main = wszystko pod nim, content = wnętrze main
	 * (zakładki bez modułów); sidebar i grid tylko na zakładce modułów, details = panel ustawień modułu albo null.
	 * W wąskim oknie ustawienia zajmują miejsce siatki (wtedy grid = null).
	 */
	public final int[] panel, top, sidebar, main, content, search, close, grid, details;
	public final int columns, cardW, maxScroll, scroll;
	/** Kafelki po kolei (grupa za grupą) i nagłówki grup {x, y, w, h}. */
	public final List<int[]> cards, heads;

	private MenuLayout(int[] panel, int[] sidebar, int[] main, int[] grid, int[] details, int columns, int cardW, int maxScroll, int scroll,
			List<int[]> cards, List<int[]> heads) {
		this.panel = panel;
		this.top = new int[] {panel[0], panel[1], panel[2], TOP_H};
		this.sidebar = sidebar;
		this.main = main;
		this.content = new int[] {main[0] + PAD, main[1] + PAD, main[2] - 2 * PAD, main[3] - 2 * PAD};
		this.close = new int[] {panel[0] + panel[2] - 6 - SEARCH_H, panel[1] + (TOP_H - SEARCH_H) / 2, SEARCH_H, SEARCH_H};
		int sw = panel[2] < 400 ? 54 : panel[2] < 540 ? 90 : SEARCH_W;
		this.search = new int[] {close[0] - 42 - sw, close[1], sw, SEARCH_H};
		this.grid = grid;
		this.details = details;
		this.columns = columns;
		this.cardW = cardW;
		this.maxScroll = maxScroll;
		this.scroll = scroll;
		this.cards = cards;
		this.heads = heads;
	}

	public static MenuLayout compute(int w, int h, int cardCount, int scroll) {
		return compute(w, h, new int[] {cardCount}, scroll, true, false);
	}

	/** groups = liczba kafelków w kolejnych grupach; modules = zakładka modułów; open = otwarte ustawienia modułu. */
	public static MenuLayout compute(int w, int h, int[] groups, int scroll, boolean modules, boolean open) {
		return compute(w, h, groups, scroll, modules, open, MARGIN);
	}

	/** over = miejsce nad oknem (w święta wisi tam girlanda, Festive.margin). */
	public static MenuLayout compute(int w, int h, int[] groups, int scroll, boolean modules, boolean open, int over) {
		int pw = Math.max(240, Math.min(MAX_W, w - 2 * MARGIN)), ph = Math.max(160, Math.min(MAX_H, h - MARGIN - over));
		int px = (w - pw) / 2, py = Math.max(Math.min(over, h - ph), (h - ph) / 2), sw = pw < 400 ? 78 : SIDEBAR;
		int[] panel = {px, py, pw, ph}, main = {px, py + TOP_H, pw, ph - TOP_H};
		List<int[]> cards = new ArrayList<int[]>(), heads = new ArrayList<int[]>();
		if (!modules) return new MenuLayout(panel, null, main, null, null, 0, 0, 0, 0, cards, heads);
		int[] sidebar = {px, main[1], sw, main[3]};
		int x = px + sw + 8, gw = pw - sw - 8 - 10;
		int[] details = null;
		if (open) {
			if (gw - DETAILS_W < CARD_MIN_W) return new MenuLayout(panel, sidebar, main, null, new int[] {px + sw, main[1], pw - sw, main[3]}, 0, 0, 0, 0, cards, heads);
			details = new int[] {px + pw - DETAILS_W, main[1], DETAILS_W, main[3]};
			gw -= DETAILS_W;
		}
		int[] grid = {x, main[1] + 1, gw, main[3] - 3};
		int cols = Math.max(1, Math.min(5, (gw + CARD_GAP) / (CARD_MIN_W + CARD_GAP)));
		int cardW = (gw - CARD_GAP * (cols - 1)) / cols;
		int contentH = 4;
		for (int n : groups) contentH += n == 0 ? 0 : GROUP_H + (n + cols - 1) / cols * (CARD_H + CARD_GAP) + 3;
		int max = Math.max(0, contentH - grid[3]), sc = Math.max(0, Math.min(max, scroll)), y = grid[1] + 4 - sc;
		for (int n : groups) {
			heads.add(new int[] {x, y, gw, n == 0 ? 0 : GROUP_H});
			if (n == 0) continue;
			y += GROUP_H;
			for (int i = 0; i < n; i++) cards.add(new int[] {x + i % cols * (cardW + CARD_GAP), y + i / cols * (CARD_H + CARD_GAP), cardW, CARD_H});
			y += (n + cols - 1) / cols * (CARD_H + CARD_GAP) + 3;
		}
		return new MenuLayout(panel, sidebar, main, grid, details, cols, cardW, max, sc, Collections.unmodifiableList(cards), Collections.unmodifiableList(heads));
	}

	/** i-ta pozycja lewego menu (0 i 1 = włączone i ulubione, dalej kategorie pod linią); w niskim oknie rzędy są ciaśniejsze. */
	public int[] category(int i) {
		int step = Math.max(14, Math.min(19, (sidebar[3] - 44) / 9));
		return new int[] {sidebar[0] + 6, sidebar[1] + 6 + i * step + (i > 1 ? 7 : 0), sidebar[2] - 12, step - 1};
	}

	/** Wolne miejsce lewego menu między kategoriami a przyciskiem na figurkę święta albo null, gdy jest za małe. */
	public int[] figureSpot() {
		int[] last = category(8), b = sidebarButton();
		int y = last[1] + last[3] + 6, h = Math.min(86, b[1] - 6 - y);
		return h < 44 ? null : new int[] {b[0], b[1] - 6 - h, b[2], h};
	}

	/** Przycisk na dole lewego menu. */
	public int[] sidebarButton() {
		return new int[] {sidebar[0] + 6, sidebar[1] + sidebar[3] - 26, sidebar[2] - 12, 20};
	}
}
