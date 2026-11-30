package pl.mibclient.mod.fabric.mixin;

import net.minecraft.client.player.AbstractClientPlayer;
import net.minecraft.resources.MibId;
//#if MC >= 1.21.9
import net.minecraft.core.ClientAsset;
import net.minecraft.world.entity.player.PlayerSkin;
//#elif MC >= 1.20.2
import net.minecraft.client.resources.PlayerSkin;
//#endif
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfoReturnable;
import pl.mibclient.mod.fabric.MibClient;

/**
 * FOV changer: bez zmiany pola widzenia przy biegu i miksturach; luneta i napinanie łuku działają jak w grze.
 * Kosmetyki: założona peleryna MiB zamiast peleryny ze skórki, z Elytras także na elytrze; skrzydła MiB jak elytra jako tekstura
 * elytry (skrzydła jak u wróżki rysuje FairyWingsLayer).
 */
@Mixin(AbstractClientPlayer.class)
public abstract class AbstractClientPlayerMixin {
	//#if MC >= 1.21.2
	@Inject(method = "getFieldOfViewModifier", at = @At("HEAD"), cancellable = true)
	private void mib$fixedFov(boolean firstPerson, float fovEffectScale, CallbackInfoReturnable<Float> cir) {
		fixed(cir);
	}
	//#else
	@Inject(method = "getFieldOfViewModifier", at = @At("HEAD"), cancellable = true)
	private void mib$fixedFov(CallbackInfoReturnable<Float> cir) {
		fixed(cir);
	}
	//#endif

	private void fixed(CallbackInfoReturnable<Float> cir) {
		if (!((AbstractClientPlayer) (Object) this).isUsingItem() && MibClient.get().fixedFovMultiplier()) cir.setReturnValue(1.0f);
	}

	//#if MC >= 1.20.2
	@Inject(method = "getSkin", at = @At("RETURN"), cancellable = true)
	private void mib$cape(CallbackInfoReturnable<PlayerSkin> cir) {
		AbstractClientPlayer p = (AbstractClientPlayer) (Object) this;
		MibId cape = MibClient.get().capeFor(p), wings = MibClient.get().elytraWingsFor(p);
		if (cape == null && wings == null) return;
		PlayerSkin s = cir.getReturnValue();
		// skrzydła MiB mają pierwszeństwo przed peleryną na elytrze (Elytras)
		MibId elytra = wings != null ? wings : pl.mibclient.mod.fabric.Looks.capeOnElytra() ? cape : null;
		//#if MC >= 1.21.9
		ClientAsset.Texture c = cape == null ? s.cape() : new ClientAsset.ResourceTexture(cape, cape);
		ClientAsset.Texture e = elytra == null ? s.elytra() : new ClientAsset.ResourceTexture(elytra, elytra);
		cir.setReturnValue(new PlayerSkin(s.body(), c, e, s.model(), s.secure()));
		//#else
		cir.setReturnValue(new PlayerSkin(s.texture(), s.textureUrl(), cape == null ? s.capeTexture() : cape, elytra == null ? s.elytraTexture() : elytra, s.model(), s.secure()));
		//#endif
	}
	//#else
	// 1.20–1.20.1: peleryna i elytra mają osobne metody (bez PlayerSkin)
	@Inject(method = "getCloakTextureLocation", at = @At("RETURN"), cancellable = true)
	private void mib$cape(CallbackInfoReturnable<MibId> cir) {
		MibId cape = MibClient.get().capeFor((AbstractClientPlayer) (Object) this);
		if (cape != null) cir.setReturnValue(cape);
	}

	@Inject(method = "getElytraTextureLocation", at = @At("RETURN"), cancellable = true)
	private void mib$elytra(CallbackInfoReturnable<MibId> cir) {
		AbstractClientPlayer p = (AbstractClientPlayer) (Object) this;
		MibId cape = MibClient.get().capeFor(p), wings = MibClient.get().elytraWingsFor(p);
		MibId elytra = wings != null ? wings : cape != null && pl.mibclient.mod.fabric.Looks.capeOnElytra() ? cape : null;
		if (elytra != null) cir.setReturnValue(elytra);
	}

	// gra rysuje pelerynę i elytrę z tekstury tylko, gdy pobrała je ze skórki Mojanga — z kosmetykiem MiB też
	@Inject(method = "isCapeLoaded", at = @At("RETURN"), cancellable = true)
	private void mib$capeLoaded(CallbackInfoReturnable<Boolean> cir) {
		if (!cir.getReturnValueZ() && MibClient.get().capeFor((AbstractClientPlayer) (Object) this) != null) cir.setReturnValue(true);
	}

	@Inject(method = "isElytraLoaded", at = @At("RETURN"), cancellable = true)
	private void mib$elytraLoaded(CallbackInfoReturnable<Boolean> cir) {
		AbstractClientPlayer p = (AbstractClientPlayer) (Object) this;
		if (!cir.getReturnValueZ() && (MibClient.get().elytraWingsFor(p) != null || MibClient.get().capeFor(p) != null && pl.mibclient.mod.fabric.Looks.capeOnElytra()))
			cir.setReturnValue(true);
	}
	//#endif
}
