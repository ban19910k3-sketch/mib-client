package pl.mibclient.mod.fabric;

import com.mojang.blaze3d.vertex.PoseStack;
import com.mojang.blaze3d.vertex.VertexConsumer;
import net.minecraft.client.Minecraft;
import net.minecraft.client.renderer.entity.RenderLayerParent;
import net.minecraft.client.renderer.entity.layers.RenderLayer;
import net.minecraft.resources.MibId;
//#if MC >= 1.19.3
import org.joml.Matrix4f;
import org.joml.Quaternionf;
import org.joml.Vector3f;
//#endif
import pl.mibclient.mod.core.Auras;
//#if MC >= 1.21.11
import net.minecraft.client.model.player.PlayerModel;
//#else
import net.minecraft.client.model.PlayerModel;
//#endif
//#if MC >= 1.21.11
import net.minecraft.client.renderer.rendertype.RenderTypes;
//#else
import net.minecraft.client.renderer.RenderType;
//#endif
//#if MC >= 1.21.9
import net.minecraft.client.renderer.SubmitNodeCollector;
import net.minecraft.client.renderer.entity.state.AvatarRenderState;
//#elif MC >= 1.21.2
import net.minecraft.client.renderer.MultiBufferSource;
import net.minecraft.client.renderer.entity.state.PlayerRenderState;
//#else
import net.minecraft.client.player.AbstractClientPlayer;
import net.minecraft.client.renderer.MultiBufferSource;
//#endif

/**
 * Aura MiB (od 0.22.0): cząsteczki z Auras (te same co w podglądzie w launcherze) jako małe obrazki zwrócone do kamery,
 * z pełnym światłem. Pozycje liczone od stóp postaci w osiach świata, więc aura nie obraca się z postacią. W ekwipunku
 * i w menu (postać w powiększeniu) aury nie ma.
 */
@SuppressWarnings({"rawtypes", "unchecked"})
//#if MC >= 1.21.9
public final class AuraLayer extends RenderLayer<AvatarRenderState, PlayerModel> {
//#elif MC >= 1.21.2
public final class AuraLayer extends RenderLayer<PlayerRenderState, PlayerModel> {
//#else
public final class AuraLayer extends RenderLayer<AbstractClientPlayer, PlayerModel<AbstractClientPlayer>> {
//#endif
	/** Pełne światło i brak nakładki obrażeń (LightTexture.FULL_BRIGHT, OverlayTexture.NO_OVERLAY). */
	private static final int FULL_BRIGHT = 0xF000F0, NO_OVERLAY = 10 << 16;
	/** Liczby na wierzchołek: x, y, z (względem kamery), u, v, krycie. */
	private static final int V = 6;

	public AuraLayer(RenderLayerParent parent) {
		super(parent);
	}

	//#if MC >= 1.21.9
	@Override
	public void submit(PoseStack pose, SubmitNodeCollector out, int light, AvatarRenderState s, float yRot, float xRot) {
		MibSelfState m = (MibSelfState) s;
		float[] v = m.mib$aura() == null || s.isInvisible ? null : quads(pose, m.mib$auraStyle(), m.mib$auraSeed());
		if (v == null) return;
		//#if MC >= 1.21.11
		out.submitCustomGeometry(pose, RenderTypes.entityTranslucent(m.mib$aura()), (p, vc) -> emit(vc, v));
		//#else
		out.submitCustomGeometry(pose, RenderType.entityTranslucent(m.mib$aura()), (p, vc) -> emit(vc, v));
		//#endif
	}
	//#elif MC >= 1.21.2
	@Override
	public void render(PoseStack pose, MultiBufferSource buffers, int light, PlayerRenderState s, float yRot, float xRot) {
		MibSelfState m = (MibSelfState) s;
		float[] v = m.mib$aura() == null || s.isInvisible ? null : quads(pose, m.mib$auraStyle(), m.mib$auraSeed());
		if (v != null) emit(buffers.getBuffer(RenderType.entityTranslucent(m.mib$aura())), v);
	}
	//#else
	@Override
	public void render(PoseStack pose, MultiBufferSource buffers, int light, AbstractClientPlayer p, float limbSwing, float limbSwingAmount, float partialTick,
			float age, float headYaw, float headPitch) {
		MibClient m = MibClient.get();
		MibId tex = m == null || p.isInvisible() ? null : m.cosmeticFor(p, "aura");
		float[] v = tex == null ? null : quads(pose, m.auraStyleFor(p), p.getUUID().hashCode());
		if (v != null) emit(buffers.getBuffer(RenderType.entityTranslucent(tex)), v);
	}
	//#endif

