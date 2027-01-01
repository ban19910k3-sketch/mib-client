package pl.mibclient.mod.forge;

import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.File;
import java.nio.file.Files;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Base64;
import java.util.Collections;
import java.util.HashMap;
import java.util.Iterator;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import javax.imageio.ImageIO;
import net.minecraft.client.Minecraft;
import net.minecraft.client.entity.AbstractClientPlayer;
import net.minecraft.client.gui.GuiChat;
import net.minecraft.client.gui.GuiScreen;
import net.minecraft.client.gui.ScaledResolution;
import net.minecraft.client.multiplayer.ServerData;
import net.minecraft.client.network.NetworkPlayerInfo;
import net.minecraft.client.renderer.texture.DynamicTexture;
import net.minecraft.client.settings.KeyBinding;
import net.minecraft.entity.EntityLivingBase;
import net.minecraft.entity.player.EntityPlayer;
import net.minecraft.util.ResourceLocation;
import net.minecraftforge.client.event.EntityViewRenderEvent;
import net.minecraftforge.client.event.FOVUpdateEvent;
import net.minecraftforge.client.event.MouseEvent;
import net.minecraftforge.client.event.RenderGameOverlayEvent;
import net.minecraftforge.fml.client.registry.ClientRegistry;
import net.minecraftforge.fml.common.eventhandler.SubscribeEvent;
import net.minecraftforge.fml.common.gameevent.TickEvent;
import net.minecraftforge.fml.common.network.FMLNetworkEvent;
import org.lwjgl.input.Keyboard;
import pl.mibclient.mod.core.Account;
import pl.mibclient.mod.core.Config;
import pl.mibclient.mod.core.CosmeticModel;
import pl.mibclient.mod.core.Cosmetics;
import pl.mibclient.mod.core.Friends;
import pl.mibclient.mod.core.HudEditorModel;
import pl.mibclient.mod.core.HudView;
import pl.mibclient.mod.core.Lang;
import pl.mibclient.mod.core.LauncherBridge;
import pl.mibclient.mod.core.MenuActions;
import pl.mibclient.mod.core.MibPlayers;
import pl.mibclient.mod.core.ModuleCatalog;
import pl.mibclient.mod.core.ModuleDef;
import pl.mibclient.mod.core.ModuleManager;
import pl.mibclient.mod.core.ModuleState;
import pl.mibclient.mod.core.Notice;
import pl.mibclient.mod.core.Pets;
import pl.mibclient.mod.core.ServerRules;
import pl.mibclient.mod.core.Setting;
import pl.mibclient.mod.core.modules.CombatTracker;
import pl.mibclient.mod.core.modules.CpsCounter;
import pl.mibclient.mod.core.modules.CrosshairShape;
import pl.mibclient.mod.core.modules.Meters;
import pl.mibclient.mod.core.modules.ZoomState;

/**
 * Mod MiB na 1.8.9 (Forge): to samo menu, HUD, edytor HUD, most z launcherem i kosmetyki co kopia Fabric, na zdarzeniach
 * Forge (bez wstawek w kod gry): HUD po RenderGameOverlayEvent, celownik zamiast gry, Zoom i FOV changer w FOVModifier,
 * peleryna MiB w NetworkPlayerInfo, czapki, skrzydła, aura i pety jako warstwy postaci (Layers189).
 */
public final class Mib189 implements MenuActions {
	private static Mib189 instance;

	public static Mib189 get() {
		return instance;
	}

	/** Wstawki w grę, które zadziałały w tej sesji (sprawdza je test uruchomienia). */
	public static final Set<String> hooks = Collections.newSetFromMap(new ConcurrentHashMap<String, Boolean>());

	public final Config config;
	public final ModuleManager modules;
	public final HudView hud;
	public final HudEditorModel editor;
	public final ForgeGameInfo info;
	public final LauncherBridge bridge;
	public final CpsCounter left = new CpsCounter(), right = new CpsCounter();
	public final ZoomState zoom = new ZoomState();
	public final CombatTracker combat = new CombatTracker();
	public final Meters meters = new Meters();
	public final KeyBinding menuKey, zoomKey, stopwatchKey, perspectiveKey, snaplookKey, waypointKey, emoteKey;

	/**
	 * Moduły, których ta wersja gry nie ma albo których mod MiB jeszcze tu nie robi (znikają z menu, ustawienie gracza zostaje).
	 * 1.8.9 nie ma elytr, totemów, wskaźnika ataku, napisów dźwięków, powiadomień, shulkerów ani osiągnięć z wymaganiami,
	 * a animacje 1.7 (blok mieczem) ma sama; żadna z tych wersji nie ma dokładnej skali interfejsu. 1.12.2 ma elytry, totemy,
	 * wskaźnik ataku i napisy dźwięków (mod je obsługuje), reszta wymaga zmian w kodzie gry (następne etapy).
	 */
	//#if MC >= 1.12
	static final Set<String> UNAVAILABLE = new java.util.HashSet<String>(java.util.Arrays.asList("shulker_tooltips", "advancement_info",
			"toast_control", "ui_scaling", "keybind_search", "animations"));
	//#else
	static final Set<String> UNAVAILABLE = new java.util.HashSet<String>(java.util.Arrays.asList("attack_indicator", "totem", "subtitles", "elytras",
			"shulker_tooltips", "advancement_info", "toast_control", "ui_scaling", "keybind_search", "animations"));
	//#endif

