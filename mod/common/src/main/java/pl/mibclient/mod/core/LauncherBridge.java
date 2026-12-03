package pl.mibclient.mod.core;

import java.io.File;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.StandardCopyOption;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Rozmowa z launcherem przez pliki w katalogu mib (tylko na tym komputerze):
 * accounts.json (launcher -> mod: konta bez tokenów), switch-request.json (mod -> launcher),
 * switch-result.json (launcher -> mod, tylko gdy zmiana konta się nie udała), kosmetyki (cosmetics.json,
 * cosmetic-request.json, cosmetic-result.json) i gracze MiB na serwerze (players-request.json od moda,
 * players.json i capes/ID.png od launchera), status.json (serwer dla znajomych), notice.json (powiadomienie o znajomym) i rozmowy
 * ze znajomymi (friends.json i chat.json od launchera, chat-request.json i chat-send.json od moda, chat-result.json przy błędzie).
 * Prezenty od MiB są w cosmetics.json (gifts); „Odbierz” w grze to cosmetic-request.json z polem gift. Zestawy kosmetyków
 * (od 0.47.3) też w cosmetics.json (outfits), założenie to cosmetic-request.json z polem outfit.
 */
public final class LauncherBridge {
	private final File dir;

	public LauncherBridge(File dir) {
		this.dir = dir;
	}

	public List<Account> accounts() {
		Object v = read("accounts.json");
		if (!(v instanceof List)) return Collections.emptyList();
		List<Account> out = new ArrayList<Account>();
		for (Object o : (List<?>) v) {
			if (!(o instanceof Map)) continue;
			Map<?, ?> m = (Map<?, ?>) o;
			if (!(m.get("id") instanceof String) || !(m.get("name") instanceof String)) continue;
			out.add(new Account((String) m.get("id"), (String) m.get("name"), Boolean.TRUE.equals(m.get("active"))));
		}
		return out;
	}

	public void requestSwitch(String id) {
		Map<String, Object> m = new LinkedHashMap<String, Object>();
		m.put("id", id);
		m.put("at", System.currentTimeMillis());
		write("switch-request.json", m);
	}

	private void write(String name, Map<String, Object> m) {
		File f = new File(dir, name), tmp = new File(dir, name + ".tmp");
		try {
			Files.createDirectories(dir.toPath());
			Files.write(tmp.toPath(), Json.write(m).getBytes(StandardCharsets.UTF_8));
			Files.move(tmp.toPath(), f.toPath(), StandardCopyOption.REPLACE_EXISTING);
		} catch (IOException e) {
			tmp.delete();
		}
	}

	private byte[] cosBytes;
	private Cosmetics cosParsed;

	/** Kosmetyki z cosmetics.json albo null, gdy launcher jeszcze ich nie zapisał (plik parsowany tylko po zmianie). */
	public Cosmetics cosmetics() {
		byte[] b;
		try {
			File f = new File(dir, "cosmetics.json");
			b = f.isFile() ? Files.readAllBytes(f.toPath()) : null;
		} catch (IOException e) {
			b = null;
		}
		if (java.util.Arrays.equals(b, cosBytes)) return cosParsed;
		cosBytes = b;
		cosParsed = b == null ? null : parseCosmetics(b);
		return cosParsed;
	}

