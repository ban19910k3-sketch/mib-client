//#if MC < 1.17
package pl.mibclient.mod.fabric.compat;

/** Do 1.16.5 gra nie ma budowniczego modeli (od 1.17): powiększenie kostki w trzech osiach jak w nowszych wersjach. */
public final class CubeDeformation {
	public static final CubeDeformation NONE = new CubeDeformation(0f);
	final float x, y, z;

	public CubeDeformation(float g) {
		this(g, g, g);
	}

	public CubeDeformation(float x, float y, float z) {
		this.x = x;
		this.y = y;
		this.z = z;
	}

	public CubeDeformation extend(float g) {
		return new CubeDeformation(x + g, y + g, z + g);
	}
}
//#endif
