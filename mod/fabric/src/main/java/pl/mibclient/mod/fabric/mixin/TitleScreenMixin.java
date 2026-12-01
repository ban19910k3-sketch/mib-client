package pl.mibclient.mod.fabric.mixin;

import net.minecraft.client.gui.MibGfx;
import pl.mibclient.mod.fabric.compat.Gfx;
import com.llamalad7.mixinextras.injector.wrapoperation.Operation;
import com.llamalad7.mixinextras.injector.wrapoperation.WrapOperation;
import net.minecraft.client.gui.Font;
import net.minecraft.client.gui.MibGraphics;
//#if MC >= 1.19.4
import net.minecraft.client.gui.components.LogoRenderer;
//#else
import com.llamalad7.mixinextras.sugar.Local;
import com.mojang.blaze3d.systems.RenderSystem;
import com.mojang.blaze3d.vertex.PoseStack;
//#endif
//#if MC >= 1.20
import net.minecraft.client.gui.components.SplashRenderer;
//#endif
import net.minecraft.client.gui.screens.TitleScreen;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
//#if MC >= 26.1
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;
//#endif
import pl.mibclient.mod.fabric.Logo;
import pl.mibclient.mod.fabric.MibClient;

/**
 * Ekran tytułowy MiB: duże logo MiB Client zamiast logo Minecrafta, bez żółtego napisu (splash)
 * i bez napisu z wersją w lewym dolnym rogu („Minecraft 1.21.11/Fabric (Modded)”).
 */
@Mixin(TitleScreen.class)
public abstract class TitleScreenMixin {
	//#if MC >= 26.1
	// motyw Halloween: zmrok zaraz po panoramie (do 1.21.11 robi to PanoramaRendererMixin)
	@Inject(method = "extractRenderState", at = @At(value = "INVOKE",
			target = "Lnet/minecraft/client/gui/screens/TitleScreen;extractPanorama(Lnet/minecraft/client/gui/MibGraphics;F)V", shift = At.Shift.AFTER))
	private void mib$dusk(MibGfx g, int mouseX, int mouseY, float delta, CallbackInfo ci) {
		Logo.dusk(Gfx.of(g));
	}
	//#endif

	//#if MC >= 26.1
	@WrapOperation(method = "extractRenderState", at = @At(value = "INVOKE",
			target = "Lnet/minecraft/client/gui/components/LogoRenderer;extractRenderState(Lnet/minecraft/client/gui/MibGraphics;IF)V"))
	//#elif MC >= 1.19.4
	@WrapOperation(method = "render", at = @At(value = "INVOKE",
			target = "Lnet/minecraft/client/gui/components/LogoRenderer;renderLogo(Lnet/minecraft/client/gui/MibGraphics;IF)V"))
	//#endif
	//#if MC >= 1.19.4
	private void mib$logo(LogoRenderer logo, MibGfx g, int screenWidth, float alpha, Operation<Void> original) {
		Logo.drawTitle(Gfx.of(g), screenWidth, alpha);
	}
	//#else
	// do 1.19.3 logo Minecrafta rysuje sam ekran tytułowy (blitOutlineBlack — obrazek z czarną obwódką; przezroczystość
	// w kolorze shadera), a pod nim napis „Java Edition” — w miejsce logo MiB, napis znika
	@WrapOperation(method = "render", at = @At(value = "INVOKE",
			target = "Lnet/minecraft/client/gui/screens/TitleScreen;blitOutlineBlack(IILjava/util/function/BiConsumer;)V"))
	private void mib$logo(TitleScreen self, int x, int y, java.util.function.BiConsumer<Integer, Integer> draw, Operation<Void> original,
			@Local(argsOnly = true) PoseStack pose) {
		//#if MC >= 1.17
		Logo.drawTitle(new MibGraphics(pose), self.width, RenderSystem.getShaderColor()[3]);
		//#else
		Logo.drawTitle(new MibGraphics(pose), self.width, 1f);
		//#endif
	}

	@WrapOperation(method = "render", at = @At(value = "INVOKE",
			target = "Lnet/minecraft/client/gui/screens/TitleScreen;blit(Lcom/mojang/blaze3d/vertex/PoseStack;IIFFIIII)V"))
	private void mib$edition(MibGfx g, int x, int y, float u, float v, int w, int h, int tw, int th, Operation<Void> original) {
		MibClient.hooks.add("edition");
	}
	//#endif

