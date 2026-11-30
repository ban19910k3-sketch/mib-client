package pl.mibclient.mod.forge;

import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.ScaledResolution;
import org.lwjgl.input.Keyboard;
import org.lwjgl.input.Mouse;
import pl.mibclient.mod.core.MenuView;

/** Wejście 1.8.9 (LWJGL 2) w jednostkach części wspólnej: mysz w jednostkach GUI z ułamkiem, klawisze menu jak w GLFW. */
final class Input189 {
	private Input189() {
	}

	static double guiX() {
		Minecraft mc = Minecraft.getMinecraft();
		return Mouse.getX() * new ScaledResolution(mc).getScaledWidth_double() / mc.displayWidth;
	}

	static double guiY() {
		Minecraft mc = Minecraft.getMinecraft();
		ScaledResolution sr = new ScaledResolution(mc);
		return sr.getScaledHeight_double() - Mouse.getY() * sr.getScaledHeight_double() / mc.displayHeight;
	}

	/** Przycisk myszy jak w części wspólnej (0 = lewy, 1 = prawy, inne +100). */
	static int button(int b) {
		return b == 0 || b == 1 ? b : b + 100;
	}

	/** Klawisz dla MenuView albo -1, jeśli menu go nie obsługuje. */
	static int menuKey(int key) {
		if (key == Keyboard.KEY_ESCAPE) return MenuView.KEY_ESCAPE;
		if (key == Keyboard.KEY_BACK) return MenuView.KEY_BACKSPACE;
		if (key == Keyboard.KEY_RETURN || key == Keyboard.KEY_NUMPADENTER) return MenuView.KEY_ENTER;
		return -1;
	}
}
