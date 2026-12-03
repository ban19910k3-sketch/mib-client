package pl.mibclient.mod.forge;

import java.io.IOException;
import java.lang.reflect.Field;
import java.util.Map;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.GuiScreen;
import net.minecraft.client.model.ModelBase;
import net.minecraft.client.model.ModelPlayer;
import net.minecraft.client.model.ModelRenderer;
import net.minecraft.client.renderer.entity.RenderPlayer;
import net.minecraft.client.renderer.entity.RendererLivingEntity;
import net.minecraft.entity.Entity;
import net.minecraftforge.fml.relauncher.ReflectionHelper;
import org.lwjgl.input.Keyboard;
import org.lwjgl.input.Mouse;
import pl.mibclient.mod.core.EmoteWheel;
import pl.mibclient.mod.core.Setting;
import pl.mibclient.mod.core.modules.Emotes;

/**
 * Emotes na 1.8.9 (jak w Extras i HumanoidModelMixin w kopii Fabric): krótkie B włącza emotkę z ustawień, przytrzymane B
 * otwiera koło emotek. Pozę ciała własnej postaci ustawia model gracza MiB (ModelPlayer z pozą po ułożeniu przez grę),
 * którym mod zastępuje model w obu wyglądach postaci (zwykłym i „slim”).
 */
final class Emotes189 {
	private static final long WHEEL_DELAY_MS = 200;
	/** RendererLivingEntity.mainModel (nazwa MCP i SRG). */
	private static final Field MAIN_MODEL = ReflectionHelper.findField(RendererLivingEntity.class, "mainModel", "field_77045_g");

	private final Mib189 mib;
	private String emote, wheelPreview;
	private long emoteStart, emoteEnd, wheelPreviewStart, pressAt;
	private boolean waiting;
	private int cameraBefore = -1;

	Emotes189(Mib189 mib) {
		this.mib = mib;
	}

	/** Model gracza MiB w miejscu modelu gry (po wczytaniu gry, gdy są już wyglądy postaci). */
	static void install() {
		Map<String, RenderPlayer> skins = Minecraft.getMinecraft().getRenderManager().getSkinMap();
		for (Map.Entry<String, RenderPlayer> en : skins.entrySet()) {
			try {
				Object now = MAIN_MODEL.get(en.getValue());
				if (now instanceof EmoteModel) continue;
				MAIN_MODEL.set(en.getValue(), new EmoteModel(0f, "slim".equals(en.getKey())));
				Mib189.hooks.add("emote_model");
			} catch (Exception e) {
				// bez emotek: gra rysuje postać jak zwykle
			}
		}
	}

	private boolean on() {
		return mib.modules.isOn("emotes");
	}

	void tick(Minecraft c) {
		long now = System.currentTimeMillis();
		while (mib.emoteKey.isPressed()) {
			if (!on() || c.thePlayer == null || c.currentScreen != null) continue;
			pressAt = now;
			waiting = true;
		}
		if (waiting) {
			if (!on() || c.thePlayer == null || c.currentScreen != null) waiting = false;
			else if (!mib.emoteKey.isKeyDown()) {
				waiting = false;
				play(((Setting.ChoiceSetting) mib.modules.def("emotes").setting("emote")).get(mib.modules.state("emotes")));
			} else if (now - pressAt >= WHEEL_DELAY_MS) {
				waiting = false;
				c.displayGuiScreen(new WheelScreen(this));
			}
		}
		if (emote != null && (now > emoteEnd || !on() || c.thePlayer == null)) {
			emote = null;
			if (cameraBefore >= 0 && c.gameSettings.thirdPersonView == 2) c.gameSettings.thirdPersonView = cameraBefore;
			cameraBefore = -1;
		}
	}

	/** Emotki gracza: darmowe i kupione w sklepie MiB (cosmetics.json, od 1.2.0). */
	String[] available() {
		pl.mibclient.mod.core.Cosmetics cs = mib.cosmetics();
		return Emotes.available(cs == null ? null : cs.emotes);
	}

	/** Włącza emotkę id na czas z ustawień (z koła albo krótkim naciśnięciem klawisza); emotkę ze sklepu tylko kupioną. */
	void play(String id) {
		Minecraft c = Minecraft.getMinecraft();
		if (c.thePlayer == null || Emotes.pose(id, 0) == null || !java.util.Arrays.asList(available()).contains(id)) return;
		long now = System.currentTimeMillis();
		emote = id;
		emoteStart = now;
		emoteEnd = now + mib.intOpt("emotes", "seconds") * 1000L;
		// inni gracze MiB zobaczą ją przez launcher (od 1.2.0)
		if (mib.bridge != null) mib.bridge.requestEmote(id, emoteEnd - now, now);
		if (mib.boolOpt("emotes", "camera") && cameraBefore < 0) {
			cameraBefore = c.gameSettings.thirdPersonView;
			c.gameSettings.thirdPersonView = 2;
		}
	}

	void preview(String id) {
		if (id == null) wheelPreview = null;
		else if (!id.equals(wheelPreview)) {
			wheelPreview = id;
			wheelPreviewStart = System.currentTimeMillis();
		}
	}

	/** Ułożenie ciała własnej postaci w trakcie emotki albo jej podglądu w kole (Emotes.pose) albo null. */
	float[] pose() {
		String p = wheelPreview;
		if (p != null) {
			Mib189.hooks.add("emote_preview");
			return Emotes.pose(p, (System.currentTimeMillis() - wheelPreviewStart) / 1000.0);
		}
		String e = emote;
		if (e == null) return null;
		Mib189.hooks.add("emote");
		return Emotes.pose(e, (System.currentTimeMillis() - emoteStart) / 1000.0);
	}

