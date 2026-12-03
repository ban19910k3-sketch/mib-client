package pl.mibclient.mod.fabric.mixin;

import org.spongepowered.asm.mixin.Mixin;
//#if MC < 1.21.2
import net.minecraft.client.model.ElytraModel;
import net.minecraft.client.model.geom.ModelPart;
import net.minecraft.client.player.AbstractClientPlayer;
import net.minecraft.world.entity.LivingEntity;
import org.spongepowered.asm.mixin.Final;
import org.spongepowered.asm.mixin.Shadow;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;
import pl.mibclient.mod.core.Motion;
import pl.mibclient.mod.fabric.MibClient;
//#else
import net.minecraft.client.model.HumanoidModel;
//#endif

/**
 * Skrzydła MiB przy skoku i spadaniu (od 1.2.0, do 1.21.1): po ułożeniu elytry przez grę skrzydła gracza ze skrzydłami MiB
 * machają (Motion.wingSpread). Od 1.21.2 to samo robi WingsLayerMixin przez kąty elytry w stanie rysowania.
 */
//#if MC < 1.21.2
@Mixin(ElytraModel.class)
public abstract class ElytraModelMixin {
	@Shadow
	@Final
	private ModelPart leftWing;
	@Shadow
	@Final
	private ModelPart rightWing;

	@Inject(method = "setupAnim(Lnet/minecraft/world/entity/LivingEntity;FFFFF)V", at = @At("TAIL"), require = 0)
	private void mib$flap(LivingEntity entity, float a, float b, float c, float d, float e, CallbackInfo ci) {
		MibClient m = MibClient.get();
		if (m == null || !(entity instanceof AbstractClientPlayer)) return;
		float spread = m.wingSpread((AbstractClientPlayer) entity);
		if (Float.isNaN(spread)) return;
		float[] r = Motion.elytraWing(spread);
		leftWing.xRot = r[0];
		leftWing.yRot = 0f;
		leftWing.zRot = r[1];
		rightWing.xRot = r[0];
		rightWing.yRot = 0f;
		rightWing.zRot = -r[1];
	}
}
//#else
@Mixin(HumanoidModel.class)
public abstract class ElytraModelMixin {
}
//#endif
