package pl.mibclient.mod.core;

import java.io.ByteArrayOutputStream;
import java.io.DataInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.zip.CRC32;
import java.util.zip.Deflater;

/**
 * Figurki świąt (od 1.4.0): obrazki 256×256 z modeli kosmetyków w plikach fig0–fig3.px (768 bajtów palety i numery kolorów
 * pikseli, 0 = puste). Gra pokazuje obrazki interfejsu bez wygładzania, więc mod zmniejsza figurkę dokładnie do rozmiaru
 * na ekranie i daje grze gotowy PNG.
 */
public final class Figures {
	static final int SIZE = 256;

	private Figures() {
	}

	/** PNG figurki size×size; flip = odbita w poziomie. */
	public static byte[] png(InputStream in, int size, boolean flip) throws IOException {
		byte[] pal = new byte[768], px = new byte[SIZE * SIZE];
		DataInputStream d = new DataInputStream(in);
		d.readFully(pal);
		d.readFully(px);
		byte[] raw = new byte[(size * 4 + 1) * size];
		for (int y = 0; y < size; y++) for (int x = 0; x < size; x++) {
			int x0 = x * SIZE / size, x1 = Math.max(x0 + 1, (x + 1) * SIZE / size), y0 = y * SIZE / size, y1 = Math.max(y0 + 1, (y + 1) * SIZE / size);
			int r = 0, g = 0, b = 0, n = 0;
			for (int j = y0; j < y1; j++) for (int i = x0; i < x1; i++) {
				int c = px[j * SIZE + i] & 0xFF;
				if (c == 0) continue;
				r += pal[c * 3] & 0xFF;
				g += pal[c * 3 + 1] & 0xFF;
				b += pal[c * 3 + 2] & 0xFF;
				n++;
			}
			if (n == 0) continue;
			int o = y * (size * 4 + 1) + 1 + (flip ? size - 1 - x : x) * 4;
			raw[o] = (byte) (r / n);
			raw[o + 1] = (byte) (g / n);
			raw[o + 2] = (byte) (b / n);
			raw[o + 3] = (byte) (255 * n / ((x1 - x0) * (y1 - y0)));
		}
		ByteArrayOutputStream out = new ByteArrayOutputStream();
		out.write(new byte[] {(byte) 0x89, 'P', 'N', 'G', '\r', '\n', 0x1A, '\n'});
		ByteArrayOutputStream head = new ByteArrayOutputStream();
		number(head, size);
		number(head, size);
		head.write(new byte[] {8, 6, 0, 0, 0});
		chunk(out, "IHDR", head.toByteArray());
		Deflater z = new Deflater(Deflater.BEST_SPEED);
		z.setInput(raw);
		z.finish();
		ByteArrayOutputStream data = new ByteArrayOutputStream();
		byte[] buf = new byte[8192];
		while (!z.finished()) data.write(buf, 0, z.deflate(buf));
		z.end();
		chunk(out, "IDAT", data.toByteArray());
		chunk(out, "IEND", new byte[0]);
		return out.toByteArray();
	}

	private static void number(ByteArrayOutputStream o, int v) {
		o.write(v >>> 24);
		o.write(v >>> 16);
		o.write(v >>> 8);
		o.write(v);
	}

	private static void chunk(ByteArrayOutputStream o, String type, byte[] data) throws IOException {
		byte[] t = type.getBytes("US-ASCII");
		CRC32 crc = new CRC32();
		crc.update(t);
		crc.update(data);
		number(o, data.length);
		o.write(t);
		o.write(data);
		number(o, (int) crc.getValue());
	}
}
