package pl.mibclient.mod.forge;

import java.lang.reflect.Field;
import java.util.List;
import net.minecraft.client.Minecraft;
import net.minecraft.client.entity.AbstractClientPlayer;
import net.minecraft.client.model.ModelPlayer;
import net.minecraft.client.renderer.GlStateManager;
import net.minecraft.client.renderer.OpenGlHelper;
import net.minecraft.client.renderer.Tessellator;
import net.minecraft.client.renderer.WorldRenderer;
import net.minecraft.client.renderer.entity.RenderManager;
import net.minecraft.client.renderer.entity.RenderPlayer;
import net.minecraft.client.renderer.entity.RendererLivingEntity;
import net.minecraft.client.renderer.entity.layers.LayerRenderer;
import net.minecraft.client.renderer.vertex.DefaultVertexFormats;
import net.minecraft.util.ResourceLocation;
import net.minecraftforge.client.event.RenderPlayerEvent;
import net.minecraftforge.common.MinecraftForge;
import net.minecraftforge.fml.common.eventhandler.SubscribeEvent;
import net.minecraftforge.fml.relauncher.ReflectionHelper;
import org.lwjgl.opengl.GL11;
import pl.mibclient.mod.core.Auras;
import pl.mibclient.mod.core.CosmeticModel;
import pl.mibclient.mod.core.Pets;

/**
 * Kosmetyki MiB na postaciach graczy w 1.8.9 (to samo co HatLayer, FairyWingsLayer, PetLayer, AuraLayer i skrzydła jak
 * elytra w kopii Fabric): czapka i maska jak hełm, wysoka czapka z drugą kostką, modele 3D z tekstury (części na głowie,
 * tułowiu albo pet), ogon, plecak, skrzydła wróżki i skrzydła jak elytra (1.8.9 nie ma elytry — model ten sam), aura.
 * Pudełka rysuje box() z mapowaniem tekstury jak w grze i w Blockbench („box UV”), także o ułamkowych rozmiarach.
 */
final class Layers189 {
	private Layers189() {
	}

	static void register(Mib189 mib) {
		RenderManager rm = Minecraft.getMinecraft().getRenderManager();
		Field layers = ReflectionHelper.findField(RendererLivingEntity.class, "layerRenderers", "field_177097_h");
		for (RenderPlayer r : rm.getSkinMap().values()) {
			try {
				@SuppressWarnings("unchecked")
				List<LayerRenderer<?>> list = (List<LayerRenderer<?>>) layers.get(r);
				list.add(new Cosmetics189(mib, r));
				// peleryna faluje (od 1.2.0): warstwa peleryny gry w opakowaniu z odchyleniem od pleców (Motion.cape)
				for (int i = 0; i < list.size(); i++) {
					if (list.get(i) instanceof net.minecraft.client.renderer.entity.layers.LayerCape) {
						list.set(i, new WaveCape189(mib, (net.minecraft.client.renderer.entity.layers.LayerCape) list.get(i)));
					}
				}
				//#if MC >= 1.12
				for (int i = 0; i < list.size(); i++) {
					if (list.get(i) instanceof net.minecraft.client.renderer.entity.layers.LayerElytra) {
						list.set(i, new Elytra189(mib, (net.minecraft.client.renderer.entity.layers.LayerElytra) list.get(i)));
					}
				}
				//#endif
			} catch (IllegalAccessException e) {
				System.out.println("[MIB] warstwa kosmetyków: " + e);
			}
		}
		MinecraftForge.EVENT_BUS.register(new Aura189(mib));
	}

	/** Peleryna gry obrócona wokół szyi o falowanie (bieg, deszcz, burza) — przed ruchem peleryny z gry. */
	static final class WaveCape189 implements LayerRenderer<AbstractClientPlayer> {
		private final Mib189 mib;
		private final net.minecraft.client.renderer.entity.layers.LayerCape cape;

