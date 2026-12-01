package pl.mibclient.mod.forge;

import java.lang.reflect.Field;
import net.minecraft.client.Minecraft;
import net.minecraft.client.entity.EntityPlayerSP;
import net.minecraft.client.renderer.EntityRenderer;
import net.minecraft.client.settings.KeyBinding;
import net.minecraftforge.client.event.RenderPlayerEvent;
import net.minecraftforge.fml.common.eventhandler.SubscribeEvent;
import net.minecraftforge.fml.common.gameevent.TickEvent;
import net.minecraftforge.fml.relauncher.ReflectionHelper;
import pl.mibclient.mod.core.ModuleState;

/**
 * Kamera na 1.8.9 (jak w MibClient w kopii Fabric): Perspective (kamera 360° — na czas klatki postać „patrzy” tam, gdzie
 * kamera, ruch myszy obraca więc kamerę, a po klatce wraca prawdziwy kierunek postaci), Snaplook, Auto perspective (jazda),
 * Camera (odległość w trzeciej osobie i bez bujania) i ruch myszy dla Mousestrokes.
 */
final class Camera189 {
	//#if MC < 1.12
	/** EntityRenderer.thirdPersonDistance i thirdPersonDistanceTemp (nazwy MCP i SRG); od 1.12 odległość to stała 4 bloki. */
	private static final Field DIST = ReflectionHelper.findField(EntityRenderer.class, "thirdPersonDistance", "field_78490_B");
	private static final Field DIST_TEMP = ReflectionHelper.findField(EntityRenderer.class, "thirdPersonDistanceTemp", "field_78491_C");
	//#endif

	private final Mib189 mib;
	private boolean freeOn, freeToggled, swapped, pitchSwapped, distanceSet;
	private float freeYaw, freePitch, pitchTmp, prevPitchTmp;
	private float[] real;
	private int cameraBefore = -1, snapBefore = -1, autoBefore = -1;

	Camera189(Mib189 mib) {
		this.mib = mib;
	}

	private boolean on(String id) {
		return mib.modules.isOn(id);
	}

	void tick(Minecraft c) {
		EntityPlayerSP p = c.thePlayer;
		KeyBinding key = mib.perspectiveKey;
		boolean hold = mib.boolOpt("perspective", "hold");
		while (key.isPressed()) if (!hold) freeToggled = !freeToggled;
		if (!on("perspective") || p == null) freeToggled = false;
		boolean want = on("perspective") && p != null && c.currentScreen == null && (hold ? key.isKeyDown() : freeToggled);
		if (want && !freeOn) {
			freeOn = true;
			freeYaw = p.rotationYaw;
			freePitch = p.rotationPitch;
			cameraBefore = c.gameSettings.thirdPersonView;
			c.gameSettings.thirdPersonView = 1;
		} else if (!want && freeOn) {
			freeOn = false;
			if (cameraBefore >= 0) c.gameSettings.thirdPersonView = cameraBefore;
			cameraBefore = -1;
		}
		boolean snap = on("snaplook") && p != null && c.currentScreen == null && mib.snaplookKey.isKeyDown();
		if (snap && snapBefore < 0) {
			snapBefore = c.gameSettings.thirdPersonView;
			c.gameSettings.thirdPersonView = 2;
			Mib189.hooks.add("snaplook");
		} else if (!snap && snapBefore >= 0) {
			c.gameSettings.thirdPersonView = snapBefore;
			snapBefore = -1;
		}
		boolean auto = on("auto_perspective") && p != null && !freeOn && snapBefore < 0 && mib.boolOpt("auto_perspective", "riding") && p.ridingEntity != null;
		if (auto && autoBefore < 0) {
			autoBefore = c.gameSettings.thirdPersonView;
			c.gameSettings.thirdPersonView = 1;
			Mib189.hooks.add("auto_perspective");
		} else if (!auto && autoBefore >= 0) {
			c.gameSettings.thirdPersonView = autoBefore;
			autoBefore = -1;
		}
		applyCamera(c);
	}

