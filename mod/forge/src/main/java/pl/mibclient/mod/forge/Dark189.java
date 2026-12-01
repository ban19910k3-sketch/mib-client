package pl.mibclient.mod.forge;

import java.awt.image.BufferedImage;
import java.io.InputStream;
import java.lang.reflect.Field;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.FontRenderer;
import net.minecraft.client.gui.GuiScreen;
import net.minecraft.client.gui.inventory.GuiContainer;
import net.minecraft.client.renderer.texture.DynamicTexture;
import net.minecraft.client.renderer.texture.TextureManager;
import net.minecraft.client.renderer.texture.TextureUtil;
import net.minecraft.client.resources.IReloadableResourceManager;
import net.minecraft.util.ResourceLocation;
import net.minecraftforge.client.event.GuiScreenEvent;
import net.minecraftforge.fml.common.eventhandler.SubscribeEvent;
import net.minecraftforge.fml.common.gameevent.TickEvent;
import net.minecraftforge.fml.relauncher.ReflectionHelper;

/**
 * Dark mode na Forge (od 1.1.1; jak Looks.darken/label w kopii Fabric): okna z przedmiotami ciemne z fioletem. Gra rysuje
 * je teksturami textures/gui/container/… z kolorem ustawionym na biały tuż przed rysowaniem, więc mod podmienia same
 * tekstury na przyciemnione kopie (DynamicTexture pod tą samą nazwą; po wyłączeniu modułu gra wczytuje oryginały),
 * a napisy w oknie (ciemnoszare 0x404040) na czas rysowania okna rysuje czcionka, która zamienia ten kolor na jasny.
 */
final class Dark189 {
	private static final Field TEXTURES = ReflectionHelper.findField(TextureManager.class, "mapTextureObjects", "field_110585_a");
	private static final Field FONT = ReflectionHelper.findField(GuiScreen.class, "fontRendererObj", "field_146289_q");
	private static final String CONTAINER = "textures/gui/container/";

	private final Mib189 mib;
	private final Set<ResourceLocation> dark = new HashSet<ResourceLocation>();
	private LabelFont font;
	private FontRenderer swapped;

	Dark189(Mib189 mib) {
		this.mib = mib;
	}

	/** Kolor piksela tekstury okna: jak Looks.darken (30% czerwieni, 27% zieleni, 36% niebieskiego). */
	static int darken(int argb) {
		int r = (argb >> 16) & 0xFF, g = (argb >> 8) & 0xFF, b = argb & 0xFF;
		return (argb & 0xFF000000) | (r * 30 / 100) << 16 | (g * 27 / 100) << 8 | (b * 36 / 100);
	}

	@SubscribeEvent
	public void onTick(TickEvent.ClientTickEvent e) {
		if (e.phase == TickEvent.Phase.END && !dark.isEmpty() && !mib.modules.isOn("dark_mode")) restore(Minecraft.getMinecraft());
	}

	@SubscribeEvent
	public void onDraw(GuiScreenEvent.DrawScreenEvent.Pre e) {
		if (!(e.gui instanceof GuiContainer) || !mib.modules.isOn("dark_mode")) return;
		Minecraft c = Minecraft.getMinecraft();
		Mib189.hooks.add("dark_mode");
		darken(c);
		try {
			if (font == null) font = new LabelFont(c);
			swapped = (FontRenderer) FONT.get(e.gui);
			FONT.set(e.gui, font);
		} catch (Exception ex) {
			swapped = null;
		}
	}

	@SubscribeEvent
	public void onDrawn(GuiScreenEvent.DrawScreenEvent.Post e) {
		if (swapped == null) return;
		try {
			FONT.set(e.gui, swapped);
		} catch (Exception ignored) {
			// ekran zostaje z czcionką MiB — rysuje tak samo poza kolorem napisów
		}
		swapped = null;
	}

	/** Wczytane tekstury okien gry, których jeszcze nie ma w ciemnej wersji. */
	@SuppressWarnings("unchecked")
	private void darken(Minecraft c) {
		TextureManager tm = c.getTextureManager();
		Map<ResourceLocation, ?> map;
		try {
			map = (Map<ResourceLocation, ?>) TEXTURES.get(tm);
		} catch (Exception ex) {
			return;
		}
		for (ResourceLocation loc : new ArrayList<ResourceLocation>(map.keySet())) {
			if (dark.contains(loc) || !"minecraft".equals(loc.getResourceDomain()) || !loc.getResourcePath().startsWith(CONTAINER)) continue;
			dark.add(loc); // także przy błędzie — bez ponawiania co klatkę
			try (InputStream in = c.getResourceManager().getResource(loc).getInputStream()) {
				BufferedImage img = TextureUtil.readBufferedImage(in);
				for (int y = 0; y < img.getHeight(); y++) for (int x = 0; x < img.getWidth(); x++) img.setRGB(x, y, darken(img.getRGB(x, y)));
				tm.deleteTexture(loc);
				tm.loadTexture(loc, new DynamicTexture(img));
				Mib189.hooks.add("dark_textures");
			} catch (Exception ignored) {
				// tekstura bez pliku (np. z innego moda) — zostaje jasna
			}
		}
	}

	/** Po wyłączeniu modułu: ciemne kopie usunięte, przy następnym rysowaniu gra wczyta oryginały z zasobów. */
	private void restore(Minecraft c) {
		for (ResourceLocation loc : dark) c.getTextureManager().deleteTexture(loc);
		dark.clear();
	}

	/** Czcionka okna w Dark mode: ciemnoszare napisy (tytuł, „Ekwipunek”) jasne, reszta bez zmian. */
	static final class LabelFont extends FontRenderer {
		LabelFont(Minecraft c) {
			super(c.gameSettings, new ResourceLocation("textures/font/ascii.png"), c.getTextureManager(), c.fontRendererObj.getUnicodeFlag());
			onResourceManagerReload(c.getResourceManager());
			if (c.getResourceManager() instanceof IReloadableResourceManager) ((IReloadableResourceManager) c.getResourceManager()).registerReloadListener(this);
		}

		@Override
		public int drawString(String text, float x, float y, int color, boolean shadow) {
			if ((color & 0xFFFFFF) == 0x404040) color = (color & 0xFF000000) | 0xE6DDF0;
			return super.drawString(text, x, y, color, shadow);
		}
	}
}
