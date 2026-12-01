//#if MC < 1.17
package pl.mibclient.mod.fabric.compat;

import net.minecraft.client.Minecraft;
import net.minecraft.resources.ResourceLocation;

/** Do 1.16.5 bez shaderów: tekstura do rysowania przez TextureManager.bind (MibPp zamienia RenderSystem.setShaderTexture(0, …)). */
public final class Gl {
	private Gl() {
	}

	public static void texture(ResourceLocation tex) {
		Minecraft.getInstance().getTextureManager().bind(tex);
	}
}
//#endif
