package pl.mibclient.mod.forge;

import java.io.IOException;
import net.minecraft.client.gui.GuiScreen;
import net.minecraft.client.gui.ScaledResolution;
import org.lwjgl.input.Keyboard;
import org.lwjgl.input.Mouse;
import pl.mibclient.mod.core.MenuLayout;
import pl.mibclient.mod.core.MenuView;

/** Menu pod prawym Shiftem na 1.8.9: rysuje MenuView w jednostkach menu (całkowita liczba pikseli okna na jednostkę). */
public final class MenuScreen189 extends GuiScreen {
	private final Mib189 mib;
	private final MenuView view;
	/** Klawisz menu wciśnięty w tym ekranie: zamyka menu po puszczeniu, jeśli nic nie wpisano (prawy Shift to też Shift). */
	private boolean menuKeyDown, typedWhileHeld;
	private int frames;

	public MenuScreen189(Mib189 mib, String settingsFor) {
		this.mib = mib;
		this.view = new MenuView(mib.modules, mib);
		if (settingsFor != null) view.openSettings(settingsFor);
		else view.openHub();
	}

	public MenuView view() {
		return view;
	}

	int frames() {
		return frames;
	}

	/** Piksele okna na jednostkę menu. */
	private int menuScale() {
		return MenuLayout.scale(mc.displayWidth, mc.displayHeight);
	}

	/** Jednostki GUI na jednostkę menu. */
	private float factor() {
		return menuScale() / (float) new ScaledResolution(mc).getScaleFactor();
	}

	@Override
	public void initGui() {
		Keyboard.enableRepeatEvents(true);
	}

	@Override
	public void onGuiClosed() {
		Keyboard.enableRepeatEvents(false);
	}

	@Override
	public void drawScreen(int mouseX, int mouseY, float partialTicks) {
		if (mc.theWorld == null) drawDefaultBackground();
		frames++;
		float f = factor();
		ForgeCanvas c = new ForgeCanvas(mc);
		c.push(f, 0, 0);
		view.pixelScale(menuScale());
		view.render(c, (int) (width / f), (int) (height / f), (int) (Input189.guiX() / f), (int) (Input189.guiY() / f));
		c.pop();
		super.drawScreen(mouseX, mouseY, partialTicks);
	}

	@Override
	protected void mouseClicked(int mouseX, int mouseY, int button) throws IOException {
		float f = factor();
		view.mouseClicked(Input189.guiX() / f, Input189.guiY() / f, Input189.button(button));
		if (view.takeClose()) mc.displayGuiScreen(null);
	}

	@Override
	public void handleMouseInput() throws IOException {
		super.handleMouseInput();
		int d = Mouse.getEventDWheel();
		if (d != 0) {
			float f = factor();
			view.mouseScrolled(Input189.guiX() / f, Input189.guiY() / f, Math.signum(d));
		}
	}

	@Override
	public void handleKeyboardInput() throws IOException {
		int key = Keyboard.getEventKey();
		if (!Keyboard.getEventKeyState() && key == mib.menuKey.getKeyCode() && menuKeyDown) {
			menuKeyDown = false;
			if (!typedWhileHeld) mc.displayGuiScreen(null);
			return;
		}
		super.handleKeyboardInput();
	}

	@Override
	protected void keyTyped(char ch, int key) throws IOException {
		if (key == mib.menuKey.getKeyCode()) {
			if (!Keyboard.isRepeatEvent()) {
				menuKeyDown = true;
				typedWhileHeld = false;
			}
			return;
		}
		int k = Input189.menuKey(key);
		if (k != -1 && view.keyPressed(k)) return;
		if (ch >= ' ' && ch != 127) {
			if (menuKeyDown) typedWhileHeld = true;
			if (view.charTyped(ch)) return;
		}
		if (key == Keyboard.KEY_ESCAPE) mc.displayGuiScreen(null);
	}

	@Override
	public boolean doesGuiPauseGame() {
		return false;
	}
}
