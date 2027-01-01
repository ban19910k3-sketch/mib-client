package pl.mibclient.mod.core;

import static org.junit.jupiter.api.Assumptions.assumeTrue;

import java.io.File;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

/** Obrazki podglądu menu i HUD: ./gradlew -PcommonOnly :common:test -Ppreview=<katalog> --tests '*PreviewTest' */
class PreviewTest {
	@TempDir
	File dir;

	private File out() {
		String p = System.getProperty("mib.preview", "");
		assumeTrue(!p.isEmpty(), "podgląd tylko na życzenie");
		return new File(p);
	}

	private static MenuActions actions(final List<Account> accounts) {
		return new MenuActions() {

			@Override
			public void openHudEditor(String moduleId) {
			}

			@Override
			public List<Account> accounts() {
				return accounts;
			}

			@Override
			public void switchAccount(String id) {
			}

			@Override
			public String switchMessage() {
				return null;
			}

			@Override
			public Cosmetics cosmetics() {
				Cosmetics.Item c1 = new Cosmetics.Item("c1", "Peleryna Founder", "cape", true, null), c2 = new Cosmetics.Item("c2", "Peleryna Fiolet", "cape", false, null),
						h1 = new Cosmetics.Item("h1", "Korona MiB", "hat", false, null);
				c1.thumb = "c1-00000000.png";
				c2.thumb = "c2-00000000.png";
				h1.thumb = "h1-00000000.png";
				Cosmetics cs = new Cosmetics(true, Arrays.asList(c1, c2, h1, new Cosmetics.Item("p1", "Kotek", "pet", false, null), new Cosmetics.Item("w1", "Skrzydła nocy", "wings", false, null)));
				// zestawy (od 0.47.3)
				cs.outfits = Arrays.asList(new Cosmetics.Outfit(1, "PvP", 0), new Cosmetics.Outfit(2, "Zima", 0), new Cosmetics.Outfit(3, "Halloween", 1));
				return cs;
			}

			@Override
			public Object image(String dir, String file) {
				// próbne obrazki (od 0.40.0): główka i miniatury kosmetyków w kolorach rodzaju
				java.awt.image.BufferedImage im = new java.awt.image.BufferedImage(16, 16, java.awt.image.BufferedImage.TYPE_INT_ARGB);
				int col = "heads".equals(dir) ? 0xFFC8946E : file.startsWith("c") ? 0xFF8B3FD9 : 0xFFE0B040;
				for (int x = 0; x < 16; x++) for (int y = 0; y < 16; y++) {
					boolean edge = x < 2 || y < 2 || x > 13 || y > 13, eye = "heads".equals(dir) && y >= 7 && y <= 8 && (x == 4 || x == 5 || x == 10 || x == 11);
					if ("heads".equals(dir)) im.setRGB(x, y, eye ? 0xFF2A1A6E : y < 5 ? 0xFF4A2E14 : col);
					else if (!edge && (x + y) % 5 != 0) im.setRGB(x, y, col);
				}
				return im;
			}

			@Override
			public Friends friends() {
				Friends.Friend k = new Friends.Friend("a", "Kolega", "game", "play.mib.pl", 2);
				k.mc = "Kolega";
				return new Friends(true, Arrays.asList(k,
						new Friends.Friend("b", "Ziomek", "launcher", null, 0), new Friends.Friend("c", "Dawny_Kumpel", "offline", null, 0)));
			}

			@Override
			public GameInfo gameInfo() {
				return sample();
			}

			@Override
			public Friends.Chat chat(String friendId) {
				return new Friends.Chat(friendId, 1, Arrays.asList(new Friends.Message(1, false, "Siema! Wchodzisz na play.mib.pl? Robimy bedwarsy w czwórkę.", true, false),
						new Friends.Message(2, true, "Jasne, za 5 minut", true, false), new Friends.Message(3, false, "Ok, czekamy", true, false),
						new Friends.Message(4, true, "Już jestem", true, false))).withPending(Arrays.asList("Gdzie jesteście?"));
			}
		};
	}

	/** Przykładowe dane gry (podglądy HUD na kartach w menu i obrazek HUD). */
	private static FakeGameInfo sample() {
		FakeGameInfo g = new FakeGameInfo();
		g.keys.add(GameInfo.Key.FORWARD);
		g.keys.add(GameInfo.Key.ATTACK);
		for (int i = 0; i < 11; i++) g.left.click(g.now - i * 50);
		g.effects.add(new GameInfo.Effect("Siła", 1, 1800, false, "s"));
		g.effects.add(new GameInfo.Effect("Szybkość", 0, 600, false, "p"));
		g.gear.add(new GameInfo.Gear("h", 363, 20, false));
		g.gear.add(new GameInfo.Gear("c", 528, 400, false));
		g.gear.add(new GameInfo.Gear("s", 1561, 0, true));
		g.sprintToggled = g.sprinting = true;
		return g;
	}