		WaveCape189(Mib189 mib, net.minecraft.client.renderer.entity.layers.LayerCape cape) {
			this.mib = mib;
			this.cape = cape;
		}

		@Override
		public void doRenderLayer(AbstractClientPlayer p, float swing, float amount, float pt, float age, float yaw, float pitch, float scale) {
			float wave = mib.capeWave(p);
			GlStateManager.pushMatrix();
			if (wave > 0.01f) GlStateManager.rotate(wave, 1f, 0f, 0f);
			cape.doRenderLayer(p, swing, amount, pt, age, yaw, pitch, scale);
			GlStateManager.popMatrix();
		}

		@Override
		public boolean shouldCombineTextures() {
			return cape.shouldCombineTextures();
		}
	}

	//#if MC >= 1.12
	/**
	 * Elytras (1.12): elytra gry w opakowaniu — własna schowana („Ukryj elytrę”), a peleryna MiB na elytrze tylko z opcją
	 * „Peleryna MiB na elytrze” (gra bierze na elytrę pelerynę gracza, a mod wpisuje tam pelerynę MiB; bez opcji na czas
	 * rysowania elytry wraca peleryna Mojanga).
	 */
	static final class Elytra189 implements LayerRenderer<net.minecraft.entity.EntityLivingBase> {
		private final Mib189 mib;
		private final net.minecraft.client.renderer.entity.layers.LayerElytra inner;

		Elytra189(Mib189 mib, net.minecraft.client.renderer.entity.layers.LayerElytra inner) {
			this.mib = mib;
			this.inner = inner;
		}

		@Override
		public void doRenderLayer(final net.minecraft.entity.EntityLivingBase e, final float swing, final float amount, final float pt, final float age,
				final float yaw, final float pitch, final float scale) {
			boolean on = mib.modules.isOn("elytras");
			if (e.getItemStackFromSlot(net.minecraft.inventory.EntityEquipmentSlot.CHEST).getItem() == net.minecraft.init.Items.ELYTRA) {
				Mib189.hooks.add("elytra_layer");
			}
			if (on && e == Minecraft.getMinecraft().thePlayer && mib.boolOpt("elytras", "hide")) {
				Mib189.hooks.add("elytra");
				return;
			}
			if (e instanceof AbstractClientPlayer && !(on && mib.boolOpt("elytras", "cape"))) {
				mib.players.withoutMibCape((AbstractClientPlayer) e, new Runnable() {
					@Override
					public void run() {
						inner.doRenderLayer(e, swing, amount, pt, age, yaw, pitch, scale);
					}
				});
				return;
			}
			inner.doRenderLayer(e, swing, amount, pt, age, yaw, pitch, scale);
		}

		@Override
		public boolean shouldCombineTextures() {
			return inner.shouldCombineTextures();
		}
	}
	//#endif

	/** Czapka, maska, modele 3D, ogon, plecak, pet i skrzydła — rysowane razem z postacią (chowają się za ścianami). */
	static final class Cosmetics189 implements LayerRenderer<AbstractClientPlayer> {
		private final Mib189 mib;
		private final RenderPlayer renderer;
		private final float[] rot = new float[3], pos = new float[3];

		Cosmetics189(Mib189 mib, RenderPlayer renderer) {
			this.mib = mib;
			this.renderer = renderer;
		}

