package pl.mibclient.mod.forge;

import java.io.IOException;
import java.lang.reflect.Field;
import java.util.List;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.GuiButton;
import net.minecraft.client.gui.GuiIngameMenu;
import net.minecraft.client.gui.GuiMainMenu;
import net.minecraft.client.gui.GuiOptionButton;
import net.minecraft.client.gui.GuiScreen;
import net.minecraft.util.ResourceLocation;
import net.minecraftforge.client.event.GuiOpenEvent;
import net.minecraftforge.client.event.GuiScreenEvent;
import net.minecraftforge.common.MinecraftForge;
import net.minecraftforge.fml.common.eventhandler.SubscribeEvent;
import net.minecraftforge.fml.relauncher.ReflectionHelper;
import pl.mibclient.mod.core.Halloween;
import pl.mibclient.mod.core.Holidays;
import pl.mibclient.mod.core.Scenes;
import pl.mibclient.mod.core.Theme;

/**
 * Logo MiB i motywy świąteczne na 1.8.9 (to samo co Logo, TitleScreenMixin i paczki przycisków w kopii Fabric):
 * ekran tytułowy — logo Minecrafta przezroczyste (assets/minecraft/textures/gui/title/minecraft.png w modzie), bez
 * żółtego napisu, logo MiB nad przyciskami, ozdoby święta i zmrok Halloween; menu pauzy — PauseMenu189 bez napisu
 * „Menu gry”, z logo i ozdobami; przyciski gry w Halloween i Boże Narodzenie z arkuszy legacy/<święto>/widgets.png
 * (ten sam układ co widgets.png 1.8.9) dorysowane na przyciskach gry.
 */
final class Theme189 {
	private static final ResourceLocation LOGO = new ResourceLocation("mibclient", Theme.HALLOWEEN ? "textures/gui/logo_halloween.png" : "textures/gui/logo.png");
	private static final float RATIO = 1126f / 157f;
	private static final Field SPLASH = ReflectionHelper.findField(GuiMainMenu.class, "splashText", "field_73975_c");
	private static final Field BUTTONS = ReflectionHelper.findField(GuiScreen.class, "buttonList", "field_146292_n");
	private static final Field HEIGHT = ReflectionHelper.findField(GuiButton.class, "height", "field_146121_g");
	/** Przyciski święta albo null. */
	private static final ResourceLocation BUTTON_SHEET = Theme.ID.isEmpty() ? null
			: new ResourceLocation("mibclient", "textures/gui/legacy/" + Theme.ID + "/widgets.png");

	private final Mib189 mib;

	private Theme189(Mib189 mib) {
		this.mib = mib;
	}

	static void register(Mib189 mib) {
		MinecraftForge.EVENT_BUS.register(new Theme189(mib));
	}

	/** Menu pauzy gry podmieniane na PauseMenu189 (te same przyciski, zamiast napisu logo MiB). */
	@SubscribeEvent
	public void onOpen(GuiOpenEvent e) {
		if (e.gui != null && e.gui.getClass() == GuiIngameMenu.class) e.gui = new PauseMenu189();
	}

	@SubscribeEvent
	public void onInit(GuiScreenEvent.InitGuiEvent.Post e) {
		if (e.gui instanceof GuiMainMenu) {
			try {
				SPLASH.set(e.gui, "");
			} catch (IllegalAccessException ex) {
				// napis zostaje
			}
		}
	}

	@SubscribeEvent
	public void onDraw(GuiScreenEvent.DrawScreenEvent.Post e) {
		GuiScreen s = e.gui;
		ForgeCanvas c = new ForgeCanvas(Minecraft.getMinecraft());
		if (s instanceof GuiMainMenu) {
			Scenes.title = scene(s, c, e.mouseX, e.mouseY, e.renderPartialTicks);
			if (Theme.HALLOWEEN && !Scenes.title) {
				Mib189.hooks.add("halloween_dusk");
				Halloween.dusk(c, s.width, s.height);
			}
			if (!Theme.ID.isEmpty()) {
				Mib189.hooks.add((Theme.HALLOWEEN ? "halloween" : "holiday") + "_title");
				Holidays.screen(Theme.ID, c, s.width, s.height, System.currentTimeMillis(), true);
			}
			int top = top(s);
			draw(fit(s.width, 10, (top == Integer.MAX_VALUE ? s.height / 4 + 48 : top) - 8, 56));
			Mib189.hooks.add("title-logo");
		}
		if (BUTTON_SHEET != null) themedButtons(s, e.mouseX, e.mouseY);
	}