	private void menu(File out, String name, int ww, int wh, MenuView v) throws Exception {
		int s = MenuLayout.scale(ww, wh);
		v.pixelScale(s);
		PreviewCanvas c = new PreviewCanvas(ww, wh, s);
		c.gameBackground(ww / s, wh / s);
		v.render(c, ww / s, wh / s, -1, -1);
		c.save(new File(out, name + ".png"));
	}

	@Test
	void renderMenus() throws Exception {
		File out = out();
		Lang.setGame("pl_pl");
		ModuleManager mm = new ModuleManager(Config.load(new File(dir, "c.json")), ModuleCatalog.ALL);
		List<Account> acc = Arrays.asList(new Account("a", "Ban19910k", true), new Account("b", "BanAlt", false));
		MenuView v = new MenuView(mm, actions(acc));
		menu(out, "menu-1280x720", 1280, 720, v);
		menu(out, "menu-854x480", 854, 480, v);
		for (String id : new String[] {"armor_status", "ping"}) mm.toggle(id);
		for (String id : new String[] {"keystrokes", "zoom"}) mm.config().setFavourite(id, true);
		menu(out, "menu-on", 1280, 720, v);
		for (char ch : "kamera".toCharArray()) v.charTyped(ch);
		menu(out, "menu-search", 1280, 720, v);
		v.clearQuery();
		mm.setBlocked(Collections.singleton("zoom"));
		v.openSettings("keystrokes");
		menu(out, "menu-settings", 1280, 720, v);
		v.openSettings("custom_crosshair");
		menu(out, "menu-settings-crosshair", 1280, 720, v);
		for (String id : new String[] {"zoom", "item_counter", "perspective", "waypoints", "auto_text"}) {
			v.openSettings(id);
			menu(out, "menu-settings-" + id, 1280, 720, v);
		}
		menu(out, "menu-settings-854", 854, 480, v);
		v.keyPressed(MenuView.KEY_ESCAPE);
		v.render(new RecordingCanvas(), 640, 360, -1, -1);
		int[] r = v.hitRect("accounts");
		v.mouseClicked(r[0] + 1, r[1] + 1, 0);
		menu(out, "menu-accounts", 1280, 720, v);
		v.render(new RecordingCanvas(), 640, 360, -1, -1);
		int[] k = v.hitRect("cosmetics");
		v.mouseClicked(k[0] + 1, k[1] + 1, 0);
		menu(out, "menu-cosmetics", 1280, 720, v);
		v.keyPressed(MenuView.KEY_ESCAPE);
		v.render(new RecordingCanvas(), 640, 360, -1, -1);
		int[] f = v.hitRect("friends");
		v.mouseClicked(f[0] + 1, f[1] + 1, 0);
		menu(out, "menu-friends", 1280, 720, v);
		v.openChat("a");
		for (char ch : "Lecę na spawn".toCharArray()) v.charTyped(ch);
		menu(out, "menu-chat", 1280, 720, v);
		v.keyPressed(MenuView.KEY_ESCAPE);
		Lang.setGame("en_us");
		v.keyPressed(MenuView.KEY_ESCAPE);
		menu(out, "menu-en", 1920, 1080, v);
		Lang.setGame("pl_pl");
	}

	@Test
	void renderHud() throws Exception {
		File out = out();
		Lang.setGame("pl_pl");
		ModuleManager mm = new ModuleManager(Config.load(new File(dir, "h.json")), ModuleCatalog.ALL);
		for (ModuleDef d : mm.all()) if (d.hud && !mm.isOn(d.id)) mm.toggle(d.id);
		FakeGameInfo g = new FakeGameInfo();
		g.keys.add(GameInfo.Key.FORWARD);
		g.keys.add(GameInfo.Key.ATTACK);
		for (int i = 0; i < 11; i++) g.left.click(g.now - i * 50);
		g.effects.add(new GameInfo.Effect("Siła", 1, 1800, false, "s"));
		g.effects.add(new GameInfo.Effect("Szybkość", 0, 600, false, "p"));
		g.gear.add(new GameInfo.Gear("h", 363, 20, false));
		g.gear.add(new GameInfo.Gear("c", 528, 400, false));
		g.gear.add(new GameInfo.Gear("s", 1561, 0, true));
		g.sprintToggled = g.sprinting = true;
		HudView hud = new HudView(mm);
		PreviewCanvas c = new PreviewCanvas(1280, 720, 2);
		c.gameBackground(640, 360);
		hud.render(c, g, 640, 360, null, false);
		c.save(new File(out, "hud-game.png"));
		PreviewCanvas e = new PreviewCanvas(1280, 720, 2);
		e.gameBackground(640, 360);
		hud.render(e, g, 640, 360, new HudEditorModel(mm), true);
		e.save(new File(out, "hud-editor.png"));
	}