	private final long sessionStart = System.currentTimeMillis();
	private long lastFrameNanos;
	private float gammaBefore = Float.NaN;
	private boolean sprintToggle, sneakToggle, autoSprint;
	private double[] lastDeath;
	private boolean wasDead;
	private final Notice.Board notices = new Notice.Board();
	private long noticeReadAt;
	final Smoke189 smoke = System.getProperty("mib.smoketest") != null ? new Smoke189(this) : null;
	final Pvp189 pvp = new Pvp189(this);
	final Names189 names = new Names189(this);
	final Camera189 camera = new Camera189(this);
	final Extras189 extras = new Extras189(this);
	final Marks189 marks = new Marks189(this);
	final Emotes189 emotes = new Emotes189(this);
	final Hud189 vanillaHud = new Hud189(this);
	final Effects189 effects = new Effects189(this);
	final Screens189 screens = new Screens189(this);
	final World189 world;

	Mib189() {
		instance = this;
		Minecraft mc = Minecraft.getMinecraft();
		String dir = System.getProperty("mib.dir");
		File base = dir != null ? new File(dir) : new File(mc.mcDataDir, "mib");
		mibDir = base;
		config = Config.load(new File(base, Config.FILE_NAME));
		Lang.choose(config.language());
		modules = new ModuleManager(config, ModuleCatalog.ALL);
		modules.setUnavailable(UNAVAILABLE);
		hud = new HudView(modules);
		editor = new HudEditorModel(modules);
		info = new ForgeGameInfo(this, sessionStart);
		bridge = dir != null ? new LauncherBridge(base) : null;
		world = new World189(this, base);
		String cat = "key.category.mibclient.main";
		menuKey = new KeyBinding("key.mibclient.menu", Keyboard.KEY_RSHIFT, cat);
		zoomKey = new KeyBinding("key.mibclient.zoom", Keyboard.KEY_C, cat);
		stopwatchKey = new KeyBinding("key.mibclient.stopwatch", Keyboard.KEY_J, cat);
		perspectiveKey = new KeyBinding("key.mibclient.perspective", Keyboard.KEY_LMENU, cat);
		snaplookKey = new KeyBinding("key.mibclient.snaplook", Keyboard.KEY_Z, cat);
		waypointKey = new KeyBinding("key.mibclient.waypoint", Keyboard.KEY_N, cat);
		emoteKey = new KeyBinding("key.mibclient.emote", Keyboard.KEY_B, cat);
		for (int i = 0; i < extras.autoText.length; i++) extras.autoText[i] = new KeyBinding("key.mibclient.autotext" + (i + 1), Keyboard.KEY_NONE, cat);
		for (KeyBinding k : new KeyBinding[] {menuKey, zoomKey, stopwatchKey, perspectiveKey, snaplookKey, waypointKey, emoteKey}) ClientRegistry.registerKeyBinding(k);
		for (KeyBinding k : extras.autoText) ClientRegistry.registerKeyBinding(k);
	}

	public int intOpt(String id, String key) {
		ModuleDef d = modules.def(id);
		return ((Setting.IntSetting) d.setting(key)).get(modules.state(id));
	}

	public boolean boolOpt(String id, String key) {
		ModuleDef d = modules.def(id);
		return ((Setting.BoolSetting) d.setting(key)).get(modules.state(id));
	}

	// ===== Zdarzenia gry =====

	@SubscribeEvent
	public void onTick(TickEvent.ClientTickEvent e) {
		if (e.phase != TickEvent.Phase.END) return;
		Minecraft c = Minecraft.getMinecraft();
		Lang.setGame(c.gameSettings.language);
		while (menuKey.isPressed()) {
			if (c.currentScreen == null) c.displayGuiScreen(new MenuScreen189(this, null));
		}
		zoom.setBase(intOpt("zoom", "factor"));
		zoom.setHeld(modules.isOn("zoom") && c.currentScreen == null && zoomKey.isKeyDown());
		while (stopwatchKey.isPressed()) {
			if (modules.isOn("stopwatch") && c.currentScreen == null) meters.stopwatch.press(System.currentTimeMillis());
		}
		tickBrightness(c);
		tickSprint(c);
		tickDeath(c);
		tickCosmetics();
		players.tick(c);
		pvp.tick(c);
		names.tick(c);
		camera.tick(c);
		extras.tick(c);
		marks.tick(c);
		emotes.tick(c);
		emotes.tickOthers(c);
		effects.tick(c);
		long now = System.currentTimeMillis();
		tickOutbox(now);
		if (bridge != null && now - noticeReadAt >= 1000) {
			noticeReadAt = now;
			notices.offer(bridge.notice(), now);
		}
		if (c.thePlayer != null) meters.speed.tick(c.thePlayer.posX, c.thePlayer.posY, c.thePlayer.posZ, boolOpt("speed_meter", "vertical"));
		if (smoke != null) smoke.tick(c);
	}