	/** Camera: odległość kamery w trzeciej osobie (gra: 4 bloki) i bujanie z opcji gry (poprzednie ustawienie gracza wraca). */
	private void applyCamera(Minecraft c) {
		if (c.entityRenderer == null) return;
		boolean cam = on("camera");
		//#if MC < 1.12
		try {
			if (cam) {
				float d = mib.intOpt("camera", "distance");
				DIST.setFloat(c.entityRenderer, d);
				DIST_TEMP.setFloat(c.entityRenderer, d);
				distanceSet = true;
				Mib189.hooks.add("camera");
			} else if (distanceSet) {
				DIST.setFloat(c.entityRenderer, 4f);
				DIST_TEMP.setFloat(c.entityRenderer, 4f);
				distanceSet = false;
			}
		} catch (IllegalAccessException e) {
			// bez zmiany odległości
		}
		//#endif
		ModuleState st = mib.modules.state("camera");
		boolean noBob = cam && mib.boolOpt("camera", "no_bob");
		if (noBob) {
			if (!(st.option("prev_bob") instanceof Boolean)) {
				st.setOption("prev_bob", c.gameSettings.viewBobbing);
				mib.config.save();
			}
			c.gameSettings.viewBobbing = false;
		} else if (st.option("prev_bob") instanceof Boolean) {
			c.gameSettings.viewBobbing = (Boolean) st.option("prev_bob");
			st.setOption("prev_bob", null);
			mib.config.save();
		}
	}

	@SubscribeEvent
	public void onRender(TickEvent.RenderTickEvent e) {
		Minecraft c = Minecraft.getMinecraft();
		EntityPlayerSP p = c.thePlayer;
		if (e.phase == TickEvent.Phase.START) {
			if (freeOn && p != null) {
				real = new float[] {p.rotationYaw, p.rotationPitch, p.prevRotationYaw, p.prevRotationPitch};
				p.rotationYaw = p.prevRotationYaw = freeYaw;
				p.rotationPitch = p.prevRotationPitch = freePitch;
				swapped = true;
			}
			return;
		}
		if (swapped) {
			swapped = false;
			if (p != null && real != null) {
				// ruch myszy w tej klatce obrócił kamerę; postać wraca do swojego kierunku, cel pod celownikiem też
				freeYaw = p.rotationYaw;
				freePitch = Math.max(-90f, Math.min(90f, p.rotationPitch));
				p.rotationYaw = real[0];
				p.rotationPitch = real[1];
				p.prevRotationYaw = real[2];
				p.prevRotationPitch = real[3];
				c.entityRenderer.getMouseOver(1f);
				Mib189.hooks.add("freelook");
			}
		}
		if (on("mousestrokes") && c.inGameHasFocus && c.mouseHelper != null) {
			float f = c.gameSettings.mouseSensitivity * 0.6f + 0.2f, k = f * f * f * 8f;
			int dx = c.mouseHelper.deltaX, dy = c.mouseHelper.deltaY;
			if (dx != 0 || dy != 0) mib.meters.mouse.move(dx * k, -dy * k, mib.intOpt("mousestrokes", "sensitivity"), System.currentTimeMillis());
		}
	}

	//#if MC >= 1.12
	/**
	 * Camera od 1.12: gra ma odległość kamery jako stałą (4 bloki), więc mod odsuwa kamerę dalej wzdłuż kierunku patrzenia
	 * tuż przed obrotem kamery (CameraSetup przychodzi po odsunięciu o 4 bloki w trzeciej osobie).
	 */
	@SubscribeEvent
	public void onCameraSetup(net.minecraftforge.client.event.EntityViewRenderEvent.CameraSetup e) {
		Minecraft c = Minecraft.getMinecraft();
		if (!on("camera") || c.gameSettings.thirdPersonView == 0) return;
		Mib189.hooks.add("camera");
		float extra = mib.intOpt("camera", "distance") - 4f;
		if (extra != 0f) net.minecraft.client.renderer.GlStateManager.translate(0f, 0f, -extra);
	}
	//#endif

	/** Postać w kamerze 360° ma głowę ustawioną jak naprawdę (nie jak kamera). */
	@SubscribeEvent
	public void onPlayerPre(RenderPlayerEvent.Pre e) {
		if (!swapped || real == null || e.entityPlayer != Minecraft.getMinecraft().thePlayer) return;
		pitchTmp = e.entityPlayer.rotationPitch;
		prevPitchTmp = e.entityPlayer.prevRotationPitch;
		e.entityPlayer.rotationPitch = real[1];
		e.entityPlayer.prevRotationPitch = real[3];
		pitchSwapped = true;
	}

	@SubscribeEvent
	public void onPlayerPost(RenderPlayerEvent.Post e) {
		if (!pitchSwapped) return;
		pitchSwapped = false;
		e.entityPlayer.rotationPitch = pitchTmp;
		e.entityPlayer.prevRotationPitch = prevPitchTmp;
	}

	boolean freelook() {
		return freeOn;
	}

	/** Jak klawisz Perspective w trybie przełączania (test uruchomienia); wyłączenie od razu przywraca poprzedni widok. */
	void setFree(boolean on) {
		freeToggled = on;
		if (!on && freeOn) {
			freeOn = false;
			if (cameraBefore >= 0) Minecraft.getMinecraft().gameSettings.thirdPersonView = cameraBefore;
			cameraBefore = -1;
		}
	}
}