		@Override
		public void doRenderLayer(AbstractClientPlayer p, float limbSwing, float walk, float partialTicks, float age, float headYaw, float headPitch, float scale) {
			if (p.isInvisible()) return;
			ModelPlayer model = renderer.getMainModel();
			float t = age / 20f, phase = limbSwing * 0.6662f;
			walk = Math.min(1f, walk);
			GlStateManager.color(1f, 1f, 1f, 1f);
			GlStateManager.pushMatrix();
			if (p.isSneaking()) GlStateManager.translate(0f, 0.2f, 0f);
			// maska (pod czapką), ogon i plecak (tylko z modelem), czapka
			ResourceLocation mask = mib.cosmeticFor(p, "mask");
			if (mask != null) {
				if (Mib189.model(mask) != null) model(mask, model, p, t, walk, phase, false, "model_hat_drawn");
				else helmet(mask, model, 0.6f, 0, 64, 32, "mask_drawn");
			}
			for (String type : new String[] {"tail", "back"}) {
				ResourceLocation tex = mib.cosmeticFor(p, type);
				if (Mib189.model(tex) != null) model(tex, model, p, t, walk, phase, false, type + "_drawn");
			}
			ResourceLocation hat = mib.cosmeticFor(p, "hat");
			if (hat != null) {
				if (Mib189.model(hat) != null) model(hat, model, p, t, walk, phase, false, "model_hat_drawn");
				else if (Mib189.wide(hat)) {
					helmet(hat, model, 1f, 0, 128, 64, "hat_drawn");
					helmet(hat, model, 1f, -10, 128, 64, "tall_hat_drawn");
				} else helmet(hat, model, 1f, 0, 64, 32, "hat_drawn");
			}
			// pet: własny zawsze, innych graczy z „Pety innych graczy”
			ResourceLocation pet = mib.petFor(p);
			if (Mib189.model(pet) != null) model(pet, model, p, t, walk, phase, true, "pet_drawn");
			// skrzydła: szerokie na 128 jak u wróżki, węższe jak elytra
			ResourceLocation wings = mib.cosmeticFor(p, "wings");
			if (wings != null) {
				if (Mib189.wide(wings)) fairy(wings, model, age, mib.fairyAir(p));
				else elytra(wings, model, p.isSneaking(), mib.wingSpread(p));
			}
			GlStateManager.popMatrix();
		}

		/** Hełm z tekstury: głowa (0,0) i nakładka (32,0) jak w paczkach zasobów; up = -10 to górna kostka wysokiej czapki (prawa połowa). */
		private void helmet(ResourceLocation tex, ModelPlayer model, float inflate, int up, float texW, float texH, String hook) {
			Mib189.hooks.add(hook);
			bind(tex);
			GlStateManager.pushMatrix();
			model.bipedHead.postRender(0.0625f);
			float u = up == 0 ? 0 : 64;
			begin();
			box(u, 0, -4, -8 + up, -4, 8, 8, 8, inflate, inflate, inflate, false, texW, texH);
			box(u + 32, 0, -4, -8 + up, -4, 8, 8, 8, inflate + 0.5f, inflate + 0.5f, inflate + 0.5f, false, texW, texH);
			Tessellator.getInstance().draw();
			GlStateManager.popMatrix();
		}

		/** Model 3D z tekstury: części na głowie, tułowiu albo (pet) w miejscu z Pets.anchor; ruch części z Pets.pose. */
		private void model(ResourceLocation tex, ModelPlayer model, AbstractClientPlayer p, float t, float walk, float phase, boolean pet, String hook) {
			CosmeticModel cm = Mib189.model(tex);
			if (cm == null) return;
			Mib189.hooks.add(hook);
			bind(tex);
			boolean sleep = pet && mib.petSleeping(p), run = p.isSprinting(), crouch = p.isSneaking();
			int[] set = pet ? mib.petSettings(p) : new int[] {0, 1};
			float petScale = pet ? Pets.anchor(set[0], set[1], t, sleep, pos) : 1f;
			for (CosmeticModel.Part part : cm.parts) {
				float dy = 0;
				float[] r = part.rot;
				if (part.moves()) {
					dy = Pets.pose(part, t, run, sleep, crouch, walk, phase, rot);
					if (Float.isNaN(dy)) continue;
					r = rot;
				}
				GlStateManager.pushMatrix();
				if (pet) {
					boolean onBody = Pets.onBody(set[0]);
					GlStateManager.translate(pos[0] / 16f, (pos[1] + (onBody ? model.bipedBody.rotationPointY : 0)) / 16f, (pos[2] + (onBody ? model.bipedBody.rotationPointZ : 0)) / 16f);
					if (onBody && model.bipedBody.rotateAngleX != 0) GlStateManager.rotate((float) Math.toDegrees(model.bipedBody.rotateAngleX), 1f, 0f, 0f);
					GlStateManager.scale(petScale, petScale, petScale);
				} else (part.body ? model.bipedBody : model.bipedHead).postRender(0.0625f);
				GlStateManager.translate(part.pivot[0] / 16f, (part.pivot[1] + dy) / 16f, part.pivot[2] / 16f);
				if (r[2] != 0) GlStateManager.rotate(r[2], 0f, 0f, 1f);
				if (r[1] != 0) GlStateManager.rotate(r[1], 0f, 1f, 0f);
				if (r[0] != 0) GlStateManager.rotate(r[0], 1f, 0f, 0f);
				begin();
				for (float[] c : part.boxes) box(c[0], c[1], c[2], c[3], c[4], c[5], c[6], c[7], c[8], c[8], c[8], false, cm.width, cm.height);
				Tessellator.getInstance().draw();
				GlStateManager.popMatrix();
			}
		}

