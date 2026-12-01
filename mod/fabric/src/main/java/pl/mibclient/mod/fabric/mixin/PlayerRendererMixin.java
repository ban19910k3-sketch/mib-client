//#if MC < 1.17
package pl.mibclient.mod.fabric.mixin;

import net.minecraft.client.renderer.entity.LivingEntityRenderer;
import net.minecraft.client.renderer.entity.RenderLayerParent;
import net.minecraft.client.renderer.entity.player.PlayerRenderer;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;
import pl.mibclient.mod.fabric.AuraLayer;
import pl.mibclient.mod.fabric.FairyWingsLayer;
import pl.mibclient.mod.fabric.HatLayer;
import pl.mibclient.mod.fabric.PetLayer;

/**
 * Do 1.16.5 Fabric API nie ma zdarzenia rejestracji warstw postaci (LivingEntityFeatureRendererRegistrationCallback):
 * czapka, skrzydła wróżki, aura i pet MiB dopisane na końcu konstruktora PlayerRenderer (obu wyglądów postaci).
 */
@Mixin(PlayerRenderer.class)
public abstract class PlayerRendererMixin {
	// konstruktor z wyglądem (slim): woła go też PlayerRenderer(dispatcher), więc warstwy dostają oba wyglądy postaci
	@Inject(method = "<init>(Lnet/minecraft/client/renderer/entity/EntityRenderDispatcher;Z)V", at = @At("TAIL"))
	@SuppressWarnings({"rawtypes", "unchecked"})
	private void mib$layers(CallbackInfo ci) {
		RenderLayerParent parent = (RenderLayerParent) (Object) this;
		LivingEntityRendererInvoker r = (LivingEntityRendererInvoker) (Object) this;
		r.mib$addLayer(new HatLayer(parent));
		r.mib$addLayer(new FairyWingsLayer(parent));
		r.mib$addLayer(new AuraLayer(parent));
		r.mib$addLayer(new PetLayer(parent));
	}
}
//#endif