	private static ResourceLocation scene;
	private static int sceneW, sceneH, seenW, seenH;
	private static long changedAt;
	private static boolean sceneFailed;

	/**
	 * Scena motywu (od 1.3.0, Scenes) na ekranie tytułowym. Forge daje zdarzenie dopiero po narysowaniu całego ekranu, więc
	 * przyciski i napis o prawach autorskich rysują się na niej jeszcze raz.
	 */
	private static boolean scene(GuiScreen s, ForgeCanvas c, int mouseX, int mouseY, float partialTicks) {
		Minecraft mc = Minecraft.getMinecraft();
		if (Scenes.ID.isEmpty() || sceneFailed) return false;
		int w = mc.displayWidth, h = mc.displayHeight;
		if (w != seenW || h != seenH) {
			seenW = w;
			seenH = h;
			changedAt = System.currentTimeMillis();
		}
		if (w > 0 && h > 0 && (scene == null || (w != sceneW || h != sceneH) && System.currentTimeMillis() - changedAt > 300)) {
			ResourceLocation next = load(Scenes.file(Mib189.mibDir, false), w, h);
			if (next == null) {
				sceneFailed = true;
				return false;
			}
			if (scene != null) Mib189.release(new ResourceLocation[] {scene});
			scene = next;
			sceneW = w;
			sceneH = h;
		}
		if (scene == null) return false;
		ForgeCanvas.blit(scene, 0, 0, 0, 0, s.width, s.height, 1, 1, 1, 1, 0xFFFFFFFF);
		// gra pomija kolory o przezroczystości do 0,1 — przyciemnienie kończyłoby się ostrą linią
		net.minecraft.client.renderer.GlStateManager.disableAlpha();
		Scenes.shade(c, s.width, s.height);
		net.minecraft.client.renderer.GlStateManager.enableAlpha();
		String rights = "Copyright Mojang AB. Do not distribute!";
		mc.fontRendererObj.drawStringWithShadow(rights, s.width - mc.fontRendererObj.getStringWidth(rights) - 2, s.height - 10, 0xFFFFFFFF);
		for (GuiButton b : buttons(s)) b.drawButton(mc, mouseX, mouseY);
		Mib189.hooks.add("scene_title");
		return true;
	}

	private static ResourceLocation load(java.io.File file, int w, int h) {
		if (!file.isFile()) return null;
		try {
			java.awt.image.BufferedImage img = javax.imageio.ImageIO.read(file), out = new java.awt.image.BufferedImage(w, h, java.awt.image.BufferedImage.TYPE_INT_ARGB);
			int[] r = Scenes.crop(img.getWidth(), img.getHeight(), w, h);
			java.awt.Graphics2D g = out.createGraphics();
			g.setRenderingHint(java.awt.RenderingHints.KEY_INTERPOLATION, java.awt.RenderingHints.VALUE_INTERPOLATION_BICUBIC);
			g.drawImage(img, 0, 0, w, h, r[0], r[1], r[0] + r[2], r[1] + r[3], null);
			g.dispose();
			return Mib189.register("scene", out);
		} catch (Exception e) {
			return null;
		}
	}

	/** Górna krawędź dużych przycisków (bez małych ikon w rogach). */
	private static int top(GuiScreen s) {
		int top = Integer.MAX_VALUE;
		for (GuiButton b : buttons(s)) if (b.visible && b.getButtonWidth() >= 90) top = Math.min(top, b.yPosition);
		return top;
	}

	@SuppressWarnings("unchecked")
	private static List<GuiButton> buttons(GuiScreen s) {
		try {
			return (List<GuiButton>) BUTTONS.get(s);
		} catch (IllegalAccessException e) {
			return java.util.Collections.emptyList();
		}
	}

