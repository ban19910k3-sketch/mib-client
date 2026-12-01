//#if MC < 1.19.4
package pl.mibclient.mod.fabric.compat;

import com.mojang.blaze3d.vertex.DefaultVertexFormat;
import com.mojang.blaze3d.vertex.VertexFormat;
import net.minecraft.client.renderer.RenderStateShard;
import net.minecraft.client.renderer.RenderType;

/** Do 1.19.3 gra nie ma RenderType.debugQuads (znaczniki w świecie: Light level, Waypoints) — ten sam rodzaj rysowania. */
public final class WorldQuads extends RenderType {
	public static final RenderType TYPE = RenderType.create("mibclient_quads", DefaultVertexFormat.POSITION_COLOR, VertexFormat.Mode.QUADS, 131072,
			false, true, RenderType.CompositeState.builder().setShaderState(RenderStateShard.POSITION_COLOR_SHADER)
					.setTransparencyState(RenderStateShard.TRANSLUCENT_TRANSPARENCY).setCullState(RenderStateShard.NO_CULL).createCompositeState(false));

	// podklasa tylko po to, żeby sięgnąć do RenderType.CompositeState (chronione)
	private WorldQuads() {
		super("mibclient_quads", DefaultVertexFormat.POSITION_COLOR, VertexFormat.Mode.QUADS, 256, false, true, () -> {}, () -> {});
	}
}
//#endif
