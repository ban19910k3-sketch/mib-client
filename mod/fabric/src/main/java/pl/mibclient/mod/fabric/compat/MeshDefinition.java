//#if MC < 1.17
package pl.mibclient.mod.fabric.compat;

/** Do 1.16.5: korzeń modelu (jak MeshDefinition od 1.17) i postać jak HumanoidModel.createMesh. */
public final class MeshDefinition {
	private final PartDefinition root = new PartDefinition(CubeListBuilder.create(), PartPose.ZERO);

	public PartDefinition getRoot() {
		return root;
	}

	/** Te same kostki i położenia co HumanoidModel.createMesh z 1.17 (MibPp zamienia na to wywołanie). */
	public static MeshDefinition humanoid(CubeDeformation g, float y) {
		MeshDefinition mesh = new MeshDefinition();
		PartDefinition r = mesh.root;
		r.addOrReplaceChild("head", CubeListBuilder.create().texOffs(0, 0).addBox(-4f, -8f, -4f, 8f, 8f, 8f, g), PartPose.offset(0f, y, 0f));
		r.addOrReplaceChild("hat", CubeListBuilder.create().texOffs(32, 0).addBox(-4f, -8f, -4f, 8f, 8f, 8f, g.extend(0.5f)), PartPose.offset(0f, y, 0f));
		r.addOrReplaceChild("body", CubeListBuilder.create().texOffs(16, 16).addBox(-4f, 0f, -2f, 8f, 12f, 4f, g), PartPose.offset(0f, y, 0f));
		r.addOrReplaceChild("right_arm", CubeListBuilder.create().texOffs(40, 16).addBox(-3f, -2f, -2f, 4f, 12f, 4f, g), PartPose.offset(-5f, 2f + y, 0f));
		r.addOrReplaceChild("left_arm", CubeListBuilder.create().texOffs(40, 16).mirror().addBox(-1f, -2f, -2f, 4f, 12f, 4f, g), PartPose.offset(5f, 2f + y, 0f));
		r.addOrReplaceChild("right_leg", CubeListBuilder.create().texOffs(0, 16).addBox(-2f, 0f, -2f, 4f, 12f, 4f, g), PartPose.offset(-1.9f, 12f + y, 0f));
		r.addOrReplaceChild("left_leg", CubeListBuilder.create().texOffs(0, 16).mirror().addBox(-2f, 0f, -2f, 4f, 12f, 4f, g), PartPose.offset(1.9f, 12f + y, 0f));
		return mesh;
	}
}
//#endif
