package pl.mibclient.mod.forge;

import java.awt.image.BufferedImage;
import java.io.File;
import java.nio.file.FileSystems;
import java.nio.file.Path;
import java.nio.file.StandardWatchEventKinds;
import java.nio.file.WatchEvent;
import java.nio.file.WatchKey;
import java.nio.file.WatchService;
import java.util.ArrayList;
import java.util.Calendar;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import javax.imageio.ImageIO;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.GuiButton;
import net.minecraft.client.gui.GuiDisconnected;
import net.minecraft.client.gui.GuiMainMenu;
import net.minecraft.client.gui.GuiMultiplayer;
import net.minecraft.client.gui.ScaledResolution;
import net.minecraft.client.multiplayer.GuiConnecting;
import net.minecraft.client.multiplayer.ServerData;
import net.minecraft.client.renderer.GlStateManager;
import net.minecraft.client.settings.KeyBinding;
import net.minecraft.item.ItemFood;
import net.minecraft.item.ItemStack;
import net.minecraft.util.ChatComponentText;
import net.minecraft.util.EnumChatFormatting;
import net.minecraft.util.IChatComponent;
import net.minecraft.util.ResourceLocation;
import net.minecraftforge.client.GuiIngameForge;
import net.minecraftforge.client.event.ClientChatReceivedEvent;
import net.minecraftforge.client.event.GuiScreenEvent;
import net.minecraftforge.client.event.RenderGameOverlayEvent;
import net.minecraftforge.event.entity.player.ItemTooltipEvent;
import net.minecraftforge.fml.common.eventhandler.EventPriority;
import net.minecraftforge.fml.common.eventhandler.SubscribeEvent;
import pl.mibclient.mod.core.Lang;
import pl.mibclient.mod.core.Setting;
import pl.mibclient.mod.core.modules.WorldOverlay;

/**
 * Dodatki na 1.8.9 (jak Extras, VanillaHud i MibClient w kopii Fabric): Auto text, Reconnect, Custom chat (godzina),
 * Tooltips (jedzenie) i Item info (wytrzymałość), Boss bar, Custom F3, Saturation oraz zrzut ekranu (F2) do schowka
 * przez launcher z podglądem w rogu.
 */
final class Extras189 {
	private static final int RECONNECT_ID = 0x4D6942;
	private static final ResourceLocation SATURATION = new ResourceLocation("mibclient", "textures/gui/saturation.png");

	private final Mib189 mib;
	final KeyBinding[] autoText = new KeyBinding[3];
	private ServerData lastServer;
	private GuiButton reconnectButton;
	private long reconnectAt;
	private boolean bossPushed, subtitlesPushed;
	private WatchService watch;
	private Path shots;
	private final Map<Path, Long> pending = new HashMap<Path, Long>();
	private ResourceLocation[] preview;
	private int previewW, previewH, ticks;
	private long previewUntil;

	Extras189(Mib189 mib) {
		this.mib = mib;
	}

	private boolean on(String id) {
		return mib.modules.isOn(id);
	}

	void tick(Minecraft c) {
		ticks++;
		for (int i = 0; i < autoText.length; i++) {
			while (autoText[i].isPressed()) {
				if (!on("auto_text") || c.thePlayer == null || c.currentScreen != null) continue;
				String t = ((Setting.TextSetting) mib.modules.def("auto_text").setting("text" + (i + 1))).get(mib.modules.state("auto_text")).trim();
				if (t.isEmpty()) continue;
				Mib189.hooks.add("auto_text");
				c.thePlayer.sendChatMessage(t);
			}
		}
		tickReconnect(c);
		tickScreenshots(c);
	}

	/** Serwer, na który wszedł gracz (do przycisku Reconnect). */
	void joined(ServerData s) {
		if (s != null) lastServer = s;
	}

	// ===== Reconnect =====

	@SubscribeEvent
	public void onInitGui(GuiScreenEvent.InitGuiEvent.Post e) {
		reconnectButton = null;
		if (!(e.gui instanceof GuiDisconnected) || !on("reconnect") || lastServer == null) return;
		int bottom = 0;
		for (GuiButton b : e.buttonList) bottom = Math.max(bottom, b.yPosition + 20);
		reconnectButton = new GuiButton(RECONNECT_ID, e.gui.width / 2 - 100, bottom + 4, 200, 20, Lang.t("reconnect"));
		e.buttonList.add(reconnectButton);
		reconnectAt = mib.boolOpt("reconnect", "auto") ? System.currentTimeMillis() + mib.intOpt("reconnect", "delay") * 1000L : 0;
		Mib189.hooks.add("reconnect");
	}

	@SubscribeEvent
	public void onButton(GuiScreenEvent.ActionPerformedEvent.Pre e) {
		if (e.button != null && e.button.id == RECONNECT_ID && e.gui instanceof GuiDisconnected) {
			e.setCanceled(true);
			reconnect(Minecraft.getMinecraft());
		}
	}

