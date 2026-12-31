package pl.mibclient.mod.forge;

import java.nio.file.Files;
import java.nio.file.Paths;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import net.minecraft.client.Minecraft;
import net.minecraft.client.entity.EntityPlayerSP;
import net.minecraft.entity.Entity;
import net.minecraft.entity.item.EntityItem;
import net.minecraft.entity.item.EntityTNTPrimed;
import net.minecraft.entity.monster.EntityZombie;
import net.minecraft.init.Items;
import net.minecraft.item.ItemStack;
import net.minecraft.world.World;
import net.minecraft.scoreboard.IScoreObjectiveCriteria;
import net.minecraft.scoreboard.ScoreObjective;
import net.minecraft.scoreboard.Scoreboard;
import pl.mibclient.mod.core.ModuleState;
import net.minecraft.client.gui.GuiIngameMenu;
import net.minecraft.client.gui.GuiMainMenu;
import net.minecraft.util.ScreenShotHelper;
import net.minecraft.world.WorldSettings;
import net.minecraft.world.WorldType;

/**
 * Test uruchomienia 1.8.9 (-Dmib.smoketest; jak SmokeTest w kopii Fabric): ekran tytułowy, menu, ustawienia modułu,
 * edytor HUD, płaski świat (-Dmib.smokeworld), menu i edytor HUD w grze, moduły świata (noc z deszczem, ramki, napisy nad
 * TNT, przedmiotem i mobem, promień, obwódka bloku, światło, punkt Waypoints, kamera 360° z własnym nickiem i emotką), kosmetyki z -Dmib.smokecos, pauza, haki
 * motywu; wypisuje [MIB-SMOKE] i zamyka grę. Zrzuty w <gra>/screenshots/mib-*.png.
 */
final class Smoke189 {
	private final Mib189 mib;
	private final boolean world = System.getProperty("mib.smokeworld") != null;
	private int ticks, step, wait;

	Smoke189(Mib189 mib) {
		this.mib = mib;
	}