	@SubscribeEvent
	public void onOverlay(RenderGameOverlayEvent.Post e) {
		if (e.type != RenderGameOverlayEvent.ElementType.ALL) return;
		Minecraft c = Minecraft.getMinecraft();
		GuiScreen screen = c.currentScreen;
		if (screen instanceof HudEditorScreen189) return;
		ScaledResolution sr = e.resolution;
		ForgeCanvas canvas = new ForgeCanvas(c);
		if (screen != null && modules.isOn("autohide_hud") && (!(screen instanceof GuiChat) || boolOpt("autohide_hud", "chat"))) {
			hooks.add("autohide");
		} else {
			hud.render(canvas, info, sr.getScaledWidth(), sr.getScaledHeight(), null, false);
			hud.overlay(canvas, info, sr.getScaledWidth(), sr.getScaledHeight());
			hooks.add("hud");
		}
		long now = System.currentTimeMillis();
		if (notices.current(now) != null) {
			notices.render(canvas, sr.getScaledWidth(), now);
			hooks.add("notice");
		}
	}

	/** Custom crosshair: własny kształt zamiast celownika gry. */
	@SubscribeEvent
	public void onCrosshair(RenderGameOverlayEvent.Pre e) {
		if (e.type != RenderGameOverlayEvent.ElementType.CROSSHAIRS || !modules.isOn("custom_crosshair")) return;
		e.setCanceled(true);
		hooks.add("crosshair");
		ModuleDef d = modules.def("custom_crosshair");
		ModuleState st = modules.state("custom_crosshair");
		String shape = ((Setting.ChoiceSetting) d.setting("shape")).get(st);
		int color = ((Setting.ColorSetting) d.setting("color")).get(st);
		int cx = e.resolution.getScaledWidth() / 2, cy = e.resolution.getScaledHeight() / 2;
		ForgeCanvas c = new ForgeCanvas(Minecraft.getMinecraft());
		for (int[] r : CrosshairShape.rects(shape, intOpt("custom_crosshair", "size"), intOpt("custom_crosshair", "thickness"),
				intOpt("custom_crosshair", "gap"), boolOpt("custom_crosshair", "dot"), boolOpt("custom_crosshair", "outline"))) {
			c.fill(cx + r[0], cy + r[1], cx + r[2], cy + r[3], r[4] == 1 ? 0xFF000000 : color);
		}
	}

	/** Kliknięcia do CPS; kółko podczas zoomu zmienia przybliżenie zamiast slotu. */
	@SubscribeEvent
	public void onMouse(MouseEvent e) {
		Minecraft c = Minecraft.getMinecraft();
		if (c.currentScreen != null || c.thePlayer == null) return;
		if (e.buttonstate) {
			hooks.add("click");
			long now = System.currentTimeMillis();
			if (e.button == 0) left.click(now);
			else if (e.button == 1) right.click(now);
		}
		if (e.dwheel != 0 && zoom.active() && boolOpt("zoom", "scroll")) {
			zoom.scroll(Math.signum(e.dwheel));
			e.setCanceled(true);
		}
	}

	/** FOV changer „bez zmian przy biegu i miksturach”: stały mnożnik 1. */
	@SubscribeEvent
	public void onFovUpdate(FOVUpdateEvent e) {
		if (modules.isOn("fov_changer") && boolOpt("fov_changer", "no_effects")) e.newfov = 1f;
	}

	/** Pole widzenia z FOV changer i Zoom. */
	@SubscribeEvent
	public void onFov(EntityViewRenderEvent.FOVModifier e) {
		hooks.add("fov");
		Minecraft c = Minecraft.getMinecraft();
		float out = e.getFOV();
		if (modules.isOn("fov_changer")) out = out * intOpt("fov_changer", "fov") / Math.max(1f, c.gameSettings.fovSetting);
		long now = System.nanoTime();
		float dt = lastFrameNanos == 0 ? 0 : Math.min(0.25f, (now - lastFrameNanos) / 1e9f);
		lastFrameNanos = now;
		e.setFOV(out * zoom.fovMultiplier(dt, boolOpt("zoom", "smooth")));
	}

