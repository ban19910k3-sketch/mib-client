package pl.mibclient.mod.forge;

import java.nio.ByteBuffer;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.ScaledResolution;
import net.minecraft.client.gui.inventory.GuiContainer;
import net.minecraft.client.renderer.GlStateManager;
import net.minecraft.client.renderer.Tessellator;
import net.minecraft.client.renderer.WorldRenderer;
import net.minecraft.client.renderer.texture.TextureUtil;
import net.minecraft.client.renderer.vertex.DefaultVertexFormats;
import net.minecraftforge.client.event.GuiScreenEvent;
import net.minecraftforge.fml.common.eventhandler.SubscribeEvent;
import org.lwjgl.opengl.GL11;

/**
 * Inventory na 1.8.9 (jak VanillaHud.noContainerDim w kopii Fabric): ekwipunek i skrzynie bez przyciemnienia gry w tle.
 * Przed narysowaniem okna mod kopiuje obraz gry (świat i HUD) do tekstury, a zaraz po przyciemnieniu tła (BackgroundDrawnEvent)
 * rysuje go z powrotem na cały ekran — okno z przedmiotami gra rysuje już na czystym obrazie.
 */
final class Screens189 {
	private final Mib189 mib;
	private int tex = -1, texW, texH;
	private boolean saved;

	Screens189(Mib189 mib) {
		this.mib = mib;
	}

	@SubscribeEvent
	public void onDrawPre(GuiScreenEvent.DrawScreenEvent.Pre e) {
		saved = false;
		Minecraft c = Minecraft.getMinecraft();
		if (!(e.gui instanceof GuiContainer) || c.theWorld == null || !mib.modules.isOn("inventory")) return;
		int w = c.displayWidth, h = c.displayHeight;
		if (tex < 0) tex = TextureUtil.glGenTextures();
		GlStateManager.bindTexture(tex);
		if (w != texW || h != texH) {
			GL11.glTexParameteri(GL11.GL_TEXTURE_2D, GL11.GL_TEXTURE_MIN_FILTER, GL11.GL_NEAREST);
			GL11.glTexParameteri(GL11.GL_TEXTURE_2D, GL11.GL_TEXTURE_MAG_FILTER, GL11.GL_NEAREST);
			GL11.glTexImage2D(GL11.GL_TEXTURE_2D, 0, GL11.GL_RGBA8, w, h, 0, GL11.GL_RGBA, GL11.GL_UNSIGNED_BYTE, (ByteBuffer) null);
			texW = w;
			texH = h;
		}
		GL11.glCopyTexSubImage2D(GL11.GL_TEXTURE_2D, 0, 0, 0, 0, 0, w, h);
		saved = true;
	}

	@SubscribeEvent
	public void onBackground(GuiScreenEvent.BackgroundDrawnEvent e) {
		if (!saved) return;
		saved = false;
		Minecraft c = Minecraft.getMinecraft();
		ScaledResolution sr = new ScaledResolution(c);
		double sw = sr.getScaledWidth_double(), sh = sr.getScaledHeight_double();
		GlStateManager.enableTexture2D();
		GlStateManager.disableBlend();
		GlStateManager.disableAlpha();
		GlStateManager.color(1f, 1f, 1f, 1f);
		GlStateManager.bindTexture(tex);
		Tessellator t = Tessellator.getInstance();
		WorldRenderer wr = t.getWorldRenderer();
		// tekstura z obrazu gry ma początek w lewym dolnym rogu
		wr.begin(GL11.GL_QUADS, DefaultVertexFormats.POSITION_TEX);
		wr.pos(0, sh, 0).tex(0, 0).endVertex();
		wr.pos(sw, sh, 0).tex(1, 0).endVertex();
		wr.pos(sw, 0, 0).tex(1, 1).endVertex();
		wr.pos(0, 0, 0).tex(0, 1).endVertex();
		t.draw();
		GlStateManager.enableAlpha();
		Mib189.hooks.add("inventory");
	}
}
