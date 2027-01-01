package pl.mibclient.mod.core;

import java.text.Normalizer;
import java.util.Locale;

/** Wyszukiwarka modułów: bez wielkości liter i polskich znaków, każde słowo musi pasować do nazwy, opisu albo nazwy opcji (bez ostatniej litery, żeby „kamera” znalazła „kamery”). */
public final class Search {
	private Search() {
	}

	public static String normalize(String s) {
		String n = Normalizer.normalize(s.toLowerCase(Locale.ROOT), Normalizer.Form.NFD).replaceAll("\\p{M}+", "");
		return n.replace('ł', 'l');
	}

	public static boolean matches(ModuleDef m, String query) {
		if (query == null) return true;
		StringBuilder all = new StringBuilder(m.name).append(' ').append(m.desc());
		for (Setting<?> s : m.settings) all.append(' ').append(s.label());
		String hay = normalize(all.toString());
		for (String w : normalize(query).trim().split("\\s+")) {
			if (!w.isEmpty() && !hay.contains(w.length() > 4 ? w.substring(0, w.length() - 1) : w)) return false;
		}
		return true;
	}
}
