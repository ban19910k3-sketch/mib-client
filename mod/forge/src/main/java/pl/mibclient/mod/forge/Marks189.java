package pl.mibclient.mod.forge;

import java.nio.FloatBuffer;
import java.nio.IntBuffer;
import java.util.ArrayList;
import java.util.List;
import net.minecraft.block.Block;
import net.minecraft.block.state.IBlockState;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.ScaledResolution;
import net.minecraft.client.renderer.GlStateManager;
import net.minecraft.client.renderer.Tessellator;
import net.minecraft.client.renderer.WorldRenderer;
import net.minecraft.client.renderer.entity.RenderManager;
import net.minecraft.client.renderer.vertex.DefaultVertexFormats;
import net.minecraft.entity.player.EntityPlayer;
import net.minecraft.util.BlockPos;
import net.minecraft.world.EnumSkyBlock;
import net.minecraft.world.World;
import net.minecraftforge.client.event.RenderGameOverlayEvent;
import net.minecraftforge.client.event.RenderWorldLastEvent;
import net.minecraftforge.fml.common.eventhandler.SubscribeEvent;
import org.lwjgl.BufferUtils;
import org.lwjgl.opengl.GL11;
import org.lwjgl.util.glu.GLU;
import pl.mibclient.mod.core.Lang;
import pl.mibclient.mod.core.ModuleState;
import pl.mibclient.mod.core.modules.Waypoints;
import pl.mibclient.mod.core.modules.WorldMarks;
import pl.mibclient.mod.core.modules.WorldOverlay;

/**
 * Znaczniki w świecie na 1.8.9 (jak w Extras w kopii Fabric): Light level overlay (kwadraty na blokach, na których mogą
 * się pojawić moby) i Waypoints (promienie nad punktami, nazwy i odległość na HUD). Kształty te same co w kopii Fabric
 * (WorldMarks), rysowane po świecie z głębią; nazwy punktów mod rzutuje na ekran macierzami z tej klatki.
 */
final class Marks189 {
	private final Mib189 mib;
	private final WorldMarks.Quads quads = new WorldMarks.Quads();
	/** Znaczniki światła: x, y, z, kolor (po 4 liczby). */
	private int[] light = new int[0];
	private int ticks;
	private final FloatBuffer modelview = BufferUtils.createFloatBuffer(16), projection = BufferUtils.createFloatBuffer(16),
			win = BufferUtils.createFloatBuffer(3);
	private final IntBuffer viewport = BufferUtils.createIntBuffer(16);
	/** Punkty na ekranie z ostatniej klatki: x, y w pikselach okna, odległość, kolor; nazwy osobno. */
	private final List<double[]> shown = new ArrayList<double[]>();
	private final List<String> shownNames = new ArrayList<String>();

	Marks189(Mib189 mib) {
		this.mib = mib;
	}

	private boolean on(String id) {
		return mib.modules.isOn(id);
	}

	void tick(Minecraft c) {
		ticks++;
		while (mib.waypointKey.isPressed()) addWaypoint(c);
		if (on("light_level") && c.theWorld != null && c.thePlayer != null) {
			if (ticks % 10 == 0) scanLight(c);
		} else light = new int[0];
	}

	/** Punkt w miejscu gracza (klawisz Waypoints, domyślnie N). */
	void addWaypoint(Minecraft c) {
		if (!on("waypoints") || c.thePlayer == null) return;
		String w = mib.worldKey(), dim = mib.dimension();
		if (w == null) return;
		BlockPos p = new BlockPos(c.thePlayer);
		ModuleState st = mib.modules.state("waypoints");
		if (Waypoints.add(st, w, dim, p.getX(), p.getY(), p.getZ(), Lang.t("wp.name"))) {
			mib.modules.touched("waypoints");
			List<Waypoints.Point> l = Waypoints.in(st, w, dim);
			c.ingameGUI.setRecordPlaying(Lang.t("wp.added", l.get(l.size() - 1).name), false);
		} else c.ingameGUI.setRecordPlaying(Lang.t("wp.full"), false);
	}

	/** Bloki powietrza (bez cieczy) na pełnym podłożu w promieniu z ustawień, 4 bloki w dół i 3 w górę. */
	private void scanLight(Minecraft c) {
		World w = c.theWorld;
		int r = mib.intOpt("light_level", "radius");
		BlockPos center = new BlockPos(c.thePlayer);
		List<int[]> out = new ArrayList<int[]>();
		for (int dx = -r; dx <= r; dx++) {
			for (int dz = -r; dz <= r; dz++) {
				if (dx * dx + dz * dz > r * r) continue;
				for (int dy = -4; dy <= 3; dy++) {
					BlockPos pos = center.add(dx, dy, dz);
					IBlockState s = w.getBlockState(pos);
					//#if MC >= 1.12
					if (s.getMaterial().isLiquid() || s.getCollisionBoundingBox(w, pos) != null) continue;
					if (!w.getBlockState(pos.down()).isTopSolid()) continue;
					//#else
					Block b = s.getBlock();
					if (b.getMaterial().isLiquid() || b.getCollisionBoundingBox(w, pos, s) != null) continue;
					if (!World.doesBlockHaveSolidTopSurface(w, pos.down())) continue;
					//#endif
					int color = WorldOverlay.lightColor(w.getLightFor(EnumSkyBlock.BLOCK, pos), w.getLightFor(EnumSkyBlock.SKY, pos));
					if (color != WorldOverlay.NONE) out.add(new int[] {pos.getX(), pos.getY(), pos.getZ(), color});
				}
			}
		}
		int[] a = new int[out.size() * 4];
		for (int i = 0; i < out.size(); i++) System.arraycopy(out.get(i), 0, a, i * 4, 4);
		light = a;
		if (a.length > 0) Mib189.hooks.add("light_level");
	}