		/** Skrzydła jak u wróżki: płaszczyzny 16×20 przy łopatkach (o 20% mniejsze), odchylone do tyłu i machające (w powietrzu szybciej, od 1.2.0). */
		private void fairy(ResourceLocation tex, ModelPlayer model, float age, boolean air) {
			Mib189.hooks.add("fairy_drawn");
			bind(tex);
			float a = (float) Math.toDegrees(pl.mibclient.mod.core.Motion.fairy(age / 20.0, air));
			GlStateManager.pushMatrix();
			model.bipedBody.postRender(0.0625f);
			for (int side = -1; side <= 1; side += 2) {
				GlStateManager.pushMatrix();
				GlStateManager.translate(side * 0.8f / 16f, 0.8f / 16f, 3.1f / 16f);
				GlStateManager.rotate(-side * a, 0f, 1f, 0f);
				begin();
				if (side < 0) box(0, 0, -14.4f, -4.4f, 0, 16, 20, 0, -1.6f, -2f, 0f, true, 64, 32);
				else box(0, 0, -1.6f, -4.4f, 0, 16, 20, 0, -1.6f, -2f, 0f, false, 64, 32);
				Tessellator.getInstance().draw();
				GlStateManager.popMatrix();
			}
			GlStateManager.popMatrix();
		}

		/**
		 * Skrzydła jak elytra (model elytry z 1.9: płyty 10×20×2 z tekstury od 22,0 przy x = ±5, odchylone o 15°, przy kucaniu
		 * szerzej), 2 piksele za plecami. Od 1.2.0 przy skoku i spadaniu machają (spread z Motion.wingSpread, NaN = zwykle).
		 */
		private void elytra(ResourceLocation tex, ModelPlayer model, boolean sneak, float spread) {
			Mib189.hooks.add("wings_drawn");
			bind(tex);
			float ax = sneak ? 40f : 15f, az = sneak ? -45f : -15f, ay = sneak ? 5f : 0f, py = sneak ? 3f : 0f;
			if (!Float.isNaN(spread)) {
				float[] r = pl.mibclient.mod.core.Motion.elytraWing(spread);
				ax = (float) Math.toDegrees(r[0]);
				az = (float) Math.toDegrees(r[1]);
				ay = 0f;
				py = 0f;
			}
			GlStateManager.pushMatrix();
			GlStateManager.translate(0f, 0f, 2f / 16f);
			for (int side = 1; side >= -1; side -= 2) {
				GlStateManager.pushMatrix();
				GlStateManager.translate(side * 5f / 16f, py / 16f, 0f);
				GlStateManager.rotate(side * az, 0f, 0f, 1f);
				GlStateManager.rotate(side * ay, 0f, 1f, 0f);
				GlStateManager.rotate(ax, 1f, 0f, 0f);
				begin();
				if (side > 0) box(22, 0, -10, 0, 0, 10, 20, 2, 1f, 1f, 1f, false, 64, 32);
				else box(22, 0, 0, 0, 0, 10, 20, 2, 1f, 1f, 1f, true, 64, 32);
				Tessellator.getInstance().draw();
				GlStateManager.popMatrix();
			}
			GlStateManager.popMatrix();
		}