	@SubscribeEvent
	public void onJoin(FMLNetworkEvent.ClientConnectedToServerEvent e) {
		ServerData s = Minecraft.getMinecraft().getCurrentServerData();
		modules.setBlocked(ServerRules.builtIn().blockedFor(s == null ? null : s.serverIP));
		pvp.reset();
		pvp.listen(e.manager);
		extras.joined(s);
	}

	@SubscribeEvent
	public void onLeave(FMLNetworkEvent.ClientDisconnectionFromServerEvent e) {
		modules.setBlocked(Collections.<String>emptySet());
		players.reset();
		pvp.reset();
	}

	/** Brightness: jasność gry (gamma 0..1, 15 = pełna); po wyłączeniu wraca ustawienie gracza. */
	private void tickBrightness(Minecraft c) {
		if (modules.isOn("brightness")) {
			if (Float.isNaN(gammaBefore)) gammaBefore = c.gameSettings.gammaSetting;
			c.gameSettings.gammaSetting = intOpt("brightness", "level") / 100f * 15f;
			hooks.add("gamma");
		} else if (!Float.isNaN(gammaBefore)) {
			c.gameSettings.gammaSetting = gammaBefore;
			gammaBefore = Float.NaN;
		}
	}

	/**
	 * Toggle sprint (1.8.9 nie ma przełączania w opcjach): wciśnięcie klawisza biegu albo skradania przełącza stan,
	 * mod trzyma wtedy klawisz „wciśnięty”. Auto sprint: bieg zawsze wciśnięty.
	 */
	private void tickSprint(Minecraft c) {
		KeyBinding sprint = c.gameSettings.keyBindSprint, sneak = c.gameSettings.keyBindSneak;
		boolean ts = modules.isOn("toggle_sprint");
		if (!ts) sprintToggle = sneakToggle = false;
		if (c.thePlayer == null || c.currentScreen != null) return;
		if (ts && boolOpt("toggle_sprint", "sprint") && Keyboard.isCreated() && sprint.isPressed()) sprintToggle = !sprintToggle;
		if (ts && boolOpt("toggle_sprint", "sneak") && sneak.isPressed()) sneakToggle = !sneakToggle;
		boolean holdSprint = sprintToggle || modules.isOn("auto_sprint");
		if (holdSprint) KeyBinding.setKeyBindState(sprint.getKeyCode(), true);
		else if (autoSprint) KeyBinding.setKeyBindState(sprint.getKeyCode(), physical(sprint));
		autoSprint = holdSprint;
		if (sneakToggle) KeyBinding.setKeyBindState(sneak.getKeyCode(), true);
		if (modules.isOn("auto_sprint") && c.thePlayer.isSprinting()) hooks.add("auto_sprint");
	}

	private static boolean physical(KeyBinding k) {
		int code = k.getKeyCode();
		return code > 0 && code < 256 && Keyboard.isKeyDown(code);
	}

	boolean sprintToggled() {
		return sprintToggle;
	}

	boolean sneakToggled() {
		return sneakToggle;
	}

	private void tickDeath(Minecraft c) {
		boolean dead = c.thePlayer != null && c.thePlayer.getHealth() <= 0;
		if (dead && !wasDead) lastDeath = new double[] {c.thePlayer.posX, c.thePlayer.posY, c.thePlayer.posZ, System.currentTimeMillis()};
		wasDead = dead;
	}

	double[] lastDeath() {
		return lastDeath;
	}

	EntityLivingBase lastTarget() {
		return pvp.lastTarget();
	}

	/** Wszystkie obiekty ze zdarzeniami gry (MibForge zapisuje je na obu szynach zdarzeń). */
	Object[] listeners() {
		return new Object[] {this, pvp, names, camera, extras, world, marks, vanillaHud, screens, tab, sound, dark};
	}

	// ===== Kosmetyki =====

	/** Własne założone kosmetyki: typ -> klucz (id i skrót PNG) i klatki tekstury; przymiarka w menu: id i klatki. */
	private final Map<String, String> ownKeys = new HashMap<String, String>();
	private final Map<String, ResourceLocation[]> ownTex = new HashMap<String, ResourceLocation[]>();
	private final Map<String, String> tryIds = new HashMap<String, String>();
	private final Map<String, ResourceLocation[]> tryTex = new HashMap<String, ResourceLocation[]>();
	private Cosmetics cosCache;
	private long cosReadAt, equipAt, cosFailCheckedAt;
	private String cosMessage;
	private static final Set<ResourceLocation> WIDE = Collections.newSetFromMap(new ConcurrentHashMap<ResourceLocation, Boolean>());
	private static final Map<ResourceLocation, CosmeticModel> MODELS = new ConcurrentHashMap<ResourceLocation, CosmeticModel>();
	private static int texCounter;
	final Players189 players = new Players189(this);
	final Tab189 tab = new Tab189(this);
	final Sound189 sound = new Sound189(this);
	final Dark189 dark = new Dark189(this);