	private void tickReconnect(Minecraft c) {
		if (reconnectButton == null || reconnectAt <= 0) return;
		if (!(c.currentScreen instanceof GuiDisconnected)) {
			reconnectAt = 0;
			return;
		}
		long left = reconnectAt - System.currentTimeMillis();
		if (left <= 0) {
			reconnectAt = 0;
			reconnect(c);
		} else reconnectButton.displayString = Lang.t("reconnect.in", (int) Math.ceil(left / 1000.0));
	}

	private void reconnect(Minecraft c) {
		if (lastServer == null) return;
		c.displayGuiScreen(new GuiConnecting(new GuiMultiplayer(new GuiMainMenu()), c, lastServer));
	}

	// ===== Czat i opisy przedmiotów =====

	/** Custom chat: godzina przed wiadomością (bez napisów nad paskiem przedmiotów). */
	@SubscribeEvent(priority = EventPriority.LOW)
	public void onChat(ClientChatReceivedEvent e) {
		//#if MC >= 1.12
		if (e.getType() == net.minecraft.util.text.ChatType.GAME_INFO || e.message == null || !on("custom_chat") || !mib.boolOpt("custom_chat", "time")) return;
		//#else
		if (e.type == 2 || e.message == null || !on("custom_chat") || !mib.boolOpt("custom_chat", "time")) return;
		//#endif
		Mib189.hooks.add("chat");
		Calendar t = Calendar.getInstance();
		String time = mib.boolOpt("custom_chat", "seconds")
				? String.format("[%02d:%02d:%02d] ", t.get(Calendar.HOUR_OF_DAY), t.get(Calendar.MINUTE), t.get(Calendar.SECOND))
				: String.format("[%02d:%02d] ", t.get(Calendar.HOUR_OF_DAY), t.get(Calendar.MINUTE));
		IChatComponent stamp = new ChatComponentText(time);
		stamp.getChatStyle().setColor(EnumChatFormatting.DARK_GRAY);
		IChatComponent out = new ChatComponentText("");
		out.appendSibling(stamp);
		out.appendSibling(e.message);
		e.message = out;
	}

	@SubscribeEvent
	public void onTooltip(ItemTooltipEvent e) {
		ItemStack s = e.itemStack;
		if (s == null) return;
		if (on("tooltips") && mib.boolOpt("tooltips", "food") && s.getItem() instanceof ItemFood) {
			ItemFood f = (ItemFood) s.getItem();
			int nutrition = f.getHealAmount(s);
			float saturation = nutrition * f.getSaturationModifier(s) * 2f;
			Mib189.hooks.add("food_info");
			e.toolTip.add(EnumChatFormatting.GOLD + Lang.t("food.info", nutrition, String.format(java.util.Locale.ROOT, "%.1f", saturation)));
		}
		if (on("item_info") && s.isItemStackDamageable() && !e.showAdvancedItemTooltips) {
			Mib189.hooks.add("item_info");
			int max = s.getMaxDamage();
			e.toolTip.add(EnumChatFormatting.GRAY + Lang.t("item.durability", max - s.getItemDamage(), max));
		}
	}

	// ===== Elementy HUD gry =====

	@SubscribeEvent
	public void onOverlayPre(RenderGameOverlayEvent.Pre e) {
		//#if MC >= 1.12
		// Subtitles: skala wokół prawego dolnego rogu i przesunięcie w górę
		if (e.type == RenderGameOverlayEvent.ElementType.SUBTITLES && on("subtitles")) {
			Mib189.hooks.add("subtitles");
			float scale = mib.intOpt("subtitles", "scale") / 100f;
			int w = e.resolution.getScaledWidth(), h = e.resolution.getScaledHeight(), dy = mib.intOpt("subtitles", "offset_y");
			GlStateManager.pushMatrix();
			GlStateManager.translate(w, h - dy, 0);
			GlStateManager.scale(scale, scale, 1f);
			GlStateManager.translate(-w, -h, 0);
			subtitlesPushed = true;
			return;
		}
		//#endif
		if (e.type != RenderGameOverlayEvent.ElementType.BOSSHEALTH || !on("boss_bar")) return;
		Mib189.hooks.add("boss_bar");
		if (mib.boolOpt("boss_bar", "hide")) {
			e.setCanceled(true);
			return;
		}
		float scale = mib.intOpt("boss_bar", "scale") / 100f;
		int dy = mib.intOpt("boss_bar", "offset_y");
		if (scale != 1f || dy != 0) {
			int cx = e.resolution.getScaledWidth() / 2;
			GlStateManager.pushMatrix();
			GlStateManager.translate(cx, dy, 0);
			GlStateManager.scale(scale, scale, 1f);
			GlStateManager.translate(-cx, 0, 0);
			bossPushed = true;
		}
	}

