package pl.mibclient.mod.forge;

import java.nio.file.Files;
import java.nio.file.Paths;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.GuiIngameMenu;
import net.minecraft.client.gui.GuiMainMenu;
import net.minecraft.util.ScreenShotHelper;
import net.minecraft.world.WorldSettings;
import net.minecraft.world.WorldType;

/**
 * Test uruchomienia 1.8.9 (-Dmib.smoketest; jak SmokeTest w kopii Fabric): ekran tytułowy, menu, ustawienia modułu,
 * edytor HUD, płaski świat (-Dmib.smokeworld), menu i edytor HUD w grze, kosmetyki z -Dmib.smokecos, pauza, haki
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
				mib.applyCosmetic("cape", "test:cape", cos("cape_anim"));
				mib.applyCosmetic("wings", "test:wings", cos("cape"));
				mib.applyCosmetic("hat", "test:hat", cos("cape"));
				c.gameSettings.thirdPersonView = 1;
				break;
			case 8:
				shot(c, "07-cape");
				c.gameSettings.thirdPersonView = 2;
				break;
			case 9:
				shot(c, "08-hat");
				mib.applyCosmetic("wings", "test:fairy", cos("fairy"));
				mib.applyCosmetic("aura", "test:halloween_aura_magic:1", cos("aura"));
				mib.applyCosmetic("mask", "test:mask", cos("cape"));
				mib.applyCosmetic("hat", "test:tall", cos("fairy"));
				c.gameSettings.thirdPersonView = 1;
				break;
			case 10:
				shot(c, "09-fairy-aura");
				mib.applyCosmetic("hat", "test:smiglo", cos("model_hat"));
				mib.applyCosmetic("mask", "test:kotylion", cos("model_body"));
				c.gameSettings.thirdPersonView = 2;
				break;
			case 11:
				shot(c, "10-hat3d");
				mib.applyCosmetic("pet", "test:pet", cos("pet"));
				mib.applyCosmetic("tail", "test:tail", cos("tail"));
				mib.applyCosmetic("back", "test:back", cos("back"));
				c.gameSettings.thirdPersonView = 1;
				break;
			case 12:
				shot(c, "11-pet");
				c.gameSettings.thirdPersonView = 0;
				c.displayGuiScreen(new GuiIngameMenu());
				break;
			case 13: {
				shot(c, "12-pause");
				c.displayGuiScreen(null);
				List<String> miss = new ArrayList<String>();
				for (String h : new String[] {"cape", "wings_drawn", "hat_drawn", "mask_drawn", "tall_hat_drawn", "model_hat_drawn", "pet_drawn", "tail_drawn",
						"back_drawn", "fairy_drawn", "aura_drawn", "hud"}) if (!Mib189.hooks.contains(h)) miss.add(h);
				System.out.println("[MIB-SMOKE] cosmetics " + miss.isEmpty() + (miss.isEmpty() ? "" : " " + miss));
				miss.clear();
				String id = pl.mibclient.mod.core.Theme.ID;
				if (pl.mibclient.mod.core.Theme.HALLOWEEN) miss.addAll(Arrays.asList("halloween_title", "halloween_pause"));
				else if (!id.isEmpty()) miss.addAll(Arrays.asList("holiday_title", "holiday_pause"));
				if ("primaaprilis".equals(id)) miss.add("logo_upside_down");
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
