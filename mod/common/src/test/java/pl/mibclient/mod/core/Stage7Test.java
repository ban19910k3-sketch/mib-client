package pl.mibclient.mod.core;

import static org.junit.jupiter.api.Assertions.*;

import java.io.File;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.Arrays;
import java.util.Collections;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import pl.mibclient.mod.core.modules.Emotes;

/** Etap 7 (1.2.0): emotki ze sklepu widoczne u innych, falująca peleryna, skrzydła przy skoku. */
class Stage7Test {
	@Test
	void shopEmotesHavePosesLabelsAndOwnership() {
		for (String id : Emotes.SHOP) {
			assertNotNull(Emotes.pose(id, 0.3), id);
			assertTrue(Emotes.shop(id), id);
			assertNotEquals(id, Emotes.label(id, true), "nazwa po polsku: " + id);
		}
		assertEquals("Salut", Emotes.label("salute", true));
		assertEquals("Laugh", Emotes.label("laugh", false));
		assertFalse(Emotes.shop("wave"));
		assertEquals(10, Emotes.available(null).length);
		assertEquals(Arrays.asList("salute", "robot"), Arrays.asList(Emotes.available(Arrays.asList("robot", "salute", "nope"))).subList(10, 12),
				"kupione w kolejności sklepu, nieznane pominięte");
		// te same liczby w test/profile.test.js (emotePose w launcherze — podgląd w sklepie)
		float[] s = Emotes.pose("salute", 1.0);
		assertEquals(-2.39f, s[Emotes.RIGHT_ARM], 1e-4);
		assertEquals(-0.19f, s[Emotes.RIGHT_ARM + 1], 1e-4);
		assertEquals(-0.1f, s[Emotes.HEAD], 1e-4);
		assertTrue(Float.isNaN(s[Emotes.RIGHT_LEG]), "salut nie rusza nóg");
		assertEquals(0.785f, Emotes.pose("heart", 2.5)[Emotes.RIGHT_ARM + 1], 1e-4);
		assertEquals(0.17711f, Emotes.pose("shrug", 0.5)[Emotes.HEAD + 1], 1e-4);
		assertEquals(-2.8f, Emotes.pose("think", 4)[Emotes.RIGHT_ARM], 1e-4);
		assertEquals(-1.57f, Emotes.pose("robot", 0.4)[Emotes.RIGHT_ARM], 1e-4);
		assertEquals(-0.6f, Emotes.pose("robot", 0.85)[Emotes.HEAD + 1], 1e-4);
		assertEquals(-0.43704f + 0.06f * (float) Math.sin(1.1 * Math.PI * 9), Emotes.pose("laugh", 1.1)[Emotes.HEAD], 1e-4);
		// zegar innego gracza trochę do przodu: czas przed startem nie wysypuje gry
		for (String id : Emotes.SHOP) assertEquals(Emotes.pose(id, 0)[Emotes.RIGHT_ARM], Emotes.pose(id, -1)[Emotes.RIGHT_ARM], id);
	}

	@Test
	void wheelPagesWithShopEmotes() {
		Lang.setGame("pl_pl");
		EmoteWheel w = new EmoteWheel(Emotes.available(Arrays.asList(Emotes.SHOP)));
		assertEquals(2, w.pages());
		assertEquals(10, w.size());
		assertEquals("wave", w.id(0));
		w.scroll(-1);
		assertEquals(1, w.page());
		assertEquals(6, w.size());
		assertEquals("salute", w.id(0));
		RecordingCanvas c = new RecordingCanvas();
		w.render(c, 640, 360, 320, 180);
		assertTrue(c.hasText("Kółko: strona 2/2"), "strona w podpowiedzi");
		assertTrue(c.hasText("Serce"));
		w.scroll(-1);
		assertEquals(0, w.page(), "w kółko");
		w.scroll(1);
		assertEquals(1, w.page(), "w górę: poprzednia (też w kółko)");
		EmoteWheel one = new EmoteWheel();
		one.scroll(-1);
		assertEquals(0, one.page());
		RecordingCanvas c2 = new RecordingCanvas();
		one.render(c2, 640, 360, 320, 180);
		assertTrue(c2.hasText("Wskaż emotkę myszką"), "jedna strona: zwykła podpowiedź");
	}