	void tick(Minecraft c) {
		// w Xvfb okno gry nie ma fokusu: bez tego 1.8.9 od razu otwiera pauzę w świecie
		c.gameSettings.pauseOnLostFocus = false;
		if (step == 0 && c.currentScreen == null) return;
		if (step == 5) {
			boolean in = c.theWorld != null && c.thePlayer != null && c.currentScreen == null;
			if (!in && ++wait % 400 == 0) System.out.println("[MIB-SMOKE] wait " + (c.currentScreen == null ? "-" : c.currentScreen.getClass().getName()) + " world=" + (c.theWorld != null) + " player=" + (c.thePlayer != null));
			if (!in && wait < 6000) return;
			if (!in) {
				System.out.println("[MIB-SMOKE] world false");
				done(c);
				return;
			}
			if (++ticks < 100) return;
		} else if (++ticks < 40) return;
		ticks = 0;
		switch (step++) {
			case 0:
				if (!(c.currentScreen instanceof GuiMainMenu)) c.displayGuiScreen(new GuiMainMenu());
				break;
			case 1:
				shot(c, "00-title");
				System.out.println("[MIB-SMOKE] names " + (classExists("net.minecraft.client.Minecraft") ? "mcp" : "srg"));
				c.displayGuiScreen(new MenuScreen189(mib, null));
				break;
			case 2:
				System.out.println("[MIB-SMOKE] menu " + (c.currentScreen instanceof MenuScreen189 && ((MenuScreen189) c.currentScreen).frames() > 0));
				shot(c, "01-menu");
				if (c.currentScreen instanceof MenuScreen189) ((MenuScreen189) c.currentScreen).view().openSettings("fps");
				break;
			case 3:
				shot(c, "02-settings");
				mib.openHudEditor(null);
				break;
			case 4:
				System.out.println("[MIB-SMOKE] hud " + (c.currentScreen instanceof HudEditorScreen189 && ((HudEditorScreen189) c.currentScreen).frames() > 0));
				shot(c, "03-hud");
				System.out.println("[MIB-SMOKE] audit true");
				if (!world) {
					done(c);
					break;
				}
				c.displayGuiScreen(null);
				WorldSettings ws = new WorldSettings(1L, WorldSettings.GameType.CREATIVE, false, false, WorldType.FLAT);
				c.launchIntegratedServer("mib-smoke-" + System.currentTimeMillis(), "MiB test", ws);
				break;
			case 5:
				System.out.println("[MIB-SMOKE] world true");
				shot(c, "04-game");
				c.displayGuiScreen(new MenuScreen189(mib, null));
				break;
			case 6:
				System.out.println("[MIB-SMOKE] menu-game " + (c.currentScreen instanceof MenuScreen189 && ((MenuScreen189) c.currentScreen).frames() > 0));
				shot(c, "05-menu-game");
				mib.openHudEditor(null);
				break;
			case 7:
				System.out.println("[MIB-SMOKE] hud-game " + (c.currentScreen instanceof HudEditorScreen189 && ((HudEditorScreen189) c.currentScreen).frames() > 0));
				shot(c, "06-hud-game");
				c.displayGuiScreen(null);
				worldOn(c);
				break;
			case 8:
				shot(c, "06b-world");
				// logo MiB przed nickiem na czacie (wiadomość wraca z serwera gry jednoosobowej), Dark mode w ekwipunku
				c.thePlayer.sendChatMessage("MiB test");
				c.displayGuiScreen(new net.minecraft.client.gui.inventory.GuiInventory(c.thePlayer));
				break;
			case 9:
				shot(c, "06d-inventory");
				c.displayGuiScreen(null);
				mib.camera.setFree(true);
				mib.emotes.startForTest("wave");
				// lista graczy (Tab) z logo MiB i pingiem liczbą na zrzucie 06c-freelook
				net.minecraft.client.settings.KeyBinding.setKeyBindState(c.gameSettings.keyBindPlayerList.getKeyCode(), true);
				break;
			case 10: {
				shot(c, "06c-freelook");
				net.minecraft.client.settings.KeyBinding.setKeyBindState(c.gameSettings.keyBindPlayerList.getKeyCode(), false);
				mib.camera.setFree(false);
				// w grze jednoosobowej z jednym graczem gra nie pokazuje Tab: nick i ping z listy MiB wprost
				tabCheck(c);
				List<String> miss = new ArrayList<String>();
				for (String h : new String[] {"time", "weather", "hitbox", "block_overlay", "labels", "loot_beams", "custom_fog", "camera", "freelook", "own_name",
						"badge", "badge_drawn", "player_overlay", "tps", "light_level", "world_marks", "waypoints", "emote_model", "emote", "item_renderer", "item_physic", "uhc_overlay", "scoreboard", "title", "post_effect", "post_ok", "inventory", "hand_renderer", "viewmodel", "tab_installed", "badge_glyphs", "tablist", "chat_badge", "dark_mode",
						"dark_textures"}) if (!Mib189.hooks.contains(h)) miss.add(h);
				//#if MC >= 1.12
				if (!Mib189.hooks.contains("subtitles")) miss.add("subtitles");
				if (!Mib189.hooks.contains("elytra_layer")) miss.add("elytra_layer");
				//#endif
				System.out.println("[MIB-SMOKE] modules " + miss.isEmpty() + (miss.isEmpty() ? "" : " " + miss));
				worldOff(c);
				// emotka widoczna na zrzucie 07-cape (od tyłu, w dzień)
				set("emotes", "camera", false);
				mib.emotes.startForTest("dab");
				mib.applyCosmetic("cape", "test:cape", cos("cape_anim"));
				mib.applyCosmetic("wings", "test:wings", cos("cape"));
				mib.applyCosmetic("hat", "test:hat", cos("cape"));
				c.gameSettings.thirdPersonView = 1;
				// skok ze skrzydłami MiB (od 1.2.0): w powietrzu machają
				c.thePlayer.motionY = 0.42;
				break;
			}
			case 11:
				shot(c, "07-cape");
				if (c.thePlayer.getLocationCape() != null) Mib189.hooks.add("cape_on_player");
				c.gameSettings.thirdPersonView = 2;
				break;
			case 12:
				shot(c, "08-hat");
				mib.applyCosmetic("wings", "test:fairy", cos("fairy"));
				mib.applyCosmetic("aura", "test:dziendziecka_aura_banki_souls:1", cos("aura"));
				mib.applyCosmetic("mask", "test:mask", cos("cape"));
				mib.applyCosmetic("hat", "test:tall", cos("fairy"));
				c.gameSettings.thirdPersonView = 1;
				break;
			case 13:
				shot(c, "09-fairy-aura");
				mib.applyCosmetic("hat", "test:smiglo", cos("model_hat"));
				mib.applyCosmetic("mask", "test:kotylion", cos("model_body"));
				c.gameSettings.thirdPersonView = 2;
				break;
			case 14:
				shot(c, "10-hat3d");
				mib.applyCosmetic("pet", "test:pet", cos("pet"));
				mib.applyCosmetic("tail", "test:tail", cos("tail"));
				mib.applyCosmetic("back", "test:back", cos("back"));
				c.gameSettings.thirdPersonView = 1;
				break;
			case 15:
				shot(c, "11-pet");
				c.gameSettings.thirdPersonView = 0;
				c.displayGuiScreen(new GuiIngameMenu());
				break;
			case 16: {
				shot(c, "12-pause");
				c.displayGuiScreen(null);
				restore();
				List<String> miss = new ArrayList<String>();
				for (String h : new String[] {"cape", "cape_on_player", "wings_drawn", "hat_drawn", "mask_drawn", "tall_hat_drawn", "model_hat_drawn", "pet_drawn", "tail_drawn",
						"back_drawn", "fairy_drawn", "aura_drawn", "hud", "cape_wave", "wings_flap"}) if (!Mib189.hooks.contains(h)) miss.add(h);
				System.out.println("[MIB-SMOKE] cosmetics " + miss.isEmpty() + (miss.isEmpty() ? "" : " " + miss));
				miss.clear();
				String id = pl.mibclient.mod.core.Theme.ID;
				if (pl.mibclient.mod.core.Theme.HALLOWEEN) miss.addAll(Arrays.asList("halloween_title", "halloween_pause"));
				else if (!id.isEmpty()) miss.addAll(Arrays.asList("holiday_title", "holiday_pause"));
				if ("primaaprilis".equals(id)) miss.add("logo_upside_down");
				if (!pl.mibclient.mod.core.Scenes.ID.isEmpty()) miss.add("scene_title");
				if (pl.mibclient.mod.core.Theme.HALLOWEEN || "boze".equals(id)) miss.add("holiday_buttons");
				miss.removeIf(Mib189.hooks::contains);
				System.out.println("[MIB-SMOKE] theme " + (id.isEmpty() ? "none " : id + " ") + miss.isEmpty() + (miss.isEmpty() ? "" : " " + miss));
				done(c);
				break;
			}
			default:
				break;
		}
	}

