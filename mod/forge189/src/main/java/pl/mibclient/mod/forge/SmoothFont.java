package pl.mibclient.mod.forge;

import java.awt.image.BufferedImage;
import java.io.InputStream;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import javax.imageio.ImageIO;
import net.minecraft.client.Minecraft;
import net.minecraft.client.renderer.GlStateManager;
import net.minecraft.client.renderer.Tessellator;
import net.minecraft.client.renderer.WorldRenderer;
import net.minecraft.client.renderer.vertex.DefaultVertexFormats;
import net.minecraft.util.ResourceLocation;
import org.lwjgl.opengl.GL11;
import pl.mibclient.mod.core.Json;

/**
 * Gładkie czcionki MiB (Geist w obrazkach z mod/tools/fonts.py: assets/mibclient/font/ui*.json i textures/font/ui*.png)
 * na 1.8.9, które nie zna czcionek „bitmap” z pliku: te same wymiary co w kopii Fabric i w PreviewCanvas — litery
 * o podwójnej rozdzielczości rysowane w skali 0,5, górna krawędź komórki 3 jednostki nad y.
 */
final class SmoothFont {
	private static final String[] NAMES = {null, "ui", "ui_bold", "ui_title"};
	private static final SmoothFont[] FACES = new SmoothFont[4];

	private final ResourceLocation tex;
	private final Map<Character, int[]> cells = new HashMap<Character, int[]>();
	private final Map<Character, Integer> adv = new HashMap<Character, Integer>();
	private int cw, ch, texW, texH, space = 5;
	private double scale = 0.5;

	private SmoothFont(String name) {
		tex = new ResourceLocation("mibclient", "textures/font/" + name + ".png");
		try {
			Minecraft mc = Minecraft.getMinecraft();
			String json;
			try (InputStream in = mc.getResourceManager().getResource(new ResourceLocation("mibclient", "font/" + name + ".json")).getInputStream()) {
				json = new String(readAll(in), "UTF-8");
			}
			BufferedImage img;
			try (InputStream in = mc.getResourceManager().getResource(tex).getInputStream()) {
				img = ImageIO.read(in);
			}
			texW = img.getWidth();
			texH = img.getHeight();
			load(json, img);
		} catch (Exception e) {
			System.out.println("[MIB] czcionka " + name + ": " + e);
		}
	}

	@SuppressWarnings("unchecked")
	private void load(String json, BufferedImage img) {
		for (Object o : (List<Object>) ((Map<String, Object>) Json.parse(json)).get("providers")) {
			Map<String, Object> pr = (Map<String, Object>) o;
			if ("space".equals(pr.get("type"))) space = ((Number) ((Map<String, Object>) pr.get("advances")).get(" ")).intValue();
			if (!"bitmap".equals(pr.get("type"))) continue;
			List<Object> rows = (List<Object>) pr.get("chars");
			int cols = ((String) rows.get(0)).length();
			cw = texW / cols;
			ch = texH / rows.size();
			double k = ((Number) pr.get("height")).doubleValue() / ch;
			scale = 24.0 / ch * 0.5;
			for (int r = 0; r < rows.size(); r++) {
				String row = (String) rows.get(r);
				for (int c = 0; c < row.length(); c++) {
					char chr = row.charAt(c);
					if (chr == 0) continue;
					int w = 0;
					for (int px = cw - 1; px >= 0 && w == 0; px--)
						for (int py = 0; py < ch; py++) if ((img.getRGB(c * cw + px, r * ch + py) >>> 24) != 0) {
							w = px + 1;
							break;
						}
					cells.put(chr, new int[] {c * cw, r * ch});
					adv.put(chr, (int) (0.5 + w * k) + 1);
				}
			}
		}
	}

	private static byte[] readAll(InputStream in) throws java.io.IOException {
		java.io.ByteArrayOutputStream out = new java.io.ByteArrayOutputStream();
		byte[] b = new byte[8192];
		for (int n; (n = in.read(b)) > 0;) out.write(b, 0, n);
		return out.toByteArray();
	}

	static SmoothFont of(int face) {
		if (face <= 0 || face >= NAMES.length) return null;
		if (FACES[face] == null) FACES[face] = new SmoothFont(NAMES[face]);
		return FACES[face].cells.isEmpty() ? null : FACES[face];
	}

	private int advance(char c) {
		if (c == ' ' || c == ' ') return space;
		Integer a = adv.get(c);
		return a != null ? a : 12;
	}

	/** Szerokość napisu w jednostkach GUI (jak textWidth w FabricCanvas). */
	int width(String s) {
		int w = 0;
		for (int i = 0; i < s.length(); i++) w += advance(s.charAt(i));
		return (w + 1) / 2;
	}

	void draw(String s, float x, float y, int argb) {
		Minecraft.getMinecraft().getTextureManager().bindTexture(tex);
		GlStateManager.enableTexture2D();
		GlStateManager.enableBlend();
		GlStateManager.tryBlendFuncSeparate(770, 771, 1, 0);
		GlStateManager.color(((argb >> 16) & 0xFF) / 255f, ((argb >> 8) & 0xFF) / 255f, (argb & 0xFF) / 255f, (argb >>> 24) / 255f);
		Tessellator t = Tessellator.getInstance();
		WorldRenderer wr = t.getWorldRenderer();
		wr.begin(GL11.GL_QUADS, DefaultVertexFormats.POSITION_TEX);
		double pen = 0, gw = cw * scale, gh = ch * scale, top = y - 3;
		for (int i = 0; i < s.length(); i++) {
			char c = s.charAt(i);
			int[] cell = cells.get(c);
			if (cell != null) {
				double gx = x + pen * 0.5;
				double u0 = cell[0] / (double) texW, v0 = cell[1] / (double) texH, u1 = (cell[0] + cw) / (double) texW, v1 = (cell[1] + ch) / (double) texH;
				wr.pos(gx, top + gh, 0).tex(u0, v1).endVertex();
				wr.pos(gx + gw, top + gh, 0).tex(u1, v1).endVertex();
				wr.pos(gx + gw, top, 0).tex(u1, v0).endVertex();
				wr.pos(gx, top, 0).tex(u0, v0).endVertex();
			}
			pen += advance(c);
		}
		t.draw();
		GlStateManager.color(1f, 1f, 1f, 1f);
	}
}
