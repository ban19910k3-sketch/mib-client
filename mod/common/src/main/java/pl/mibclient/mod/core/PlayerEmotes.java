package pl.mibclient.mod.core;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import pl.mibclient.mod.core.modules.Emotes;

/**
 * Emotki innych graczy MiB (od 1.2.0): launcher zapisuje emotes.json — {"emotes":[{"uuid","name","id","start","len"}]}, start
 * w milisekundach zegara tego komputera, len = czas emotki. Szukanie jak w MibPlayers: po UUID (konto Microsoft, wersja 4),
 * na serwerach bez kont Microsoft po nicku.
 */
public final class PlayerEmotes {
	public static final PlayerEmotes NONE = new PlayerEmotes(Collections.<Entry>emptyList());
	public static final long MAX_LEN = 15000;

	public static final class Entry {
		public final String uuid, name, id;
		public final long start, len;

		public Entry(String uuid, String name, String id, long start, long len) {
			this.uuid = uuid == null ? null : uuid.toLowerCase(Locale.ROOT);
			this.name = name == null ? null : name.toLowerCase(Locale.ROOT);
			this.id = id;
			this.start = start;
			this.len = Math.max(500, Math.min(MAX_LEN, len));
		}
	}

	private final List<Entry> entries;

	public PlayerEmotes(List<Entry> entries) {
		this.entries = Collections.unmodifiableList(entries);
	}

	public int size() {
		return entries.size();
	}

	/** Emotka gracza (id) trwająca w chwili now albo null. */
	public Entry find(UUID uuid, String name, long now) {
		String u = uuid != null && uuid.version() == 4 ? uuid.toString() : null, n = name == null ? null : name.toLowerCase(Locale.ROOT);
		for (Entry e : entries) {
			boolean me = u != null ? u.equals(e.uuid) : n != null && n.equals(e.name);
			if (me && now >= e.start && now - e.start <= e.len) return e;
		}
		return null;
	}

	/** Ułożenie ciała gracza w trakcie jego emotki (Emotes.pose) albo null. */
	public float[] pose(UUID uuid, String name, long now) {
		Entry e = find(uuid, name, now);
		return e == null ? null : Emotes.pose(e.id, (now - e.start) / 1000.0);
	}

	/** emotes.json od launchera; zły plik = brak emotek. Tylko znane emotki (darmowe i ze sklepu). */
	public static PlayerEmotes parse(String json) {
		Object v;
		try {
			v = Json.parse(json);
		} catch (RuntimeException e) {
			return NONE;
		}
		if (!(v instanceof Map) || !(((Map<?, ?>) v).get("emotes") instanceof List)) return NONE;
		List<Entry> out = new ArrayList<Entry>();
		for (Object o : (List<?>) ((Map<?, ?>) v).get("emotes")) {
			if (!(o instanceof Map) || out.size() >= 100) continue;
			Map<?, ?> m = (Map<?, ?>) o;
			Object id = m.get("id"), start = m.get("start");
			if (!(id instanceof String) || Emotes.pose((String) id, 0) == null || !(start instanceof Number)) continue;
			String uuid = m.get("uuid") instanceof String ? (String) m.get("uuid") : null, name = m.get("name") instanceof String ? (String) m.get("name") : null;
			if (uuid == null && name == null) continue;
			out.add(new Entry(uuid, name, (String) id, ((Number) start).longValue(), m.get("len") instanceof Number ? ((Number) m.get("len")).longValue() : 5000));
		}
		return new PlayerEmotes(out);
	}
}
