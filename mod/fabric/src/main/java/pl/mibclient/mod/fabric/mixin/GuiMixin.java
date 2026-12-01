package pl.mibclient.mod.fabric.mixin;

import net.minecraft.client.gui.MibGfx;
import pl.mibclient.mod.fabric.compat.Gfx;
import com.llamalad7.mixinextras.injector.ModifyExpressionValue;
import com.llamalad7.mixinextras.injector.wrapoperation.Operation;
import com.llamalad7.mixinextras.injector.wrapoperation.WrapOperation;
import net.minecraft.client.gui.MibGraphics;
//#if MC >= 1.21
import net.minecraft.client.DeltaTracker;
//#endif
import net.minecraft.client.gui.MibHud;
//#if MC >= 1.20.3
import net.minecraft.network.chat.numbers.BlankFormat;
import net.minecraft.network.chat.numbers.NumberFormat;
//#endif
import net.minecraft.resources.MibId;
import net.minecraft.world.entity.player.Player;
import net.minecraft.world.scores.Objective;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;
import pl.mibclient.mod.fabric.VanillaHud;
import pl.mibclient.mod.fabric.MibClient;
//#if MC >= 26.3
import com.mojang.renderpearl.api.pipeline.RenderPipeline;
//#elif MC >= 1.21.6
import com.mojang.blaze3d.pipeline.RenderPipeline;
//#elif MC >= 1.21.2
import java.util.function.Function;
import net.minecraft.client.renderer.RenderType;
//#endif

/**
 * HUD gry: Custom crosshair (podmienia tylko obrazek celownika — reszta zostaje z gry: wskaźnik ładowania ataku,
 * ukrycie w trzeciej osobie i trybie widza, osie F3), Saturation na ikonach jedzenia, Scoreboard i Title tweaker.
 */
