package pl.mibclient.mod.forge;

import java.io.File;
import net.minecraft.block.Block;
import net.minecraft.block.material.Material;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.inventory.GuiContainer;
import net.minecraft.client.renderer.GlStateManager;
import net.minecraft.client.renderer.RenderGlobal;
import net.minecraft.client.renderer.Tessellator;
import net.minecraft.client.renderer.WorldRenderer;
import net.minecraft.client.renderer.entity.RenderManager;
import net.minecraft.client.renderer.vertex.DefaultVertexFormats;
import net.minecraft.client.settings.KeyBinding;
import net.minecraft.entity.Entity;
import net.minecraft.entity.EntityLiving;
import net.minecraft.entity.EntityLivingBase;
import net.minecraft.entity.item.EntityItem;
import net.minecraft.entity.item.EntityTNTPrimed;
import net.minecraft.entity.player.EntityPlayer;
import net.minecraft.inventory.Slot;
import net.minecraft.item.EnumRarity;
import net.minecraft.item.Item;
import net.minecraft.item.ItemStack;
import net.minecraft.potion.Potion;
import net.minecraft.server.MinecraftServer;
import net.minecraft.util.AxisAlignedBB;
import net.minecraft.util.BlockPos;
import net.minecraft.util.MovingObjectPosition;
import net.minecraft.util.Vec3;
import net.minecraft.world.World;
import net.minecraft.world.storage.WorldInfo;
import net.minecraftforge.client.event.DrawBlockHighlightEvent;
import net.minecraftforge.client.event.EntityViewRenderEvent;
import net.minecraftforge.client.event.GuiScreenEvent;
import net.minecraftforge.client.event.RenderWorldLastEvent;
import net.minecraftforge.fml.common.eventhandler.SubscribeEvent;
import net.minecraftforge.fml.common.gameevent.InputEvent;
import net.minecraftforge.fml.common.gameevent.TickEvent;
import org.apache.logging.log4j.LogManager;
import org.apache.logging.log4j.core.Filter;
import org.apache.logging.log4j.core.LogEvent;
import org.apache.logging.log4j.core.filter.AbstractFilter;
import org.lwjgl.input.Keyboard;
import org.lwjgl.opengl.GL11;
import pl.mibclient.mod.core.Lang;
import pl.mibclient.mod.core.Setting;
import pl.mibclient.mod.core.modules.Backups;
import pl.mibclient.mod.core.modules.DropGuard;
import pl.mibclient.mod.core.modules.Labels;
import pl.mibclient.mod.core.modules.LogCull;

/**
 * Moduły świata na 1.8.9 (jak WorldTweaks i Looks w kopii Fabric), na zdarzeniach Forge: napisy nad TNT, przedmiotami
 * i mobami, Loot beams i Hitbox (rysowane po świecie), Block overlay, Custom fog, Time i Weather changer (pora dnia
 * i pogoda podmieniane w świecie gracza na czas rysowania), Drop prevention, Backups i Cull logs.
 */
final class World189 {
	private final Mib189 mib;
	private final File backupsDir;
	private final LogCull cull = new LogCull();
	private static volatile boolean cullOn;

	private World fakeWorld;
	private long realTime;
	private Long fakeTime;
	private float[] realWeather, fakeWeather;
	private boolean vanillaHitbox, hitboxWanted, hitboxSwapped;
	private String stoppingWorld;

	World189(Mib189 mib, File base) {
		this.mib = mib;
		this.backupsDir = new File(base, "backups");
		try {
			org.apache.logging.log4j.core.Logger root = (org.apache.logging.log4j.core.Logger) LogManager.getRootLogger();
			root.addFilter(new AbstractFilter(Filter.Result.NEUTRAL, Filter.Result.NEUTRAL) {
				@Override
				public Filter.Result filter(LogEvent event) {
					if (!cullOn || event.getMessage() == null) return Filter.Result.NEUTRAL;
					return cull.allow(event.getLoggerName() + "|" + event.getMessage().getFormattedMessage(), System.currentTimeMillis())
							? Filter.Result.NEUTRAL : Filter.Result.DENY;
				}
			});
		} catch (Throwable t) {
			// inna biblioteka logów: Cull logs nic nie robi
		}
	}

