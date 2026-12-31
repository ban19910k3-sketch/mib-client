package pl.mibclient.mod.core;

import java.io.File;

/**
 * Scena święta w grze (od 1.3.0, tylko w czasie święta): obraz na cały ekran pod menu tytułowym i (przyciemniony) na ekranie ładowania. Obraz
 * przygotowuje launcher przed startem gry (scene.png i scene-load.png w folderze mib, id w -Dmib.scene), więc w pliku moda
 * go nie ma; bez obrazu wszystko wygląda jak dotąd (panorama gry i ozdoby święta).
 */
public final class Scenes {
	private Scenes() {
	}

	/** Id sceny od launchera (święto) albo "". */
	public static final String ID = id(System.getProperty("mib.scene"));
	/** Czy scena jest już na ekranie tytułowym: ozdoby, które na niej są (choinka, dynie…), wtedy się nie rysują. */
	public static volatile boolean title;
	/** To samo dla ekranu ładowania. */
	public static volatile boolean loading;

	static String id(String property) {
		return property != null && property.matches("[a-z]{2,24}") ? property : "";
	}

	public static File file(File mibDir, boolean load) {
		String test = System.getProperty("mib.scenedir"); // test gry w CI: katalog budowania
		return new File(test != null ? new File(test) : mibDir, load ? "scene-load.png" : "scene.png");
	}

	/**
	 * Kawałek obrazu iw×ih o proporcjach okna w×h: {x, y, szerokość, wysokość}. Przycina raczej z lewej i od góry — gracze ze
	 * sceny stoją po prawej na dole, obok przycisków.
	 */
	public static int[] crop(int iw, int ih, int w, int h) {
		if (w <= 0 || h <= 0) return new int[] {0, 0, iw, ih};
		int cw = iw, ch = (int) Math.round((double) iw * h / w);
		if (ch > ih) {
			ch = ih;
			cw = (int) Math.round((double) ih * w / h);
		}
		cw = Math.max(1, Math.min(iw, cw));
		ch = Math.max(1, Math.min(ih, ch));
		return new int[] {(int) Math.round((iw - cw) * 0.95), (int) Math.round((ih - ch) * 0.75), cw, ch};
	}

	/** Lekkie przyciemnienie u góry sceny, żeby logo MiB było czytelne. */
	public static void shade(Canvas c, int w, int h) {
		int band = Math.max(1, h * 2 / 5);
		for (int i = 0; i < 20; i++) {
			int a = (int) Math.round(0x78 * (1 - (i + 0.5) / 20));
			c.fill(0, band * i / 20, w, band * (i + 1) / 20, a << 24);
		}
	}
}