	private void tabCheck(Minecraft c) {
		Object tab = c.ingameGUI.getTabList();
		net.minecraft.client.network.NetworkPlayerInfo info = c.getNetHandler().getPlayerInfo(c.thePlayer.getUniqueID());
		if (!(tab instanceof Tab189.Tab) || info == null) return;
		Tab189.Tab t = (Tab189.Tab) tab;
		if (!t.getPlayerName(info).contains(Tab189.BADGE)) return;
		t.drawPing(120, 0, 0, info);
	}

	/** Moduły świata włączone na czas zrzutu 06b-world (stan gracza wraca w worldOff): noc z deszczem, ramki, napisy, promienie. */
	private final Map<String, Object[]> saved = new HashMap<String, Object[]>();
	private final List<Entity> spawned = new ArrayList<Entity>();
	private boolean vanillaHitbox, subtitlesBefore;
	private ScoreObjective testObjective;

	private void set(String id, Object... opts) {
		ModuleState st = mib.modules.state(id);
		Object[] old = new Object[opts.length + 1];
		old[0] = st.enabled(mib.modules.def(id).defaultOn);
		for (int i = 0; i < opts.length; i += 2) {
			old[i + 1] = opts[i];
			old[i + 2] = st.option((String) opts[i]);
			st.setOption((String) opts[i], opts[i + 1]);
		}
		st.setEnabled(true);
		saved.put(id, old);
	}