	private void tickCosmetics() {
		Cosmetics cs = cosmetics();
		for (String type : new String[] {"cape", "hat", "mask", "wings", "aura", "pet", "tail", "back"}) {
			Cosmetics.Item it = cs == null ? null : cs.equipped(type);
			String old = ownKeys.get(type);
			if (it == null || it.png == null) {
				if (old != null && !old.startsWith("test:")) applyCosmetic(type, null, null);
				continue;
			}
			String key = it.id + ":" + it.png.hashCode();
			if (key.equals(old)) continue;
			try {
				applyCosmetic(type, key, Base64.getDecoder().decode(it.png));
			} catch (IllegalArgumentException ex) {
				applyCosmetic(type, null, null);
			}
		}
		if (!tryIds.isEmpty() && !(Minecraft.getMinecraft().currentScreen instanceof MenuScreen189)) endTryOn();
	}

	/** Tekstura własnego kosmetyku danego typu albo jego zdjęcie (png = null); key to „id:cokolwiek”. Publiczne dla testu. */
	public void applyCosmetic(String type, String key, byte[] png) {
		if (Objects.equals(key, ownKeys.get(type))) return;
		if (key == null) ownKeys.remove(type);
		else ownKeys.put(type, key);
		release(ownTex.remove(type));
		ResourceLocation[] t = png == null ? null : registerFrames(type, png);
		if (t != null) ownTex.put(type, t);
	}

	/** Tekstura z PNG albo null, gdy obrazek jest zły. */
	static ResourceLocation registerTexture(String path, byte[] png) {
		try {
			return register(path, ImageIO.read(new ByteArrayInputStream(png)));
		} catch (Exception e) {
			return null;
		}
	}

	/** Klatki tekstury kosmetyku (animacja: klatki 2:1 jedna pod drugą) albo null. */
	static ResourceLocation[] registerFrames(String path, byte[] png) {
		try {
			BufferedImage img = ImageIO.read(new ByteArrayInputStream(png));
			if (img == null) return null;
			int w = img.getWidth(), n = Cosmetics.frames(w, img.getHeight());
			ResourceLocation[] out;
			if (n <= 1) out = new ResourceLocation[] {register(path, img)};
			else {
				out = new ResourceLocation[n];
				int fh = w / 2;
				for (int i = 0; i < n; i++) out[i] = register(path + "/" + i, img.getSubimage(0, i * fh, w, fh));
				hooks.add("cos_anim");
			}
			if (Cosmetics.fairyWings(w)) Collections.addAll(WIDE, out);
			CosmeticModel model = CosmeticModel.parse(png);
			if (model != null) for (ResourceLocation id : out) MODELS.put(id, model);
			return out;
		} catch (Exception e) {
			return null;
		}
	}

	/** Folder mib (ustawienia moda i pliki od launchera). */
	static File mibDir;

	/** Figurki świąt zmniejszone do rozmiaru na ekranie (najwyżej 40, najdawniej rysowane są zwalniane). */
	private static final java.util.LinkedHashMap<String, ResourceLocation> FIGURES = new java.util.LinkedHashMap<String, ResourceLocation>(16, 0.75f, true);

	static ResourceLocation figure(String file, int size, boolean flip) {
		String key = file + "/" + size + (flip ? "/l" : "/r");
		if (FIGURES.containsKey(key)) return FIGURES.get(key);
		ResourceLocation id = null;
		try (java.io.InputStream in = Mib189.class.getResourceAsStream("/assets/mibclient/textures/gui/holiday/" + file)) {
			if (in != null) id = register("figure/" + key, javax.imageio.ImageIO.read(new java.io.ByteArrayInputStream(
					pl.mibclient.mod.core.Figures.png(new java.io.BufferedInputStream(in), size, flip))));
		} catch (java.io.IOException e) {
			id = null;
		}
		FIGURES.put(key, id);
		if (id != null) hooks.add("figure");
		if (FIGURES.size() > 40) {
			ResourceLocation old = FIGURES.remove(FIGURES.keySet().iterator().next());
			if (old != null) release(new ResourceLocation[] {old});
		}
		return id;
	}

	static ResourceLocation register(String path, BufferedImage img) {
		ResourceLocation id = new ResourceLocation("mibclient", "dyn/" + path.replaceAll("[^a-z0-9_/.-]", "_") + "_" + (++texCounter));
		Minecraft.getMinecraft().getTextureManager().loadTexture(id, new DynamicTexture(img));
		return id;
	}

	static void release(ResourceLocation[] t) {
		if (t == null) return;
		for (ResourceLocation id : t) {
			WIDE.remove(id);
			MODELS.remove(id);
			Minecraft.getMinecraft().getTextureManager().deleteTexture(id);
		}
	}

	static ResourceLocation frameOf(ResourceLocation[] t) {
		return t == null ? null : t[Cosmetics.frame(t.length, System.currentTimeMillis())];
	}

	static CosmeticModel model(ResourceLocation id) {
		return id == null ? null : MODELS.get(id);
	}