	private static Cosmetics parseCosmetics(byte[] bytes) {
		Object v;
		try {
			v = Json.parse(new String(bytes, StandardCharsets.UTF_8));
		} catch (RuntimeException e) {
			return null;
		}
		if (!(v instanceof Map)) return null;
		Map<?, ?> m = (Map<?, ?>) v;
		if (!Boolean.TRUE.equals(m.get("loggedIn"))) return Cosmetics.LOGGED_OUT;
		List<Cosmetics.Item> out = new ArrayList<Cosmetics.Item>();
		if (m.get("items") instanceof List) for (Object o : (List<?>) m.get("items")) {
			if (!(o instanceof Map)) continue;
			Map<?, ?> x = (Map<?, ?>) o;
			if (!(x.get("id") instanceof String) || !(x.get("name") instanceof String) || !(x.get("type") instanceof String)) continue;
			Cosmetics.Item it = new Cosmetics.Item((String) x.get("id"), (String) x.get("name"), (String) x.get("type"), Boolean.TRUE.equals(x.get("equipped")),
					x.get("png") instanceof String ? (String) x.get("png") : null);
			// miniatura z launchera (od 0.40.0): ta sama co w sklepie launchera, plik w mib/thumbs
			if (x.get("thumb") instanceof String && validImageName((String) x.get("thumb"))) it.thumb = (String) x.get("thumb");
			out.add(it);
		}
		List<Cosmetics.Gift> gifts = new ArrayList<Cosmetics.Gift>();
		if (m.get("gifts") instanceof List) for (Object o : (List<?>) m.get("gifts")) {
			if (!(o instanceof Map)) continue;
			Map<?, ?> x = (Map<?, ?>) o;
			if (!(x.get("id") instanceof Number) || !(x.get("name") instanceof String) || !(x.get("type") instanceof String)) continue;
			gifts.add(new Cosmetics.Gift(((Number) x.get("id")).longValue(), (String) x.get("name"), (String) x.get("type"),
					x.get("message") instanceof String ? (String) x.get("message") : null));
		}
		Cosmetics c = new Cosmetics(true, out, gifts);
		// zestawy (od 0.47.3): najwyżej 10, nazwa do 24 znaków
		if (m.get("outfits") instanceof List) {
			List<Cosmetics.Outfit> outfits = new ArrayList<Cosmetics.Outfit>();
			for (Object o : (List<?>) m.get("outfits")) {
				if (!(o instanceof Map) || outfits.size() >= 10) continue;
				Map<?, ?> x = (Map<?, ?>) o;
				if (!(x.get("id") instanceof Number) || !(x.get("name") instanceof String) || ((String) x.get("name")).isEmpty()) continue;
				String name = (String) x.get("name");
				outfits.add(new Cosmetics.Outfit(((Number) x.get("id")).longValue(), name.length() > 24 ? name.substring(0, 24) : name,
						x.get("missing") instanceof Number ? Math.max(0, ((Number) x.get("missing")).intValue()) : 0));
			}
			c.outfits = java.util.Collections.unmodifiableList(outfits);
		}
		// emotki ze sklepu (od 1.2.0): id bez „emote_”, tylko znane
		if (m.get("emotes") instanceof List) {
			java.util.Set<String> em = new java.util.LinkedHashSet<String>();
			for (Object o : (List<?>) m.get("emotes")) if (o instanceof String && pl.mibclient.mod.core.modules.Emotes.shop((String) o)) em.add((String) o);
			c.emotes = java.util.Collections.unmodifiableSet(em);
		}
		if (m.get("pet") instanceof Map) {
			Map<?, ?> p = (Map<?, ?>) m.get("pet");
			c.petMode = Pets.mode(p.get("mode") instanceof String ? (String) p.get("mode") : null);
			c.petSide = Pets.side(p.get("side") instanceof String ? (String) p.get("side") : null);
			c.petName = Pets.name(p.get("name"));
		}
		return c;
	}

	private String playersAsked;
	private byte[] playersBytes;
	private MibPlayers playersParsed = MibPlayers.NONE;

	/** Lista graczy z Tab do sprawdzenia przez launcher (zapis tylko po zmianie). */
	public void requestPlayers(String requestJson) {
		if (requestJson.equals(playersAsked)) return;
		File f = new File(dir, "players-request.json"), tmp = new File(dir, "players-request.json.tmp");
		try {
			Files.createDirectories(dir.toPath());
			Files.write(tmp.toPath(), requestJson.getBytes(StandardCharsets.UTF_8));
			Files.move(tmp.toPath(), f.toPath(), StandardCopyOption.REPLACE_EXISTING);
			playersAsked = requestJson;
		} catch (IOException e) {
			tmp.delete();
		}
	}

	/** Gracze MiB z players.json (plik parsowany tylko po zmianie). */
	public MibPlayers players() {
		byte[] b;
		try {
			File f = new File(dir, "players.json");
			b = f.isFile() ? Files.readAllBytes(f.toPath()) : null;
		} catch (IOException e) {
			b = null;
		}
		if (java.util.Arrays.equals(b, playersBytes)) return playersParsed;
		playersBytes = b;
		playersParsed = b == null ? MibPlayers.NONE : MibPlayers.parse(new String(b, StandardCharsets.UTF_8));
		return playersParsed;
	}

	private byte[] emotesBytes;
	private PlayerEmotes emotesParsed = PlayerEmotes.NONE;

