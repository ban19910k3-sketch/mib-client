package pl.mibclient.mod.fabric.mixin;

import org.spongepowered.asm.mixin.Mixin;
//#if MC >= 1.21.2
import net.minecraft.client.renderer.entity.state.HumanoidRenderState;
import org.spongepowered.asm.mixin.Unique;
import pl.mibclient.mod.fabric.MibSelfState;
import net.minecraft.resources.MibId;
//#else
import net.minecraft.client.model.HumanoidModel;
//#endif

/** Dane MiB w stanie rysowania postaci: własna postać, skrzydła, czapka, maska i aura (od 1.21.2; wcześniej warstwy widzą samą postać i ta wstawka jest pusta). */
//#if MC >= 1.21.2
@Mixin(HumanoidRenderState.class)
public abstract class HumanoidRenderStateMixin implements MibSelfState {
	@Unique
	private boolean mib$isSelf, mib$hasWings;
	@Unique
	private MibId mib$hatTexture, mib$maskTexture, mib$fairyTexture, mib$auraTexture;
	@Unique
	private int mib$auraKind, mib$auraNumber;

	@Override
	public boolean mib$self() {
		return mib$isSelf;
	}

	@Override
	public void mib$self(boolean self) {
		mib$isSelf = self;
	}

	@Override
	public boolean mib$wings() {
		return mib$hasWings;
	}

	@Override
	public void mib$wings(boolean wings) {
		mib$hasWings = wings;
	}

	@Override
	public MibId mib$hat() {
		return mib$hatTexture;
	}

	@Override
	public void mib$hat(MibId hat) {
		mib$hatTexture = hat;
	}

	@Override
	public MibId mib$mask() {
		return mib$maskTexture;
	}

	@Override
	public void mib$mask(MibId mask) {
		mib$maskTexture = mask;
	}

	@Override
	public MibId mib$fairy() {
		return mib$fairyTexture;
	}

	@Override
	public void mib$fairy(MibId fairy) {
		mib$fairyTexture = fairy;
	}

	@Override
	public MibId mib$aura() {
		return mib$auraTexture;
	}

	@Override
	public int mib$auraStyle() {
		return mib$auraKind;
	}

	@Override
	public int mib$auraSeed() {
		return mib$auraNumber;
	}

	@Override
	public void mib$aura(MibId aura, int style, int seed) {
		mib$auraTexture = aura;
		mib$auraKind = style;
		mib$auraNumber = seed;
	}

	@Unique
	private MibId mib$petTexture, mib$tailTexture, mib$backTexture;
	@Unique
	private int mib$petModeValue, mib$petSideValue = 1;
	@Unique
	private boolean mib$petAsleep, mib$running;

	@Override
	public MibId mib$pet() {
		return mib$petTexture;
	}

	@Override
	public MibId mib$tail() {
		return mib$tailTexture;
	}

	@Override
	public MibId mib$back() {
		return mib$backTexture;
	}

	@Override
	public int mib$petMode() {
		return mib$petModeValue;
	}

	@Override
	public int mib$petSide() {
		return mib$petSideValue;
	}

	@Override
	public boolean mib$petSleep() {
		return mib$petAsleep;
	}

	@Override
	public boolean mib$run() {
		return mib$running;
	}

	@Override
	public void mib$extra(MibId pet, MibId tail, MibId back, int petMode, int petSide, boolean sleep, boolean run) {
		mib$petTexture = pet;
		mib$tailTexture = tail;
		mib$backTexture = back;
		mib$petModeValue = petMode;
		mib$petSideValue = petSide;
		mib$petAsleep = sleep;
		mib$running = run;
	}

	@Unique
	private float[] mib$emotePose;
	@Unique
	private float mib$capeAngle, mib$wingSpread = Float.NaN;
	@Unique
	private boolean mib$inAir;

	@Override
	public float[] mib$emote() {
		return mib$emotePose;
	}

	@Override
	public void mib$emote(float[] pose) {
		mib$emotePose = pose;
	}

	@Override
	public float mib$cape() {
		return mib$capeAngle;
	}

	@Override
	public float mib$spread() {
		return mib$wingSpread;
	}

	@Override
	public boolean mib$air() {
		return mib$inAir;
	}

	@Override
	public void mib$motion(float cape, float spread, boolean air) {
		mib$capeAngle = cape;
		mib$wingSpread = spread;
		mib$inAir = air;
	}
}
//#else
@Mixin(HumanoidModel.class)
public abstract class HumanoidRenderStateMixin {
}
//#endif