	static boolean wide(ResourceLocation id) {
		return id != null && WIDE.contains(id);
	}

	/** Kosmetyk MiB danego typu dla tego gracza: własny (z przymiarką) albo innego gracza MiB; null = brak. */
	public ResourceLocation cosmeticFor(AbstractClientPlayer p, String type) {
		ResourceLocation[] all;
		if (p == Minecraft.getMinecraft().thePlayer) all = tryTex.containsKey(type) ? tryTex.get(type) : ownTex.get(type);
		else all = players.cosmeticOf(p.getUniqueID(), p.getName(), type);
		ResourceLocation t = frameOf(all);
		if (t != null) hooks.add(type);
		return t;
	}

	/** Ruch aury tego gracza z id założonej albo przymierzanej aury. */
	public int auraStyleFor(AbstractClientPlayer p) {
		String id;
		if (p == Minecraft.getMinecraft().thePlayer) {
			String key = ownKeys.get("aura");
			id = tryIds.containsKey("aura") ? tryIds.get("aura") : key == null ? null : key.substring(0, Math.max(0, key.lastIndexOf(':')));
		} else id = players.cosmeticIdOf(p.getUniqueID(), p.getName(), "aura");
		return pl.mibclient.mod.core.Auras.style(id);
	}

	/** Tryb i strona peta gracza: {Pets.FLY…, +1/−1}. */
	int[] petSettings(AbstractClientPlayer p) {
		if (p == Minecraft.getMinecraft().thePlayer) {
			Cosmetics cs = cosmetics();
			return cs == null ? new int[] {Pets.FLY, 1} : new int[] {cs.petMode, cs.petSide};
		}
		MibPlayers.Entry e = players.entryOf(p.getUniqueID(), p.getName());
		return e == null ? new int[] {Pets.FLY, 1} : new int[] {e.petMode, e.petSide};
	}

	/** Ostatni ruch każdego gracza: x, y, z i czas — pet zasypia po Pets.SLEEP_MS bez ruchu. */
	private final Map<UUID, double[]> stillSince = new HashMap<UUID, double[]>();

	boolean petSleeping(EntityPlayer p) {
		long now = System.currentTimeMillis();
		double[] s = stillSince.get(p.getUniqueID());
		if (s == null || Math.abs(s[0] - p.posX) + Math.abs(s[1] - p.posY) + Math.abs(s[2] - p.posZ) > 0.05) {
			stillSince.put(p.getUniqueID(), new double[] {p.posX, p.posY, p.posZ, now});
			return false;
		}
		return Pets.sleeping(now - (long) s[3]);
	}

	ResourceLocation petFor(AbstractClientPlayer p) {
		if (p != Minecraft.getMinecraft().thePlayer && !showPets()) return null;
		return cosmeticFor(p, "pet");
	}

	@Override
	public void tryOn(String type, String id) {
		release(tryTex.remove(type));
		tryIds.remove(type);
		if (id == null) return;
		Cosmetics cs = cosmetics();
		Cosmetics.Item it = null;
		if (cs != null) for (Cosmetics.Item i : cs.items) if (i.id.equals(id) && i.type.equals(type)) it = i;
		if (it == null || it.png == null) return;
		ResourceLocation[] t;
		try {
			t = registerFrames("try/" + type, Base64.getDecoder().decode(it.png));
		} catch (IllegalArgumentException e) {
			t = null;
		}
		if (t == null) return;
		tryIds.put(type, id);
		tryTex.put(type, t);
		hooks.add("try_on");
	}

	@Override
	public String tryingOn(String type) {
		return tryIds.get(type);
	}

	void endTryOn() {
		for (ResourceLocation[] t : tryTex.values()) release(t);
		tryTex.clear();
		tryIds.clear();
	}

	@Override
	public Cosmetics cosmetics() {
		if (bridge == null) return null;
		long now = System.currentTimeMillis();
		if (now - cosReadAt > 2000) {
			Cosmetics c = bridge.cosmetics();
			if (c != null) cosCache = c;
			else if (cosCache == null) cosCache = Cosmetics.LOGGED_OUT;
			cosReadAt = now;
		}
		return cosCache;
	}

	private void request() {
		equipAt = System.currentTimeMillis();
		cosMessage = Lang.t("cos.working");
		cosReadAt = 0;
	}

	@Override
	public void equip(String type, String id) {
		if (bridge == null) return;
		bridge.requestEquip(type, id);
		request();
	}

	@Override
	public void setPet(int mode, int side) {
		if (bridge == null) return;
		bridge.requestPet(mode, side);
		request();
	}

	@Override
	public boolean showPets() {
		return config.showPets();
	}

	@Override
	public void setShowPets(boolean on) {
		config.setShowPets(on);
		config.save();
	}

