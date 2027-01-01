package pl.mibclient.mod.fabric;

import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.Font;
import net.minecraft.client.gui.MibGraphics;
import net.minecraft.client.gui.screens.inventory.InventoryScreen;
import net.minecraft.client.player.LocalPlayer;
import net.minecraft.network.chat.Component;
import net.minecraft.network.chat.Style;
//#if MC >= 1.20.5
import net.minecraft.core.Holder;
//#endif
import net.minecraft.resources.MibId;
import net.minecraft.world.effect.MobEffect;
import net.minecraft.world.item.ItemStack;
import pl.mibclient.mod.core.Canvas;
//#if MC >= 1.21.6
import net.minecraft.client.gui.MibHud;
import net.minecraft.client.renderer.RenderPipelines;
import org.joml.Matrix3x2fStack;
//#else
import com.mojang.blaze3d.vertex.PoseStack;
import net.minecraft.client.renderer.texture.TextureAtlasSprite;
//#endif
//#if MC >= 1.21.2 && MC < 1.21.6
import net.minecraft.client.renderer.RenderType;
//#endif
//#if MC < 1.21.2
import com.mojang.blaze3d.systems.RenderSystem;
//#endif
//#if MC >= 1.21.9
import net.minecraft.network.chat.FontDescription;
//#endif

/** Canvas części wspólnej na rysowaniu GUI danej wersji gry. */
public final class FabricCanvas implements Canvas {
	private final MibGraphics g;
	private final Font font;
	/** Gładkie czcionki MiB (assets/mibclient/font/ui*.json, rysuje je mod/tools/fonts.py): jednostki o połowę mniejsze niż w menu. */
	private static final Style[] FACES = {null, face("ui"), face("ui_bold"), face("ui_title")};
	private int face = GAME;
	//#if MC < 1.21.6
	/** Bieżąca skala i przesunięcie z push(): do 1.21.3 gra wycina obraz bez patrzenia na nie (menu ma inną skalę niż interfejs gry). */
	private float s = 1, tx, ty;
	private final java.util.ArrayDeque<float[]> stack = new java.util.ArrayDeque<float[]>();
	//#endif

	private static Style face(String name) {
		MibId id = MibId.fromNamespaceAndPath("mibclient", name);
		//#if MC >= 1.21.9
		return Style.EMPTY.withFont(new FontDescription.Resource(id));
		//#else
		return Style.EMPTY.withFont(id);
		//#endif
	}

	public FabricCanvas(MibGraphics g, Font font) {
		this.g = g;
		this.font = font;
	}

	@Override
	public void fill(int x1, int y1, int x2, int y2, int argb) {
		g.fill(x1, y1, x2, y2, argb);
	}

	@Override
	public void font(int f) {
		face = f >= 0 && f < FACES.length ? f : GAME;
	}

	@Override
	public int font() {
		return face;
	}

	@Override
	public void text(String s, int x, int y, int argb, boolean shadow) {
		if (face != GAME) {
			// litery czcionki MiB mają podwójną rozdzielczość: rysowane w skali 0,5, linia bazowa na y + 7 jak w czcionce gry, bez cienia
			Component t = Component.literal(s).withStyle(FACES[face]);
			push(0.5f, x, y);
			//#if MC >= 26.1
			g.text(font, t, x, y + 7, argb, false);
			//#else
			g.drawString(font, t, x, y + 7, argb, false);
			//#endif
			pop();
			return;
		}
		//#if MC >= 26.1
		g.text(font, s, x, y, argb, shadow);
		//#else
		g.drawString(font, s, x, y, argb, shadow);
		//#endif
	}

	@Override
	public int textWidth(String s) {
		if (face != GAME) return (font.width(Component.literal(s).withStyle(FACES[face])) + 1) / 2;
		return font.width(s);
	}

	@Override
	public int lineHeight() {
		return 9;
	}

	@Override
	public void push(float scale, int ox, int oy) {
		//#if MC >= 1.21.6
		Matrix3x2fStack m = g.pose();
		m.pushMatrix();
		m.translate(ox, oy);
		m.scale(scale, scale);
		m.translate(-ox, -oy);
		//#else
		stack.push(new float[] {s, tx, ty});
		tx += s * ox - s * scale * ox;
		ty += s * oy - s * scale * oy;
		s *= scale;
		PoseStack m = g.pose();
		m.pushPose();
		m.translate(ox, oy, 0);
		m.scale(scale, scale, 1);
		m.translate(-ox, -oy, 0);
		//#endif
	}

	@Override
	public void pop() {
		//#if MC >= 1.21.6
		g.pose().popMatrix();
		//#else
		g.pose().popPose();
		float[] p = stack.pop();
		s = p[0];
		tx = p[1];
		ty = p[2];
		//#endif
	}

