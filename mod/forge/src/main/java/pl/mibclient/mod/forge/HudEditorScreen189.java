package pl.mibclient.mod.forge;

import java.io.IOException;
import net.minecraft.client.gui.GuiScreen;
import org.lwjgl.input.Mouse;
import pl.mibclient.mod.core.HudEditorView;

/** Edytor HUD na 1.8.9: gra widoczna pod spodem, elementy przesuwane myszką (jednostki GUI). */
public final class HudEditorScreen189 extends GuiScreen {
	private final Mib189 mib;
	private final HudEditorView chrome = new HudEditorView();
	private int frames;

	public HudEditorScreen189(Mib189 mib) {
		this.mib = mib;
	}

	int frames() {
		return frames;
	}

	@Override
	public void drawScreen(int mouseX, int mouseY, float partialTicks) {
		if (mc.theWorld == null) drawDefaultBackground();
		frames++;
		ForgeCanvas c = new ForgeCanvas(mc);
		mib.hud.render(c, mib.info, width, height, mib.editor, true);
		chrome.render(c, width, height, mouseX, mouseY);
		super.drawScreen(mouseX, mouseY, partialTicks);
	}

	@Override
	protected void mouseClicked(int mouseX, int mouseY, int button) throws IOException {
		double x = Input189.guiX(), y = Input189.guiY();
		String b = chrome.click(x, y);
		if (HudEditorView.RESET.equals(b)) {
			mib.editor.resetAll();
			return;
		}
		if (HudEditorView.DONE.equals(b)) {
			mc.displayGuiScreen(null);
			return;
		}
		if (mib.editor.mouseDown(x, y, Input189.button(button))) {
			String id = mib.editor.settingsRequest();
			if (id != null) mc.displayGuiScreen(new MenuScreen189(mib, id));
		}
	}

	@Override
	protected void mouseClickMove(int mouseX, int mouseY, int button, long sinceClick) {
		mib.editor.mouseDrag(Input189.guiX(), Input189.guiY());
	}

	@Override
	protected void mouseReleased(int mouseX, int mouseY, int state) {
		mib.editor.mouseUp();
	}

	@Override
	public void handleMouseInput() throws IOException {
		super.handleMouseInput();
		int d = Mouse.getEventDWheel();
		if (d != 0) mib.editor.scroll(Input189.guiX(), Input189.guiY(), Math.signum(d));
	}

	@Override
	public void onGuiClosed() {
		mib.editor.mouseUp();
	}

	@Override
	public boolean doesGuiPauseGame() {
		return false;
	}
}
