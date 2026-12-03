package pl.mibclient.mod.core;

import java.util.Collections;
import java.util.List;

/** Kosmetyki z profilu MiB (z launchera): czy gracz ma profil, jego przedmioty i prezenty od MiB do odebrania. */
public final class Cosmetics {
	public static final Cosmetics LOGGED_OUT = new Cosmetics(false, Collections.<Item>emptyList());

	public final boolean loggedIn;
	public final List<Item> items;
	public final List<Gift> gifts;
	/** Ustawienia własnego peta z launchera (od 0.34.0): tryb (Pets.FLY…), strona (+1 lewa, −1 prawa), imię albo null. */
	public int petMode = Pets.FLY, petSide = 1;
	public String petName;
	/** Zestawy kosmetyków z launchera (od 0.47.3): klik w menu zakłada cały strój. */
	public List<Outfit> outfits = Collections.emptyList();
	/** Emotki ze sklepu, które gracz ma (od 1.2.0; id bez „emote_”). */
	public java.util.Set<String> emotes = Collections.emptySet();

	/** Zestaw: id, nazwa (1–24 znaki) i ile jego przedmiotów gracz już nie ma. */
	public static final class Outfit {
		public final long id;
		public final String name;
		public final int missing;

		public Outfit(long id, String name, int missing) {
			this.id = id;
			this.name = name;
			this.missing = missing;
		}
	}

	public Cosmetics(boolean loggedIn, List<Item> items) {
		this(loggedIn, items, Collections.<Gift>emptyList());
	}

	public Cosmetics(boolean loggedIn, List<Item> items, List<Gift> gifts) {
		this.loggedIn = loggedIn;
		this.items = Collections.unmodifiableList(items);
		this.gifts = Collections.unmodifiableList(gifts);
	}

	/** Prezent od MiB: kosmetyk, który trafi na profil po „Odbierz” (w launcherze albo w menu gry), z wiadomością twórcy. */
	public static final class Gift {
		public final long id;
		public final String name, type, message;

		public Gift(long id, String name, String type, String message) {
			this.id = id;
			this.name = name;
			this.type = type;
			this.message = message;
		}
	}

	/** Animowana tekstura: klatka co tyle ms (tak samo w launcherze: CAPE_FRAME_MS w lib/profile.js). */
	public static final int FRAME_MS = 100, MAX_FRAMES = 32;

	/** Liczba klatek tekstury w×h (klatki 2:1 jedna pod drugą, szerokość 64–512) albo 0, gdy rozmiar jest zły. */
	public static int frames(int w, int h) {
		if (w % 64 != 0 || w < 64 || w > 512 || h <= 0 || h % (w / 2) != 0) return 0;
		int n = h / (w / 2);
		return n <= MAX_FRAMES ? n : 0;
	}

	/** Skrzydła z tekstury szerokiej na co najmniej 128 pikseli są jak u wróżki (od 0.22.0), węższe jak elytra (tak samo w launcherze). */
	public static boolean fairyWings(int width) {
		return width >= 128;
	}

	/**
	 * Czapka z tekstury szerokiej na co najmniej 128 pikseli (klatka 128×64) jest wysoka (od 0.25.0): druga kostka nad
	 * głową z prawej połowy tekstury (od x = 64), tak samo jak hatModel w launcherze; węższa to zwykła czapka jak hełm.
	 */
	public static boolean tallHat(int width) {
		return width >= 128;
	}

	/** Klatka do pokazania w chwili timeMs dla tekstury o n klatkach. */
	public static int frame(int n, long timeMs) {
		return n <= 1 ? 0 : (int) ((timeMs / FRAME_MS) % n);
	}

	/** Przedmiot: id, nazwa, typ (cape, hat, mask, wings, aura), czy założony i tekstura PNG (base64; do przymiarki także niezałożone). */
	public static final class Item {
		public final String id, name, type, png;
		public final boolean equipped;
		/** Miniatura z launchera (plik w mib/thumbs) albo null (od 0.40.0). */
		public String thumb;

		public Item(String id, String name, String type, boolean equipped, String png) {
			this.id = id;
			this.name = name;
			this.type = type;
			this.equipped = equipped;
			this.png = png;
		}
	}

	/** Założona peleryna albo null. */
	public Item equippedCape() {
		return equipped("cape");
	}

	/** Założony przedmiot danego typu (cape, hat, mask, wings, aura, pet, tail, back) albo null. */
	public Item equipped(String type) {
		for (Item i : items) if (type.equals(i.type) && i.equipped) return i;
		return null;
	}
}