	@Override
	public void scissor(int x1, int y1, int x2, int y2) {
		//#if MC >= 1.20 && MC < 1.21.6
		g.flush(); // gra rysuje napisy dopiero na końcu: bez tego wychodzą poza wycięcie i na to, co jest nad nimi
		//#endif
		//#if MC >= 1.21.6
		g.enableScissor(x1, y1, x2, y2);
		//#else
		// współrzędne interfejsu gry liczymy sami; pusta macierz, żeby wersja, która ją uwzględnia, nie przeliczyła ich drugi raz
		int a = (int) Math.floor(tx + s * x1 + 0.01f), b = (int) Math.floor(ty + s * y1 + 0.01f);
		int c = (int) Math.ceil(tx + s * x2 - 0.01f), d = (int) Math.ceil(ty + s * y2 - 0.01f);
		//#if MC >= 1.20
		g.pose().pushPose();
		g.pose().setIdentity();
		g.enableScissor(a, b, c, d);
		g.pose().popPose();
		//#else
		g.enableScissor(a, b, c, d);
		//#endif
		//#endif
	}

	//#if MC >= 1.20 && MC < 1.21.6
	@Override
	public void lift(float z) {
		g.pose().translate(0, 0, z);
	}
	//#endif

	@Override
	public void unscissor() {
		//#if MC >= 1.20 && MC < 1.21.6
		g.flush(); // gra rysuje napisy dopiero na końcu: bez tego wychodzą poza wycięcie i na to, co jest nad nimi
		//#endif
		g.disableScissor();
	}

	@Override
	public void image(Object handle, int x, int y, int w, int h) {
		if (handle instanceof MibId id && w > 0 && h > 0) blit(g, id, x, y, 0, 0, w, h, w, h, 0xFFFFFFFF);
	}

	@Override
	public void art(String file, int x, int y, int w, int h, int u, int v, int texW, int texH) {
		if (w > 0 && h > 0) blit(g, MibId.fromNamespaceAndPath("mibclient", "textures/gui/holiday/" + file), x, y, u, v, w, h, texW, texH, 0xFFFFFFFF);
	}

	@Override
	public void figure(String file, int x, int y, int size, boolean flip) {
		MibId id = MibClient.figure(file, size, flip);
		if (id != null) blit(g, id, x, y, 0, 0, size, size, size, size, 0xFFFFFFFF);
	}

	@Override
	public void item(Object stack, int x, int y) {
		if (!(stack instanceof ItemStack s) || s.isEmpty()) return;
		//#if MC >= 26.1
		g.item(s, x, y);
		g.itemDecorations(font, s, x, y);
		//#else
		g.renderItem(s, x, y);
		g.renderItemDecorations(font, s, x, y);
		//#endif
	}

	@Override
	@SuppressWarnings("unchecked")
	public void effectIcon(Object handle, int x, int y) {
		//#if MC >= 1.20.5
		if (!(handle instanceof Holder<?> h)) return;
		Holder<MobEffect> e = (Holder<MobEffect>) h;
		//#else
		if (!(handle instanceof MobEffect e)) return;
		//#endif
		//#if MC >= 1.21.6
		g.blitSprite(RenderPipelines.GUI_TEXTURED, MibHud.getMobEffectSprite(e), x, y, 18, 18);
		//#else
		TextureAtlasSprite sprite = Minecraft.getInstance().getMobEffectTextures().get(e);
		//#if MC >= 1.21.2
		g.blitSprite(RenderType::guiTextured, sprite, x, y, 18, 18);
		//#else
		g.blit(x, y, 0, 18, 18, sprite);
		//#endif
		//#endif
	}

	/** Prostokąt ostatnio narysowanej postaci w jednostkach GUI ekranu (sprawdza go test gry). */
	public static volatile int[] lastPlayerBox;

	/** Obrót postaci rysowanej teraz w menu (stopnie, czyta InventoryScreenMixin) albo NaN, gdy bez obrotu. */
	public static float previewYaw = Float.NaN;

	@Override
	public void playerTurned(int x1, int y1, int x2, int y2, int size, float yaw) {
		previewYaw = yaw;
		try {
			player(x1, y1, x2, y2, size);
		} finally {
			previewYaw = Float.NaN;
		}
	}

