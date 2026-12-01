package pl.mibclient.mod.fabric.mixin;

import net.minecraft.client.gui.MibGfx;
import pl.mibclient.mod.fabric.compat.Gfx;
import org.spongepowered.asm.mixin.Mixin;
//#if MC < 26.1
import com.llamalad7.mixinextras.sugar.Local;
import net.minecraft.client.gui.MibGraphics;
import net.minecraft.client.renderer.PanoramaRenderer;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;
import pl.mibclient.mod.fabric.Logo;
//#endif
//#if MC < 1.20.5
import net.minecraft.client.gui.screens.TitleScreen;
//#elif MC >= 26.1
import net.minecraft.client.gui.screens.TitleScreen;
//#endif

/**
 * Motyw Halloween: zmrok i księżyc na panoramie menu gry (rysowane zaraz po panoramie, więc pod przyciskami).
 * Od 26.1 klasy panoramy nie ma — tam zmrok dokłada TitleScreenMixin, a ta wstawka jest pusta.
 * Do 1.20.4 panorama rysuje się bez GuiGraphics — zmrok w ekranie tytułowym zaraz po niej.
 */
//#if MC >= 26.1
@Mixin(TitleScreen.class)
public abstract class PanoramaRendererMixin {
}
//#elif MC >= 1.20.5
@Mixin(PanoramaRenderer.class)
public abstract class PanoramaRendererMixin {
	@Inject(method = "render", at = @At("TAIL"))
	private void mib$dusk(CallbackInfo ci, @Local(argsOnly = true) MibGfx g) {
		Logo.dusk(Gfx.of(g));
	}
}
//#else
@Mixin(TitleScreen.class)
public abstract class PanoramaRendererMixin {
	@Inject(method = "render", at = @At(value = "INVOKE", target = "Lnet/minecraft/client/renderer/PanoramaRenderer;render(FF)V", shift = At.Shift.AFTER))
	private void mib$dusk(MibGfx g, int mouseX, int mouseY, float delta, CallbackInfo ci) {
		Logo.dusk(Gfx.of(g));
	}
}
//#endif
