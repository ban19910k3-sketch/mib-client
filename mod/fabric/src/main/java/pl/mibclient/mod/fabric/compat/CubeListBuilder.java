//#if MC < 1.17
package pl.mibclient.mod.fabric.compat;

import java.util.ArrayList;
import java.util.List;

/** Do 1.16.5: lista kostek części modelu (jak CubeListBuilder od 1.17); kostki powstają w PartDefinition.bake. */
public final class CubeListBuilder {
	final List<float[]> boxes = new ArrayList<float[]>();
	final List<CubeDeformation> grow = new ArrayList<CubeDeformation>();
	private int u, v;
	private boolean mirror;

	public static CubeListBuilder create() {
		return new CubeListBuilder();
	}

	public CubeListBuilder texOffs(int u, int v) {
		this.u = u;
		this.v = v;
		return this;
	}

	public CubeListBuilder mirror() {
		mirror = true;
		return this;
	}

	public CubeListBuilder addBox(float x, float y, float z, float w, float h, float d) {
		return addBox(x, y, z, w, h, d, CubeDeformation.NONE);
	}

	public CubeListBuilder addBox(float x, float y, float z, float w, float h, float d, CubeDeformation g) {
		boxes.add(new float[] {u, v, x, y, z, w, h, d, mirror ? 1f : 0f});
		grow.add(g);
		return this;
	}
}
//#endif