	private boolean on(String id) {
		return mib.modules.isOn(id);
	}

	// ===== Pora dnia i pogoda =====

	/**
	 * Przed tickiem świata wraca prawdziwa pora dnia (gra sama ją przesuwa), po ticku i przed każdą klatką mod wpisuje
	 * swoją. Pakiet od serwera w międzyczasie zmienia wartość — wtedy ta z serwera jest nową prawdziwą.
	 */
	@SubscribeEvent
	public void onTick(TickEvent.ClientTickEvent e) {
		Minecraft c = Minecraft.getMinecraft();
		if (e.phase == TickEvent.Phase.START) {
			restoreTime(c.theWorld);
			return;
		}
		cullOn = on("cull_logs");
		apply(c.theWorld);
	}

	@SubscribeEvent
	public void onRender(TickEvent.RenderTickEvent e) {
		Minecraft c = Minecraft.getMinecraft();
		RenderManager rm = c.getRenderManager();
		if (e.phase == TickEvent.Phase.START) {
			apply(c.theWorld);
			// Hitbox: ramki gry wyłączone na czas klatki, mod rysuje swoje (kolor, tylko gracze, zawsze)
			if (on("hitbox") && rm != null) {
				vanillaHitbox = rm.isDebugBoundingBox();
				hitboxWanted = mib.boolOpt("hitbox", "always") || vanillaHitbox;
				rm.setDebugBoundingBox(false);
				hitboxSwapped = true;
			} else hitboxWanted = false;
		} else if (hitboxSwapped && rm != null) {
			rm.setDebugBoundingBox(vanillaHitbox);
			hitboxSwapped = false;
		}
	}

	private void restoreTime(World w) {
		if (fakeTime == null) return;
		if (w == fakeWorld && w != null && w.getWorldInfo().getWorldTime() == fakeTime) w.getWorldInfo().setWorldTime(realTime);
		fakeTime = null;
	}

	private void apply(World w) {
		if (w != fakeWorld) {
			fakeTime = null;
			fakeWeather = null;
			fakeWorld = w;
		}
		if (w == null) return;
		WorldInfo info = w.getWorldInfo();
		// pora dnia (WorldInfo — WorldClient.setWorldTime przestawiłby regułę doDaylightCycle)
		if (fakeTime == null || info.getWorldTime() != fakeTime) realTime = info.getWorldTime();
		if (on("time_changer")) {
			String key = ((Setting.ChoiceSetting) mib.modules.def("time_changer").setting("time")).get(mib.modules.state("time_changer"));
			long t = Math.floorDiv(realTime, 24000L) * 24000L + Labels.timeOfDay(key);
			info.setWorldTime(t);
			fakeTime = t;
			Mib189.hooks.add("time");
		} else if (fakeTime != null) {
			if (info.getWorldTime() == fakeTime) info.setWorldTime(realTime);
			fakeTime = null;
		}
		// pogoda: siła deszczu i burzy (prawdziwą zmieniają tylko pakiety serwera)
		float[] now = {w.prevRainingStrength, w.rainingStrength, w.prevThunderingStrength, w.thunderingStrength};
		if (fakeWeather == null || !java.util.Arrays.equals(now, fakeWeather)) realWeather = now;
		if (on("weather_changer")) {
			String k = ((Setting.ChoiceSetting) mib.modules.def("weather_changer").setting("weather")).get(mib.modules.state("weather_changer"));
			float rain = "clear".equals(k) ? 0f : 1f, thunder = "thunder".equals(k) ? 1f : 0f;
			fakeWeather = new float[] {rain, rain, thunder, thunder};
			setWeather(w, fakeWeather);
			Mib189.hooks.add("weather");
		} else if (fakeWeather != null) {
			if (java.util.Arrays.equals(now, fakeWeather)) setWeather(w, realWeather);
			fakeWeather = null;
		}
	}

