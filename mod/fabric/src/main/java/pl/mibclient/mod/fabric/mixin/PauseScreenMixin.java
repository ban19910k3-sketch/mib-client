package pl.mibclient.mod.fabric.mixin;

import net.minecraft.client.gui.screens.PauseScreen;
import org.spongepowered.asm.mixin.Mixin;
//#if MC < 1.19.3
import com.llamalad7.mixinextras.injector.wrapoperation.Operation;
import com.llamalad7.mixinextras.injector.wrapoperation.WrapOperation;
import com.mojang.blaze3d.vertex.PoseStack;
import net.minecraft.client.gui.Font;
import net.minecraft.network.chat.Component;
import org.spongepowered.asm.mixin.injection.At;
import pl.mibclient.mod.fabric.Logo;
//#endif

/**
 * Do 1.19.2 tytuł menu pauzy („Menu gry”) rysuje sam ekran — znika, gdy w jego miejscu jest logo MiB (Logo.top).
 * Od 1.19.3 tytuł to widżet, który chowa Logo — wstawka jest wtedy pusta.
 */
@Mixin(PauseScreen.class)
public abstract class PauseScreenMixin {
	//#if MC < 1.19.3
	@WrapOperation(method = "render", at = @At(value = "INVOKE",
			target = "Lnet/minecraft/client/gui/screens/PauseScreen;drawCenteredString(Lcom/mojang/blaze3d/vertex/PoseStack;Lnet/minecraft/client/gui/Font;Lnet/minecraft/network/chat/Component;III)V"))
	private void mib$title(PoseStack pose, Font font, Component text, int x, int y, int color, Operation<Void> original) {
		if (!Logo.pauseTitleHidden) original.call(pose, font, text, x, y, color);
	}
	//#endif
}