@Mixin(MibHud.class)
public abstract class GuiMixin {
	//#if MC >= 26.3
	@WrapOperation(method = "extractCrosshair", at = @At(value = "INVOKE",
			target = "Lnet/minecraft/client/gui/MibGraphics;blitSprite(Lcom/mojang/renderpearl/api/pipeline/RenderPipeline;Lnet/minecraft/resources/MibId;IIII)V"))
	private void mib$crosshair(MibGfx g, RenderPipeline pipeline, MibId id, int x, int y, int w, int h, Operation<Void> original) {
		if (!isCrosshair(id) || !MibClient.get().drawCrosshair(Gfx.of(g))) original.call(g, pipeline, id, x, y, w, h);
	}
	//#elif MC >= 26.1
	@WrapOperation(method = "extractCrosshair", at = @At(value = "INVOKE",
			target = "Lnet/minecraft/client/gui/MibGraphics;blitSprite(Lcom/mojang/blaze3d/pipeline/RenderPipeline;Lnet/minecraft/resources/MibId;IIII)V"))
	private void mib$crosshair(MibGfx g, RenderPipeline pipeline, MibId id, int x, int y, int w, int h, Operation<Void> original) {
		if (!isCrosshair(id) || !MibClient.get().drawCrosshair(Gfx.of(g))) original.call(g, pipeline, id, x, y, w, h);
	}
	//#elif MC >= 1.21.6
	@WrapOperation(method = "renderCrosshair", at = @At(value = "INVOKE",
			target = "Lnet/minecraft/client/gui/MibGraphics;blitSprite(Lcom/mojang/blaze3d/pipeline/RenderPipeline;Lnet/minecraft/resources/MibId;IIII)V"))
	private void mib$crosshair(MibGfx g, RenderPipeline pipeline, MibId id, int x, int y, int w, int h, Operation<Void> original) {
		if (!isCrosshair(id) || !MibClient.get().drawCrosshair(Gfx.of(g))) original.call(g, pipeline, id, x, y, w, h);
	}
	//#elif MC >= 1.21.2
	@WrapOperation(method = "renderCrosshair", at = @At(value = "INVOKE",
			target = "Lnet/minecraft/client/gui/MibGraphics;blitSprite(Ljava/util/function/Function;Lnet/minecraft/resources/MibId;IIII)V"))
	private void mib$crosshair(MibGfx g, Function<MibId, RenderType> type, MibId id, int x, int y, int w, int h, Operation<Void> original) {
		if (!isCrosshair(id) || !MibClient.get().drawCrosshair(Gfx.of(g))) original.call(g, type, id, x, y, w, h);
	}
	//#elif MC >= 1.20.2
	@WrapOperation(method = "renderCrosshair", at = @At(value = "INVOKE",
			target = "Lnet/minecraft/client/gui/MibGraphics;blitSprite(Lnet/minecraft/resources/MibId;IIII)V"))
	private void mib$crosshair(MibGfx g, MibId id, int x, int y, int w, int h, Operation<Void> original) {
		if (!isCrosshair(id) || !MibClient.get().drawCrosshair(Gfx.of(g))) original.call(g, id, x, y, w, h);
	}
	//#elif MC >= 1.20
	// 1.20–1.20.1: celownik to wycinek 15×15 z lewego górnego rogu icons.png (wskaźnik ataku obok ma inne współrzędne)
	@WrapOperation(method = "renderCrosshair", at = @At(value = "INVOKE",
			target = "Lnet/minecraft/client/gui/MibGraphics;blit(Lnet/minecraft/resources/MibId;IIIIII)V"))
	private void mib$crosshair(MibGfx g, MibId id, int x, int y, int u, int v, int w, int h, Operation<Void> original) {
		if (u != 0 || v != 0 || w != 15 || h != 15 || !MibClient.get().drawCrosshair(Gfx.of(g))) original.call(g, id, x, y, u, v, w, h);
	}
	//#elif MC >= 1.19.4
	// 1.19.4: ten sam wycinek, ale tekstura jest ustawiona wcześniej (RenderSystem.setShaderTexture), a blit jest statyczny
	@WrapOperation(method = "renderCrosshair", at = @At(value = "INVOKE",
			target = "Lnet/minecraft/client/gui/MibHud;blit(Lcom/mojang/blaze3d/vertex/PoseStack;IIIIII)V"))
	private void mib$crosshair(MibGfx g, int x, int y, int u, int v, int w, int h, Operation<Void> original) {
		if (u != 0 || v != 0 || w != 15 || h != 15 || !MibClient.get().drawCrosshair(Gfx.of(g))) original.call(g, x, y, u, v, w, h);
	}
	//#else
	// do 1.19.3 ten blit jest metodą obiektu (GuiComponent)
	@WrapOperation(method = "renderCrosshair", at = @At(value = "INVOKE",
			target = "Lnet/minecraft/client/gui/MibHud;blit(Lcom/mojang/blaze3d/vertex/PoseStack;IIIIII)V"))
	private void mib$crosshair(MibHud self, MibGfx g, int x, int y, int u, int v, int w, int h, Operation<Void> original) {
		if (u != 0 || v != 0 || w != 15 || h != 15 || !MibClient.get().drawCrosshair(Gfx.of(g))) original.call(self, g, x, y, u, v, w, h);
	}
	//#endif

	private static boolean isCrosshair(MibId id) {
		return "hud/crosshair".equals(id.getPath());
	}

	// Saturation: nakładka na ikony jedzenia (top, right jak w grze)
	//#if MC >= 26.1
	@Inject(method = "extractFood", at = @At("RETURN"))
	//#elif MC >= 1.20.5
	@Inject(method = "renderFood", at = @At("RETURN"))
	//#endif
	//#if MC >= 1.20.5
	private void mib$saturation(MibGfx g, Player player, int top, int right, CallbackInfo ci) {
		VanillaHud.saturation(Gfx.of(g), player, top, right);
	}
	//#else
	// do 1.20.4 jedzenie rysuje renderPlayerHealth (bez osobnej metody): to samo miejsce co w grze, bez zwierzęcia pod graczem
	@Inject(method = "renderPlayerHealth", at = @At("RETURN"))
	private void mib$saturation(MibGfx g, CallbackInfo ci) {
		net.minecraft.client.Minecraft c = net.minecraft.client.Minecraft.getInstance();
		if (c.player != null && !(c.player.getVehicle() instanceof net.minecraft.world.entity.LivingEntity))
			VanillaHud.saturation(Gfx.of(g), c.player, Gfx.of(g).guiHeight() - 39, Gfx.of(g).guiWidth() / 2 + 91);
	}
	//#endif