	private static void setWeather(World w, float[] v) {
		w.prevRainingStrength = v[0];
		w.rainingStrength = v[1];
		w.prevThunderingStrength = v[2];
		w.thunderingStrength = v[3];
	}

	// ===== Rysowanie w świecie: napisy, promienie, ramki =====

	@SubscribeEvent
	public void onWorldLast(RenderWorldLastEvent e) {
		Minecraft c = Minecraft.getMinecraft();
		Entity view = c.getRenderViewEntity();
		if (c.theWorld == null || view == null) return;
		RenderManager rm = c.getRenderManager();
		float pt = e.partialTicks;
		boolean tnt = on("tnt_timer"), items = on("item_despawn"), beams = on("loot_beams");
		boolean mobs = on("player_overlay") && mib.boolOpt("player_overlay", "mobs");
		int itemR = mib.intOpt("item_despawn", "radius"), mobR = mib.intOpt("player_overlay", "radius");
		boolean hb = hitboxWanted && on("hitbox"), hbPlayers = hb && mib.boolOpt("hitbox", "players");
		if (!tnt && !items && !beams && !mobs && !hb) return;
		boolean labels = false;
		for (Entity en : c.theWorld.loadedEntityList) {
			double d = en.getDistanceSqToEntity(view);
			if (d > 64 * 64) continue;
			double x = en.lastTickPosX + (en.posX - en.lastTickPosX) * pt - rm.viewerPosX;
			double y = en.lastTickPosY + (en.posY - en.lastTickPosY) * pt - rm.viewerPosY;
			double z = en.lastTickPosZ + (en.posZ - en.lastTickPosZ) * pt - rm.viewerPosZ;
			if (hb && !en.isInvisible() && (en != view || c.gameSettings.thirdPersonView != 0) && (!hbPlayers || en instanceof EntityPlayer)) {
				hitbox(en, x, y, z, pt);
			}
			if (tnt && en instanceof EntityTNTPrimed) {
				int fuse = ((EntityTNTPrimed) en).fuse;
				Label189.draw(Label189.code(Labels.fuseColor(fuse)) + Labels.fuse(fuse), x, y, z, en.height + 0.5f, false, null);
				labels = true;
			} else if (en instanceof EntityItem) {
				EntityItem it = (EntityItem) en;
				ItemStack s = it.getEntityItem();
				if (s == null) continue;
				if (beams) beam(s, x, y, z);
				if (items && d <= itemR * itemR) {
					String left = Labels.despawn(it.getAge());
					if (left == null) continue;
					String name = s.getDisplayName() + (s.stackSize > 1 ? " ×" + s.stackSize : "");
					Label189.draw(name + "  " + Label189.code(Labels.despawnColor(it.getAge())) + left, x, y, z, en.height + 0.5f, false, null);
					labels = true;
				}
			} else if (mobs && en instanceof EntityLiving && d <= mobR * mobR && !en.isInvisible()) {
				EntityLiving m = (EntityLiving) en;
				float hp = m.getHealth();
				Label189.draw(m.getName() + " " + Label189.code(Labels.healthColor(hp, m.getMaxHealth())) + "❤ " + Labels.health(hp), x, y, z,
						en.height + 0.5f, false, null);
				labels = true;
			}
		}
		if (labels) Mib189.hooks.add("labels");
	}