	/**
	 * Wierzchołki obrazków cząsteczek względem kamery albo null (bez aury, postać w ekwipunku). Stopy postaci to punkt
	 * (0; 1,501; 0) w układzie modelu (gra przesuwa model o -1,501 w pionie).
	 */
	private static float[] quads(PoseStack pose, int style, int seed) {
		float[] feet = new float[3], right = new float[3], up = new float[3];
		if (style == Auras.NONE || !camera(pose, feet, right, up)) return null;
		float[] p = new float[Auras.MAX * Auras.STRIDE];
		int n = Auras.particles(style, Auras.time(System.currentTimeMillis()), seed, p);
		if (n == 0) return null;
		float[] out = new float[n * 4 * V];
		for (int i = 0; i < n; i++) {
			int o = i * Auras.STRIDE, cell = (int) p[o + 3];
			float cx = feet[0] + p[o] / 16f, cy = feet[1] + p[o + 1] / 16f, cz = feet[2] + p[o + 2] / 16f, half = p[o + 4] * 8f / 16f / 2f;
			float u0 = cell * 8f / 64f, u1 = (cell + 1) * 8f / 64f, v1 = 8f / 32f;
			// przeciwnie do wskazówek zegara, patrząc z kamery (jak cząsteczki gry): widać je też przy pomijaniu tylnych ścian
			int w = i * 4 * V;
			w = corner(out, w, cx, cy, cz, right, up, half, -half, u1, v1, p[o + 5]);
			w = corner(out, w, cx, cy, cz, right, up, half, half, u1, 0f, p[o + 5]);
			w = corner(out, w, cx, cy, cz, right, up, -half, half, u0, 0f, p[o + 5]);
			corner(out, w, cx, cy, cz, right, up, -half, -half, u0, v1, p[o + 5]);
		}
		MibClient.hooks.add("aura_drawn");
		return out;
	}

	/**
	 * Stopy postaci w układzie kamery i osie obrazków (w prawo, w górę) zwrócone do kamery; false = postać powiększona
	 * (podgląd w ekwipunku).
	 */
	private static boolean camera(PoseStack pose, float[] feet, float[] right, float[] up) {
		//#if MC >= 1.19.3
		Matrix4f m = pose.last().pose();
		if (new Vector3f(m.m00(), m.m01(), m.m02()).length() > 2f) return false;
		Vector3f f = m.transformPosition(0f, 1.501f, 0f, new Vector3f());
		Quaternionf q = cameraRotation();
		Vector3f r = q.transform(new Vector3f(1f, 0f, 0f)), u = q.transform(new Vector3f(0f, 1f, 0f));
		set(feet, f.x, f.y, f.z);
		set(right, r.x, r.y, r.z);
		set(up, u.x, u.y, u.z);
		//#else
		// do 1.19.2 matematyka gry z com.mojang.math (bez JOML)
		com.mojang.math.Matrix4f m = pose.last().pose();
		com.mojang.math.Vector4f s = new com.mojang.math.Vector4f(1f, 0f, 0f, 0f), f = new com.mojang.math.Vector4f(0f, 1.501f, 0f, 1f);
		s.transform(m);
		if (Math.sqrt(s.x() * s.x() + s.y() * s.y() + s.z() * s.z()) > 2f) return false;
		f.transform(m);
		com.mojang.math.Quaternion q = Minecraft.getInstance().gameRenderer.getMainCamera().rotation();
		com.mojang.math.Vector3f r = new com.mojang.math.Vector3f(1f, 0f, 0f), u = new com.mojang.math.Vector3f(0f, 1f, 0f);
		r.transform(q);
		u.transform(q);
		set(feet, f.x(), f.y(), f.z());
		set(right, r.x(), r.y(), r.z());
		set(up, u.x(), u.y(), u.z());
		//#endif
		return true;
	}

	private static void set(float[] v, float x, float y, float z) {
		v[0] = x;
		v[1] = y;
		v[2] = z;
	}

	private static int corner(float[] out, int w, float cx, float cy, float cz, float[] right, float[] up, float dx, float dy, float u, float v, float alpha) {
		out[w] = cx + right[0] * dx + up[0] * dy;
		out[w + 1] = cy + right[1] * dx + up[1] * dy;
		out[w + 2] = cz + right[2] * dx + up[2] * dy;
		out[w + 3] = u;
		out[w + 4] = v;
		out[w + 5] = alpha;
		return w + V;
	}

	private static void emit(VertexConsumer vc, float[] v) {
		for (int i = 0; i < v.length; i += V) {
			//#if MC >= 1.21
			vc.addVertex(v[i], v[i + 1], v[i + 2]).setColor(1f, 1f, 1f, v[i + 5]).setUv(v[i + 3], v[i + 4]).setOverlay(NO_OVERLAY).setLight(FULL_BRIGHT).setNormal(0f, 1f, 0f);
			//#else
			vc.vertex(v[i], v[i + 1], v[i + 2]).color(1f, 1f, 1f, v[i + 5]).uv(v[i + 3], v[i + 4]).overlayCoords(NO_OVERLAY).uv2(FULL_BRIGHT).normal(0f, 1f, 0f).endVertex();
			//#endif
		}
	}

	//#if MC >= 1.19.3
	private static Quaternionf cameraRotation() {
		//#if MC >= 26.2
		return Minecraft.getInstance().gameRenderer.mainCamera().rotation();
		//#else
		return Minecraft.getInstance().gameRenderer.getMainCamera().rotation();
		//#endif
	}
	//#endif
}
