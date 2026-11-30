package pl.mibclient.mod.fabric.mixin;

import org.spongepowered.asm.mixin.Mixin;
//#if MC < 1.20.2
import net.minecraft.client.gui.components.AbstractSliderButton;
import com.llamalad7.mixinextras.injector.wrapoperation.Operation;
import com.llamalad7.mixinextras.injector.wrapoperation.WrapOperation;
import net.minecraft.client.gui.MibGraphics;
import net.minecraft.resources.MibId;
import org.spongepowered.asm.mixin.injection.At;
import pl.mibclient.mod.fabric.MibClient;
//#endif

/**
 * Halloween i Boże Narodzenie do 1.20.1: suwaki gry z arkusza moda zamiast slider.png (jak przyciski —
 * LegacyButtonMixin). Od 1.20.2 robi to wbudowana paczka — wstawka jest pusta (na Screen, który jest w każdej wersji).
 */
//#if MC < 1.20.2
@Mixin(AbstractSliderButton.class)
//#else
@Mixin(net.minecraft.client.gui.screens.Screen.class)
//#endif
public abstract class LegacySliderMixin {
	//#if MC < 1.20.2
	@WrapOperation(method = "renderWidget", at = @At(value = "INVOKE",
			target = "Lnet/minecraft/client/gui/MibGraphics;blitNineSliced(Lnet/minecraft/resources/MibId;IIIIIIIIII)V"))
	private void mib$themed(MibGraphics g, MibId id, int x, int y, int w, int h, int sw, int sh, int uw, int vh, int u, int v, Operation<Void> original) {
		MibId t = MibClient.legacySlider;
		if (t != null) MibClient.hooks.add("holiday_sliders");
		original.call(g, t != null ? t : id, x, y, w, h, sw, sh, uw, vh, u, v);
	}
	//#endif
}
