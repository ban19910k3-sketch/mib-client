//#if MC < 1.17
package pl.mibclient.mod.fabric.mixin;

import net.minecraft.client.renderer.entity.LivingEntityRenderer;
import net.minecraft.client.renderer.entity.layers.RenderLayer;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.gen.Invoker;

/** Do 1.16.5: chroniona LivingEntityRenderer.addLayer dla PlayerRendererMixin. */
@Mixin(LivingEntityRenderer.class)
public interface LivingEntityRendererInvoker {
	@Invoker("addLayer")
	@SuppressWarnings("rawtypes")
	boolean mib$addLayer(RenderLayer layer);
}
//#endif
