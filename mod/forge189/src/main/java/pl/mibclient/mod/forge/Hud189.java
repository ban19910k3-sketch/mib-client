package pl.mibclient.mod.forge;

import java.lang.reflect.Field;
import java.util.ArrayList;
import java.util.Collection;
import java.util.List;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.FontRenderer;
import net.minecraft.client.gui.Gui;
import net.minecraft.client.gui.GuiIngame;
import net.minecraft.client.gui.ScaledResolution;
import net.minecraft.client.renderer.GlStateManager;
import net.minecraft.scoreboard.Score;
import net.minecraft.scoreboard.ScoreObjective;
import net.minecraft.scoreboard.ScorePlayerTeam;
import net.minecraft.scoreboard.Scoreboard;
import net.minecraft.util.EnumChatFormatting;
import net.minecraft.util.MathHelper;
import net.minecraftforge.client.GuiIngameForge;
import net.minecraftforge.client.event.RenderGameOverlayEvent;
import net.minecraftforge.fml.common.eventhandler.EventPriority;
import net.minecraftforge.fml.common.eventhandler.SubscribeEvent;
import net.minecraftforge.fml.relauncher.ReflectionHelper;

/**
 * Elementy HUD gry na 1.8.9 (jak VanillaHud w kopii Fabric): Scoreboard (ukrycie, rozmiar, przesunięcie, bez czerwonych
 * liczb) — gra go nie rysuje (GuiIngameForge.renderObjective), mod rysuje tabelę jak gra; Title tweaker — na czas
 * rysowania HUD gry tytuły są puste, a mod rysuje je sam w rozmiarze i miejscu z ustawień.
 */
final class Hud189 {
	private static final Field TIMER = field("titlesTimer", "field_175195_w"), TITLE = field("displayedTitle", "field_175201_x"),
			SUBTITLE = field("displayedSubTitle", "field_175200_y"), FADE_IN = field("titleFadeIn", "field_175199_z"),
			STAY = field("titleDisplayTime", "field_175192_A"), FADE_OUT = field("titleFadeOut", "field_175193_B");

	private final Mib189 mib;
	private String[] titles;
	private boolean objectiveHidden;

	Hud189(Mib189 mib) {
		this.mib = mib;
	}

	private static Field field(String mcp, String srg) {
		try {
			return ReflectionHelper.findField(GuiIngame.class, mcp, srg);
		} catch (Exception e) {
			return null;
		}
	}

	private boolean on(String id) {
		return mib.modules.isOn(id);
	}

	/** Przed HUD gry: tabela wyników i tytuły od moda (najwcześniej, żeby inne mody widziały stan gry). */
	@SubscribeEvent(priority = EventPriority.HIGHEST)
	public void onPre(RenderGameOverlayEvent.Pre e) {
		if (e.type != RenderGameOverlayEvent.ElementType.ALL) return;
		restoreTitles();
		boolean score = on("scoreboard");
		if (score) {
			GuiIngameForge.renderObjective = false;
			objectiveHidden = true;
		} else if (objectiveHidden) {
			GuiIngameForge.renderObjective = true;
			objectiveHidden = false;
		}
		GuiIngame gui = Minecraft.getMinecraft().ingameGUI;
		if (on("title_tweaker") && TITLE != null && SUBTITLE != null) {
			try {
				titles = new String[] {(String) TITLE.get(gui), (String) SUBTITLE.get(gui)};
				TITLE.set(gui, "");
				SUBTITLE.set(gui, "");
			} catch (IllegalAccessException ex) {
				titles = null;
			}
		}
	}

	private void restoreTitles() {
		if (titles == null) return;
		try {
			GuiIngame gui = Minecraft.getMinecraft().ingameGUI;
			TITLE.set(gui, titles[0]);
			SUBTITLE.set(gui, titles[1]);
		} catch (IllegalAccessException ex) {
			// bez tytułów do końca tej klatki
		}
		titles = null;
	}

	@SubscribeEvent(priority = EventPriority.HIGHEST)
	public void onPost(RenderGameOverlayEvent.Post e) {
		if (e.type != RenderGameOverlayEvent.ElementType.ALL) return;
		Minecraft c = Minecraft.getMinecraft();
		boolean hadTitles = titles != null;
		restoreTitles();
		if (hadTitles) title(c, e.resolution, e.partialTicks);
		if (on("scoreboard") && c.theWorld != null && c.thePlayer != null) scoreboard(c, e.resolution);
	}