	/** Emotki innych graczy MiB z emotes.json (od 1.2.0; plik parsowany tylko po zmianie). */
	public PlayerEmotes emotes() {
		byte[] b;
		try {
			File f = new File(dir, "emotes.json");
			b = f.isFile() ? Files.readAllBytes(f.toPath()) : null;
		} catch (IOException e) {
			b = null;
		}
		if (java.util.Arrays.equals(b, emotesBytes)) return emotesParsed;
		emotesBytes = b;
		emotesParsed = b == null ? PlayerEmotes.NONE : PlayerEmotes.parse(new String(b, StandardCharsets.UTF_8));
		return emotesParsed;
	}

	/** Własna emotka dla innych graczy MiB (od 1.2.0): launcher zgłasza ją do bazy MiB; len = czas emotki w ms. */
	public void requestEmote(String id, long len, long now) {
		Map<String, Object> m = new java.util.LinkedHashMap<String, Object>();
		m.put("id", id);
		m.put("len", len);
		m.put("at", now);
		write("emote-request.json", m);
	}

	/** Katalogi z obrazkami od launchera (od 0.40.0): główki znajomych i miniatury kosmetyków. */
	public static final java.util.List<String> IMAGE_DIRS = java.util.Arrays.asList("heads", "thumbs");

	/** Bezpieczna nazwa pliku obrazka od launchera: małe litery, cyfry, _ . - i końcówka .png. */
	public static boolean validImageName(String file) {
		return file != null && file.matches("[a-z0-9_.-]{1,96}\\.png") && !file.startsWith(".");
	}

	/** Obrazek od launchera mib/&lt;dir&gt;/&lt;file&gt; albo null (zły katalog, zła nazwa, brak pliku). */
	public File imageFile(String sub, String file) {
		if (!IMAGE_DIRS.contains(sub) || !validImageName(file)) return null;
		File f = new File(new File(dir, sub), file);
		return f.isFile() ? f : null;
	}

	/** Tekstura peleryny innego gracza MiB (PNG pobrany przez launcher) albo null. */
	public File capeFile(String id) {
		if (!MibPlayers.validCapeId(id)) return null;
		File f = new File(new File(dir, "capes"), id + ".png");
		return f.isFile() ? f : null;
	}

	/** Prośba do launchera: załóż (id) albo zdejmij (id = null) kosmetyk danego typu. */
	public void requestEquip(String type, String id) {
		Map<String, Object> m = new LinkedHashMap<String, Object>();
		m.put("type", type);
		m.put("id", id);
		m.put("at", System.currentTimeMillis());
		write("cosmetic-request.json", m);
	}

	/** Prośba do launchera: tryb i strona peta (od 0.34.0; imię zmienia się w launcherze). */
	public void requestPet(int mode, int side) {
		Map<String, Object> pet = new LinkedHashMap<String, Object>();
		pet.put("mode", Pets.modeName(mode));
		pet.put("side", side < 0 ? "right" : "left");
		Map<String, Object> m = new LinkedHashMap<String, Object>();
		m.put("pet", pet);
		m.put("at", System.currentTimeMillis());
		write("cosmetic-request.json", m);
	}

	/** Prośba do launchera: załóż zestaw kosmetyków (od 0.47.3). */
	public void requestOutfit(long outfitId) {
		Map<String, Object> m = new LinkedHashMap<String, Object>();
		m.put("outfit", outfitId);
		m.put("at", System.currentTimeMillis());
		write("cosmetic-request.json", m);
	}

	/** Prośba do launchera: odbierz prezent od MiB (kosmetyk trafia na profil). */
	public void requestClaim(long giftId) {
		Map<String, Object> m = new LinkedHashMap<String, Object>();
		m.put("gift", giftId);
		m.put("at", System.currentTimeMillis());
		write("cosmetic-request.json", m);
	}

	/** Znajomi: serwer, na którym gracz właśnie gra (null = świat jednoosobowy); co kilka sekund, póki gracz jest w świecie. */
	public void writeStatus(String server, long now) {
		Map<String, Object> m = new LinkedHashMap<String, Object>();
		m.put("server", server);
		m.put("at", now);
		write("status.json", m);
	}

