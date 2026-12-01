//#if MC < 1.17
package pl.mibclient.mod.fabric.compat;

import java.util.LinkedHashMap;
import java.util.Map;
import net.minecraft.client.model.geom.ModelPart;

/** Do 1.16.5: część modelu z dziećmi po nazwie (jak PartDefinition od 1.17), zamieniana na ModelPart gry w bake. */
public final class PartDefinition {
	private final CubeListBuilder cubes;
	private final PartPose pose;
	private final Map<String, PartDefinition> children = new LinkedHashMap<String, PartDefinition>();

	PartDefinition(CubeListBuilder cubes, PartPose pose) {
		this.cubes = cubes;
		this.pose = pose;
	}

	public PartDefinition addOrReplaceChild(String name, CubeListBuilder cubes, PartPose pose) {
		PartDefinition p = new PartDefinition(cubes, pose);
		children.put(name, p);
		return p;
	}

	ModelPart bake(int texW, int texH) {
		ModelPart part = new ModelPart(texW, texH, 0, 0);
		for (int i = 0; i < cubes.boxes.size(); i++) {
			float[] b = cubes.boxes.get(i);
			CubeDeformation g = cubes.grow.get(i);
			part.texOffs((int) b[0], (int) b[1]);
			part.mirror = b[8] != 0f;
			part.addBox(b[2], b[3], b[4], b[5], b[6], b[7], g.x, g.y, g.z);
		}
		part.mirror = false;
		part.setPos(pose.x, pose.y, pose.z);
		part.xRot = pose.xRot;
		part.yRot = pose.yRot;
		part.zRot = pose.zRot;
		Map<String, ModelPart> named = new LinkedHashMap<String, ModelPart>();
		for (Map.Entry<String, PartDefinition> e : children.entrySet()) {
			ModelPart c = e.getValue().bake(texW, texH);
			part.addChild(c);
			named.put(e.getKey(), c);
		}
		Parts.name(part, named);
		return part;
	}
}
//#endif