	private void worldOn(Minecraft c) {
		set("time_changer", "time", "night");
		set("weather_changer", "weather", "rain");
		set("hitbox", "color", 0xFFFF55FF);
		set("block_overlay");
		set("tnt_timer");
		set("item_despawn");
		set("loot_beams");
		set("player_overlay", "mobs", true);
		set("custom_fog");
		set("camera", "distance", 6);
		set("perspective", "hold", false);
		set("light_level");
		set("item_physic");
		set("inventory");
		set("dark_mode");
		set("viewmodel", "x", -10, "y", 6, "scale", 60);
		//#if MC >= 1.12
		set("subtitles", "scale", 150);
		subtitlesBefore = c.gameSettings.showSubtitles;
		c.gameSettings.showSubtitles = true;
		// elytra z peleryną MiB (Elytras: „Peleryna MiB na elytrze”) na zrzucie 06c-freelook
		set("elytras", "cape", true, "hide", false);
		c.thePlayer.inventory.armorInventory.set(2, new ItemStack(Items.ELYTRA));
		//#endif
		set("scoreboard", "hide", false, "scale", 150, "hide_numbers", true);
		set("title_tweaker", "scale", 50);
		set("color_saturation", "level", "gray");
		set("motion_blur");
		Scoreboard sb = c.theWorld.getScoreboard();
		testObjective = sb.addScoreObjective("mibtest", IScoreObjectiveCriteria.DUMMY);
		testObjective.setDisplayName("MiB Client");
		sb.setObjectiveInDisplaySlot(1, testObjective);
		sb.getValueFromObjective("Gracz", testObjective).setScorePoints(7);
		sb.getValueFromObjective("Serwer", testObjective).setScorePoints(3);
		c.ingameGUI.displayTitle(null, null, 5, 40, 5);
		c.ingameGUI.displayTitle("MiB", null, -1, -1, -1);
		c.ingameGUI.displayTitle(null, "Client " + net.minecraftforge.common.ForgeVersion.mcVersion, -1, -1, -1);
		set("uhc_overlay");
		set("emotes", "camera", false);
		set("waypoints", pl.mibclient.mod.core.modules.Waypoints.KEY, null);
		vanillaHitbox = c.getRenderManager().isDebugBoundingBox();
		c.getRenderManager().setDebugBoundingBox(true);
		EntityPlayerSP p = c.thePlayer;
		p.rotationPitch = p.prevRotationPitch = 35f;
		double yaw = Math.toRadians(p.rotationYaw), fx = -Math.sin(yaw), fz = Math.cos(yaw), sx = Math.cos(yaw), sz = Math.sin(yaw);
		World w = c.theWorld;
		EntityTNTPrimed tnt = new EntityTNTPrimed(w, p.posX + fx * 5 - sx * 1.5, p.posY, p.posZ + fz * 5 - sz * 1.5, null);
		tnt.fuse = 2000;
		EntityItem apple = new EntityItem(w, p.posX + fx * 4 + sx * 1.2, p.posY + 0.3, p.posZ + fz * 4 + sz * 1.2, new ItemStack(Items.golden_apple));
		EntityZombie z = new EntityZombie(w);
		z.setPosition(p.posX + fx * 7 + sx * 2.5, p.posY, p.posZ + fz * 7 + sz * 2.5);
		for (Entity e : new Entity[] {tnt, apple, z}) {
			w.spawnEntityInWorld(e);
			spawned.add(e);
		}
		// punkt 6 bloków przed graczem (jak klawisz N w tym miejscu)
		pl.mibclient.mod.core.modules.Waypoints.add(mib.modules.state("waypoints"), mib.worldKey(), mib.dimension(), (int) Math.floor(p.posX + fx * 6),
				(int) Math.floor(p.posY), (int) Math.floor(p.posZ + fz * 6), "MiB");
	}

	private void worldOff(Minecraft c) {
		//#if MC >= 1.12
		c.gameSettings.showSubtitles = subtitlesBefore;
		c.thePlayer.inventory.armorInventory.set(2, ItemStack.EMPTY);
		//#endif
		if (testObjective != null) c.theWorld.getScoreboard().removeObjective(testObjective);
		testObjective = null;
		for (Entity e : spawned) c.theWorld.removeEntity(e);
		spawned.clear();
		c.getRenderManager().setDebugBoundingBox(vanillaHitbox);
		restore();
		c.thePlayer.rotationPitch = c.thePlayer.prevRotationPitch = 0f;
	}

	/** Ustawienia modułów sprzed testu. */
	private void restore() {
		for (Map.Entry<String, Object[]> en : saved.entrySet()) {
			ModuleState st = mib.modules.state(en.getKey());
			Object[] old = en.getValue();
			st.setEnabled((Boolean) old[0]);
			for (int i = 1; i < old.length; i += 2) st.setOption((String) old[i], old[i + 1]);
		}
		saved.clear();
		mib.config.save();
	}

	private void done(Minecraft c) {
		System.out.println("[MIB-SMOKE] ok");
		step = 99;
		c.shutdown();
	}

	private static boolean classExists(String n) {
		try {
			Class.forName(n);
			return true;
		} catch (ClassNotFoundException e) {
			return false;
		}
	}

	private static byte[] cos(String name) {
		try {
			return Files.readAllBytes(Paths.get(System.getProperty("mib.smokecos", "."), name + ".png"));
		} catch (Exception e) {
			System.out.println("[MIB-SMOKE] brak obrazka " + name + ": " + e);
			return null;
		}
	}

	private static void shot(Minecraft c, String name) {
		ScreenShotHelper.saveScreenshot(c.mcDataDir, "mib-" + name + ".png", c.displayWidth, c.displayHeight, c.getFramebuffer());
		System.out.println("[MIB-SMOKE] shot " + name);
	}
}
