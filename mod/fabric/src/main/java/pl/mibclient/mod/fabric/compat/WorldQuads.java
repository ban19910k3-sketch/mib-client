//#if MC < 1.19.4
package pl.mibclient.mod.fabric.compat;

import com.mojang.blaze3d.vertex.DefaultVertexFormat;
import com.mojang.blaze3d.vertex.VertexFormat;
import net.minecraft.client.renderer.RenderType;

/**
 * Do 1.19.3 gra nie ma RenderType.debugQuads (znaczniki w świecie: Light level, Waypoints) — ten sam rodzaj rysowania
 * (kolorowe czworokąty, przezroczystość, bez pomijania tylnych ścian) jako własny RenderType: RenderType.create bywa
 * prywatne, a stany (RenderStateShard) są chronione — podklasa sięga do nich bez wstawek.
 */
public final class WorldQuads extends RenderType {
	public static final RenderType TYPE = new WorldQuads();

	private WorldQuads() {
		super("mibclient_quads", DefaultVertexFormat.POSITION_COLOR, VertexFormat.Mode.QUADS, 131072, false, true, () -> {
			POSITION_COLOR_SHADER.setupRenderState();
			TRANSLUCENT_TRANSPARENCY.setupRenderState();
			NO_CULL.setupRenderState();
		}, () -> {
			NO_CULL.clearRenderState();
			TRANSLUCENT_TRANSPARENCY.clearRenderState();
			POSITION_COLOR_SHADER.clearRenderState();
		});
	}
}
//#endif
