package pl.mibclient.mod.fabric.mixin;

import com.llamalad7.mixinextras.injector.ModifyExpressionValue;
import com.llamalad7.mixinextras.sugar.Local;
import java.util.List;
import net.minecraft.client.gui.components.DebugScreenOverlay;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.ModifyVariable;
import pl.mibclient.mod.fabric.Extras;

/** Custom F3: krótsza lewa kolumna ekranu F3 i chowanie prawej. */
@Mixin(DebugScreenOverlay.class)
public abstract class DebugScreenOverlayMixin {
	//#if MC >= 26.1
	@ModifyVariable(method = "extractLines", at = @At("HEAD"), argsOnly = true)
	//#elif MC >= 1.20
	@ModifyVariable(method = "renderLines", at = @At("HEAD"), argsOnly = true)
	//#endif
	//#if MC >= 1.20
	private List<String> mib$lines(List<String> lines, @Local(argsOnly = true) boolean left) {
		return Extras.debugLines(lines, left);
	}
	//#else
	// do 1.19.4 każda kolumna ma swoją metodę rysowania, a linie biorą z getGameInformation/getSystemInformation
	@ModifyExpressionValue(method = "drawGameInformation", at = @At(value = "INVOKE",
			target = "Lnet/minecraft/client/gui/components/DebugScreenOverlay;getGameInformation()Ljava/util/List;"))
	private List<String> mib$left(List<String> lines) {
		return Extras.debugLines(lines, true);
	}

	@ModifyExpressionValue(method = "drawSystemInformation", at = @At(value = "INVOKE",
			target = "Lnet/minecraft/client/gui/components/DebugScreenOverlay;getSystemInformation()Ljava/util/List;"))
	private List<String> mib$right(List<String> lines) {
		return Extras.debugLines(lines, false);
	}
	//#endif
}