	/** Tytuł i podtytuł jak w grze (GuiIngameForge.renderTitle), w skali i z przesunięciem z ustawień. */
	private void title(Minecraft c, ScaledResolution sr, float pt) {
		GuiIngame gui = c.ingameGUI;
		try {
			int timer = TIMER.getInt(gui), in = FADE_IN.getInt(gui), stay = STAY.getInt(gui), out = FADE_OUT.getInt(gui);
			if (timer <= 0) return;
			Mib189.hooks.add("title");
			if (mib.boolOpt("title_tweaker", "hide")) return;
			String title = (String) TITLE.get(gui), sub = (String) SUBTITLE.get(gui);
			float age = timer - pt;
			int opacity = 255;
			if (timer > out + stay) opacity = (int) ((in + stay + out - age) * 255f / in);
			if (timer <= out) opacity = (int) (age * 255f / out);
			opacity = MathHelper.clamp_int(opacity, 0, 255);
			if (opacity <= 8) return;
			float scale = mib.intOpt("title_tweaker", "scale") / 100f;
			FontRenderer f = c.fontRendererObj;
			GlStateManager.pushMatrix();
			GlStateManager.translate(sr.getScaledWidth() / 2f, sr.getScaledHeight() / 2f + mib.intOpt("title_tweaker", "offset_y"), 0f);
			GlStateManager.scale(scale, scale, 1f);
			GlStateManager.enableBlend();
			GlStateManager.tryBlendFuncSeparate(770, 771, 1, 0);
			int a = opacity << 24 & 0xFF000000;
			GlStateManager.pushMatrix();
			GlStateManager.scale(4f, 4f, 4f);
			f.drawString(title, -f.getStringWidth(title) / 2f, -10f, 0xFFFFFF | a, true);
			GlStateManager.popMatrix();
			GlStateManager.pushMatrix();
			GlStateManager.scale(2f, 2f, 2f);
			f.drawString(sub, -f.getStringWidth(sub) / 2f, 5f, 0xFFFFFF | a, true);
			GlStateManager.popMatrix();
			GlStateManager.disableBlend();
			GlStateManager.popMatrix();
		} catch (Exception ex) {
			// tytuł bez zmian w tej klatce
		}
	}

	/** Tabela wyników z boku ekranu jak w grze (GuiIngame.renderScoreboard), w skali wokół prawej krawędzi. */
	private void scoreboard(Minecraft c, ScaledResolution sr) {
		Mib189.hooks.add("scoreboard");
		if (mib.boolOpt("scoreboard", "hide")) return;
		Scoreboard board = c.theWorld.getScoreboard();
		ScoreObjective objective = null;
		ScorePlayerTeam team = board.getPlayersTeam(c.thePlayer.getName());
		if (team != null) {
			int slot = team.getChatFormat().getColorIndex();
			if (slot >= 0) objective = board.getObjectiveInDisplaySlot(3 + slot);
		}
		if (objective == null) objective = board.getObjectiveInDisplaySlot(1);
		if (objective == null) return;
		boolean numbers = !mib.boolOpt("scoreboard", "hide_numbers");
		List<Score> list = new ArrayList<Score>();
		for (Score s : board.getSortedScores(objective)) if (s.getPlayerName() != null && !s.getPlayerName().startsWith("#")) list.add(s);
		Collection<Score> scores = list.size() > 15 ? list.subList(list.size() - 15, list.size()) : list;
		FontRenderer f = c.fontRendererObj;
		int w = f.getStringWidth(objective.getDisplayName());
		for (Score s : scores) {
			String line = ScorePlayerTeam.formatPlayerName(board.getPlayersTeam(s.getPlayerName()), s.getPlayerName())
					+ (numbers ? ": " + EnumChatFormatting.RED + s.getScorePoints() : "");
			w = Math.max(w, f.getStringWidth(line));
		}
		float scale = mib.intOpt("scoreboard", "scale") / 100f;
		int sw = sr.getScaledWidth(), sh = sr.getScaledHeight();
		GlStateManager.pushMatrix();
		GlStateManager.translate(sw, sh / 2f + mib.intOpt("scoreboard", "offset_y"), 0f);
		GlStateManager.scale(scale, scale, 1f);
		GlStateManager.translate(-sw, -sh / 2f, 0f);
		int h = scores.size() * f.FONT_HEIGHT, bottom = sh / 2 + h / 3, left = sw - w - 3, right = sw - 3 + 2, j = 0;
		for (Score s : scores) {
			j++;
			String name = ScorePlayerTeam.formatPlayerName(board.getPlayersTeam(s.getPlayerName()), s.getPlayerName());
			String pts = EnumChatFormatting.RED + "" + s.getScorePoints();
			int y = bottom - j * f.FONT_HEIGHT;
			Gui.drawRect(left - 2, y, right, y + f.FONT_HEIGHT, 0x50000000);
			f.drawString(name, left, y, 0xFFFFFFFF);
			if (numbers) f.drawString(pts, right - f.getStringWidth(pts), y, 0xFFFFFFFF);
			if (j == scores.size()) {
				String t = objective.getDisplayName();
				Gui.drawRect(left - 2, y - f.FONT_HEIGHT - 1, right, y - 1, 0x60000000);
				Gui.drawRect(left - 2, y - 1, right, y, 0x50000000);
				f.drawString(t, left + w / 2 - f.getStringWidth(t) / 2, y - f.FONT_HEIGHT, 0xFFFFFFFF);
			}
		}
		GlStateManager.popMatrix();
		GlStateManager.color(1f, 1f, 1f, 1f);
	}
}
