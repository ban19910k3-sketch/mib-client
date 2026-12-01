package pl.mibclient.mod.forge;

import java.lang.reflect.Field;
import java.util.ArrayList;
import java.util.List;
import net.minecraft.block.material.Material;
import net.minecraft.client.Minecraft;
import net.minecraft.client.audio.SoundHandler;
import net.minecraft.client.audio.SoundManager;
import net.minecraft.util.BlockPos;
import net.minecraft.world.EnumSkyBlock;
import net.minecraftforge.fml.common.gameevent.TickEvent;
import net.minecraftforge.fml.common.eventhandler.SubscribeEvent;
import net.minecraftforge.fml.relauncher.ReflectionHelper;
import org.lwjgl.openal.AL;
import org.lwjgl.openal.AL10;
import org.lwjgl.openal.AL11;
import org.lwjgl.openal.ALC10;
import org.lwjgl.openal.ALCcontext;
import org.lwjgl.openal.EFX10;
import paulscode.sound.Library;
import paulscode.sound.Source;
import paulscode.sound.libraries.ChannelLWJGLOpenAL;

/**
 * Sound filters na Forge (od 1.1.1; jak SoundFilters w kopii Fabric): pod wodą dźwięki stłumione (filtr dolnoprzepustowy
 * EFX), w jaskiniach z pogłosem. Gra (paulscode SoundSystem na OpenAL z LWJGL 2) nie daje miejsca na filtr przy starcie
 * dźwięku, więc mod co tick ustawia filtry wszystkim grającym źródłom (nowe dostają je najpóźniej po 50 ms).
 */
final class Sound189 {
	private static final Field MANAGER = ReflectionHelper.findField(SoundHandler.class, "sndManager", "field_147694_f");
	private static final Field SYSTEM = ReflectionHelper.findField(SoundManager.class, "sndSystem", "field_148620_e");
	private static Field library;

	private final Mib189 mib;
	private boolean water, cave, was, broken;
	private ALCcontext context;
	private boolean ok;
	private int lowpass, slot, reverb;

	Sound189(Mib189 mib) {
		this.mib = mib;
	}

	@SubscribeEvent
	public void onTick(TickEvent.ClientTickEvent e) {
		if (e.phase != TickEvent.Phase.END || broken) return;
		Minecraft c = Minecraft.getMinecraft();
		if (!mib.modules.isOn("sound_filters") || c.thePlayer == null || c.theWorld == null) {
			water = cave = false;
		} else {
			water = mib.boolOpt("sound_filters", "water") && c.thePlayer.isInsideOfMaterial(Material.water);
			BlockPos eye = new BlockPos(c.thePlayer.posX, c.thePlayer.posY + c.thePlayer.getEyeHeight(), c.thePlayer.posZ);
			cave = mib.boolOpt("sound_filters", "caves") && !water && !c.theWorld.canSeeSky(eye) && c.theWorld.getLightFor(EnumSkyBlock.SKY, eye) < 6;
		}
		if (!water && !cave && !was) return;
		apply(c);
		was = water || cave;
	}

	/** Filtry na wszystkich źródłach OpenAL, które gra ma teraz otwarte. */
	private void apply(Minecraft c) {
		try {
			if (!AL.isCreated()) return;
			ALCcontext ctx = ALC10.alcGetCurrentContext();
			if (ctx != context) setup(ctx);
			if (!ok) return;
			Object sys = SYSTEM.get(MANAGER.get(c.getSoundHandler()));
			if (sys == null) return;
			if (library == null) library = ReflectionHelper.findField(paulscode.sound.SoundSystem.class, "soundLibrary");
			Library lib = (Library) library.get(sys);
			if (lib == null) return;
			List<Source> sources;
			try {
				sources = new ArrayList<Source>(lib.getSources().values());
			} catch (RuntimeException busy) {
				return; // wątek dźwięku właśnie zmienia listę — następny tick
			}
			int n = 0;
			for (Source s : sources) {
				if (s == null || !(s.channel instanceof ChannelLWJGLOpenAL)) continue;
				java.nio.IntBuffer id = ((ChannelLWJGLOpenAL) s.channel).ALSource;
				if (id == null || id.capacity() < 1) continue;
				int src = id.get(0);
				AL10.alSourcei(src, EFX10.AL_DIRECT_FILTER, water ? lowpass : EFX10.AL_FILTER_NULL);
				AL11.alSource3i(src, EFX10.AL_AUXILIARY_SEND_FILTER, cave ? slot : EFX10.AL_EFFECTSLOT_NULL, 0, EFX10.AL_FILTER_NULL);
				n++;
			}
			AL10.alGetError();
			if (n > 0 && (water || cave)) Mib189.hooks.add("sound_filters");
		} catch (Throwable t) {
			broken = true; // bez EFX albo inna biblioteka dźwięku: moduł nic nie robi
		}
	}

	/** Efekty dla bieżącego kontekstu OpenAL (F3+T i zmiana urządzenia tworzą nowy). */
	private void setup(ALCcontext ctx) {
		context = ctx;
		ok = false;
		if (ctx == null || !ALC10.alcIsExtensionPresent(AL.getDevice(), "ALC_EXT_EFX")) return;
		AL10.alGetError();
		reverb = EFX10.alGenEffects();
		EFX10.alEffecti(reverb, EFX10.AL_EFFECT_TYPE, EFX10.AL_EFFECT_REVERB);
		EFX10.alEffectf(reverb, EFX10.AL_REVERB_DECAY_TIME, 2.6f);
		EFX10.alEffectf(reverb, EFX10.AL_REVERB_GAIN, 0.28f);
		EFX10.alEffectf(reverb, EFX10.AL_REVERB_DENSITY, 0.9f);
		slot = EFX10.alGenAuxiliaryEffectSlots();
		EFX10.alAuxiliaryEffectSloti(slot, EFX10.AL_EFFECTSLOT_EFFECT, reverb);
		lowpass = EFX10.alGenFilters();
		EFX10.alFilteri(lowpass, EFX10.AL_FILTER_TYPE, EFX10.AL_FILTER_LOWPASS);
		EFX10.alFilterf(lowpass, EFX10.AL_LOWPASS_GAIN, 0.85f);
		EFX10.alFilterf(lowpass, EFX10.AL_LOWPASS_GAINHF, 0.12f);
		ok = AL10.alGetError() == AL10.AL_NO_ERROR;
	}
}
