package pl.mibclient.mod.forge;

import java.util.ArrayDeque;
import net.minecraft.client.Minecraft;
import net.minecraft.client.entity.EntityPlayerSP;
import net.minecraft.client.gui.FontRenderer;
import net.minecraft.client.gui.Gui;
import net.minecraft.client.gui.ScaledResolution;
import net.minecraft.client.renderer.GlStateManager;
import net.minecraft.client.renderer.OpenGlHelper;
import net.minecraft.client.renderer.RenderHelper;
import net.minecraft.client.renderer.Tessellator;
import net.minecraft.client.renderer.WorldRenderer;
import net.minecraft.client.renderer.entity.RenderManager;
import net.minecraft.client.renderer.vertex.DefaultVertexFormats;
import net.minecraft.item.ItemStack;
import net.minecraft.potion.Potion;
import net.minecraft.util.ResourceLocation;
import org.lwjgl.opengl.GL11;
import pl.mibclient.mod.core.Canvas;

/** Canvas części wspólnej na rysowaniu GUI gry 1.8.9 (GL 1.x przez GlStateManager i Tessellator). */
public final class ForgeCanvas implements Canvas {
	private static final ResourceLocation INVENTORY = new ResourceLocation("textures/gui/container/inventory.png");
	private final Minecraft mc;
	private final FontRenderer font;
	private int face = GAME;
	/** Przekształcenie z push(): punkt (x, y) leży na ekranie GUI w (tx + s·x, ty + s·y). */
	private float s = 1, tx, ty;
	private final ArrayDeque<float[]> stack = new ArrayDeque<float[]>();
	/** Otwarte nożyczki (prostokąty w jednostkach GUI ekranu, już przecięte z poprzednimi). */
	private final ArrayDeque<float[]> clips = new ArrayDeque<float[]>();

	public ForgeCanvas(Minecraft mc) {
		this.mc = mc;
		this.font = mc.fontRendererObj;
	}

	@Override
	public void fill(int x1, int y1, int x2, int y2, int argb) {
		Gui.drawRect(x1, y1, x2, y2, argb);
	}

	@Override
	public void font(int f) {
		face = f >= 0 && f <= TITLE ? f : GAME;
	}

	@Override
	public int font() {
		return face;
	}

	@Override
	public void text(String str, int x, int y, int argb, boolean shadow) {
		SmoothFont f = SmoothFont.of(face);
		if (f != null) {
			f.draw(str, x, y, argb);
			return;
		}
		// czcionka gry: przezroczystość poniżej ~2% gra traktuje jak pełną — prawie niewidoczny napis pomijamy
		if ((argb >>> 24) < 5) return;
		GlStateManager.enableBlend();
		font.drawString(str, x, y, argb, shadow);
		GlStateManager.color(1f, 1f, 1f, 1f);
	}

	@Override
	public int textWidth(String str) {
		SmoothFont f = SmoothFont.of(face);
		return f != null ? f.width(str) : font.getStringWidth(str);
	}

	@Override
	public int lineHeight() {
		return 9;
	}

	@Override
	public void push(float scale, int ox, int oy) {
		stack.push(new float[] {s, tx, ty});
		tx = tx + s * ox - s * scale * ox;
		ty = ty + s * oy - s * scale * oy;
		s *= scale;
		GlStateManager.pushMatrix();
		GlStateManager.translate(ox, oy, 0);
		GlStateManager.scale(scale, scale, 1);
		GlStateManager.translate(-ox, -oy, 0);
	}

	@Override
	public void pop() {
		GlStateManager.popMatrix();
		float[] p = stack.poll();
		if (p != null) {
			s = p[0];
			tx = p[1];
			ty = p[2];
		}
	}

	@Override
	public void scissor(int x1, int y1, int x2, int y2) {
		float[] r = {tx + s * x1, ty + s * y1, tx + s * x2, ty + s * y2};
		float[] top = clips.peek();
		if (top != null) r = new float[] {Math.max(r[0], top[0]), Math.max(r[1], top[1]), Math.min(r[2], top[2]), Math.min(r[3], top[3])};
		clips.push(r);
		apply(r);
	}

	@Override
	public void unscissor() {
		clips.poll();
		float[] top = clips.peek();
		if (top == null) GL11.glDisable(GL11.GL_SCISSOR_TEST);
		else apply(top);
	}

	private void apply(float[] r) {
		int f = new ScaledResolution(mc).getScaleFactor();
		int x = Math.round(r[0] * f), y = Math.round(r[1] * f), w = Math.max(0, Math.round(r[2] * f) - x), h = Math.max(0, Math.round(r[3] * f) - y);
		GL11.glEnable(GL11.GL_SCISSOR_TEST);
		GL11.glScissor(x, mc.displayHeight - y - h, w, h);
	}

	@Override
	public void item(Object stack, int x, int y) {
		if (!(stack instanceof ItemStack)) return;
		ItemStack st = (ItemStack) stack;
		GlStateManager.enableRescaleNormal();
		RenderHelper.enableGUIStandardItemLighting();
		mc.getRenderItem().renderItemAndEffectIntoGUI(st, x, y);
		mc.getRenderItem().renderItemOverlays(font, st, x, y);
		RenderHelper.disableStandardItemLighting();
		GlStateManager.disableRescaleNormal();
		GlStateManager.enableBlend();
		GlStateManager.color(1f, 1f, 1f, 1f);
	}

