package pl.mibclient.mod.forge;

import com.mojang.authlib.GameProfile;
import java.lang.reflect.Field;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import net.minecraft.client.Minecraft;
import net.minecraft.client.entity.EntityPlayerSP;
import net.minecraft.client.gui.FontRenderer;
import net.minecraft.client.gui.GuiIngame;
import net.minecraft.client.gui.GuiPlayerTabOverlay;
import net.minecraft.client.network.NetworkPlayerInfo;
import net.minecraft.util.ChatComponentText;
import net.minecraft.util.EnumChatFormatting;
import net.minecraft.util.IChatComponent;
import net.minecraftforge.client.event.ClientChatReceivedEvent;
import net.minecraftforge.fml.common.eventhandler.EventPriority;
import net.minecraftforge.fml.common.eventhandler.SubscribeEvent;
import net.minecraftforge.fml.common.gameevent.TickEvent;
import net.minecraftforge.fml.relauncher.ReflectionHelper;
import pl.mibclient.mod.core.ChatSender;
import pl.mibclient.mod.core.MibPlayers;
import pl.mibclient.mod.core.modules.Labels;

/**
 * Logo MiB w Tab i na czacie na Forge (od 1.1.1; jak Players.decorate/chat i PlayerTabOverlayMixin w kopii Fabric).
 * Logo i ikonka party to znaki U+E000 i U+E001 czcionki gry: obrazek ze strony textures/font/unicode_page_e0.png
 * (mod/tools/badge_glyphs.py), szerokość w tablicy glyphWidth (gra czyta ją od nowa przy przeładowaniu zasobów,
 * więc ustawiana co tick). Lista graczy to podklasa GuiPlayerTabOverlay podstawiona w GuiIngame.overlayPlayerList:
 * logo przed nickiem graczy MiB i ping liczbą przed kreskami (zawsze).
 */
final class Tab189 {
	static final String BADGE = "", PARTY = "";
	/** Odstęp za nickiem na liczbę pingu (spacja ma 4 px, liczba do 4 cyfr). */
	private static final String PING_GAP = "       ";
	/** Szerokość znaku: kolumny 0–15 komórki (na ekranie 8 px, odstęp za znakiem 1 px). */
	private static final byte FULL = 0x0F;
	private static final Field GLYPHS = ReflectionHelper.findField(FontRenderer.class, "glyphWidth", "field_78287_e");
	private static final Field TAB = ReflectionHelper.findField(GuiIngame.class, "overlayPlayerList", "field_175196_v");

	private final Mib189 mib;

	Tab189(Mib189 mib) {
		this.mib = mib;
	}

	@SubscribeEvent
	public void onTick(TickEvent.ClientTickEvent e) {
		if (e.phase != TickEvent.Phase.END) return;
		Minecraft c = Minecraft.getMinecraft();
		glyphs(c.fontRendererObj);
		install(c);
	}

	private static void glyphs(FontRenderer f) {
		if (f == null) return;
		try {
			byte[] g = (byte[]) GLYPHS.get(f);
			if (g[0xE000] != FULL || g[0xE001] != FULL) {
				g[0xE000] = FULL;
				g[0xE001] = FULL;
				Mib189.hooks.add("badge_glyphs");
			}
		} catch (Exception ex) {
			// inna wersja czcionki: logo bez znaku (zostaje odstęp)
		}
	}

	/** Lista graczy gry zastąpiona podklasą (raz; nagłówek i stopka z serwera trafiają już do niej). */
	private void install(Minecraft c) {
		if (c.ingameGUI == null) return;
		try {
			if (TAB.get(c.ingameGUI) instanceof Tab) return;
			TAB.set(c.ingameGUI, new Tab(c, c.ingameGUI));
			Mib189.hooks.add("tab_installed");
		} catch (Exception ex) {
			// bez listy MiB — zostaje lista gry
		}
	}

	private boolean self(UUID id) {
		EntityPlayerSP p = Minecraft.getMinecraft().thePlayer;
		return p != null && id != null && p.getUniqueID().equals(id);
	}

