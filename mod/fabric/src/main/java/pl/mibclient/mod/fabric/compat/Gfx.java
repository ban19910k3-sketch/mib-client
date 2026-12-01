package pl.mibclient.mod.fabric.compat;

import net.minecraft.client.gui.MibGfx;
import net.minecraft.client.gui.MibGraphics;

/**
 * Parametr metod gry, które rysują interfejs (MibGfx: od 1.20 GuiGraphics, do 1.19.4 PoseStack), jako MibGraphics dla kodu
 * moda — od 1.20 to ten sam obiekt, do 1.19.4 klasa zastępcza z tymi samymi metodami.
 */
public final class Gfx {
	private Gfx() {
	}

	public static MibGraphics of(MibGfx g) {
		//#if MC < 1.20
		return new MibGraphics(g);
		//#else
		return g;
		//#endif
	}
}
