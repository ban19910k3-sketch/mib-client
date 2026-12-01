package pl.mibclient.mod.fabric.mixin;

import com.llamalad7.mixinextras.injector.ModifyExpressionValue;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Slice;
import pl.mibclient.mod.fabric.MibClient;
//#if MC >= 26.1
import net.minecraft.client.renderer.LightmapRenderStateExtractor;
//#else
import net.minecraft.client.renderer.LightTexture;
//#endif

/** Brightness: podmienia odczyt jasności (gamma) przy liczeniu oświetlenia, bez zmiany opcji gracza. */
//#if MC >= 26.1
@Mixin(LightmapRenderStateExtractor.class)
//#else
@Mixin(LightTexture.class)
//#endif
public abstract class LightTextureMixin {
	//#if MC >= 26.1
	@ModifyExpressionValue(method = "extract",
	//#elif MC >= 1.19
	@ModifyExpressionValue(method = "updateLightTexture",
	//#endif
	//#if MC >= 1.19
			slice = @Slice(from = @At(value = "INVOKE", target = "Lnet/minecraft/client/Options;gamma()Lnet/minecraft/client/OptionInstance;")),
			at = @At(value = "INVOKE", target = "Lnet/minecraft/client/OptionInstance;get()Ljava/lang/Object;", ordinal = 0))
	private Object mib$gamma(Object original) {
		Double g = MibClient.get().gammaOverride();
		return g != null ? g : original;
	}
	//#else
	// do 1.18.2 jasność to pole Options.gamma
	@ModifyExpressionValue(method = "updateLightTexture", at = @At(value = "FIELD", target = "Lnet/minecraft/client/Options;gamma:D", opcode = org.objectweb.asm.Opcodes.GETFIELD))
	private double mib$gamma(double original) {
		Double g = MibClient.get().gammaOverride();
		return g != null ? g : original;
	}
	//#endif
}