	@Test
	void otherPlayersEmotesByUuidAndName() {
		UUID u = UUID.fromString("069a79f4-44e9-4726-a5be-fca90e38aaf5");
		PlayerEmotes e = PlayerEmotes.parse("{\"emotes\":[{\"uuid\":\"069A79F4-44E9-4726-A5BE-FCA90E38AAF5\",\"name\":\"Notch\",\"id\":\"heart\",\"start\":1000,\"len\":5000},"
				+ "{\"name\":\"Offline\",\"id\":\"wave\",\"start\":1000},{\"uuid\":\"x\",\"id\":\"nope\",\"start\":1},{\"id\":\"wave\",\"start\":1}]}");
		assertEquals(2, e.size(), "nieznana emotka i wpis bez gracza pominięte");
		assertEquals("heart", e.find(u, "ktokolwiek", 3000).id);
		assertNotNull(e.pose(u, null, 3000));
		assertNull(e.find(u, null, 6500), "po czasie emotki");
		assertNull(e.find(u, null, 500), "przed startem");
		UUID offline = UUID.nameUUIDFromBytes("OfflinePlayer:Offline".getBytes(StandardCharsets.UTF_8));
		assertEquals("wave", e.find(offline, "offline", 2000).id, "serwer bez kont Microsoft: po nicku");
		assertNull(e.find(offline, "Ktoś", 2000), "nieznany nick");
		assertSame(PlayerEmotes.NONE, PlayerEmotes.parse("zły"));
		assertEquals(PlayerEmotes.MAX_LEN, new PlayerEmotes.Entry("a", null, "wave", 0, 999999).len);
	}

	@Test
	void capeWavesMoreWhenRunningAndInWind() {
		double still = 0, run = 0, storm = 0;
		for (int i = 0; i < 400; i++) {
			double t = i * 0.05;
			float a = Motion.cape(t, 0, 0, 7), b = Motion.cape(t, 0.28, 0, 7), c = Motion.cape(t, 0, 2, 7);
			assertTrue(a >= 0 && b >= 0 && c >= 0, "peleryna nie wchodzi w plecy");
			still = Math.max(still, a);
			run = Math.max(run, b);
			storm = Math.max(storm, c);
		}
		assertTrue(still < 5, "na stojąco lekko: " + still);
		assertTrue(run > still * 2, "przy biegu mocniej: " + run);
		assertTrue(storm > still * 2, "w burzy mocniej: " + storm);
		assertNotEquals(Motion.cape(1, 0, 0, 1), Motion.cape(1, 0, 0, 500), "każdy gracz trochę inaczej");
		assertEquals(0, Motion.wind(false, false));
		assertEquals(1, Motion.wind(true, false));
		assertEquals(2, Motion.wind(true, true));
	}

	@Test
	void wingsFlapOnlyInTheAir() {
		assertTrue(Float.isNaN(Motion.wingSpread(1, false, 3)), "na ziemi zwykły ruch gry");
		float lo = 1, hi = 0;
		for (int i = 0; i < 100; i++) {
			float s = Motion.wingSpread(i * 0.02, true, 3);
			lo = Math.min(lo, s);
			hi = Math.max(hi, s);
		}
		assertTrue(lo < 0.05 && hi > 0.95, "machanie od złożonych do rozłożonych");
		float[] folded = Motion.elytraWing(0), open = Motion.elytraWing(1);
		assertEquals(0.2617994f, folded[0], 1e-6, "złożone jak w grze");
		assertEquals(-0.2617994f, folded[1], 1e-6);
		assertEquals((float) (-Math.PI / 2), open[1], 1e-6, "rozłożone jak przy szybowaniu");
		assertTrue(Math.abs(Motion.fairy(0.3, true) - 0.8) > Math.abs(Motion.fairy(0.3, false) - 0.8) || Math.abs(Motion.fairy(0.1, true) - 0.8) > 0.2,
				"wróżka w powietrzu szerzej");
	}

	@Test
	void launcherBridgeEmotes() throws Exception {
		File dir = Files.createTempDirectory("mib-emotes").toFile();
		LauncherBridge b = new LauncherBridge(dir);
		Files.write(new File(dir, "cosmetics.json").toPath(), "{\"loggedIn\":true,\"items\":[],\"emotes\":[\"heart\",\"nope\",\"robot\"]}".getBytes(StandardCharsets.UTF_8));
		assertEquals(new java.util.LinkedHashSet<String>(Arrays.asList("heart", "robot")), b.cosmetics().emotes);
		assertEquals(Collections.emptySet(), Cosmetics.LOGGED_OUT.emotes);
		b.requestEmote("heart", 4000, 123);
		String req = new String(Files.readAllBytes(new File(dir, "emote-request.json").toPath()), StandardCharsets.UTF_8);
		assertTrue(req.contains("\"id\":\"heart\"") && req.contains("\"len\":4000") && req.contains("\"at\":123"), req);
		assertSame(PlayerEmotes.NONE, b.emotes());
		Files.write(new File(dir, "emotes.json").toPath(), "{\"emotes\":[{\"name\":\"Kolega\",\"id\":\"dab\",\"start\":5}]}".getBytes(StandardCharsets.UTF_8));
		assertEquals(1, b.emotes().size());
	}

	@Test
	void motionToggleSavedInConfig() throws Exception {
		File f = new File(Files.createTempDirectory("mib-cfg").toFile(), Config.FILE_NAME);
		Config c = Config.load(f);
		assertTrue(c.cosMotion(), "domyślnie włączony");
		c.setCosMotion(false);
		c.save();
		assertFalse(Config.load(f).cosMotion());
	}
}
