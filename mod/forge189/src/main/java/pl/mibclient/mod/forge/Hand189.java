package pl.mibclient.mod.forge;

import java.lang.reflect.Field;
import net.minecraft.client.Minecraft;
import net.minecraft.client.renderer.EntityRenderer;
import net.minecraft.client.renderer.GlStateManager;
import net.minecraft.client.renderer.ItemRenderer;
import net.minecraftforge.fml.relauncher.ReflectionHelper;

/**
 * Viewmodel na 1.8.9 (jak MibClient.viewmodel w kopii Fabric): przesunięcie (po 0,02 bloku) i rozmiar ręki z przedmiotem
 * w pierwszej osobie. Gra ustawia kamerę ręki dopiero w środku rysowania (RenderHandEvent przychodzi wcześniej), więc mod
 * podmienia rysowanie ręki (ItemRenderer w Minecraft i EntityRenderer) na podklasę, która dokłada przekształcenie.
 */
final class Hand189 extends ItemRenderer {
	private final Mib189 mib;

	private Hand189(Mib189 mib, Minecraft c) {
		super(c);
		this.mib = mib;
	}

	static void install(Mib189 mib) {
		Minecraft c = Minecraft.getMinecraft();
		try {
			Field er = ReflectionHelper.findField(EntityRenderer.class, "itemRenderer", "field_78516_c");
			Field mc = ReflectionHelper.findField(Minecraft.class, "itemRenderer", "field_175620_Y");
			Hand189 h = new Hand189(mib, c);
			er.set(c.entityRenderer, h);
			mc.set(c, h);
			Mib189.hooks.add("hand_renderer");
		} catch (Exception e) {
			// bez Viewmodel: ręka jak w grze
		}
	}

	@Override
	public void renderItemInFirstPerson(float partialTicks) {
		if (!mib.modules.isOn("viewmodel")) {
			super.renderItemInFirstPerson(partialTicks);
			return;
		}
		Mib189.hooks.add("viewmodel");
		GlStateManager.pushMatrix();
		GlStateManager.translate(mib.intOpt("viewmodel", "x") * 0.02f, mib.intOpt("viewmodel", "y") * 0.02f, mib.intOpt("viewmodel", "z") * -0.02f);
		float sc = mib.intOpt("viewmodel", "scale") / 100f;
		GlStateManager.scale(sc, sc, sc);
		super.renderItemInFirstPerson(partialTicks);
		GlStateManager.popMatrix();
	}
}
