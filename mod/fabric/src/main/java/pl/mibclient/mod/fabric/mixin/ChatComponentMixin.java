package pl.mibclient.mod.fabric.mixin;

import net.minecraft.client.gui.components.ChatComponent;
import net.minecraft.network.chat.Component;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Constant;
import org.spongepowered.asm.mixin.injection.ModifyConstant;
import org.spongepowered.asm.mixin.injection.ModifyVariable;
import pl.mibclient.mod.fabric.MibClient;

/** Logo MiB przy nicku graczy MiB, a z Custom chat godzina przed wiadomością i dłuższa historia czatu. */
@Mixin(ChatComponent.class)
public abstract class ChatComponentMixin {
	//#if MC >= 26.1
	@ModifyVariable(method = "addMessage(Lnet/minecraft/network/chat/Component;Lnet/minecraft/network/chat/MessageSignature;Lnet/minecraft/client/multiplayer/chat/GuiMessageSource;Lnet/minecraft/client/multiplayer/chat/GuiMessageTag;)V",
			at = @At("HEAD"), argsOnly = true, ordinal = 0)
	//#elif MC >= 1.19.1
	@ModifyVariable(method = "addMessage(Lnet/minecraft/network/chat/Component;Lnet/minecraft/network/chat/MessageSignature;Lnet/minecraft/client/GuiMessageTag;)V",
			at = @At("HEAD"), argsOnly = true, ordinal = 0)
	//#else
	// 1.19: wiadomość z gry idzie przez addMessage(Component) → addMessage(Component, int) (odświeżanie czatu omija tę metodę)
	@ModifyVariable(method = "addMessage(Lnet/minecraft/network/chat/Component;I)V", at = @At("HEAD"), argsOnly = true, ordinal = 0)
	//#endif
	private Component mib$time(Component message) {
		MibClient m = MibClient.get();
		return m == null ? message : m.chatMessage(m.players == null ? message : m.players.chat(message));
	}

	// gra trzyma 100 wiadomości; z Custom chat więcej (stała może zniknąć w nowszej wersji — wtedy bez zmian)
	//#if MC >= 1.20.5
	@ModifyConstant(method = {"addMessageToQueue", "addMessageToDisplayQueue"}, constant = @Constant(intValue = 100), require = 0)
	//#elif MC >= 1.19.1
	@ModifyConstant(method = "addMessage(Lnet/minecraft/network/chat/Component;Lnet/minecraft/network/chat/MessageSignature;ILnet/minecraft/client/GuiMessageTag;Z)V",
			constant = @Constant(intValue = 100), require = 0)
	//#else
	@ModifyConstant(method = "addMessage(Lnet/minecraft/network/chat/Component;IIZ)V", constant = @Constant(intValue = 100), require = 0)
	//#endif
	private int mib$history(int max) {
		MibClient m = MibClient.get();
		return m == null ? max : m.chatHistory(max);
	}
}