	/** Ramka istoty jak F3+B w grze, w kolorze z ustawień: obrys, linia oczu (czerwona) i kierunek patrzenia (niebieski). */
	private void hitbox(Entity en, double x, double y, double z, float pt) {
		Mib189.hooks.add("hitbox");
		int col = ((Setting.ColorSetting) mib.modules.def("hitbox").setting("color")).get(mib.modules.state("hitbox"));
		GlStateManager.depthMask(false);
		GlStateManager.disableTexture2D();
		GlStateManager.disableLighting();
		GlStateManager.disableCull();
		GlStateManager.disableBlend();
		GL11.glLineWidth(2f);
		AxisAlignedBB b = en.getEntityBoundingBox();
		AxisAlignedBB box = new AxisAlignedBB(b.minX - en.posX + x, b.minY - en.posY + y, b.minZ - en.posZ + z, b.maxX - en.posX + x,
				b.maxY - en.posY + y, b.maxZ - en.posZ + z);
		float f = en.width / 2f, eye = en.getEyeHeight();
		AxisAlignedBB eyes = new AxisAlignedBB(x - f, y + eye - 0.01, z - f, x + f, y + eye + 0.01, z + f);
		//#if MC >= 1.12
		RenderGlobal.drawSelectionBoundingBox(box, ((col >> 16) & 0xFF) / 255f, ((col >> 8) & 0xFF) / 255f, (col & 0xFF) / 255f, 1f);
		if (en instanceof EntityLivingBase) RenderGlobal.drawSelectionBoundingBox(eyes, 1f, 0f, 0f, 1f);
		//#else
		RenderGlobal.drawOutlinedBoundingBox(box, (col >> 16) & 0xFF, (col >> 8) & 0xFF, col & 0xFF, 255);
		if (en instanceof EntityLivingBase) RenderGlobal.drawOutlinedBoundingBox(eyes, 255, 0, 0, 255);
		//#endif
		Vec3 look = en.getLook(pt);
		Tessellator t = Tessellator.getInstance();
		WorldRenderer wr = t.getWorldRenderer();
		wr.begin(GL11.GL_LINE_STRIP, DefaultVertexFormats.POSITION_COLOR);
		wr.pos(x, y + en.getEyeHeight(), z).color(0, 0, 255, 255).endVertex();
		wr.pos(x + look.xCoord * 2, y + en.getEyeHeight() + look.yCoord * 2, z + look.zCoord * 2).color(0, 0, 255, 255).endVertex();
		t.draw();
		GlStateManager.enableTexture2D();
		GlStateManager.enableLighting();
		GlStateManager.enableCull();
		GlStateManager.depthMask(true);
	}

	/** Loot beams: świecący promień nad przedmiotem w kolorze rzadkości (zwykłe tylko z opcją „common”). */
	private void beam(ItemStack s, double x, double y, double z) {
		EnumRarity r = s.getRarity();
		if (r == EnumRarity.COMMON && !mib.boolOpt("loot_beams", "common")) return;
		int c = r == EnumRarity.UNCOMMON ? 0xFFFF55 : r == EnumRarity.RARE ? 0x55FFFF : r == EnumRarity.EPIC ? 0xFF55FF : 0xFFFFFF;
		Mib189.hooks.add("loot_beams");
		float red = ((c >> 16) & 0xFF) / 255f, green = ((c >> 8) & 0xFF) / 255f, blue = (c & 0xFF) / 255f;
		double h = mib.intOpt("loot_beams", "height");
		GlStateManager.disableTexture2D();
		GlStateManager.disableLighting();
		GlStateManager.disableCull();
		GlStateManager.enableBlend();
		GlStateManager.blendFunc(GL11.GL_SRC_ALPHA, GL11.GL_ONE);
		GlStateManager.depthMask(false);
		// przejście koloru ku górze: cieniowanie gładkie i bez odcinania prawie przezroczystych pikseli
		GlStateManager.shadeModel(GL11.GL_SMOOTH);
		GlStateManager.disableAlpha();
		Tessellator t = Tessellator.getInstance();
		WorldRenderer wr = t.getWorldRenderer();
		wr.begin(GL11.GL_QUADS, DefaultVertexFormats.POSITION_COLOR);
		column(wr, x, y, z, h, 0.04, red, green, blue, 0.8f);
		column(wr, x, y, z, h, 0.07, red, green, blue, 0.25f);
		t.draw();
		GlStateManager.enableAlpha();
		GlStateManager.shadeModel(GL11.GL_FLAT);
		GlStateManager.depthMask(true);
		GlStateManager.blendFunc(GL11.GL_SRC_ALPHA, GL11.GL_ONE_MINUS_SRC_ALPHA);
		GlStateManager.disableBlend();
		GlStateManager.enableCull();
		GlStateManager.enableLighting();
		GlStateManager.enableTexture2D();
	}

