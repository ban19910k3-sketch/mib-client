//#if MC < 1.20
package pl.mibclient.mod.fabric.compat;

import com.mojang.blaze3d.systems.RenderSystem;
import com.mojang.blaze3d.vertex.PoseStack;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.Font;
import net.minecraft.client.gui.GuiComponent;
import net.minecraft.network.chat.Component;
import net.minecraft.resources.ResourceLocation;
import net.minecraft.util.FormattedCharSequence;
import net.minecraft.world.item.ItemStack;

/**
 * Do 1.19.4 gra rysuje interfejs metodami GuiComponent z PoseStack — ta klasa ma te metody GuiGraphics z 1.20, których
 * używa adapter (słowo MibGraphics to w kodzie GuiGraphics od 1.20, a tu ta klasa), więc reszta kodu jest wspólna.
 */
public final class MibGraphics {
	private final PoseStack pose;

	public MibGraphics(PoseStack pose) {
		this.pose = pose;
	}

	public PoseStack pose() {
		return pose;
	}

	public int guiWidth() {
		return Minecraft.getInstance().getWindow().getGuiScaledWidth();
	}

	public int guiHeight() {
		return Minecraft.getInstance().getWindow().getGuiScaledHeight();
	}

	public void fill(int x1, int y1, int x2, int y2, int color) {
		GuiComponent.fill(pose, x1, y1, x2, y2, color);
	}

	public void setColor(float r, float g, float b, float a) {
		RenderSystem.setShaderColor(r, g, b, a);
	}

	//#if MC < 1.19.4
	/** Do 1.19.3 gra pamięta tylko ostatnie wycięcie: zagnieżdżone (podgląd w siatce menu) przecinamy i przywracamy sami. */
	private static final java.util.ArrayDeque<int[]> CLIPS = new java.util.ArrayDeque<int[]>();

	public void enableScissor(int x1, int y1, int x2, int y2) {
		int[] top = CLIPS.peek();
		int[] r = top == null ? new int[] {x1, y1, x2, y2}
				: new int[] {Math.max(x1, top[0]), Math.max(y1, top[1]), Math.min(x2, top[2]), Math.min(y2, top[3])};
		r[2] = Math.max(r[0], r[2]);
		r[3] = Math.max(r[1], r[3]);
		CLIPS.push(r);
		clip(r[0], r[1], r[2], r[3]);
	}

	public void disableScissor() {
		CLIPS.poll();
		int[] top = CLIPS.peek();
		if (top == null) unclip();
		else clip(top[0], top[1], top[2], top[3]);
	}
	//#else
	public void enableScissor(int x1, int y1, int x2, int y2) {
		clip(x1, y1, x2, y2);
	}

	public void disableScissor() {
		unclip();
	}
	//#endif

	private static void clip(int x1, int y1, int x2, int y2) {
		//#if MC >= 1.19.1
		GuiComponent.enableScissor(x1, y1, x2, y2);
		//#else
		// do 1.19 tylko RenderSystem: piksele okna, początek w lewym dolnym rogu (jak GuiComponent.enableScissor z 1.19.1)
		com.mojang.blaze3d.platform.Window win = Minecraft.getInstance().getWindow();
		double k = win.getGuiScale();
		RenderSystem.enableScissor((int) (x1 * k), (int) (win.getHeight() - y2 * k), Math.max(0, (int) ((x2 - x1) * k)), Math.max(0, (int) ((y2 - y1) * k)));
		//#endif
	}

	private static void unclip() {
		//#if MC >= 1.19.1
		GuiComponent.disableScissor();
		//#else
		RenderSystem.disableScissor();
		//#endif
	}

	public void blit(ResourceLocation tex, int x, int y, int u, int v, int w, int h) {
		RenderSystem.setShaderTexture(0, tex);
		GuiComponent.blit(pose, x, y, 0, (float) u, (float) v, w, h, 256, 256);
	}

