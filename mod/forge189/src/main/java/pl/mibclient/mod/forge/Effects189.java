package pl.mibclient.mod.forge;

import net.minecraft.client.Minecraft;
import net.minecraft.client.renderer.EntityRenderer;
import net.minecraft.client.shader.ShaderGroup;
import net.minecraft.util.ResourceLocation;
import pl.mibclient.mod.core.Setting;

/**
 * Color saturation i Motion blur na 1.8.9 (jak Looks.tickPost w kopii Fabric): efekt pełnoekranowy gry (ten sam co
 * „Super Secret Settings”) z łańcucha mibclient:shaders/post/mib_s&lt;nasycenie&gt;_b&lt;rozmycie&gt;.json — programy
 * mib_color i mib_blur w GLSL 1.20 (mod/tools/shaders.py, rodzina f0); rozmycie miesza klatkę z poprzednią.
 */
final class Effects189 {
	private final Mib189 mib;
	private String tried;
	private int attempts;

	Effects189(Mib189 mib) {
		this.mib = mib;
	}

	void tick(Minecraft c) {
		String want = effect();
		EntityRenderer er = c.entityRenderer;
		if (er == null) return;
		ShaderGroup g = er.getShaderGroup();
		String now = g == null ? null : g.getShaderGroupName();
		boolean self = c.thePlayer != null && c.getRenderViewEntity() == c.thePlayer;
		if (want != null && self) {
			String id = "mibclient:shaders/post/" + want + ".json";
			Mib189.hooks.add("post_effect");
			if (id.equals(now)) {
				Mib189.hooks.add("post_ok");
				return;
			}
			if (!id.equals(tried)) {
				tried = id;
				attempts = 0;
			}
			// najwyżej 3 próby (gra przy błędzie shadera wypisuje go w logu i wyłącza efekt)
			if (attempts++ < 3) er.loadShader(new ResourceLocation(id));
		} else {
			tried = null;
			if (now != null && now.startsWith("mibclient:")) er.stopUseShader();
		}
	}

	/** Efekt MiB do włączenia: mib_s&lt;nasycenie&gt;_b&lt;rozmycie&gt; albo null. */
	private String effect() {
		int s = 0, b = 0;
		if (mib.modules.isOn("color_saturation")) {
			String l = ((Setting.ChoiceSetting) mib.modules.def("color_saturation").setting("level")).get(mib.modules.state("color_saturation"));
			s = "gray".equals(l) ? 1 : "low".equals(l) ? 2 : "max".equals(l) ? 4 : 3;
		}
		if (mib.modules.isOn("motion_blur")) {
			String l = ((Setting.ChoiceSetting) mib.modules.def("motion_blur").setting("strength")).get(mib.modules.state("motion_blur"));
			b = "low".equals(l) ? 1 : "high".equals(l) ? 3 : 2;
		}
		return s == 0 && b == 0 ? null : "mib_s" + s + "_b" + b;
	}
}