	/** Cztery ściany słupa o promieniu r od y do y + h, przezroczyste ku górze. */
	private static void column(WorldRenderer wr, double x, double y, double z, double h, double r, float red, float g, float b, float a) {
		double[][] c = {{-r, -r}, {r, -r}, {r, r}, {-r, r}, {-r, -r}};
		for (int i = 0; i < 4; i++) {
			wr.pos(x + c[i][0], y, z + c[i][1]).color(red, g, b, a).endVertex();
			wr.pos(x + c[i + 1][0], y, z + c[i + 1][1]).color(red, g, b, a).endVertex();
			wr.pos(x + c[i + 1][0], y + h, z + c[i + 1][1]).color(red, g, b, 0f).endVertex();
			wr.pos(x + c[i][0], y + h, z + c[i][1]).color(red, g, b, 0f).endVertex();
		}
	}

	/** Block overlay: obwódka bloku w kolorze i grubości z ustawień zamiast czarnej z gry. */
	@SubscribeEvent
	public void onHighlight(DrawBlockHighlightEvent e) {
		MovingObjectPosition hit = e.target;
		if (!on("block_overlay") || e.subID != 0 || hit == null || hit.typeOfHit != MovingObjectPosition.MovingObjectType.BLOCK) return;
		e.setCanceled(true);
		Mib189.hooks.add("block_overlay");
		int col = ((Setting.ColorSetting) mib.modules.def("block_overlay").setting("color")).get(mib.modules.state("block_overlay"));
		GlStateManager.enableBlend();
		GlStateManager.tryBlendFuncSeparate(770, 771, 1, 0);
		GlStateManager.color(((col >> 16) & 0xFF) / 255f, ((col >> 8) & 0xFF) / 255f, (col & 0xFF) / 255f, (col >>> 24) / 255f);
		GL11.glLineWidth(Math.max(1f, mib.intOpt("block_overlay", "thickness")));
		GlStateManager.disableTexture2D();
		GlStateManager.depthMask(false);
		World w = e.player.worldObj;
		BlockPos pos = hit.getBlockPos();
		EntityPlayer p = e.player;
		float pt = e.partialTicks;
		double dx = p.lastTickPosX + (p.posX - p.lastTickPosX) * pt, dy = p.lastTickPosY + (p.posY - p.lastTickPosY) * pt,
				dz = p.lastTickPosZ + (p.posZ - p.lastTickPosZ) * pt;
		//#if MC >= 1.12
		net.minecraft.block.state.IBlockState state = w.getBlockState(pos);
		if (state.getMaterial() != Material.AIR && w.getWorldBorder().contains(pos)) {
			RenderGlobal.drawSelectionBoundingBox(state.getSelectedBoundingBox(w, pos).grow(0.002).offset(-dx, -dy, -dz),
					((col >> 16) & 0xFF) / 255f, ((col >> 8) & 0xFF) / 255f, (col & 0xFF) / 255f, (col >>> 24) / 255f);
		}
		//#else
		Block block = w.getBlockState(pos).getBlock();
		if (block.getMaterial() != Material.air && w.getWorldBorder().contains(pos)) {
			block.setBlockBoundsBasedOnState(w, pos);
			RenderGlobal.drawSelectionBoundingBox(block.getSelectedBoundingBox(w, pos).expand(0.002, 0.002, 0.002).offset(-dx, -dy, -dz));
		}
		//#endif
		GlStateManager.depthMask(true);
		GlStateManager.enableTexture2D();
		GlStateManager.disableBlend();
		GlStateManager.color(1f, 1f, 1f, 1f);
	}