	/** Prośba do launchera: skopiuj ten zrzut ekranu do schowka (moduł Screenshot). */
	public void requestScreenshotCopy(String path) {
		Map<String, Object> m = new LinkedHashMap<String, Object>();
		m.put("path", path);
		m.put("at", System.currentTimeMillis());
		write("screenshot-request.json", m);
	}

	private byte[] noticeBytes;
	private Notice noticeParsed;

	/** Powiadomienie o znajomym z notice.json albo null (plik parsowany tylko po zmianie). */
	public Notice notice() {
		byte[] b;
		try {
			File f = new File(dir, "notice.json");
			b = f.isFile() ? Files.readAllBytes(f.toPath()) : null;
		} catch (IOException e) {
			b = null;
		}
		if (java.util.Arrays.equals(b, noticeBytes)) return noticeParsed;
		noticeBytes = b;
		noticeParsed = b == null ? null : Notice.parse(new String(b, StandardCharsets.UTF_8));
		return noticeParsed;
	}

	private byte[] friendsBytes, chatBytes;
	private Friends friendsParsed;
	private Friends.Chat chatParsed;

	private byte[] bytes(String name) {
		try {
			File f = new File(dir, name);
			return f.isFile() ? Files.readAllBytes(f.toPath()) : null;
		} catch (IOException e) {
			return null;
		}
	}

	/** Znajomi z friends.json albo null, gdy launcher jeszcze ich nie zapisał (plik parsowany tylko po zmianie). */
	public Friends friends() {
		byte[] b = bytes("friends.json");
		if (java.util.Arrays.equals(b, friendsBytes)) return friendsParsed;
		friendsBytes = b;
		friendsParsed = b == null ? null : Friends.parse(new String(b, StandardCharsets.UTF_8));
		return friendsParsed;
	}

	/** Rozmowa z chat.json (ta, o którą prosił requestChat) albo null. */
	public Friends.Chat chat() {
		byte[] b = bytes("chat.json");
		if (java.util.Arrays.equals(b, chatBytes)) return chatParsed;
		chatBytes = b;
		chatParsed = b == null ? null : Friends.parseChat(new String(b, StandardCharsets.UTF_8));
		return chatParsed;
	}

	/** Rozmowa z tym znajomym jest otwarta w menu: launcher odświeża chat.json, póki prośba jest świeża (co kilka sekund). */
	public void requestChat(String friendId, long now) {
		Map<String, Object> m = new LinkedHashMap<String, Object>();
		m.put("with", friendId);
		m.put("at", now);
		write("chat-request.json", m);
	}

	/** Wiadomość do wysłania przez launcher; false, gdy launcher nie odebrał jeszcze poprzedniej (spróbuj później). */
	public boolean requestSend(String friendId, String body, long now) {
		if (new File(dir, "chat-send.json").exists()) return false;
		Map<String, Object> m = new LinkedHashMap<String, Object>();
		m.put("to", friendId);
		m.put("body", body);
		m.put("at", now);
		write("chat-send.json", m);
		return true;
	}

	/** Kod błędu po nieudanym wysłaniu wiadomości (np. message_limit) zapisany później niż sinceMs albo null. */
	public String chatFailure(long sinceMs) {
		return failureIn("chat-result.json", sinceMs);
	}

	/** Komunikat o nieudanej zmianie kosmetyku zapisany później niż sinceMs albo null. */
	public String cosmeticFailure(long sinceMs) {
		return failureIn("cosmetic-result.json", sinceMs);
	}

	/** Komunikat o nieudanej zmianie konta zapisany później niż sinceMs albo null. */
	public String failure(long sinceMs) {
		return failureIn("switch-result.json", sinceMs);
	}

	private String failureIn(String file, long sinceMs) {
		Object v = read(file);
		if (!(v instanceof Map)) return null;
		Map<?, ?> m = (Map<?, ?>) v;
		Object at = m.get("at"), msg = m.get("message");
		if (Boolean.TRUE.equals(m.get("ok")) || !(at instanceof Number) || ((Number) at).longValue() <= sinceMs) return null;
		return msg instanceof String ? (String) msg : "";
	}

	private Object read(String name) {
		File f = new File(dir, name);
		if (!f.isFile()) return null;
		try {
			return Json.parse(new String(Files.readAllBytes(f.toPath()), StandardCharsets.UTF_8));
		} catch (IOException | RuntimeException e) {
			return null;
		}
	}
}
