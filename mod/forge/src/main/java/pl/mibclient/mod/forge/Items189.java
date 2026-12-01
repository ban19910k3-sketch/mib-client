package pl.mibclient.mod.forge;

import java.lang.reflect.Field;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;
import net.minecraft.client.Minecraft;
import net.minecraft.client.renderer.GlStateManager;
import net.minecraft.client.renderer.block.model.ItemCameraTransforms;
import net.minecraft.client.renderer.entity.Render;
import net.minecraft.client.renderer.entity.RenderEntityItem;
import net.minecraft.client.renderer.entity.RenderItem;
import net.minecraft.client.renderer.entity.RenderManager;
import net.minecraft.client.resources.model.IBakedModel;
import net.minecraft.entity.item.EntityItem;
import net.minecraft.item.Item;
import net.minecraft.item.ItemStack;
import net.minecraftforge.client.ForgeHooksClient;
import net.minecraftforge.fml.relauncher.ReflectionHelper;

/**
 * Leżące przedmioty na 1.8.9 (jak Looks.itemInfo w kopii Fabric): UHC overlay (większe złoto, złote jabłka i głowy) i Item
 * physic (bez podskakiwania i obracania, przedmioty — nie bloki — leżą płasko). Mod zastępuje rysowanie EntityItem w grze
 * własnym (podklasa rysowania z gry), które bez tych modułów robi dokładnie to samo co gra.
 */
final class Items189 extends RenderEntityItem {
	/** RenderManager.entityRenderMap (nazwa MCP i SRG). */
	private static final Field MAP = ReflectionHelper.findField(RenderManager.class, "entityRenderMap", "field_78729_o");
	private static final Set<String> UHC = new HashSet<String>(Arrays.asList("gold_ingot", "gold_nugget", "gold_block", "apple", "golden_apple",
			"golden_carrot", "skull"));

	private final Mib189 mib;
	private final RenderItem items;

	private Items189(Mib189 mib, RenderManager rm, RenderItem items) {
		super(rm, items);
		this.mib = mib;
		this.items = items;
	}

	@SuppressWarnings("unchecked")
	static void install(Mib189 mib) {
		Minecraft c = Minecraft.getMinecraft();
		try {
			Map<Class<?>, Render<?>> map = (Map<Class<?>, Render<?>>) MAP.get(c.getRenderManager());
			map.put(EntityItem.class, new Items189(mib, c.getRenderManager(), c.getRenderItem()));
			Mib189.hooks.add("item_renderer");
		} catch (Exception e) {
			// bez UHC overlay i Item physic: gra rysuje przedmioty jak zwykle
		}
	}

	private float uhcScale(ItemStack s) {
		if (s == null || s.getItem() == null || !mib.modules.isOn("uhc_overlay")) return 1f;
		Object key = Item.itemRegistry.getNameForObject(s.getItem());
		String id = key == null ? "" : key.toString();
		if (id.startsWith("minecraft:")) id = id.substring(10);
		// głowa: tylko głowa gracza (skull z metadanymi 3)
		if ("skull".equals(id) && s.getMetadata() != 3) return 1f;
		return UHC.contains(id) ? mib.intOpt("uhc_overlay", "scale") / 100f : 1f;
	}

	@Override
	public boolean shouldBob() {
		return !mib.modules.isOn("item_physic") && super.shouldBob();
	}

	@Override
	public void doRender(EntityItem e, double x, double y, double z, float yaw, float partialTicks) {
		ItemStack s = e.getEntityItem();
		float scale = uhcScale(s);
		if (scale != 1f) Mib189.hooks.add("uhc_overlay");
		if (!mib.modules.isOn("item_physic") || s == null || s.getItem() == null) {
			if (scale == 1f) {
				super.doRender(e, x, y, z, yaw, partialTicks);
				return;
			}
			GlStateManager.pushMatrix();
			GlStateManager.translate(x, y, z);
			GlStateManager.scale(scale, scale, scale);
			super.doRender(e, 0, 0, 0, yaw, partialTicks);
			GlStateManager.popMatrix();
			return;
		}
		Mib189.hooks.add("item_physic");
		bindEntityTexture(e);
		GlStateManager.enableRescaleNormal();
		GlStateManager.alphaFunc(516, 0.1f);
		GlStateManager.enableBlend();
		GlStateManager.tryBlendFuncSeparate(770, 771, 1, 0);
		GlStateManager.pushMatrix();
		IBakedModel model = items.getItemModelMesher().getItemModel(s);
		boolean block = model.isGui3d();
		GlStateManager.translate(x, y, z);
		GlStateManager.scale(scale, scale, scale);
		// stały kierunek każdego przedmiotu (z losowego hoverStart), bez wirowania
		GlStateManager.rotate(e.hoverStart * 57.29578f, 0f, 1f, 0f);
		if (block) {
			GlStateManager.translate(0f, 0.125f, 0f);
			GlStateManager.scale(0.5f, 0.5f, 0.5f);
		} else {
			GlStateManager.translate(0f, 0.02f, 0f);
			GlStateManager.rotate(90f, 1f, 0f, 0f);
		}
		model = ForgeHooksClient.handleCameraTransforms(model, ItemCameraTransforms.TransformType.GROUND);
		items.renderItem(s, model);
		GlStateManager.popMatrix();
		GlStateManager.disableRescaleNormal();
		GlStateManager.disableBlend();
	}
}
