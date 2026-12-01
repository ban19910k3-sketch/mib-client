//#if MC < 1.17
package pl.mibclient.mod.fabric.compat;

import net.minecraft.client.model.geom.ModelPart;

/** Do 1.16.5: model z rozmiarem tekstury (jak LayerDefinition od 1.17); bakeRoot daje ModelPart gry z nazwanymi dziećmi (Parts). */
public final class LayerDefinition {
	private final MeshDefinition mesh;
	private final int w, h;

	private LayerDefinition(MeshDefinition mesh, int w, int h) {
		this.mesh = mesh;
		this.w = w;
		this.h = h;
	}

	public static LayerDefinition create(MeshDefinition mesh, int w, int h) {
		return new LayerDefinition(mesh, w, h);
	}

	public ModelPart bakeRoot() {
		return mesh.getRoot().bake(w, h);
	}
}
//#endif