	@Override
	public void player(int x1, int y1, int x2, int y2, int size) {
		LocalPlayer p = Minecraft.getInstance().player;
		if (p == null) return;
		//#if MC >= 1.21.6
		// od 1.21.6 gra rysuje postać osobno (obraz w obrazie) i pomija przesunięcie i skalę z pose():
		// menu i HUD są przeskalowane, więc pozycję i rozmiar przeliczamy sami
		Matrix3x2fStack m = g.pose();
		org.joml.Vector2f a = m.transformPosition(new org.joml.Vector2f(x1, y1)), b = m.transformPosition(new org.joml.Vector2f(x2, y2));
		float k = (float) Math.sqrt(Math.abs(m.determinant()));
		x1 = Math.round(Math.min(a.x, b.x));
		y1 = Math.round(Math.min(a.y, b.y));
		x2 = Math.round(Math.max(a.x, b.x));
		y2 = Math.round(Math.max(a.y, b.y));
		size = Math.max(1, Math.round(size * k));
		lastPlayerBox = new int[] {x1, y1, x2, y2};
		//#elif MC >= 1.19.3
		org.joml.Matrix4f m = g.pose().last().pose();
		org.joml.Vector3f a = m.transformPosition(new org.joml.Vector3f(x1, y1, 0)), b = m.transformPosition(new org.joml.Vector3f(x2, y2, 0));
		lastPlayerBox = new int[] {Math.round(a.x), Math.round(a.y), Math.round(b.x), Math.round(b.y)};
		//#else
		com.mojang.math.Matrix4f m = g.pose().last().pose();
		com.mojang.math.Vector4f a = new com.mojang.math.Vector4f(x1, y1, 0, 1), b = new com.mojang.math.Vector4f(x2, y2, 0, 1);
		a.transform(m);
		b.transform(m);
		lastPlayerBox = new int[] {Math.round(a.x()), Math.round(a.y()), Math.round(b.x()), Math.round(b.y())};
		//#endif
		// „mysz” na środku: postać patrzy prosto przed siebie
		float cx = (x1 + x2) / 2f, cy = (y1 + y2) / 2f;
		//#if MC >= 26.1
		InventoryScreen.extractEntityInInventoryFollowsMouse(g, x1, y1, x2, y2, size, 0.0625f, cx, cy, p);
		//#elif MC >= 1.20.2
		InventoryScreen.renderEntityInInventoryFollowsMouse(g, x1, y1, x2, y2, size, 0.0625f, cx, cy, p);
		//#elif MC >= 1.20
		// 1.20–1.20.1: stopy postaci w (x, y), mysz względem nich — postać na środku prostokąta, patrzy prosto
		InventoryScreen.renderEntityInInventoryFollowsMouse(g, Math.round(cx), Math.round(cy + (p.getBbHeight() / 2f + 0.0625f) * size), size, 0f, 0f, p);
		//#elif MC >= 1.19.4
		InventoryScreen.renderEntityInInventoryFollowsMouse(g.pose(), Math.round(cx), Math.round(cy + (p.getBbHeight() / 2f + 0.0625f) * size), size, 0f, 0f, p);
		//#else
		// do 1.19.3 postać rysuje się na macierzy RenderSystem (bez PoseStack menu) — przesunięcie menu dokłada modelView
		g.modelView(() -> InventoryScreen.renderEntityInInventory(Math.round(cx), Math.round(cy + (p.getBbHeight() / 2f + 0.0625f) * size), size, 0f, 0f, p));
		//#endif
	}

	/**
	 * Fragment tekstury (u, v, w, h; tekstura texW×texH) w (x, y) w rozmiarze w×h z kolorem ARGB (przezroczystość
	 * i zabarwienie). Wspólne dla logo, ekranu ładowania i nakładek HUD na każdej wersji gry.
	 */
	public static void blit(MibGraphics g, MibId tex, int x, int y, float u, float v, int w, int h, int texW, int texH, int argb) {
		//#if MC >= 1.21.6
		g.blit(RenderPipelines.GUI_TEXTURED, tex, x, y, u, v, w, h, texW, texH, argb);
		//#elif MC >= 1.21.2
		g.blit(RenderType::guiTextured, tex, x, y, u, v, w, h, texW, texH, argb);
		//#else
		RenderSystem.enableBlend();
		g.setColor(((argb >> 16) & 0xFF) / 255f, ((argb >> 8) & 0xFF) / 255f, (argb & 0xFF) / 255f, (argb >>> 24) / 255f);
		g.blit(tex, x, y, u, v, w, h, texW, texH);
		g.setColor(1f, 1f, 1f, 1f);
		//#endif
	}

	/** Przesunięcie (dx, dy) i skala wokół punktu (ox, oy) dla rysowania gry (pasek bossa, tabela wyników). */
	public static void pushTransform(MibGraphics g, float scale, int ox, int oy, int dx, int dy) {
		//#if MC >= 1.21.6
		Matrix3x2fStack m = g.pose();
		m.pushMatrix();
		m.translate(ox + dx, oy + dy);
		m.scale(scale, scale);
		m.translate(-ox, -oy);
		//#else
		PoseStack m = g.pose();
		m.pushPose();
		m.translate(ox + dx, oy + dy, 0);
		m.scale(scale, scale, 1);
		m.translate(-ox, -oy, 0);
		//#endif
	}

	public static void popTransform(MibGraphics g) {
		//#if MC >= 1.21.6
		g.pose().popMatrix();
		//#else
		g.pose().popPose();
		//#endif
	}
}