	// ===== Ruch peleryny i skrzydeł (od 1.2.0, liczby z Motion — te same co w kopii Fabric) =====
	@Override
	public boolean cosMotion() {
		return config.cosMotion();
	}

	@Override
	public void setCosMotion(boolean on) {
		config.setCosMotion(on);
		config.save();
	}

	/** Gracz w powietrzu (skok, spadanie): nie na wierzchowcu, w wodzie ani (1.12) przy szybowaniu na elytrze. */
	static boolean airborne(net.minecraft.entity.player.EntityPlayer p) {
		//#if MC >= 1.12
		if (p.isElytraFlying()) return false;
		//#endif
		return !p.onGround && !p.isInWater() && !p.isRiding();
	}

	/** Odchylenie peleryny w stopniach (Motion.cape: bieg, deszcz, burza) albo 0 przy wyłączonym ruchu. */
	float capeWave(net.minecraft.entity.player.EntityPlayer p) {
		if (!cosMotion()) return 0;
		double dx = p.posX - p.prevPosX, dz = p.posZ - p.prevPosZ;
		net.minecraft.world.World w = Minecraft.getMinecraft().theWorld;
		int wind = w == null ? 0 : pl.mibclient.mod.core.Motion.wind(w.isRaining(), w.isThundering());
		hooks.add("cape_wave");
		return pl.mibclient.mod.core.Motion.cape(System.currentTimeMillis() / 1000.0, Math.sqrt(dx * dx + dz * dz), wind, p.getUniqueID().hashCode());
	}

	/** Rozłożenie skrzydeł MiB (jak elytra) przy skoku i spadaniu albo NaN. */
	float wingSpread(net.minecraft.entity.player.EntityPlayer p) {
		if (!cosMotion()) return Float.NaN;
		float s = pl.mibclient.mod.core.Motion.wingSpread(System.currentTimeMillis() / 1000.0, airborne(p), p.getUniqueID().hashCode());
		if (!Float.isNaN(s)) hooks.add("wings_flap");
		return s;
	}

	boolean fairyAir(net.minecraft.entity.player.EntityPlayer p) {
		return cosMotion() && airborne(p);
	}

	@Override
	public void wearOutfit(long id) {
		if (bridge == null) return;
		bridge.requestOutfit(id);
		request();
	}

	@Override
	public void claimGift(long id) {
		if (bridge == null) return;
		bridge.requestClaim(id);
		request();
	}

	@Override
	public String cosmeticMessage() {
		long now = System.currentTimeMillis();
		if (bridge != null && equipAt > 0 && now - cosFailCheckedAt > 500) {
			cosFailCheckedAt = now;
			String f = bridge.cosmeticFailure(equipAt - 1);
			if (f != null) cosMessage = Lang.t("cos.failed", f);
			else if (now - equipAt > 4000 && Lang.t("cos.working").equals(cosMessage)) cosMessage = null;
		}
		return cosMessage;
	}

	// ===== Obrazki, znajomi i rozmowy =====

	private final Map<String, Object[]> images = new HashMap<String, Object[]>();

	@Override
	public Object image(String dir, String file) {
		if (bridge == null || file == null) return null;
		String key = dir + "/" + file;
		Object[] e = images.get(key);
		long now = System.currentTimeMillis();
		if (e != null && now - (Long) e[2] < 2000) return e[0];
		File f = bridge.imageFile(dir, file);
		long mod = f == null ? -1 : f.lastModified();
		if (e != null && e[1].equals(mod)) {
			e[2] = now;
			return e[0];
		}
		if (e != null && e[0] != null) release(new ResourceLocation[] {(ResourceLocation) e[0]});
		ResourceLocation tex = null;
		if (f != null) {
			try {
				tex = registerTexture("img/" + dir + "/" + file, Files.readAllBytes(f.toPath()));
			} catch (Exception ex) {
				tex = null;
			}
			if (tex != null) hooks.add("image_" + dir);
		}
		images.put(key, new Object[] {tex, mod, now});
		return tex;
	}

	private Friends friendsCache;
	private long friendsReadAt, chatAskedAt, chatReadAt, sendAt, chatFailCheckedAt;
	private String chatAsked, chatError;
	private Friends.Chat chatCache;
	private final ArrayDeque<String[]> outbox = new ArrayDeque<String[]>();
	private final List<Object[]> pending = new ArrayList<Object[]>();

	@Override
	public Friends friends() {
		if (bridge == null) return null;
		long now = System.currentTimeMillis();
		if (now - friendsReadAt > 1000) {
			Friends f = bridge.friends();
			if (f != null) friendsCache = f;
			friendsReadAt = now;
		}
		return friendsCache;
	}

