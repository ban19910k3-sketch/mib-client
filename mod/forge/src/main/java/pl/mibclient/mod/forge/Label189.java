package pl.mibclient.mod.forge;

import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.FontRenderer;
import net.minecraft.client.renderer.GlStateManager;
import net.minecraft.client.renderer.OpenGlHelper;
import net.minecraft.client.renderer.Tessellator;
import net.minecraft.client.renderer.WorldRenderer;
import net.minecraft.client.renderer.entity.RenderManager;
import net.minecraft.client.renderer.vertex.DefaultVertexFormats;
import net.minecraft.util.ResourceLocation;
import org.lwjgl.opengl.GL11;

/**
 * Napisy nad istotami w świecie na 1.8.9, rysowane tak jak napis z nickiem w grze (Render.renderLivingLabel): obrócone do
 * kamery, z ciemnym tłem, raz półprzezroczyście przez ściany i raz normalnie. Opcjonalnie ikonka przed napisem (logo MiB).
 */
final class Label189 {
	/** Wysokość ikonki = wysokość liter; szerokości: logo MiB 12, ikonka party 9 (jak w czcionce mibclient:badge). */
	static final ResourceLocation BADGE = new ResourceLocation("mibclient", "textures/font/badge.png");
	static final ResourceLocation PARTY = new ResourceLocation("mibclient", "textures/font/party.png");
	private static final int[] MC = {0x000000, 0x0000AA, 0x00AA00, 0x00AAAA, 0xAA0000, 0xAA00AA, 0xFFAA00, 0xAAAAAA, 0x555555, 0x5555FF, 0x55FF55,
			0x55FFFF, 0xFF5555, 0xFF55FF, 0xFFFF55, 0xFFFFFF};

	private Label189() {
	}

	/** Skala napisu nad istotą jak w grze: 1.8.9 — 0,0267, od 1.12 — 0,025 bloku na piksel. */
	//#if MC >= 1.12
	static final float SCALE = 0.025f;
	//#else
	static final float SCALE = 0.016666668f * 1.6f;
	//#endif

	/** Pochylenie napisu do kamery; od 1.12 w widoku z przodu (F5 dwa razy) odwrócone jak w grze. */
	private static float pitch(Minecraft c) {
		float x = c.getRenderManager().playerViewX;
		//#if MC >= 1.12
		if (c.gameSettings.thirdPersonView == 2) x = -x;
		//#endif
		return x;
	}

	/** Kod koloru gry (§x) najbliższy kolorowi RGB — napisy 1.8.9 znają tylko 16 kolorów. */
	static String code(int rgb) {
		int best = 15;
		long bestD = Long.MAX_VALUE;
		for (int i = 0; i < MC.length; i++) {
			int dr = ((rgb >> 16) & 0xFF) - ((MC[i] >> 16) & 0xFF), dg = ((rgb >> 8) & 0xFF) - ((MC[i] >> 8) & 0xFF), db = (rgb & 0xFF) - (MC[i] & 0xFF);
			long d = (long) dr * dr + (long) dg * dg + (long) db * db;
			if (d < bestD) {
				bestD = d;
				best = i;
			}
		}
		return "§" + "0123456789abcdef".charAt(best);
	}