	@Override
	public void effectIcon(Object handle, int x, int y) {
		if (!(handle instanceof Potion) || !((Potion) handle).hasStatusIcon()) return;
		int i = ((Potion) handle).getStatusIconIndex();
		blit(INVENTORY, x, y, i % 8 * 18, 198 + i / 8 * 18, 18, 18, 18, 18, 256, 256, 0xFFFFFFFF);
	}

	@Override
	public void image(Object handle, int x, int y, int w, int h) {
		if (handle instanceof ResourceLocation && w > 0 && h > 0) blit((ResourceLocation) handle, x, y, 0, 0, w, h, 1, 1, 1, 1, 0xFFFFFFFF);
	}

	@Override
	public void art(String file, int x, int y, int w, int h, int u, int v, int texW, int texH) {
		if (w > 0 && h > 0) blit(new ResourceLocation("mibclient", "textures/gui/holiday/" + file), x, y, u, v, w, h, w, h, texW, texH, 0xFFFFFFFF);
	}

	@Override
	public void figure(String file, int x, int y, int size, boolean flip) {
		ResourceLocation id = Mib189.figure(file, size, flip);
		if (id != null) blit(id, x, y, 0, 0, size, size, 1, 1, 1, 1, 0xFFFFFFFF);
	}

	/**
	 * Fragment tekstury (u, v, uw×vh z tekstury texW×texH) w (x, y) w rozmiarze w×h z kolorem ARGB.
	 */
	static void blit(ResourceLocation tex, float x, float y, float u, float v, float w, float h, float uw, float vh, float texW, float texH, int argb) {
		Minecraft.getMinecraft().getTextureManager().bindTexture(tex);
		GlStateManager.enableTexture2D();
		GlStateManager.enableBlend();
		GlStateManager.tryBlendFuncSeparate(770, 771, 1, 0);
		GlStateManager.color(((argb >> 16) & 0xFF) / 255f, ((argb >> 8) & 0xFF) / 255f, (argb & 0xFF) / 255f, (argb >>> 24) / 255f);
		Tessellator t = Tessellator.getInstance();
		WorldRenderer wr = t.getWorldRenderer();
		wr.begin(GL11.GL_QUADS, DefaultVertexFormats.POSITION_TEX);
		double u0 = u / texW, v0 = v / texH, u1 = (u + uw) / texW, v1 = (v + vh) / texH;
		wr.pos(x, y + h, 0).tex(u0, v1).endVertex();
		wr.pos(x + w, y + h, 0).tex(u1, v1).endVertex();
		wr.pos(x + w, y, 0).tex(u1, v0).endVertex();
		wr.pos(x, y, 0).tex(u0, v0).endVertex();
		t.draw();
		GlStateManager.color(1f, 1f, 1f, 1f);
	}

	/** Prostokąt ostatnio narysowanej postaci (jednostki GUI ekranu). */
	static volatile int[] lastPlayerBox;

	@Override
	public void player(int x1, int y1, int x2, int y2, int size) {
		playerTurned(x1, y1, x2, y2, size, 0);
	}

	@Override
	public void playerTurned(int x1, int y1, int x2, int y2, int size, float yaw) {
		EntityPlayerSP p = mc.thePlayer;
		if (p == null) return;
		lastPlayerBox = new int[] {Math.round(tx + s * x1), Math.round(ty + s * y1), Math.round(tx + s * x2), Math.round(ty + s * y2)};
		float cx = (x1 + x2) / 2f, feet = (y1 + y2) / 2f + (p.height / 2f + 0.0625f) * size;
		drawEntity(cx, feet, size, yaw, p);
	}

	/** Postać jak w ekwipunku (GuiInventory.drawEntityOnScreen), ale obrócona o yaw stopni i patrząca prosto. */
	static void drawEntity(float x, float y, float scale, float yaw, EntityPlayerSP ent) {
		GlStateManager.enableColorMaterial();
		GlStateManager.pushMatrix();
		GlStateManager.translate(x, y, 50f);
		GlStateManager.scale(-scale, scale, scale);
		GlStateManager.rotate(180f, 0f, 0f, 1f);
		float body = ent.renderYawOffset, rot = ent.rotationYaw, pitch = ent.rotationPitch, prevHead = ent.prevRotationYawHead, head = ent.rotationYawHead;
		GlStateManager.rotate(135f, 0f, 1f, 0f);
		RenderHelper.enableStandardItemLighting();
		GlStateManager.rotate(-135f, 0f, 1f, 0f);
		GlStateManager.rotate(yaw, 0f, 1f, 0f);
		ent.renderYawOffset = 0f;
		ent.rotationYaw = 0f;
		ent.rotationPitch = 0f;
		ent.rotationYawHead = 0f;
		ent.prevRotationYawHead = 0f;
		GlStateManager.translate(0f, 0f, 0f);
		RenderManager rm = Minecraft.getMinecraft().getRenderManager();
		rm.setPlayerViewY(180f);
		rm.setRenderShadow(false);
		rm.renderEntityWithPosYaw(ent, 0, 0, 0, 0f, 1f);
		rm.setRenderShadow(true);
		ent.renderYawOffset = body;
		ent.rotationYaw = rot;
		ent.rotationPitch = pitch;
		ent.prevRotationYawHead = prevHead;
		ent.rotationYawHead = head;
		GlStateManager.popMatrix();
		RenderHelper.disableStandardItemLighting();
		GlStateManager.disableRescaleNormal();
		GlStateManager.setActiveTexture(OpenGlHelper.lightmapTexUnit);
		GlStateManager.disableTexture2D();
		GlStateManager.setActiveTexture(OpenGlHelper.defaultTexUnit);
	}
}