	@SubscribeEvent
	public void onWorldLast(RenderWorldLastEvent e) {
		Minecraft c = Minecraft.getMinecraft();
		shown.clear();
		shownNames.clear();
		if (c.theWorld == null || c.thePlayer == null) return;
		RenderManager rm = c.getRenderManager();
		double cx = rm.viewerPosX, cy = rm.viewerPosY, cz = rm.viewerPosZ;
		quads.count = 0;
		if (light.length > 0) WorldMarks.light(quads, light, cx, cy, cz);
		String world = on("waypoints") ? mib.worldKey() : null;
		List<Waypoints.Point> points = world == null ? new ArrayList<Waypoints.Point>() : Waypoints.in(mib.modules.state("waypoints"), world, mib.dimension());
		int max = mib.intOpt("waypoints", "max_distance");
		List<Waypoints.Point> near = new ArrayList<Waypoints.Point>();
		for (Waypoints.Point pt : points) {
			double dx = pt.x + 0.5 - cx, dz = pt.z + 0.5 - cz;
			if (max > 0 && dx * dx + dz * dz > (double) max * max) continue;
			WorldMarks.beam(quads, pt.x, pt.y, pt.z, pt.color, cx, cy, cz);
			near.add(pt);
		}
		if (quads.count > 0) draw();
		if (near.isEmpty()) return;
		// nazwy punktów: rzut na ekran macierzami kamery z tej klatki (rysowane potem na HUD)
		modelview.clear();
		projection.clear();
		viewport.clear();
		GL11.glGetFloat(GL11.GL_MODELVIEW_MATRIX, modelview);
		GL11.glGetFloat(GL11.GL_PROJECTION_MATRIX, projection);
		GL11.glGetInteger(GL11.GL_VIEWPORT, viewport);
		for (Waypoints.Point pt : near) {
			double px = pt.x + 0.5 - cx, py = pt.y + 1.0 - cy, pz = pt.z + 0.5 - cz;
			win.clear();
			if (!GLU.gluProject((float) px, (float) py, (float) pz, modelview, projection, viewport, win)) continue;
			float z = win.get(2);
			if (z < 0f || z > 1f) continue;
			EntityPlayer p = c.thePlayer;
			double d = Math.sqrt(Math.pow(pt.x + 0.5 - p.posX, 2) + Math.pow(pt.y - p.posY, 2) + Math.pow(pt.z + 0.5 - p.posZ, 2));
			shown.add(new double[] {win.get(0), win.get(1), d, pt.color});
			shownNames.add(pt.name);
		}
	}

	/** Czworokąty z WorldMarks (względem kamery) z głębią: za blokami ich nie widać. */
	private void draw() {
		GlStateManager.disableTexture2D();
		GlStateManager.disableLighting();
		GlStateManager.disableCull();
		GlStateManager.enableBlend();
		GlStateManager.tryBlendFuncSeparate(770, 771, 1, 0);
		GlStateManager.depthMask(false);
		GlStateManager.shadeModel(GL11.GL_SMOOTH);
		GlStateManager.disableAlpha();
		Tessellator t = Tessellator.getInstance();
		WorldRenderer wr = t.getWorldRenderer();
		wr.begin(GL11.GL_QUADS, DefaultVertexFormats.POSITION_COLOR);
		float[] v = quads.xyz;
		int[] col = quads.color;
		for (int i = 0, n = quads.count * 4; i < n; i++) {
			int c = col[i];
			wr.pos(v[i * 3], v[i * 3 + 1], v[i * 3 + 2]).color((c >> 16) & 0xFF, (c >> 8) & 0xFF, c & 0xFF, c >>> 24).endVertex();
		}
		t.draw();
		GlStateManager.enableAlpha();
		GlStateManager.shadeModel(GL11.GL_FLAT);
		GlStateManager.depthMask(true);
		GlStateManager.disableBlend();
		GlStateManager.enableCull();
		GlStateManager.enableLighting();
		GlStateManager.enableTexture2D();
		Mib189.hooks.add("world_marks");
	}

	/** Nazwy punktów i odległość nad nimi (przy krawędziach ekranu przyklejone do krawędzi). */
	@SubscribeEvent
	public void onOverlay(RenderGameOverlayEvent.Post e) {
		if (e.type != RenderGameOverlayEvent.ElementType.ALL || shown.isEmpty()) return;
		Minecraft c = Minecraft.getMinecraft();
		ScaledResolution sr = e.resolution;
		int s = sr.getScaleFactor(), w = sr.getScaledWidth(), h = sr.getScaledHeight();
		ForgeCanvas canvas = new ForgeCanvas(c);
		for (int i = 0; i < shown.size(); i++) {
			double[] p = shown.get(i);
			int x = (int) Math.max(4, Math.min(w - 4, p[0] / s)), y = (int) Math.max(12, Math.min(h - 14, (c.displayHeight - p[1]) / s));
			String name = shownNames.get(i), d = Math.round(p[2]) + " m";
			canvas.text(name, x - canvas.textWidth(name) / 2, y - 10, (int) p[3], true);
			canvas.text(d, x - canvas.textWidth(d) / 2, y, 0xFFE0E0E0, true);
			Mib189.hooks.add("waypoints");
		}
	}
}