	/** Custom fog: mgła odsunięta daleko za zasięg widzenia (teren, woda i lawa osobno); przy ślepocie bez zmian. */
	@SubscribeEvent
	public void onFog(EntityViewRenderEvent.RenderFogEvent e) {
		if (!on("custom_fog") || e.block == null) return;
		if (e.entity instanceof EntityLivingBase && ((EntityLivingBase) e.entity).isPotionActive(Potion.blindness)) return;
		Material m = e.block.getMaterial();
		boolean fluid = m == Material.water || m == Material.lava;
		if (!(fluid ? mib.boolOpt("custom_fog", "fluids") : mib.boolOpt("custom_fog", "terrain"))) return;
		Mib189.hooks.add("custom_fog");
		GlStateManager.setFog(GL11.GL_LINEAR);
		GlStateManager.setFogStart(e.farPlaneDistance * 8f);
		GlStateManager.setFogEnd(e.farPlaneDistance * 9f);
	}

	// ===== Drop prevention =====

	/** Q (i Ctrl+Q) z cennym przedmiotem w ręce: naciśnięcie zjedzone, zanim gra wyrzuci przedmiot. */
	@SubscribeEvent
	public void onKey(InputEvent.KeyInputEvent e) {
		Minecraft c = Minecraft.getMinecraft();
		KeyBinding drop = c.gameSettings.keyBindDrop;
		if (c.thePlayer == null || c.currentScreen != null || !Keyboard.getEventKeyState() || Keyboard.getEventKey() != drop.getKeyCode()) return;
		if (keep(c, c.thePlayer.inventory.getCurrentItem())) while (drop.isPressed()) {
			// zjedzone
		}
	}

	/** Q nad cennym przedmiotem w oknie z przedmiotami. */
	@SubscribeEvent
	public void onGuiKey(GuiScreenEvent.KeyboardInputEvent.Pre e) {
		Minecraft c = Minecraft.getMinecraft();
		if (!(e.gui instanceof GuiContainer) || !Keyboard.getEventKeyState() || Keyboard.getEventKey() != c.gameSettings.keyBindDrop.getKeyCode()) return;
		Slot s = ((GuiContainer) e.gui).getSlotUnderMouse();
		if (s != null && s.getHasStack() && keep(c, s.getStack())) e.setCanceled(true);
	}

	private boolean keep(Minecraft c, ItemStack s) {
		if (s == null || s.getItem() == null || !on("drop_prevention")) return false;
		Object key = Item.itemRegistry.getNameForObject(s.getItem());
		boolean keep = key != null && DropGuard.valuable(key.toString(), s.isItemEnchanted(), mib.boolOpt("drop_prevention", "gear"),
				mib.boolOpt("drop_prevention", "enchanted"), mib.boolOpt("drop_prevention", "totem"), mib.boolOpt("drop_prevention", "shulker"));
		if (keep) {
			Mib189.hooks.add("drop");
			c.ingameGUI.setRecordPlaying(Lang.t("drop.blocked", s.getDisplayName()), false);
		}
		return keep;
	}

	// ===== Backups =====

	/** Świat jednoosobowy, który się właśnie zamyka (MibForge: FMLServerStoppingEvent). */
	void serverStopping(MinecraftServer server) {
		stoppingWorld = server == null || server.isDedicatedServer() ? null : server.getFolderName();
	}

	/** Po zamknięciu świata (FMLServerStoppedEvent): kopia w mib/backups w tle. */
	void serverStopped() {
		final String name = stoppingWorld;
		stoppingWorld = null;
		if (name == null || !on("backups")) return;
		final File world = new File(new File(Minecraft.getMinecraft().mcDataDir, "saves"), name);
		final int keep = mib.intOpt("backups", "keep");
		Thread t = new Thread(new Runnable() {
			@Override
			public void run() {
				try {
					File out = Backups.backup(world, backupsDir, keep, System.currentTimeMillis());
					LogManager.getLogger("MiB").info("MiB: kopia świata " + out);
					Mib189.hooks.add("backup");
				} catch (Exception ex) {
					LogManager.getLogger("MiB").warn("MiB: nie udała się kopia świata " + world + ": " + ex);
				}
			}
		}, "MiB backup");
		t.setDaemon(false);
		t.start();
	}
}
