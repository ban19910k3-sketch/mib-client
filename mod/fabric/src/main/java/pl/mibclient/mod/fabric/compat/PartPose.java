//#if MC < 1.17
package pl.mibclient.mod.fabric.compat;

/** Do 1.16.5: położenie i obrót części modelu (jak PartPose od 1.17). */
public final class PartPose {
	public static final PartPose ZERO = new PartPose(0f, 0f, 0f, 0f, 0f, 0f);
	final float x, y, z, xRot, yRot, zRot;

	private PartPose(float x, float y, float z, float xRot, float yRot, float zRot) {
		this.x = x;
		this.y = y;
		this.z = z;
		this.xRot = xRot;
		this.yRot = yRot;
		this.zRot = zRot;
	}

	public static PartPose offset(float x, float y, float z) {
		return new PartPose(x, y, z, 0f, 0f, 0f);
	}

	public static PartPose offsetAndRotation(float x, float y, float z, float xRot, float yRot, float zRot) {
		return new PartPose(x, y, z, xRot, yRot, zRot);
	}
}
//#endif
