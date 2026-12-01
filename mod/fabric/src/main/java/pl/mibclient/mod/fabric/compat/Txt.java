//#if MC < 1.17
package pl.mibclient.mod.fabric.compat;

import net.minecraft.network.chat.Style;
import net.minecraft.network.chat.TextColor;

/** Do 1.16.5 Style.withColor bierze TextColor, nie liczbę (MibPp zamienia st.withColor( na Txt.color(st, ). */
public final class Txt {
	private Txt() {
	}

	public static Style color(Style s, int rgb) {
		return s.withColor(TextColor.fromRgb(rgb & 0xFFFFFF));
	}
}
//#endif