	public void blit(ResourceLocation tex, int x, int y, float u, float v, int w, int h, int texW, int texH) {
		RenderSystem.setShaderTexture(0, tex);
		GuiComponent.blit(pose, x, y, u, v, w, h, texW, texH);
	}

	public void blit(ResourceLocation tex, int x, int y, int w, int h, float u, float v, int uw, int vh, int texW, int texH) {
		RenderSystem.setShaderTexture(0, tex);
		GuiComponent.blit(pose, x, y, w, h, u, v, uw, vh, texW, texH);
	}

	public void blit(int x, int y, int z, int w, int h, net.minecraft.client.renderer.texture.TextureAtlasSprite sprite) {
		//#if MC >= 1.19.3
		RenderSystem.setShaderTexture(0, sprite.atlasLocation());
		//#else
		RenderSystem.setShaderTexture(0, sprite.atlas().location());
		//#endif
		GuiComponent.blit(pose, x, y, z, w, h, sprite);
	}

	public int drawString(Font font, String text, int x, int y, int color) {
		return drawString(font, text, x, y, color, true);
	}

	public int drawString(Font font, String text, int x, int y, int color, boolean shadow) {
		if (text == null) return 0;
		return shadow ? font.drawShadow(pose, text, x, y, color) : font.draw(pose, text, x, y, color);
	}

	public int drawString(Font font, Component text, int x, int y, int color, boolean shadow) {
		return shadow ? font.drawShadow(pose, text, x, y, color) : font.draw(pose, text, x, y, color);
	}

	public int drawString(Font font, FormattedCharSequence text, int x, int y, int color, boolean shadow) {
		return shadow ? font.drawShadow(pose, text, x, y, color) : font.draw(pose, text, x, y, color);
	}

	//#if MC >= 1.19.4
	public void renderItem(ItemStack stack, int x, int y) {
		Minecraft.getInstance().getItemRenderer().renderAndDecorateItem(pose, stack, x, y);
	}

	public void renderItemDecorations(Font font, ItemStack stack, int x, int y) {
		Minecraft.getInstance().getItemRenderer().renderGuiItemDecorations(pose, font, stack, x, y);
	}

	public void renderItemDecorations(Font font, ItemStack stack, int x, int y, String text) {
		Minecraft.getInstance().getItemRenderer().renderGuiItemDecorations(pose, font, stack, x, y, text);
	}
	//#else
	// do 1.19.3 przedmioty rysują się na macierzy RenderSystem, nie na PoseStack — przesunięcie i skala menu przez modelView
	public void renderItem(ItemStack stack, int x, int y) {
		modelView(() -> Minecraft.getInstance().getItemRenderer().renderAndDecorateItem(stack, x, y));
	}

	public void renderItemDecorations(Font font, ItemStack stack, int x, int y) {
		modelView(() -> Minecraft.getInstance().getItemRenderer().renderGuiItemDecorations(font, stack, x, y));
	}

	public void renderItemDecorations(Font font, ItemStack stack, int x, int y, String text) {
		modelView(() -> Minecraft.getInstance().getItemRenderer().renderGuiItemDecorations(font, stack, x, y, text));
	}
	//#endif

	/** Rysowanie, które gra robi na macierzy RenderSystem (do 1.19.3 przedmioty i postać): z przekształceniem tego PoseStack. */
	public void modelView(Runnable draw) {
		//#if MC >= 1.17
		PoseStack mv = RenderSystem.getModelViewStack();
		mv.pushPose();
		mv.mulPoseMatrix(pose.last().pose());
		RenderSystem.applyModelViewMatrix();
		try {
			draw.run();
		} finally {
			mv.popPose();
			RenderSystem.applyModelViewMatrix();
		}
		//#else
		// 1.16.5: macierz stałego potoku OpenGL
		RenderSystem.pushMatrix();
		RenderSystem.multMatrix(pose.last().pose());
		try {
			draw.run();
		} finally {
			RenderSystem.popMatrix();
		}
		//#endif
	}
}
//#endif