		private void bind(ResourceLocation tex) {
			Minecraft.getMinecraft().getTextureManager().bindTexture(tex);
			GlStateManager.color(1f, 1f, 1f, 1f);
		}

		@Override
		public boolean shouldCombineTextures() {
			return false;
		}
	}

	private static void begin() {
		Tessellator.getInstance().getWorldRenderer().begin(GL11.GL_QUADS, DefaultVertexFormats.OLDMODEL_POSITION_TEX_NORMAL);
	}

	/**
	 * Prostopadłościan w pikselach modelu (1/16 bloku) z teksturą „box UV” od (u, v): wymiary w×h×d mogą być ułamkowe,
	 * powiększenie osobno dla osi; mirror odbija teksturę jak lustrzane części modelu gry.
	 */
	static void box(float u, float v, float x, float y, float z, float w, float h, float d, float ix, float iy, float iz, boolean mirror, float texW, float texH) {
		float x1 = x - ix, y1 = y - iy, z1 = z - iz, x2 = x + w + ix, y2 = y + h + iy, z2 = z + d + iz;
		if (mirror) {
			float s = x1;
			x1 = x2;
			x2 = s;
		}
		float[] v7 = {x1, y1, z1}, v0 = {x2, y1, z1}, v1 = {x2, y2, z1}, v2 = {x1, y2, z1}, v3 = {x1, y1, z2}, v4 = {x2, y1, z2}, v5 = {x2, y2, z2}, v6 = {x1, y2, z2};
		WorldRenderer wr = Tessellator.getInstance().getWorldRenderer();
		quad(wr, new float[][] {v4, v0, v1, v5}, u + d + w, v + d, u + d + w + d, v + d + h, mirror, texW, texH);
		quad(wr, new float[][] {v7, v3, v6, v2}, u, v + d, u + d, v + d + h, mirror, texW, texH);
		quad(wr, new float[][] {v4, v3, v7, v0}, u + d, v, u + d + w, v + d, mirror, texW, texH);
		quad(wr, new float[][] {v1, v2, v6, v5}, u + d + w, v + d, u + d + w + w, v, mirror, texW, texH);
		quad(wr, new float[][] {v0, v7, v2, v1}, u + d, v + d, u + d + w, v + d + h, mirror, texW, texH);
		quad(wr, new float[][] {v3, v4, v5, v6}, u + d + w + d, v + d, u + d + w + d + w, v + d + h, mirror, texW, texH);
	}

	private static void quad(WorldRenderer wr, float[][] p, float u1, float v1, float u2, float v2, boolean mirror, float texW, float texH) {
		float[][] uv = {{u2, v1}, {u1, v1}, {u1, v2}, {u2, v2}};
		int[] order = mirror ? new int[] {3, 2, 1, 0} : new int[] {0, 1, 2, 3};
		float[] a = p[order[0]], b = p[order[1]], c = p[order[2]];
		float ax = a[0] - b[0], ay = a[1] - b[1], az = a[2] - b[2], cx = c[0] - b[0], cy = c[1] - b[1], cz = c[2] - b[2];
		float nx = cy * az - cz * ay, ny = cz * ax - cx * az, nz = cx * ay - cy * ax;
		float len = (float) Math.sqrt(nx * nx + ny * ny + nz * nz);
		if (len > 0) {
			nx /= len;
			ny /= len;
			nz /= len;
		} else ny = 1;
		for (int i : order) {
			wr.pos(p[i][0] / 16f, p[i][1] / 16f, p[i][2] / 16f).tex(uv[i][0] / texW, uv[i][1] / texH).normal(nx, ny, nz).endVertex();
		}
	}

