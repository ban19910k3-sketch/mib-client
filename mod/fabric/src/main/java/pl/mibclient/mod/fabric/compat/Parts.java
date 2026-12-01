//#if MC < 1.17
package pl.mibclient.mod.fabric.compat;

import java.util.Collections;
import java.util.Map;
import java.util.WeakHashMap;
import net.minecraft.client.model.HumanoidModel;
import net.minecraft.client.model.geom.ModelPart;

/**
 * Do 1.16.5: części modelu bez nazw (ModelPart.getChild jest od 1.17) i HumanoidModel bez konstruktora z korzenia —
 * nazwy dzieci zapamiętane przy PartDefinition.bake, a części postaci podstawiane w pola modelu.
 */
public final class Parts {
	private static final Map<ModelPart, Map<String, ModelPart>> NAMES = Collections.synchronizedMap(new WeakHashMap<ModelPart, Map<String, ModelPart>>());

	private Parts() {
	}

	static void name(ModelPart part, Map<String, ModelPart> children) {
		NAMES.put(part, children);
	}

	public static ModelPart child(ModelPart part, String name) {
		Map<String, ModelPart> m = NAMES.get(part);
		ModelPart c = m == null ? null : m.get(name);
		if (c == null) throw new IllegalArgumentException("brak części " + name);
		return c;
	}

	/** Części postaci z korzenia (head, hat, body, ręce, nogi) zamiast tych, które zbudował konstruktor HumanoidModel. */
	@SuppressWarnings("rawtypes")
	public static <M extends HumanoidModel> M adopt(M m, ModelPart root) {
		m.head = child(root, "head");
		m.hat = child(root, "hat");
		m.body = child(root, "body");
		m.rightArm = child(root, "right_arm");
		m.leftArm = child(root, "left_arm");
		m.rightLeg = child(root, "right_leg");
		m.leftLeg = child(root, "left_leg");
		return m;
	}
}
//#endif