	@Override
	public Friends.Chat chat(String friendId) {
		if (bridge == null) return null;
		long now = System.currentTimeMillis();
		if (!friendId.equals(chatAsked) || now - chatAskedAt > 2000) {
			bridge.requestChat(friendId, now);
			chatAsked = friendId;
			chatAskedAt = now;
		}
		if (now - chatReadAt > 300) {
			chatCache = bridge.chat();
			chatReadAt = now;
		}
		Friends.Chat c = chatCache != null && friendId.equals(chatCache.with) ? chatCache : null;
		if (c == null) return null;
		List<String> wait = new ArrayList<String>();
		for (Iterator<Object[]> it = pending.iterator(); it.hasNext();) {
			Object[] p = it.next();
			if (c.at >= (Long) p[2] || now - (Long) p[2] > 30000) it.remove();
			else if (friendId.equals(p[0])) wait.add((String) p[1]);
		}
		for (String[] o : outbox) if (friendId.equals(o[0])) wait.add(o[1]);
		return c.withPending(wait);
	}

	@Override
	public void sendMessage(String friendId, String body) {
		if (bridge == null || outbox.size() >= 20) return;
		outbox.add(new String[] {friendId, body});
		chatError = null;
		tickOutbox(System.currentTimeMillis());
	}

	private void tickOutbox(long now) {
		if (bridge == null || outbox.isEmpty()) return;
		String[] o = outbox.peek();
		if (!bridge.requestSend(o[0], o[1], now)) return;
		outbox.poll();
		pending.add(new Object[] {o[0], o[1], now});
		sendAt = now;
	}

	@Override
	public String chatMessage() {
		long now = System.currentTimeMillis();
		if (bridge != null && sendAt > 0 && now - chatFailCheckedAt > 500) {
			chatFailCheckedAt = now;
			String code = bridge.chatFailure(sendAt - 1);
			if (code != null) {
				String t = Lang.t("chat." + code);
				chatError = t.equals("chat." + code) ? Lang.t("chat.failed") : t;
				pending.clear();
				sendAt = 0;
			}
		}
		return chatError;
	}

	// ===== MenuActions =====

	private List<Account> accountsCache = Collections.emptyList();
	private long accountsReadAt, switchAt, failureCheckedAt;
	private String switchMessage;

	@Override
	public void languageChosen(String code) {
		config.setLanguage(code);
		config.save();
	}

	@Override
	public void openHudEditor(String moduleId) {
		Minecraft.getMinecraft().displayGuiScreen(new HudEditorScreen189(this));
	}

	@Override
	public List<Account> accounts() {
		if (bridge == null) return Collections.emptyList();
		long now = System.currentTimeMillis();
		if (now - accountsReadAt > 2000) {
			accountsCache = bridge.accounts();
			accountsReadAt = now;
		}
		return accountsCache;
	}

	@Override
	public void switchAccount(String id) {
		if (bridge == null) return;
		switchAt = System.currentTimeMillis();
		bridge.requestSwitch(id);
		switchMessage = Lang.t("acc.working");
	}

	@Override
	public String switchMessage() {
		long now = System.currentTimeMillis();
		if (bridge != null && switchAt > 0 && now - failureCheckedAt > 500) {
			failureCheckedAt = now;
			String f = bridge.failure(switchAt - 1);
			if (f != null) switchMessage = Lang.t("acc.failed", f);
		}
		return switchMessage;
	}

	@Override
	public String worldKey() {
		// te same klucze co w kopii Fabric (Extras.worldKey): punkty Waypoints wspólne dla wszystkich wersji gry
		Minecraft c = Minecraft.getMinecraft();
		if (c.theWorld == null) return null;
		if (c.getIntegratedServer() != null) return "sp:" + c.getIntegratedServer().getFolderName();
		ServerData s = c.getCurrentServerData();
		return s == null ? "mp:?" : "mp:" + s.serverIP.toLowerCase(java.util.Locale.ROOT);
	}

	@Override
	public String dimension() {
		Minecraft c = Minecraft.getMinecraft();
		if (c.theWorld == null) return null;
		int d = c.theWorld.provider.getDimensionId();
		String id = d == -1 ? "minecraft:the_nether" : d == 1 ? "minecraft:the_end" : "minecraft:overworld";
		return "ResourceKey[minecraft:dimension / " + id + "]"; // jak ResourceKey.toString w nowych wersjach
	}

	@Override
	public int[] playerBlockPos() {
		Minecraft c = Minecraft.getMinecraft();
		if (c.thePlayer == null) return null;
		net.minecraft.util.BlockPos p = c.thePlayer.getPosition();
		return new int[] {p.getX(), p.getY(), p.getZ()};
	}

	@Override
	public pl.mibclient.mod.core.GameInfo gameInfo() {
		return info;
	}

	/** Gracze MiB (players.json) i peleryny w NetworkPlayerInfo — ten sam zakres co Players w kopii Fabric. */
	static NetworkPlayerInfo infoOf(UUID id) {
		Minecraft c = Minecraft.getMinecraft();
		return c.getNetHandler() == null ? null : c.getNetHandler().getPlayerInfo(id);
	}
}