	/** Aura MiB: cząsteczki z Auras (te same co w launcherze i w kopii Fabric) zwrócone do kamery, z pełnym światłem. */
	static final class Aura189 {
		private final Mib189 mib;
		private final float[] p = new float[Auras.MAX * Auras.STRIDE];
		private final java.nio.FloatBuffer mv = org.lwjgl.BufferUtils.createFloatBuffer(16);

		Aura189(Mib189 mib) {
			this.mib = mib;
		}

		@SubscribeEvent
		public void onRender(RenderPlayerEvent.Post e) {
			if (!(e.entityPlayer instanceof AbstractClientPlayer) || e.entityPlayer.isInvisible()) return;
			// postać w ekwipunku i w menu (powiększona kilkadziesiąt razy) — bez aury; własna postać w świecie też jest w 0,0,0
			GL11.glGetFloat(GL11.GL_MODELVIEW_MATRIX, mv);
			if (mv.get(0) * mv.get(0) + mv.get(1) * mv.get(1) + mv.get(2) * mv.get(2) > 4f) return;
			AbstractClientPlayer pl = (AbstractClientPlayer) e.entityPlayer;
			ResourceLocation tex = mib.cosmeticFor(pl, "aura");
			int style = tex == null ? Auras.NONE : mib.auraStyleFor(pl);
			if (style == Auras.NONE) return;
			int n = Auras.particles(style, Auras.time(System.currentTimeMillis()), pl.getUniqueID().hashCode(), p);
			if (n == 0) return;
			Mib189.hooks.add("aura_drawn");
			RenderManager rm = Minecraft.getMinecraft().getRenderManager();
			Minecraft.getMinecraft().getTextureManager().bindTexture(tex);
			GlStateManager.pushMatrix();
			GlStateManager.translate(e.x, e.y, e.z);
			GlStateManager.disableLighting();
			// po narysowaniu postaci gra znów ukrywa tylne ściany, a obrazek obrócony do kamery jest właśnie tyłem
			GlStateManager.disableCull();
			GlStateManager.enableBlend();
			GlStateManager.tryBlendFuncSeparate(770, 771, 1, 0);
			GlStateManager.depthMask(false);
			OpenGlHelper.setLightmapTextureCoords(OpenGlHelper.lightmapTexUnit, 240f, 240f);
			Tessellator tes = Tessellator.getInstance();
			WorldRenderer wr = tes.getWorldRenderer();
			for (int i = 0; i < n; i++) {
				int o = i * Auras.STRIDE, cell = (int) p[o + 3];
				float half = p[o + 4] * 8f / 16f / 2f, u0 = cell * 8f / 64f, u1 = (cell + 1) * 8f / 64f, v1 = 8f / 32f;
				GlStateManager.pushMatrix();
				GlStateManager.translate(p[o] / 16f, p[o + 1] / 16f, p[o + 2] / 16f);
				GlStateManager.rotate(-rm.playerViewY, 0f, 1f, 0f);
				GlStateManager.rotate(Label189.pitch(Minecraft.getMinecraft()), 1f, 0f, 0f);
				GlStateManager.color(1f, 1f, 1f, p[o + 5]);
				wr.begin(GL11.GL_QUADS, DefaultVertexFormats.POSITION_TEX);
				wr.pos(-half, -half, 0).tex(u1, v1).endVertex();
				wr.pos(half, -half, 0).tex(u0, v1).endVertex();
				wr.pos(half, half, 0).tex(u0, 0).endVertex();
				wr.pos(-half, half, 0).tex(u1, 0).endVertex();
				tes.draw();
				GlStateManager.popMatrix();
			}
			GlStateManager.color(1f, 1f, 1f, 1f);
			GlStateManager.depthMask(true);
			GlStateManager.disableBlend();
			GlStateManager.enableCull();
			GlStateManager.enableLighting();
			GlStateManager.popMatrix();
		}
	}
}