	/** Logo między y0 a y1 (wyśrodkowane), najwyżej maxH wysokości: {x, y, w, h} — jak Logo.fit w kopii Fabric. */
	static int[] fit(int screenWidth, int y0, int y1, int maxH) {
		int h = Math.max(8, Math.min(maxH, y1 - y0));
		int w = Math.round(h * RATIO);
		if (w > screenWidth - 16) {
			w = Math.max(16, screenWidth - 16);
			h = Math.round(w / RATIO);
		}
		return new int[] {(screenWidth - w) / 2, y0 + Math.max(0, (y1 - y0 - h) / 2), w, h};
	}

	static void draw(int[] box) {
		Mib189.hooks.add("logo");
		if ("primaaprilis".equals(Theme.ID)) {
			// Prima Aprilis: logo do góry nogami (jak w kopii Fabric)
			Mib189.hooks.add("logo_upside_down");
			ForgeCanvas.blit(LOGO, box[0], box[1], 0, 1, box[2], box[3], 1, -1, 1, 1, 0xFFFFFFFF);
			return;
		}
		ForgeCanvas.blit(LOGO, box[0], box[1], 0, 0, box[2], box[3], 1, 1, 1, 1, 0xFFFFFFFF);
	}

	/** Przyciski gry w kolorach święta: obrazek z arkusza moda w miejscu przycisku i napis jak w grze. */
	private static void themedButtons(GuiScreen s, int mx, int my) {
		Minecraft mc = Minecraft.getMinecraft();
		boolean any = false;
		for (GuiButton b : buttons(s)) {
			if (!b.visible || b.getClass() != GuiButton.class && b.getClass() != GuiOptionButton.class) continue;
			int w = b.getButtonWidth(), h;
			try {
				h = HEIGHT.getInt(b);
			} catch (IllegalAccessException e) {
				continue;
			}
			boolean hover = mx >= b.xPosition && my >= b.yPosition && mx < b.xPosition + w && my < b.yPosition + h;
			int state = !b.enabled ? 0 : hover ? 2 : 1;
			ForgeCanvas.blit(BUTTON_SHEET, b.xPosition, b.yPosition, 0, 46 + state * 20, w / 2, h, w / 2, h, 256, 256, 0xFFFFFFFF);
			ForgeCanvas.blit(BUTTON_SHEET, b.xPosition + w / 2, b.yPosition, 200 - w / 2, 46 + state * 20, w / 2, h, w / 2, h, 256, 256, 0xFFFFFFFF);
			int color = !b.enabled ? 0xA0A0A0 : hover ? 0xFFFFA0 : 0xE0E0E0;
			s.drawCenteredString(mc.fontRendererObj, b.displayString, b.xPosition + w / 2, b.yPosition + (h - 8) / 2, color);
			any = true;
		}
		if (any) Mib189.hooks.add("holiday_buttons");
	}

	/** Menu pauzy z logo MiB zamiast napisu „Menu gry” i z ozdobami święta. */
	static final class PauseMenu189 extends GuiIngameMenu {
		@Override
		public void drawScreen(int mouseX, int mouseY, float partialTicks) {
			drawDefaultBackground();
			ForgeCanvas c = new ForgeCanvas(mc);
			int top = top(this), px = new net.minecraft.client.gui.ScaledResolution(mc).getScaleFactor();
			if (!Theme.ID.isEmpty() && top != Integer.MAX_VALUE) {
				Mib189.hooks.add((Theme.HALLOWEEN ? "halloween" : "holiday") + "_pause");
				pl.mibclient.mod.core.Festive.pause(Theme.ID, c, width, height, px, top, System.currentTimeMillis());
			}
			if (top != Integer.MAX_VALUE) draw(fit(width, Math.max(4, pl.mibclient.mod.core.Festive.pauseTop(Theme.ID, height, px, top)), top - 6, 44));
			for (GuiButton b : buttons(this)) b.drawButton(mc, mouseX, mouseY);
		}

		@Override
		protected void actionPerformed(GuiButton button) throws IOException {
			super.actionPerformed(button);
		}
	}
}
