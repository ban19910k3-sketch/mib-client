package pl.mibclient.mod.core;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.List;
import javax.imageio.ImageIO;
import org.junit.jupiter.api.Test;

/** Święta w menu pod prawym Shiftem i w menu Esc (od 1.4.0). */
class FestiveTest {
	private static final int[][] WINDOWS = {{854, 480, 2}, {1280, 720, 2}, {1920, 1080, 3}, {1920, 1080, 4}, {2560, 1440, 4}, {640, 480, 2}, {320, 240, 1}, {3440, 1440, 3}};

	/** Zapisuje figurki i obrazki {x, y, x2, y2} i sprawdza, czy pliki istnieją, a wycinki mieszczą się w obrazku. */
	private static final class Rec extends RecordingCanvas {
		final List<int[]> figures = new ArrayList<int[]>(), particles = new ArrayList<int[]>();

		@Override
		public void art(String file, int x, int y, int w, int h, int u, int v, int texW, int texH) {
			assertTrue(new File(PreviewCanvas.HOLIDAY, file).isFile(), file);
			assertTrue(w > 0 && h > 0 && u >= 0 && v >= 0 && u + w <= texW && v + h <= texH, file + " " + u + "," + v + " " + w + "x" + h);
			if (file.endsWith("particles.png")) particles.add(new int[] {x, y, x + w, y + h});
		}

		@Override
		public void figure(String file, int x, int y, int size, boolean flip) {
			assertTrue(new File(PreviewCanvas.HOLIDAY, file).isFile(), file);
			figures.add(new int[] {x, y, x + size, y + size});
		}
	}

	@Test
	void pauseNeverCoversButtons() {
		for (String[] d : Holidays.DATES) for (int[] s : WINDOWS) for (long t : new long[] {0, 51234, 3_599_999L, 1_800_000_000_000L}) {
			int w = s[0] / s[2], h = s[1] / s[2], top = h / 4 + 8;
			Rec c = new Rec();
			Festive.pause(d[0], c, w, h, s[2], top, t);
			assertEquals(c.pushes, c.pops);
			int x0 = (w / 2 - 102) * s[2], x1 = (w / 2 + 102) * s[2], y0 = top * s[2], y1 = (top + 116) * s[2];
			for (int[] f : c.figures) {
				assertTrue(f[2] <= x0 || f[0] >= x1, d[0] + " figurka na przyciskach " + s[0] + "x" + s[1]);
				assertTrue(f[0] >= 0 && f[2] <= s[0] && f[1] >= 0, d[0] + " figurka poza ekranem " + s[0] + "x" + s[1]);
			}
			for (int[] p : c.particles) assertTrue(p[2] <= x0 || p[0] >= x1 || p[3] <= y0 || p[1] >= y1, d[0] + " cząsteczka na przycisku");
			assertTrue(Festive.pauseTop(d[0], h, s[2], top) <= top - 14, "miejsce na logo");
		}
		assertEquals(0, Festive.pauseTop("", 360, 2, 98));
	}

	@Test
	void menuLeavesRoomForGarland() {
		for (String[] d : Holidays.DATES) for (int[] s : WINDOWS) {
			int px = MenuLayout.scale(s[0], s[1]), w = s[0] / px, h = s[1] / px, over = Festive.margin(d[0], h, px);
			MenuLayout l = MenuLayout.compute(w, h, new int[] {20}, 0, true, false, over);
			assertTrue(l.panel[1] + l.panel[3] <= h, "okno wystaje " + s[0] + "x" + s[1]);
			if (h >= 300) assertTrue(l.panel[1] * px >= Festive.SMALL * Festive.texel(h * px), "girlanda pod oknem " + s[0] + "x" + s[1]);
			int[] f = l.figureSpot(), last = l.category(8), b = l.sidebarButton();
			if (f != null) assertTrue(f[1] >= last[1] + last[3] && f[1] + f[3] <= b[1] && f[3] >= 44);
			Rec c = new Rec();
			Festive.menu(d[0], c, w, h, px, 51234);
			assertEquals(c.pushes, c.pops);
		}
		assertEquals(MenuLayout.MARGIN, Festive.margin("", 360, 2));
		assertNotNull(MenuLayout.compute(640, 360, new int[] {20}, 0, true, false, Festive.margin("boze", 360, 2)).figureSpot(), "figurka w zwykłym oknie");
	}

	@Test
	void texturesMatchCode() throws Exception {
		for (String[] d : Holidays.DATES) {
			BufferedImage small = ImageIO.read(new File(PreviewCanvas.HOLIDAY, d[0] + "/garland.png")), big = ImageIO.read(new File(PreviewCanvas.HOLIDAY, d[0] + "/garland_big.png"));
			int w = "boze".equals(d[0]) || "dziendziecka".equals(d[0]) ? 400 : 320;
			assertEquals(w + "x" + Festive.SMALL * Festive.FRAMES, small.getWidth() + "x" + small.getHeight(), d[0]);
			assertEquals(w + "x" + Festive.BIG * Festive.FRAMES, big.getWidth() + "x" + big.getHeight(), d[0]);
			int kinds = Festive.kinds(d[0]);
			if (kinds > 0) assertEquals(16 * kinds, ImageIO.read(new File(PreviewCanvas.HOLIDAY, d[0] + "/particles.png")).getWidth(), d[0]);
			for (int i = 0; i < 4; i++) {
				BufferedImage[] im = new BufferedImage[2];
				for (int k = 0; k < 2; k++) try (InputStream in = new FileInputStream(new File(PreviewCanvas.HOLIDAY, d[0] + "/fig" + i + ".px"))) {
					im[k] = ImageIO.read(new ByteArrayInputStream(Figures.png(in, 100, k == 1)));
				}
				assertEquals(100, im[0].getWidth());
				int solid = 0;
				for (int y = 0; y < 100; y++) for (int x = 0; x < 100; x++) {
					assertEquals(im[0].getRGB(x, y), im[1].getRGB(99 - x, y));
					if (im[0].getRGB(x, y) >>> 24 > 200) solid++;
				}
				assertTrue(solid > 800, d[0] + " fig" + i + " pusta: " + solid);
			}
		}
	}
}