	@Test
	void renderEmoteWheel() throws Exception {
		File out = out();
		Lang.setGame("pl_pl");
		EmoteWheel w = new EmoteWheel();
		PreviewCanvas c = new PreviewCanvas(1280, 720, 2);
		c.gameBackground(640, 360);
		int[] s = w.slot(7, 640, 360);
		w.render(c, 640, 360, s[0] + 10, s[1] + 8);
		c.save(new File(out, "emote-wheel.png"));
	}

	@Test
	void renderNotice() throws Exception {
		File out = out();
		Lang.setGame("pl_pl");
		Notice.Board b = new Notice.Board();
		b.offer(new Notice("a", "invite", "Kolega", "1.21.11", "play.mib.pl", 0), 0);
		PreviewCanvas c = new PreviewCanvas(1280, 720, 2);
		c.gameBackground(640, 360);
		b.render(c, 640, 2000);
		c.save(new File(out, "notice-invite.png"));
		Notice.Board s = new Notice.Board();
		s.offer(new Notice("b", "started", "Kolega", "1.21.11", "play.mib.pl", 0), 0);
		PreviewCanvas d = new PreviewCanvas(1280, 720, 2);
		d.gameBackground(640, 360);
		s.render(d, 640, 2000);
		d.save(new File(out, "notice-started.png"));
	}

	@Test
	void renderHalloween() throws Exception {
		File out = out();
		PreviewCanvas c = new PreviewCanvas(1280, 720, 2);
		c.gameBackground(640, 360);
		Halloween.dusk(c, 640, 360);
		Halloween.screen(c, 640, 360, 1234, true);
		c.save(new File(out, "halloween-title.png"));
		PreviewCanvas d = new PreviewCanvas(1280, 720, 2);
		d.gameBackground(640, 360);
		Halloween.loading(d, 640, 360, 0.6f);
		d.save(new File(out, "halloween-loading.png"));
	}

	/** Święta w menu pod prawym Shiftem i w menu Esc (od 1.4.0, Festive); kolory okna z -PmibTheme. */
	@Test
	void renderFestive() throws Exception {
		File out = out();
		Lang.setGame("pl_pl");
		for (String[] d : Holidays.DATES) {
			ModuleManager mm = new ModuleManager(Config.load(new File(dir, d[0] + ".json")), ModuleCatalog.ALL);
			MenuView v = new MenuView(mm, actions(Arrays.asList(new Account("a", "Ban19910k", true))));
			v.holiday = d[0];
			menu(out, "swieto-" + d[0] + "-menu", 1280, 720, v);
			esc(out, "swieto-" + d[0] + "-esc", d[0], 1280, 720, 2);
			if (!"boze".equals(d[0])) continue;
			menu(out, "male-menu", 854, 480, v);
			menu(out, "duze-menu", 1920, 1080, v);
			esc(out, "male-esc", d[0], 854, 480, 2);
			esc(out, "duze-esc", d[0], 1920, 1080, 4);
		}
	}

	private static void esc(File out, String name, String id, int ww, int wh, int s) throws Exception {
		int w = ww / s, h = wh / s, top = h / 4 + 8;
		PreviewCanvas c = new PreviewCanvas(ww, wh, s);
		c.gameBackground(w, h);
		c.fill(0, 0, w, h, 0x80000000);
		Festive.pause(id, c, w, h, s, top, 51234);
		for (int i = 0; i < 5; i++) c.fill(w / 2 - 102, top + 24 * i, w / 2 + 102, top + 24 * i + 20, 0xFF6B6B6B);
		int y = Math.max(4, Festive.pauseTop(id, h, s, top)), lh = Math.min(44, top - 6 - y), lw = lh * 1126 / 157;
		c.fill((w - lw) / 2, y, (w + lw) / 2, y + lh, 0x80A855F7);
		c.save(new File(out, name + ".png"));
	}

	/** Ozdoby każdego święta (od 0.25.0): ekran tytułowy i menu pod prawym Shiftem w kolorach święta (kolory z Theme.palette). */
	@Test
	void renderHolidays() throws Exception {
		File out = out();
		for (String[] d : Holidays.DATES) {
			PreviewCanvas c = new PreviewCanvas(1280, 720, 2);
			c.gameBackground(640, 360);
			Holidays.screen(d[0], c, 640, 360, 1234, true);
			c.save(new File(out, "holiday-" + d[0] + ".png"));
		}
	}
}