	/**
	 * Napis nad punktem (x, y, z) względem kamery, na wysokości top (nad stopami istoty); icons — ikonki przed napisem
	 * (każda: tekstura, szerokość), wliczone w środek napisu.
	 */
	static void draw(String text, double x, double y, double z, float top, boolean sneaking, Object[] icons) {
		Minecraft c = Minecraft.getMinecraft();
		RenderManager rm = c.getRenderManager();
		FontRenderer f = c.fontRendererObj;
		int iconW = 0;
		if (icons != null) for (int i = 1; i < icons.length; i += 2) iconW += (Integer) icons[i] + 1;
		int w = f.getStringWidth(text) + iconW, half = w / 2;
		float s = SCALE;
		GlStateManager.pushMatrix();
		GlStateManager.translate((float) x, (float) y + top, (float) z);
		GL11.glNormal3f(0f, 1f, 0f);
		GlStateManager.rotate(-rm.playerViewY, 0f, 1f, 0f);
		GlStateManager.rotate(pitch(c), 1f, 0f, 0f);
		GlStateManager.scale(-s, -s, s);
		if (sneaking) GlStateManager.translate(0f, 0.25f / SCALE, 0f);
		OpenGlHelper.setLightmapTextureCoords(OpenGlHelper.lightmapTexUnit, 240f, 240f);
		GlStateManager.disableLighting();
		GlStateManager.depthMask(false);
		if (!sneaking) GlStateManager.disableDepth();
		GlStateManager.enableBlend();
		GlStateManager.tryBlendFuncSeparate(770, 771, 1, 0);
		GlStateManager.disableTexture2D();
		Tessellator t = Tessellator.getInstance();
		WorldRenderer wr = t.getWorldRenderer();
		wr.begin(GL11.GL_QUADS, DefaultVertexFormats.POSITION_COLOR);
		wr.pos(-half - 1, -1, 0).color(0f, 0f, 0f, 0.25f).endVertex();
		wr.pos(-half - 1, 8, 0).color(0f, 0f, 0f, 0.25f).endVertex();
		wr.pos(half + 1, 8, 0).color(0f, 0f, 0f, 0.25f).endVertex();
		wr.pos(half + 1, -1, 0).color(0f, 0f, 0f, 0.25f).endVertex();
		t.draw();
		GlStateManager.enableTexture2D();
		// półprzezroczyście (widać przez ściany), potem normalnie z głębią; skradanie: tylko półprzezroczyście
		pass(f, text, -half, icons, 0x20FFFFFF);
		if (!sneaking) {
			GlStateManager.enableDepth();
			GlStateManager.depthMask(true);
			pass(f, text, -half, icons, 0xFFFFFFFF);
		} else GlStateManager.depthMask(true);
		GlStateManager.enableDepth();
		GlStateManager.enableLighting();
		GlStateManager.disableBlend();
		GlStateManager.color(1f, 1f, 1f, 1f);
		GlStateManager.popMatrix();
	}

	private static void pass(FontRenderer f, String text, int x, Object[] icons, int argb) {
		if (icons != null) {
			for (int i = 0; i < icons.length; i += 2) {
				int iw = (Integer) icons[i + 1];
				ForgeCanvas.blit((ResourceLocation) icons[i], x, 0, 0, 0, iw, 8, 1, 1, 1, 1, argb);
				x += iw + 1;
			}
			GlStateManager.enableBlend();
		}
		f.drawString(text, x, 0, argb);
	}

	/** Same ikonki w miejscu odstępu przed napisem gry (napis rysuje gra; x — lewa krawędź ikonek w jednostkach napisu). */
	static void iconsAt(double x, double y, double z, float top, boolean sneaking, int left, Object[] icons) {
		Minecraft c = Minecraft.getMinecraft();
		RenderManager rm = c.getRenderManager();
		float s = SCALE;
		GlStateManager.pushMatrix();
		GlStateManager.translate((float) x, (float) y + top, (float) z);
		GL11.glNormal3f(0f, 1f, 0f);
		GlStateManager.rotate(-rm.playerViewY, 0f, 1f, 0f);
		GlStateManager.rotate(pitch(c), 1f, 0f, 0f);
		GlStateManager.scale(-s, -s, s);
		if (sneaking) GlStateManager.translate(0f, 0.25f / SCALE, 0f);
		GlStateManager.disableLighting();
		GlStateManager.depthMask(false);
		if (!sneaking) GlStateManager.disableDepth();
		int px = left;
		for (int i = 0; i < icons.length; i += 2) {
			int iw = (Integer) icons[i + 1];
			ForgeCanvas.blit((ResourceLocation) icons[i], px, 0, 0, 0, iw, 8, 1, 1, 1, 1, 0x20FFFFFF);
			px += iw + 1;
		}
		if (!sneaking) {
			GlStateManager.enableDepth();
			GlStateManager.depthMask(true);
			px = left;
			for (int i = 0; i < icons.length; i += 2) {
				int iw = (Integer) icons[i + 1];
				ForgeCanvas.blit((ResourceLocation) icons[i], px, 0, 0, 0, iw, 8, 1, 1, 1, 1, 0xFFFFFFFF);
				px += iw + 1;
			}
		}
		GlStateManager.depthMask(true);
		GlStateManager.enableDepth();
		GlStateManager.enableLighting();
		GlStateManager.disableBlend();
		GlStateManager.color(1f, 1f, 1f, 1f);
		GlStateManager.popMatrix();
	}
}
