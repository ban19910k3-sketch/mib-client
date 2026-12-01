package pl.mibclient.mod.fabric.mixin;

import net.minecraft.client.gui.MibGfx;
import pl.mibclient.mod.fabric.compat.Gfx;
import org.spongepowered.asm.mixin.Mixin;
//#if MC < 1.20.2
import net.minecraft.client.gui.components.AbstractButton;
import com.llamalad7.mixinextras.injector.wrapoperation.Operation;
import com.llamalad7.mixinextras.injector.wrapoperation.WrapOperation;
import net.minecraft.client.gui.MibGraphics;
import net.minecraft.resources.MibId;
import org.spongepowered.asm.mixin.injection.At;
import pl.mibclient.mod.fabric.MibClient;
//#endif

/**
 * Halloween i Boże Narodzenie do 1.20.1: przyciski gry z arkusza moda zamiast widgets.png (tam leży też pasek
 * przedmiotów, więc paczka zasobów go nie podmienia). Od 1.20.2 robi to wbudowana paczka — wstawka jest pusta (na Screen, który jest w każdej wersji).
 */
//#if MC >= 1.20.2
@Mixin(net.minecraft.client.gui.screens.Screen.class)
//#elif MC >= 1.19.4
@Mixin(AbstractButton.class)
//#else
@Mixin(net.minecraft.client.gui.components.AbstractWidget.class)
//#endif
public abstract class LegacyButtonMixin {
	//#if MC < 1.20.2 && MC >= 1.20
	@WrapOperation(method = "renderWidget", at = @At(value = "INVOKE",
			target = "Lnet/minecraft/client/gui/MibGraphics;blitNineSliced(Lnet/minecraft/resources/MibId;IIIIIIIIII)V"))
	private void mib$themed(MibGfx g, MibId id, int x, int y, int w, int h, int sw, int sh, int uw, int vh, int u, int v, Operation<Void> original) {
		MibId t = MibClient.legacyWidgets;
		if (t != null) MibClient.hooks.add("holiday_buttons");
		original.call(g, t != null ? t : id, x, y, w, h, sw, sh, uw, vh, u, v);
	}
	//#elif MC >= 1.19.4 && MC < 1.20
	// 1.19.4: tekstura jest ustawiona przed rysowaniem (RenderSystem.setShaderTexture), blitNineSliced jej nie dostaje
	@WrapOperation(method = "renderWidget", at = @At(value = "INVOKE",
			target = "Lcom/mojang/blaze3d/systems/RenderSystem;setShaderTexture(ILnet/minecraft/resources/MibId;)V"))
	private void mib$themed(int slot, MibId id, Operation<Void> original) {
		MibId t = MibClient.legacyWidgets;
		if (t != null) MibClient.hooks.add("holiday_buttons");
		original.call(slot, t != null ? t : id);
	}
	//#elif MC < 1.19.4 && MC >= 1.17
	// do 1.19.3 przyciski (i tło suwaków) rysuje AbstractWidget.renderButton z widgets.png
	@WrapOperation(method = "renderButton", at = @At(value = "INVOKE",
			target = "Lcom/mojang/blaze3d/systems/RenderSystem;setShaderTexture(ILnet/minecraft/resources/MibId;)V"))
	private void mib$themed(int slot, MibId id, Operation<Void> original) {
		MibId t = MibClient.legacyWidgets;
		if (t != null) MibClient.hooks.add("holiday_buttons");
		original.call(slot, t != null ? t : id);
	}
	//#elif MC < 1.17
	// 1.16.5: tekstura przez TextureManager.bind (bez shaderów)
	@WrapOperation(method = "renderButton", at = @At(value = "INVOKE",
			target = "Lnet/minecraft/client/renderer/texture/TextureManager;bind(Lnet/minecraft/resources/MibId;)V"))
	private void mib$themed(net.minecraft.client.renderer.texture.TextureManager textures, MibId id, Operation<Void> original) {
		MibId t = MibClient.legacyWidgets;
		if (t != null) MibClient.hooks.add("holiday_buttons");
		original.call(textures, t != null ? t : id);
	}
	//#endif
}