	//#if MC >= 26.1
	@WrapOperation(method = "extractRenderState", at = @At(value = "INVOKE",
			target = "Lnet/minecraft/client/gui/components/SplashRenderer;extractRenderState(Lnet/minecraft/client/gui/MibGraphics;ILnet/minecraft/client/gui/Font;F)V"))
	private void mib$splash(SplashRenderer splash, MibGfx g, int screenWidth, Font font, float alpha, Operation<Void> original) {
		MibClient.hooks.add("splash");
	}
	//#elif MC >= 1.21.6
	@WrapOperation(method = "render", at = @At(value = "INVOKE",
			target = "Lnet/minecraft/client/gui/components/SplashRenderer;render(Lnet/minecraft/client/gui/MibGraphics;ILnet/minecraft/client/gui/Font;F)V"))
	private void mib$splash(SplashRenderer splash, MibGfx g, int screenWidth, Font font, float alpha, Operation<Void> original) {
		MibClient.hooks.add("splash");
	}
	//#elif MC >= 1.20
	@WrapOperation(method = "render", at = @At(value = "INVOKE",
			target = "Lnet/minecraft/client/gui/components/SplashRenderer;render(Lnet/minecraft/client/gui/MibGraphics;ILnet/minecraft/client/gui/Font;I)V"))
	private void mib$splash(SplashRenderer splash, MibGfx g, int screenWidth, Font font, int color, Operation<Void> original) {
		MibClient.hooks.add("splash");
	}
	//#else
	// do 1.19.4 żółty napis rysuje sam ekran tytułowy (jedyny wyśrodkowany tekst)
	@WrapOperation(method = "render", at = @At(value = "INVOKE",
			target = "Lnet/minecraft/client/gui/screens/TitleScreen;drawCenteredString(Lcom/mojang/blaze3d/vertex/PoseStack;Lnet/minecraft/client/gui/Font;Ljava/lang/String;III)V"))
	private void mib$splash(MibGfx g, Font font, String text, int x, int y, int color, Operation<Void> original) {
		MibClient.hooks.add("splash");
	}
	//#endif

	// Napis z wersją gry: jedyny tekst rysowany bezpośrednio przez ekran tytułowy (reszta to przyciski)
	//#if MC >= 26.1
	@WrapOperation(method = "extractRenderState", at = @At(value = "INVOKE",
			target = "Lnet/minecraft/client/gui/MibGraphics;text(Lnet/minecraft/client/gui/Font;Ljava/lang/String;III)V"))
	private void mib$version(MibGfx g, Font font, String text, int x, int y, int color, Operation<Void> original) {
		if (!hideVersion(text)) original.call(g, font, text, x, y, color);
	}
	//#elif MC >= 1.21.6
	@WrapOperation(method = "render", at = @At(value = "INVOKE",
			target = "Lnet/minecraft/client/gui/MibGraphics;drawString(Lnet/minecraft/client/gui/Font;Ljava/lang/String;III)V"))
	private void mib$version(MibGfx g, Font font, String text, int x, int y, int color, Operation<Void> original) {
		if (!hideVersion(text)) original.call(g, font, text, x, y, color);
	}
	//#elif MC >= 1.20
	@WrapOperation(method = "render", at = @At(value = "INVOKE",
			target = "Lnet/minecraft/client/gui/MibGraphics;drawString(Lnet/minecraft/client/gui/Font;Ljava/lang/String;III)I"))
	private int mib$version(MibGfx g, Font font, String text, int x, int y, int color, Operation<Integer> original) {
		return hideVersion(text) ? 0 : original.call(g, font, text, x, y, color);
	}
	//#else
	@WrapOperation(method = "render", at = @At(value = "INVOKE",
			target = "Lnet/minecraft/client/gui/screens/TitleScreen;drawString(Lcom/mojang/blaze3d/vertex/PoseStack;Lnet/minecraft/client/gui/Font;Ljava/lang/String;III)V"))
	private void mib$version(MibGfx g, Font font, String text, int x, int y, int color, Operation<Void> original) {
		if (!hideVersion(text)) original.call(g, font, text, x, y, color);
	}
	//#endif

	private static boolean hideVersion(String text) {
		if (text == null || !text.startsWith("Minecraft")) return false;
		MibClient.hooks.add("version");
		return true;
	}
}