	@SubscribeEvent
	public void onOverlayPost(RenderGameOverlayEvent.Post e) {
		//#if MC >= 1.12
		if (subtitlesPushed && e.type == RenderGameOverlayEvent.ElementType.SUBTITLES) {
			GlStateManager.popMatrix();
			subtitlesPushed = false;
			return;
		}
		//#endif
		if (e.type == RenderGameOverlayEvent.ElementType.BOSSHEALTH && bossPushed) {
			GlStateManager.popMatrix();
			bossPushed = false;
		} else if (e.type == RenderGameOverlayEvent.ElementType.FOOD) saturation(e.resolution);
		else if (e.type == RenderGameOverlayEvent.ElementType.ALL) drawPreview(e.resolution);
	}

	/** Saturation: nasycenie na ikonach jedzenia (każda ikona to 2 punkty), od prawej jak w grze. */
	private void saturation(ScaledResolution sr) {
		Minecraft c = Minecraft.getMinecraft();
		if (!on("saturation") || c.thePlayer == null) return;
		Mib189.hooks.add("saturation");
		float sat = c.thePlayer.getFoodStats().getSaturationLevel();
		int color = ((Setting.ColorSetting) mib.modules.def("saturation").setting("color")).get(mib.modules.state("saturation"));
		// pasek jedzenia już narysowany: GuiIngameForge podniósł right_height o 10
		int right = sr.getScaledWidth() / 2 + 91, top = sr.getScaledHeight() - GuiIngameForge.right_height + 10;
		for (int i = 0; i < 10; i++) {
			float f = Math.min(1f, sat / 2f - i);
			if (f <= 0) break;
			int w = Math.max(1, Math.round(9 * f));
			ForgeCanvas.blit(SATURATION, right - i * 8 - 9, top, 0, 0, w, 9, w, 9, 9, 9, color);
		}
	}

	/** Custom F3: krótszy ekran F3 (lewa strona) i bez prawej strony. */
	@SubscribeEvent
	public void onDebugText(RenderGameOverlayEvent.Text e) {
		if (!on("custom_f3") || !Minecraft.getMinecraft().gameSettings.showDebugInfo) return;
		Mib189.hooks.add("custom_f3");
		boolean shortLeft = mib.boolOpt("custom_f3", "short"), hideRight = mib.boolOpt("custom_f3", "hide_right");
		List<String> l = WorldOverlay.debugLines(new ArrayList<String>(e.left), true, shortLeft, hideRight);
		e.left.clear();
		e.left.addAll(l);
		if (hideRight) e.right.clear();
	}

	// ===== Zrzut ekranu =====

	/** Zrzut ekranu (F2) zawsze trafia do schowka (przez launcher) i na chwilę do podglądu w rogu. */
	private void tickScreenshots(Minecraft c) {
		try {
			if (watch == null) {
				File dir = new File(c.mcDataDir, "screenshots");
				dir.mkdirs();
				shots = dir.toPath();
				watch = FileSystems.getDefault().newWatchService();
				shots.register(watch, StandardWatchEventKinds.ENTRY_CREATE);
			}
			WatchKey k = watch.poll();
			if (k != null) {
				for (WatchEvent<?> ev : k.pollEvents()) {
					Object p = ev.context();
					if (p instanceof Path && p.toString().toLowerCase(java.util.Locale.ROOT).endsWith(".png") && !p.toString().startsWith("mib-")) {
						pending.put(shots.resolve((Path) p), -1L);
					}
				}
				k.reset();
			}
		} catch (Exception e) {
			return;
		}
		if (pending.isEmpty() || ticks % 5 != 0) return;
		for (Map.Entry<Path, Long> en : new ArrayList<Map.Entry<Path, Long>>(pending.entrySet())) {
			File f = en.getKey().toFile();
			long size = f.length();
			if (size <= 0 || size != en.getValue()) {
				pending.put(en.getKey(), size); // jeszcze się zapisuje
				continue;
			}
			pending.remove(en.getKey());
			shot(f);
		}
	}

	private void shot(File f) {
		Mib189.hooks.add("screenshot");
		if (mib.bridge != null) mib.bridge.requestScreenshotCopy(f.getAbsolutePath());
		try {
			BufferedImage img = ImageIO.read(f);
			if (img == null) return;
			Mib189.release(preview);
			preview = new ResourceLocation[] {Mib189.register("screenshot", img)};
			previewW = img.getWidth();
			previewH = img.getHeight();
			previewUntil = System.currentTimeMillis() + 3500;
		} catch (Exception e) {
			preview = null;
		}
	}

	private void drawPreview(ScaledResolution sr) {
		if (preview == null || System.currentTimeMillis() >= previewUntil) return;
		int w = sr.getScaledWidth(), pw = Math.max(60, w / 5), ph = pw * previewH / Math.max(1, previewW), x = w - pw - 6, y = 6;
		new ForgeCanvas(Minecraft.getMinecraft()).fill(x - 1, y - 1, x + pw + 1, y + ph + 1, 0xFFFFFFFF);
		ForgeCanvas.blit(preview[0], x, y, 0, 0, pw, ph, 1, 1, 1, 1, 0xFFFFFFFF);
		Mib189.hooks.add("screenshot_preview");
	}
}
