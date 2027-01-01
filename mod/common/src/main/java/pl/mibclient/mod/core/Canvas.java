package pl.mibclient.mod.core;

/**
 * Rysowanie niezależne od wersji gry. Każda kopia moda (1.21.11, 1.8.9, 1.12.2) daje własną implementację,
 * a menu, edytor HUD i HUD modułów rysują się tylko przez ten interfejs.
 */
public interface Canvas {
	/** Czcionki napisów: gry (Minecraft) albo gładka MiB (Geist: zwykła, pogrubiona i do dużych tytułów; od 0.30.0 w menu). */
	int GAME = 0, UI = 1, BOLD = 2, TITLE = 3;

	/** Czcionka kolejnych text()/textWidth(), do następnej zmiany; gładka MiB ma linię bazową tam, gdzie czcionka gry. */
	default void font(int face) {
	}

	default int font() {
		return GAME;
	}

	/** Prostokąt [x1, x2) × [y1, y2). */
	void fill(int x1, int y1, int x2, int y2, int argb);

	void text(String s, int x, int y, int argb, boolean shadow);

	int textWidth(String s);

	/** Wysokość linii tekstu (font Minecrafta: 9). */
	int lineHeight();

	/** Skalowanie wokół punktu (ox, oy): wszystko do pop() rysuje się powiększone. */
	void push(float scale, int ox, int oy);

	void pop();

	void scissor(int x1, int y1, int x2, int y2);

	void unscissor();

	/**
	 * Przysuwa dalsze rysowanie bliżej gracza (ujemne z cofa). Gra 1.20–1.21.5 rysuje napisy 0,03 przed tłem i sprawdza
	 * głębokość, więc to, co ma je zakryć, musi być wyżej; w innych wersjach liczy się tylko kolejność.
	 */
	default void lift(float z) {
	}

	/** Przedmiot z gry (ItemStack danej wersji) w polu 16×16. */
	void item(Object stack, int x, int y);

	/** Ikona efektu mikstury 18×18 (uchwyt z GameInfo.Effect). */
	void effectIcon(Object handle, int x, int y);

	/**
	 * Obrazek od launchera (główka gracza, miniatura kosmetyku; uchwyt z MenuActions.image) rozciągnięty
	 * na w×h (od 0.40.0).
	 */
	default void image(Object handle, int x, int y, int w, int h) {
	}

	/**
	 * Ozdoba święta z moda (od 1.4.0; plik w textures/gui/holiday): wycinek (u, v, w, h) obrazka rozciągniętego do texW×texH
	 * w (x, y).
	 */
	default void art(String file, int x, int y, int w, int h, int u, int v, int texW, int texH) {
	}

	/** Figurka święta (fig0–fig3.px z textures/gui/holiday, Figures) w rozmiarze size×size pikseli; flip = odbita w poziomie. */
	default void figure(String file, int x, int y, int size, boolean flip) {
	}

	/** Postać gracza w prostokącie [x1, x2) × [y1, y2), patrząca przed siebie (Player model); size = skala modelu. */
	default void player(int x1, int y1, int x2, int y2, int size) {
	}

	/** Postać gracza obrócona o yaw stopni (0 = przodem, 180 = tyłem), np. podgląd kosmetyków w menu. */
	default void playerTurned(int x1, int y1, int x2, int y2, int size, float yaw) {
		player(x1, y1, x2, y2, size);
	}
}