	/** „logo [party] ” przed nickiem gracza MiB (białe, bez koloru drużyny) albo null. */
	String prefix(UUID id, String name) {
		MibPlayers.Entry en = mib.players.entryOf(id, name);
		if (en == null && !self(id)) return null;
		Mib189.hooks.add("badge");
		boolean party = en != null && en.party;
		if (party) Mib189.hooks.add("party_badge");
		return "§f" + BADGE + (party ? PARTY : "") + "§r ";
	}

	/** Czat: logo MiB przed nickiem nadawcy, gdy pisze gracz MiB (także Ty). */
	@SubscribeEvent(priority = EventPriority.HIGH)
	public void onChat(ClientChatReceivedEvent e) {
		//#if MC >= 1.12
		if (e.getType() == net.minecraft.util.text.ChatType.GAME_INFO || e.message == null) return;
		//#else
		if (e.type == 2 || e.message == null) return;
		//#endif
		Minecraft c = Minecraft.getMinecraft();
		if (c.thePlayer == null) return;
		List<String> names = new ArrayList<String>();
		names.add(c.thePlayer.getName());
		if (c.getNetHandler() != null) {
			for (NetworkPlayerInfo p : c.getNetHandler().getPlayerInfoMap()) {
				GameProfile g = p.getGameProfile();
				if (mib.players.entryOf(g.getId(), g.getName()) != null) names.add(g.getName());
			}
		}
		IChatComponent msg = e.message;
		int at = ChatSender.badgeAt(msg.getUnformattedText(), names);
		if (at < 0) return;
		IChatComponent out = withBadge(msg, at);
		if (out == msg) return;
		Mib189.hooks.add("chat_badge");
		e.message = out;
	}

	/** Wiadomość z logo przed znakiem nr at (kawałki tekstu ze swoim wyglądem, jak w kopii Fabric). */
	static IChatComponent withBadge(IChatComponent msg, int at) {
		IChatComponent out = new ChatComponentText("");
		int pos = 0;
		boolean put = false;
		for (IChatComponent part : msg) {
			String text = part.getUnformattedTextForChat();
			int start = pos;
			pos += text.length();
			if (!put && at >= start && at < pos) {
				if (at > start) out.appendSibling(piece(text.substring(0, at - start), part));
				IChatComponent badge = new ChatComponentText(BADGE);
				badge.getChatStyle().setColor(EnumChatFormatting.WHITE);
				out.appendSibling(badge);
				out.appendSibling(piece(" " + text.substring(at - start), part));
				put = true;
			} else if (!text.isEmpty()) out.appendSibling(piece(text, part));
		}
		return put ? out : msg;
	}

	private static IChatComponent piece(String text, IChatComponent part) {
		IChatComponent c = new ChatComponentText(text);
		c.setChatStyle(part.getChatStyle().createShallowCopy());
		return c;
	}

	/** Lista graczy z logo MiB i pingiem liczbą. */
	final class Tab extends GuiPlayerTabOverlay {
		private final Minecraft mc;

		Tab(Minecraft mc, GuiIngame gui) {
			super(mc, gui);
			this.mc = mc;
		}

		/** Z wynikami w Tab (np. zdrowie) między nickiem a kreskami nie ma miejsca na liczbę pingu. */
		private boolean scores() {
			return mc.theWorld != null && mc.theWorld.getScoreboard().getObjectiveInDisplaySlot(0) != null;
		}

		@Override
		public String getPlayerName(NetworkPlayerInfo info) {
			String n = super.getPlayerName(info);
			GameProfile g = info.getGameProfile();
			String pre = prefix(g.getId(), g.getName());
			if (pre != null) n = pre + n;
			return scores() ? n : n + "§r" + PING_GAP;
		}

		@Override
		protected void drawPing(int width, int x, int y, NetworkPlayerInfo info) {
			super.drawPing(width, x, y, info);
			int ms = info.getResponseTime();
			if (ms < 0 || scores()) return;
			Mib189.hooks.add("tablist");
			FontRenderer f = mc.fontRendererObj;
			String t = String.valueOf(Math.min(ms, 9999));
			f.drawStringWithShadow(t, x + width - 13 - f.getStringWidth(t), y, 0xFF000000 | Labels.pingColor(ms));
		}
	}
}