	// emotki innych graczy MiB (od 1.2.0): emotes.json od launchera, czytany co 5 ticków
	private int othersTick;
	private pl.mibclient.mod.core.PlayerEmotes others = pl.mibclient.mod.core.PlayerEmotes.NONE;

	void tickOthers(Minecraft c) {
		if (mib.bridge != null && c.theWorld != null && ++othersTick % 5 == 0) others = mib.bridge.emotes();
	}

	/** Emotka innego gracza (poza ciała) albo null. */
	float[] poseOf(net.minecraft.entity.player.EntityPlayer p) {
		if (!on()) return null;
		float[] pose = others.pose(p.getUniqueID(), p.getName(), System.currentTimeMillis());
		if (pose != null) Mib189.hooks.add("emote_other");
		return pose;
	}

	/** Model gracza z pozą emotki (własna postać i od 1.2.0 inni gracze MiB, nie ręka w pierwszej osobie). */
	static final class EmoteModel extends ModelPlayer {
		EmoteModel(float size, boolean slim) {
			super(size, slim);
		}

		@Override
		public void setRotationAngles(float swing, float amount, float age, float yaw, float pitch, float scale, Entity e) {
			super.setRotationAngles(swing, amount, age, yaw, pitch, scale, e);
			Mib189 m = Mib189.get();
			// ręka w pierwszej osobie: gra układa model z samymi zerami
			if (m == null || (swing == 0 && amount == 0 && age == 0 && yaw == 0 && pitch == 0)) return;
			float[] p = e == Minecraft.getMinecraft().thePlayer ? m.emotes.pose()
					: e instanceof net.minecraft.entity.player.EntityPlayer ? m.emotes.poseOf((net.minecraft.entity.player.EntityPlayer) e) : null;
			if (p == null) return;
			pose(bipedHead, p, Emotes.HEAD);
			pose(bipedBody, p, Emotes.BODY);
			pose(bipedRightArm, p, Emotes.RIGHT_ARM);
			pose(bipedLeftArm, p, Emotes.LEFT_ARM);
			pose(bipedRightLeg, p, Emotes.RIGHT_LEG);
			pose(bipedLeftLeg, p, Emotes.LEFT_LEG);
			ModelBase.copyModelAngles(bipedHead, bipedHeadwear);
			ModelBase.copyModelAngles(bipedBody, bipedBodyWear);
			ModelBase.copyModelAngles(bipedRightArm, bipedRightArmwear);
			ModelBase.copyModelAngles(bipedLeftArm, bipedLeftArmwear);
			ModelBase.copyModelAngles(bipedRightLeg, bipedRightLegwear);
			ModelBase.copyModelAngles(bipedLeftLeg, bipedLeftLegwear);
		}

		/** Kąty części ciała z pozy (NaN = zostaje ruch z gry). */
		private static void pose(ModelRenderer part, float[] p, int i) {
			if (!Float.isNaN(p[i])) part.rotateAngleX = p[i];
			if (!Float.isNaN(p[i + 1])) part.rotateAngleY = p[i + 1];
			if (!Float.isNaN(p[i + 2])) part.rotateAngleZ = p[i + 2];
		}
	}

	/**
	 * Koło emotek: puszczenie klawisza albo kliknięcie włącza emotkę wskazaną myszą; Esc albo puszczenie w środku koła
	 * zamyka bez emotki. Postać i świat widać przez koło.
	 */
	static final class WheelScreen extends GuiScreen {
		private final Emotes189 emotes;
		private final EmoteWheel wheel;

		WheelScreen(Emotes189 emotes) {
			this.emotes = emotes;
			// darmowe i kupione emotki (od 1.2.0); więcej niż 10 — strony pod kółkiem myszy
			this.wheel = new EmoteWheel(emotes.available());
		}

		@Override
		public void handleMouseInput() throws IOException {
			super.handleMouseInput();
			int d = Mouse.getEventDWheel();
			if (d != 0) wheel.scroll(d);
		}

		@Override
		public void drawScreen(int mouseX, int mouseY, float partialTicks) {
			Mib189.hooks.add("emote_wheel");
			double mx = guiX(), my = guiY();
			int i = wheel.pick(width, height, mx, my);
			emotes.preview(i >= 0 ? wheel.id(i) : null);
			wheel.render(new ForgeCanvas(mc), width, height, mx, my);
		}

		private double guiX() {
			return Mouse.getX() * (double) width / mc.displayWidth;
		}

		private double guiY() {
			return height - Mouse.getY() * (double) height / mc.displayHeight - 1;
		}

		private void choose() {
			Mib189.hooks.add("emote_wheel_pick");
			int i = wheel.pick(width, height, guiX(), guiY());
			mc.displayGuiScreen(null);
			if (i >= 0) emotes.play(wheel.id(i));
		}

		@Override
		protected void mouseClicked(int mouseX, int mouseY, int button) throws IOException {
			if (button == 0) choose();
			else super.mouseClicked(mouseX, mouseY, button);
		}

		@Override
		public void handleKeyboardInput() throws IOException {
			if (!Keyboard.getEventKeyState() && Keyboard.getEventKey() == emotes.mib.emoteKey.getKeyCode()) {
				choose();
				return;
			}
			super.handleKeyboardInput();
		}

		@Override
		public void onGuiClosed() {
			emotes.preview(null);
		}

		@Override
		public boolean doesGuiPauseGame() {
			return false;
		}
	}

	/** Test uruchomienia: emotka na 5 s bez klawisza. */
	void startForTest(String id) {
		emote = id;
		emoteStart = System.currentTimeMillis();
		emoteEnd = emoteStart + 5000;
	}
}