	// Scoreboard: ukrycie, skala i przesunięcie tabeli wyników
	@Inject(method = "displayScoreboardSidebar", at = @At("HEAD"), cancellable = true)
	private void mib$scoreboard(MibGfx g, Objective objective, CallbackInfo ci) {
		if (!VanillaHud.scoreboardStart(Gfx.of(g))) ci.cancel();
	}

	@Inject(method = "displayScoreboardSidebar", at = @At("RETURN"))
	private void mib$scoreboardEnd(MibGfx g, Objective objective, CallbackInfo ci) {
		VanillaHud.scoreboardEnd(Gfx.of(g));
	}

	// Scoreboard: puste liczby zamiast czerwonych (format liczb z gry)
	//#if MC >= 1.20.3
	@ModifyExpressionValue(method = "displayScoreboardSidebar", at = @At(value = "INVOKE",
			target = "Lnet/minecraft/world/scores/Objective;numberFormatOrDefault(Lnet/minecraft/network/chat/numbers/NumberFormat;)Lnet/minecraft/network/chat/numbers/NumberFormat;"))
	private NumberFormat mib$scoreNumbers(NumberFormat original) {
		return VanillaHud.hideScoreNumbers() ? BlankFormat.INSTANCE : original;
	}
	//#elif MC >= 1.20
	// do 1.20.2 liczba to napis „§c<wynik>” rysowany drawString
	@WrapOperation(method = "displayScoreboardSidebar", at = @At(value = "INVOKE",
			target = "Lnet/minecraft/client/gui/MibGraphics;drawString(Lnet/minecraft/client/gui/Font;Ljava/lang/String;IIIZ)I"))
	private int mib$scoreNumbers(MibGfx g, net.minecraft.client.gui.Font font, String text, int x, int y, int color, boolean shadow, Operation<Integer> original) {
		if (VanillaHud.hideScoreNumbers() && text != null && text.matches("\u00a7c-?\\d+")) return 0;
		return original.call(g, font, text, x, y, color, shadow);
	}
	//#else
	// do 1.19.4 ten sam napis rysuje Font.draw
	@WrapOperation(method = "displayScoreboardSidebar", at = @At(value = "INVOKE",
			target = "Lnet/minecraft/client/gui/Font;draw(Lcom/mojang/blaze3d/vertex/PoseStack;Ljava/lang/String;FFI)I"))
	private int mib$scoreNumbers(net.minecraft.client.gui.Font font, MibGfx g, String text, float x, float y, int color, Operation<Integer> original) {
		if (VanillaHud.hideScoreNumbers() && text != null && text.matches("\u00a7c-?\\d+")) return 0;
		return original.call(font, g, text, x, y, color);
	}
	//#endif

	// Title tweaker: ukrycie, skala i położenie tytułów (do 1.20.4 tytuły są w środku render — bez Title tweaker)
	//#if MC >= 26.1
	@Inject(method = "extractTitle", at = @At("HEAD"), cancellable = true)
	//#elif MC >= 1.20.5
	@Inject(method = "renderTitle", at = @At("HEAD"), cancellable = true)
	//#endif
	//#if MC >= 1.21
	private void mib$title(MibGfx g, DeltaTracker delta, CallbackInfo ci) {
		if (!VanillaHud.titleStart(Gfx.of(g))) ci.cancel();
	}
	//#elif MC >= 1.20.5
	private void mib$title(MibGfx g, float delta, CallbackInfo ci) {
		if (!VanillaHud.titleStart(Gfx.of(g))) ci.cancel();
	}
	//#endif

	//#if MC >= 26.1
	@Inject(method = "extractTitle", at = @At("RETURN"))
	//#elif MC >= 1.20.5
	@Inject(method = "renderTitle", at = @At("RETURN"))
	//#endif
	//#if MC >= 1.21
	private void mib$titleEnd(MibGfx g, DeltaTracker delta, CallbackInfo ci) {
		VanillaHud.titleEnd(Gfx.of(g));
	}
	//#elif MC >= 1.20.5
	private void mib$titleEnd(MibGfx g, float delta, CallbackInfo ci) {
		VanillaHud.titleEnd(Gfx.of(g));
	}
	//#endif
}
