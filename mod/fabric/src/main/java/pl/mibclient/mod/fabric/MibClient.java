package pl.mibclient.mod.fabric;

import pl.mibclient.mod.fabric.compat.Gfx;
import com.mojang.blaze3d.platform.InputConstants;
import com.mojang.blaze3d.vertex.PoseStack;
import java.io.File;
import java.time.LocalTime;
import java.util.Collections;
import java.util.Base64;
import java.util.List;
import java.util.Objects;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import net.fabricmc.api.ClientModInitializer;
import net.fabricmc.fabric.api.client.event.lifecycle.v1.ClientTickEvents;
import net.fabricmc.fabric.api.client.item.v1.ItemTooltipCallback;
import net.fabricmc.fabric.api.client.screen.v1.ScreenEvents;
import net.fabricmc.fabric.api.client.screen.v1.Screens;
import net.fabricmc.fabric.api.client.networking.v1.ClientPlayConnectionEvents;
import net.fabricmc.loader.api.FabricLoader;
import net.minecraft.ChatFormatting;
import net.minecraft.client.CameraType;
import net.minecraft.client.KeyMapping;
import net.minecraft.client.Minecraft;
import net.minecraft.client.Options;
import net.minecraft.client.gui.MibGraphics;
import com.mojang.blaze3d.platform.NativeImage;
import net.minecraft.client.gui.components.AbstractWidget;
import net.minecraft.client.gui.components.Button;
import net.minecraft.client.gui.screens.ConnectScreen;
import net.minecraft.client.gui.screens.DisconnectedScreen;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.client.gui.screens.TitleScreen;
import net.minecraft.client.gui.screens.multiplayer.JoinMultiplayerScreen;
import net.minecraft.client.multiplayer.ServerData;
//#if MC >= 1.17
import net.minecraft.client.multiplayer.resolver.ServerAddress;
//#endif
import net.minecraft.network.chat.Component;
import net.minecraft.client.player.AbstractClientPlayer;
import net.minecraft.client.renderer.texture.DynamicTexture;
import net.minecraft.resources.MibId;
import pl.mibclient.mod.core.Account;
import pl.mibclient.mod.core.Config;
import pl.mibclient.mod.core.Cosmetics;
import pl.mibclient.mod.core.MibPlayers;
import pl.mibclient.mod.core.Pets;
import pl.mibclient.mod.core.Motion;
import pl.mibclient.mod.core.Friends;
import pl.mibclient.mod.core.HudEditorModel;
import pl.mibclient.mod.core.HudView;
import pl.mibclient.mod.core.Lang;
import pl.mibclient.mod.core.LauncherBridge;
import pl.mibclient.mod.core.MenuActions;
import pl.mibclient.mod.core.ModuleCatalog;
import pl.mibclient.mod.core.ModuleDef;
import pl.mibclient.mod.core.Notice;
import pl.mibclient.mod.core.ModuleManager;
import pl.mibclient.mod.core.ModuleState;
import pl.mibclient.mod.core.ServerRules;
import pl.mibclient.mod.core.Setting;
import pl.mibclient.mod.core.modules.CpsCounter;
import pl.mibclient.mod.core.modules.CrosshairShape;
import pl.mibclient.mod.core.modules.ZoomState;
//#if MC >= 26.1
import net.fabricmc.fabric.api.client.keymapping.v1.KeyMappingHelper;
//#else
import net.fabricmc.fabric.api.client.keybinding.v1.KeyBindingHelper;
//#endif
//#if MC >= 1.21.6
import net.fabricmc.fabric.api.client.rendering.v1.hud.HudElementRegistry;
//#else
import net.fabricmc.fabric.api.client.rendering.v1.HudRenderCallback;
//#endif

/** Mod MiB: menu pod prawym Shiftem, HUD, edytor HUD, moduły etapów 1 i 2, gracze MiB (jedno źródło dla 1.21–26.x). */
public final class MibClient implements ClientModInitializer, MenuActions {
	private static MibClient instance;

	public static MibClient get() {
		return instance;
	}

	/** Wstawki w grę, które zadziałały w tej sesji (sprawdza je automatyczny test gry). */
	public static final Set<String> hooks = ConcurrentHashMap.newKeySet();
	public static final org.slf4j.Logger LOG = org.slf4j.LoggerFactory.getLogger("MiB Client");

	public Config config;
	public ModuleManager modules;
	public HudView hud;
	public HudEditorModel editor;
	public FabricGameInfo info;
	public LauncherBridge bridge;
	public final CpsCounter left = new CpsCounter(), right = new CpsCounter();
	public final ZoomState zoom = new ZoomState();
	public Players players;
	public Pvp pvp;
	public WorldTweaks world;
	public Extras extras;
	public KeyMapping menuKey, zoomKey, perspectiveKey, stopwatchKey, snaplookKey;

	private final long sessionStart = System.currentTimeMillis();
	private boolean optionsApplied, autoSprint;
	private Boolean cinematicBefore;
	/** Perspective: kąty kamery niezależne od postaci i widok sprzed włączenia. */
	private boolean freeOn, freeToggled;
	private float freeYaw, freePitch;
	private CameraType cameraBefore;
	private long lastFrameNanos;
	private List<Account> accountsCache = Collections.emptyList();
	private long accountsReadAt, switchAt, failureCheckedAt;
	private String switchMessage;
	/** Kosmetyki z launchera (czytane najwyżej co 2 s) i zarejestrowana tekstura założonej peleryny. */
	private Cosmetics cosCache;
	private long cosReadAt, equipAt, cosFailCheckedAt;
	private String cosMessage;
	/** Własne założone kosmetyki: typ (cape, hat, wings) -> klucz (id i skrót PNG) i tekstura. */
	private final java.util.Map<String, String> ownKeys = new java.util.HashMap<>();
	private final java.util.Map<String, MibId[]> ownTex = new java.util.HashMap<>();
	/** Przymiarka w menu kosmetyków: id i tekstury przedmiotów (do zamknięcia menu). */
	private final java.util.Map<String, String> tryIds = new java.util.HashMap<>();
	private final java.util.Map<String, MibId[]> tryTex = new java.util.HashMap<>();
	/** Snaplook i Auto perspective: widok sprzed włączenia (null = nie działa). */
	private CameraType snapBefore, autoBefore;
	/** Ostatnia śmierć {x, y, z, czas}, poprzedni stan „martwy” i ostatni serwer (Reconnect). */
	private double[] lastDeath;
	private boolean wasDead;
	private ServerData lastServer;
	private Button reconnectButton;
	private long reconnectAt;
	/** Kosmetyki podane przez test gry (bez launchera); null = z launchera. */
	public static volatile Cosmetics testCosmetics;
	/** Znajomi i rozmowa podane przez test gry (bez launchera); null = z launchera. */
	public static volatile Friends testFriends;
	public static volatile Friends.Chat testChat;
	/** Znajomi z launchera (czytani najwyżej co sekundę), otwarta rozmowa i wiadomości w drodze do launchera. */
	private Friends friendsCache;
	private long friendsReadAt, chatAskedAt, chatReadAt, sendAt, chatFailCheckedAt;
	private String chatAsked, chatError;
	private Friends.Chat chatCache;
	/** Wiadomości czekające na odebranie przez launcher {id znajomego, treść} i wysłane, ale niepotwierdzone (treść, kiedy). */
	private final java.util.ArrayDeque<String[]> outbox = new java.util.ArrayDeque<>();
	private final List<Object[]> pending = new java.util.ArrayList<>();
	/** Powiadomienia od launchera (znajomy gra albo zaprasza), notice.json czytany co sekundę. */
	private final Notice.Board notices = new Notice.Board();
	private long noticeReadAt;
	private final SmokeTest smoke = System.getProperty("mib.smoketest") != null ? new SmokeTest() : null;

	@Override
	public void onInitializeClient() {
		instance = this;
		String dir = System.getProperty("mib.dir");
		File base = dir != null ? new File(dir) : FabricLoader.getInstance().getGameDir().resolve("mib").toFile();
		mibDir = base;
		config = Config.load(new File(base, Config.FILE_NAME));
		Lang.choose(config.language());
		modules = new ModuleManager(config, ModuleCatalog.ALL);
		//#if MC < 1.17
		// 1.16.5: bez obrazków w dymkach przedmiotów (TooltipComponent od 1.17)
		modules.setUnavailable(java.util.Collections.singleton("shulker_tooltips"));
		//#endif
		hud = new HudView(modules);
		editor = new HudEditorModel(modules);
		info = new FabricGameInfo(this, sessionStart);
		bridge = dir != null ? new LauncherBridge(base) : null;
		players = new Players(this);
		pvp = new Pvp(this);
		world = new WorldTweaks(this, base);
		world.register();
		// święto (Theme.ID; od 1.4.0 każde z 11): przyciski i suwaki gry w jego kolorach z wbudowanej paczki zasobów
		// resourcepacks/<id> w jarze moda (mod/tools/holidays.js); poza świętem paczki nie ma
		// i gra rysuje zwykłe przyciski
		String pack = pl.mibclient.mod.core.Theme.ID.isEmpty() ? null : pl.mibclient.mod.core.Theme.ID;
		//#if MC >= 1.20.2
		if (pack != null) FabricLoader.getInstance().getModContainer("mibclient").ifPresent(m ->
				net.fabricmc.fabric.api.resource.ResourceManagerHelper.registerBuiltinResourcePack(MibId.fromNamespaceAndPath("mibclient", pack), m,
						Component.literal("MiB " + pack), net.fabricmc.fabric.api.resource.ResourcePackActivationType.ALWAYS_ENABLED));
		//#else
		// do 1.20.1 przyciski są w widgets.png razem z paskiem przedmiotów (paczka nie może go podmienić bez grafik gry):
		// mod rysuje przyciski i suwaki ze swoich arkuszy (mod/tools/legacy_widgets.py, LegacyButtonMixin, LegacySliderMixin)
		if (pack != null) {
			legacyWidgets = MibId.fromNamespaceAndPath("mibclient", "textures/gui/legacy/" + pack + "/widgets.png");
			legacySlider = MibId.fromNamespaceAndPath("mibclient", "textures/gui/legacy/" + pack + "/slider.png");
		}
		//#endif
		extras = new Extras(this);
		Extras.register();
		Looks.register();
		extras.registerWorld();
		// czapka, skrzydła jak u wróżki i aura MiB na postaciach graczy (do 1.16.5 bez zdarzenia Fabric API — PlayerRendererMixin)
		//#if MC >= 1.17
		//#if MC >= 26.1
		net.fabricmc.fabric.api.client.rendering.v1.LivingEntityRenderLayerRegistrationCallback.EVENT.register((type, renderer, helper, context) -> {
		//#else
		net.fabricmc.fabric.api.client.rendering.v1.LivingEntityFeatureRendererRegistrationCallback.EVENT.register((type, renderer, helper, context) -> {
		//#endif
			//#if MC >= 1.21.9
			if (!(renderer instanceof net.minecraft.client.renderer.entity.player.AvatarRenderer)) return;
			//#else
			if (!(renderer instanceof net.minecraft.client.renderer.entity.player.PlayerRenderer)) return;
			//#endif
			net.minecraft.client.renderer.entity.RenderLayerParent parent = (net.minecraft.client.renderer.entity.RenderLayerParent) renderer;
			helper.register(new HatLayer(parent));
			helper.register(new FairyWingsLayer(parent));
			helper.register(new AuraLayer(parent));
			helper.register(new PetLayer(parent));
		});
		//#endif

		//#if MC >= 1.21.9
		KeyMapping.Category cat = KeyMapping.Category.register(MibId.fromNamespaceAndPath("mibclient", "main"));
		//#else
		String cat = "key.category.mibclient.main";
		//#endif
		menuKey = register(new KeyMapping("key.mibclient.menu", InputConstants.KEY_RSHIFT, cat));
		zoomKey = register(new KeyMapping("key.mibclient.zoom", InputConstants.KEY_C, cat));
		perspectiveKey = register(new KeyMapping("key.mibclient.perspective", InputConstants.KEY_LALT, cat));
		stopwatchKey = register(new KeyMapping("key.mibclient.stopwatch", InputConstants.KEY_J, cat));
		snaplookKey = register(new KeyMapping("key.mibclient.snaplook", InputConstants.KEY_Z, cat));
		for (int i = 0; i < extras.autoText.length; i++) {
			extras.autoText[i] = register(new KeyMapping("key.mibclient.autotext" + (i + 1), InputConstants.UNKNOWN.getValue(), cat));
		}
		extras.emoteKey = register(new KeyMapping("key.mibclient.emote", InputConstants.KEY_B, cat));
		extras.waypointKey = register(new KeyMapping("key.mibclient.waypoint", InputConstants.KEY_N, cat));

		//#if MC >= 1.21.6
		HudElementRegistry.addLast(MibId.fromNamespaceAndPath("mibclient", "hud"), (g, tick) -> renderHud(g));
		//#else
		HudRenderCallback.EVENT.register((g, tick) -> renderHud(Gfx.of(g)));
		//#endif
		ClientTickEvents.END_CLIENT_TICK.register(this::tick);
		Logo.register();
		ClientPlayConnectionEvents.JOIN.register((handler, sender, client) -> {
			ServerData s = client.getCurrentServer();
			modules.setBlocked(ServerRules.builtIn().blockedFor(s == null ? null : s.ip));
			pvp.reset();
			lastServer = s;
		});
		ScreenEvents.AFTER_INIT.register((client, screen, width, height) -> {
			if (screen instanceof DisconnectedScreen) addReconnect(client, screen, width);
		});
		//#if MC >= 1.20.5
		ItemTooltipCallback.EVENT.register((stack, context, type, lines) -> {
		//#else
		ItemTooltipCallback.EVENT.register((stack, type, lines) -> {
		//#endif
			// Tooltips: głód i nasycenie jedzenia
			//#if MC >= 1.20.5
			net.minecraft.world.food.FoodProperties food = modules.isOn("tooltips") && boolOpt("tooltips", "food")
					? stack.get(net.minecraft.core.component.DataComponents.FOOD) : null;
			//#else
			net.minecraft.world.food.FoodProperties food = modules.isOn("tooltips") && boolOpt("tooltips", "food")
					? stack.getItem().getFoodProperties() : null;
			//#endif
			if (food != null) {
				hooks.add("food_info");
				//#if MC >= 1.20.5
				int nutrition = food.nutrition();
				float saturation = food.saturation();
				//#else
				int nutrition = food.getNutrition();
				float saturation = food.getNutrition() * food.getSaturationModifier() * 2f;
				//#endif
				lines.add(Component.literal(Lang.t("food.info", nutrition, String.format(java.util.Locale.ROOT, "%.1f", saturation)))
						.withStyle(ChatFormatting.GOLD));
			}
		});
		//#if MC >= 1.20.5
		ItemTooltipCallback.EVENT.register((stack, context, type, lines) -> {
		//#else
		ItemTooltipCallback.EVENT.register((stack, type, lines) -> {
		//#endif
			if (!modules.isOn("item_info") || !stack.isDamageableItem() || type.isAdvanced()) return;
			hooks.add("item_info");
			int max = stack.getMaxDamage();
			lines.add(Component.literal(Lang.t("item.durability", max - stack.getDamageValue(), max)).withStyle(ChatFormatting.GRAY));
		});
		ClientPlayConnectionEvents.DISCONNECT.register((handler, client) -> {
			modules.setBlocked(Collections.<String>emptySet());
			players.reset();
		});
		modules.addListener((id, on) -> {
			if ("toggle_sprint".equals(id)) applySprint();
			if ("camera".equals(id)) applyCamera();
		});
	}

	private static KeyMapping register(KeyMapping k) {
		//#if MC >= 26.1
		return KeyMappingHelper.registerKeyMapping(k);
		//#else
		return KeyBindingHelper.registerKeyBinding(k);
		//#endif
	}

	/** Klawisz przypisany w ustawieniach sterowania. */
	public static InputConstants.Key boundKeyOf(KeyMapping k) {
		//#if MC >= 26.1
		return KeyMappingHelper.getBoundKeyOf(k);
		//#else
		return KeyBindingHelper.getBoundKeyOf(k);
		//#endif
	}

	public static int boundKey(KeyMapping k) {
		return boundKeyOf(k).getValue();
	}

	private void tick(Minecraft c) {
		//#if MC >= 1.19.4
		Lang.setGame(c.getLanguageManager().getSelected());
		//#else
		Lang.setGame(c.getLanguageManager().getSelected().getCode());
		//#endif
		if (!optionsApplied && c.options != null) {
			optionsApplied = true;
			applySprint();
			applyCamera();
		}
		while (menuKey.consumeClick()) {
			if (Input.screen(c) == null) Input.open(c, new MenuScreen(this, null));
		}
		zoom.setBase(intOpt("zoom", "factor"));
		boolean zooming = modules.isOn("zoom") && Input.screen(c) == null && Input.held(c, zoomKey);
		zoom.setHeld(zooming);
		if (zooming && boolOpt("zoom", "cinematic") && cinematicBefore == null) {
			cinematicBefore = c.options.smoothCamera;
			c.options.smoothCamera = true;
		} else if (!zooming && cinematicBefore != null) {
			c.options.smoothCamera = cinematicBefore;
			cinematicBefore = null;
		}
		tickFreelook(c);
		tickCosmetics(c);
		tickPets(c);
		// emotki innych graczy MiB (od 1.2.0): emotes.json czytany co 5 ticków, nie przy każdym rysowaniu postaci
		if (bridge != null && c.level != null && !emotesFixed && ++emotesTick % 5 == 0) otherEmotes = bridge.emotes();
		if (!tryIds.isEmpty() && !(Input.screen(c) instanceof MenuScreen)) endTryOn();
		while (stopwatchKey.consumeClick()) {
			if (modules.isOn("stopwatch") && Input.screen(c) == null) pvp.meters.stopwatch.press(System.currentTimeMillis());
		}
		tickAutoSprint(c);
		pvp.tick(c);
		players.tick(c);
		world.tick(c);
		extras.tick(c);
		SoundFilters.tick(c, this);
		Looks.tickPost(c);
		Looks.tickHitboxes(c);
		tickCameraModes(c);
		tickDeath(c);
		tickReconnect(c);
		long now = System.currentTimeMillis();
		tickOutbox(now);
		if (bridge != null && now - noticeReadAt >= 1000) {
			noticeReadAt = now;
			notices.offer(bridge.notice(), now);
		}
		if (smoke != null) smoke.tick(c);
	}

	private void renderHud(MibGraphics g) {
		Minecraft c = Minecraft.getInstance();
		Screen screen = Input.screen(c);
		if (screen instanceof HudEditorScreen) return;
		FabricCanvas canvas = new FabricCanvas(g, c.font);
		// Autohide HUD: bez HUD MiB pod ekwipunkiem i innymi menu (czat tylko z opcją)
		if (screen != null && modules.isOn("autohide_hud")
				&& (!(screen instanceof net.minecraft.client.gui.screens.ChatScreen) || boolOpt("autohide_hud", "chat"))) {
			hooks.add("autohide");
		} else {
			extras.render(g, canvas, c);
			hud.render(canvas, info, g.guiWidth(), g.guiHeight(), null, false);
			hud.overlay(canvas, info, g.guiWidth(), g.guiHeight());
		}
		// powiadomienie o znajomym nad HUD
		long now = System.currentTimeMillis();
		if (notices.current(now) != null) {
			notices.render(canvas, g.guiWidth(), now);
			hooks.add("notice");
		}
	}

	/** Powiadomienie w rogu ekranu (z launchera przez notice.json; test gry podaje je wprost). */
	public void showNotice(Notice n) {
		notices.offer(n, System.currentTimeMillis());
	}

	/** Napis nad paskiem przedmiotów (jak komunikaty gry). */
	public void actionBar(Component text) {
		Minecraft c = Minecraft.getInstance();
		if (c.player == null) return;
		//#if MC >= 26.1
		c.player.sendOverlayMessage(text);
		//#else
		c.player.displayClientMessage(text, true);
		//#endif
	}

	/** Perspective: przy wejściu kamera z tyłu (trzecia osoba) zaczyna tam, gdzie patrzy postać; przy wyjściu wraca poprzedni widok. */
	private void tickFreelook(Minecraft c) {
		boolean hold = boolOpt("perspective", "hold");
		while (perspectiveKey.consumeClick()) if (!hold) freeToggled = !freeToggled;
		boolean want = modules.isOn("perspective") && c.player != null && Input.screen(c) == null
				&& (hold ? Input.held(c, perspectiveKey) : freeToggled);
		if (!modules.isOn("perspective") || c.player == null) freeToggled = false;
		if (want && !freeOn) {
			freeOn = true;
			freeYaw = c.player.getYRot();
			freePitch = c.player.getXRot();
			cameraBefore = c.options.getCameraType();
			c.options.setCameraType(CameraType.THIRD_PERSON_BACK);
		} else if (!want && freeOn) {
			freeOn = false;
			if (cameraBefore != null) c.options.setCameraType(cameraBefore);
		}
	}

	public boolean freelook() {
		if (freeOn) hooks.add("freelook");
		return freeOn;
	}

	public float freeYaw() {
		return freeYaw;
	}

	public float freePitch() {
		return freePitch;
	}

	/** Ruch myszy przy Perspective obraca kamerę (jak Entity.turn: 0,15° na jednostkę); true = postać się nie obraca. */
	public boolean turnCamera(double yRot, double xRot) {
		if (modules.isOn("mousestrokes")) pvp.meters.mouse.move(yRot, xRot, intOpt("mousestrokes", "sensitivity"), System.currentTimeMillis());
		if (!freeOn) return false;
		freeYaw += (float) yRot * 0.15f;
		freePitch = Math.max(-90f, Math.min(90f, freePitch + (float) xRot * 0.15f));
		return true;
	}

	// ===== Moduły z wstawkami w grę =====

	public int intOpt(String id, String key) {
		ModuleDef d = modules.def(id);
		return ((Setting.IntSetting) d.setting(key)).get(modules.state(id));
	}

	public boolean boolOpt(String id, String key) {
		ModuleDef d = modules.def(id);
		return ((Setting.BoolSetting) d.setting(key)).get(modules.state(id));
	}

	/** Pole widzenia z FOV changer i Zoom (wołane z GameRendererMixin dla widoku świata). */
	public float modifyFov(float fov) {
		hooks.add("fov");
		Minecraft c = Minecraft.getInstance();
		float out = fov;
		//#if MC >= 1.19
		if (modules.isOn("fov_changer")) out = out * intOpt("fov_changer", "fov") / Math.max(1, c.options.fov().get());
		//#else
		if (modules.isOn("fov_changer")) out = (float) (out * intOpt("fov_changer", "fov") / Math.max(1, c.options.fov));
		//#endif
		long now = System.nanoTime();
		float dt = lastFrameNanos == 0 ? 0 : Math.min(0.25f, (now - lastFrameNanos) / 1e9f);
		lastFrameNanos = now;
		return out * zoom.fovMultiplier(dt, boolOpt("zoom", "smooth"));
	}

	/** FOV changer z „bez zmian przy biegu i miksturach”: stały mnożnik 1. */
	public boolean fixedFovMultiplier() {
		return modules.isOn("fov_changer") && boolOpt("fov_changer", "no_effects");
	}

	/** Jasność z Brightness albo null, gdy moduł wyłączony (gamma Minecrafta to 0..1, 15 = pełna jasność). */
	public Double gammaOverride() {
		hooks.add("gamma");
		return modules.isOn("brightness") ? intOpt("brightness", "level") / 100.0 * 15.0 : null;
	}

	public void onMouseButton(int button, int action) {
		hooks.add("click");
		Minecraft c = Minecraft.getInstance();
		if (action != InputConstants.PRESS || Input.screen(c) != null || c.player == null) return;
		long now = System.currentTimeMillis();
		if (button == InputConstants.MOUSE_BUTTON_LEFT) left.click(now);
		else if (button == InputConstants.MOUSE_BUTTON_RIGHT) right.click(now);
	}

	/** Kółko podczas zoomu zmienia przybliżenie zamiast slotu; true = zdarzenie zużyte. */
	public boolean onScroll(double vertical) {
		Minecraft c = Minecraft.getInstance();
		if (Input.screen(c) != null || !zoom.active() || !boolOpt("zoom", "scroll") || vertical == 0) return false;
		zoom.scroll(Math.signum(vertical));
		return true;
	}

	/** Celownik z Custom crosshair zamiast obrazka z gry (wołane z GuiMixin); false = rysuje gra. */
	public boolean drawCrosshair(MibGraphics g) {
		if (!modules.isOn("custom_crosshair")) return false;
		hooks.add("crosshair");
		ModuleDef d = modules.def("custom_crosshair");
		ModuleState st = modules.state("custom_crosshair");
		String shape = ((Setting.ChoiceSetting) d.setting("shape")).get(st);
		int color = ((Setting.ColorSetting) d.setting("color")).get(st);
		int cx = g.guiWidth() / 2, cy = g.guiHeight() / 2;
		for (int[] r : CrosshairShape.rects(shape, intOpt("custom_crosshair", "size"), intOpt("custom_crosshair", "thickness"),
				intOpt("custom_crosshair", "gap"), boolOpt("custom_crosshair", "dot"), boolOpt("custom_crosshair", "outline"))) {
			g.fill(cx + r[0], cy + r[1], cx + r[2], cy + r[3], r[4] == 1 ? 0xFF000000 : color);
		}
		return true;
	}

	/** Toggle sprint korzysta z przełączania w opcjach Minecrafta; po wyłączeniu przywraca poprzednie ustawienie gracza. */
	private void applySprint() {
		Minecraft c = Minecraft.getInstance();
		if (c == null || c.options == null) return;
		Options o = c.options;
		ModuleState st = modules.state("toggle_sprint");
		if (modules.isOn("toggle_sprint")) {
			if (!(st.option("prev_sprint") instanceof Boolean)) {
				st.setOption("prev_sprint", o.toggleSprint().get());
				st.setOption("prev_sneak", o.toggleCrouch().get());
				config.save();
			}
			o.toggleSprint().set(boolOpt("toggle_sprint", "sprint"));
			o.toggleCrouch().set(boolOpt("toggle_sprint", "sneak"));
		} else if (st.option("prev_sprint") instanceof Boolean) {
			o.toggleSprint().set((Boolean) st.option("prev_sprint"));
			o.toggleCrouch().set(Boolean.TRUE.equals(st.option("prev_sneak")));
			st.setOption("prev_sprint", null);
			st.setOption("prev_sneak", null);
			config.save();
		}
	}

	/**
	 * Auto sprint: klawisz biegu stale „wciśnięty” (gra sama sprawdza, czy idziesz do przodu i czy możesz biec).
	 * Przy przełączanym biegu wciśnięcie zmienia stan, więc tylko gdy bieg jest wyłączony.
	 */
	private void tickAutoSprint(Minecraft c) {
		if (modules.isOn("auto_sprint") && c.player != null) {
			if (!c.options.keySprint.isDown()) c.options.keySprint.setDown(true);
			if (c.player.isSprinting()) hooks.add("auto_sprint");
			autoSprint = true;
		} else if (autoSprint) {
			// po wyłączeniu bieg stop; przy przełączanym biegu „wciśnięcie” przełącza go z powrotem na wyłączony
			autoSprint = false;
			if (c.options.keySprint.isDown()) c.options.keySprint.setDown(c.options.toggleSprint().get());
		}
	}

	/** Camera „bez bujania” korzysta z opcji gry; po wyłączeniu przywraca poprzednie ustawienie gracza. */
	private void applyCamera() {
		Minecraft c = Minecraft.getInstance();
		if (c == null || c.options == null) return;
		ModuleState st = modules.state("camera");
		boolean want = modules.isOn("camera") && boolOpt("camera", "no_bob");
		if (want) {
			if (!(st.option("prev_bob") instanceof Boolean)) {
				st.setOption("prev_bob", c.options.bobView().get());
				config.save();
			}
			c.options.bobView().set(false);
		} else if (st.option("prev_bob") instanceof Boolean) {
			c.options.bobView().set((Boolean) st.option("prev_bob"));
			st.setOption("prev_bob", null);
			config.save();
		}
	}

	/** Odległość kamery w trzeciej osobie (gra podaje 4 bloki razy skala postaci). */
	public float cameraDistance(float distance) {
		if (!modules.isOn("camera")) return distance;
		hooks.add("camera");
		return distance * intOpt("camera", "distance") / 4f;
	}

	/** Własny nick nad głową (z logo MiB): zawsze w kamerze 360° i w trzeciej osobie. */
	public boolean showOwnName() {
		return freeOn || !Minecraft.getInstance().options.getCameraType().isFirstPerson();
	}

	/** Snaplook (klawisz: widok z przodu) i Auto perspective (elytra, jazda): trzecia osoba tylko na ten czas. */
	private void tickCameraModes(Minecraft c) {
		boolean snap = modules.isOn("snaplook") && c.player != null && Input.screen(c) == null && Input.held(c, snaplookKey);
		if (snap && snapBefore == null) {
			snapBefore = c.options.getCameraType();
			c.options.setCameraType(CameraType.THIRD_PERSON_FRONT);
			hooks.add("snaplook");
		} else if (!snap && snapBefore != null) {
			c.options.setCameraType(snapBefore);
			snapBefore = null;
		}
		boolean auto = modules.isOn("auto_perspective") && c.player != null && !freeOn && snapBefore == null
				&& ((boolOpt("auto_perspective", "elytra") && c.player.isFallFlying()) || (boolOpt("auto_perspective", "riding") && c.player.isPassenger()));
		if (auto && autoBefore == null) {
			autoBefore = c.options.getCameraType();
			c.options.setCameraType(CameraType.THIRD_PERSON_BACK);
		} else if (!auto && autoBefore != null) {
			c.options.setCameraType(autoBefore);
			autoBefore = null;
		}
	}

	/** Death info: miejsce śmierci zapamiętane w chwili śmierci. */
	private void tickDeath(Minecraft c) {
		boolean dead = c.player != null && c.player.isDeadOrDying();
		if (dead && !wasDead) lastDeath = new double[] {c.player.getX(), c.player.getY(), c.player.getZ(), System.currentTimeMillis()};
		wasDead = dead;
	}

	public double[] lastDeath() {
		return lastDeath;
	}

	/** Reconnect: przycisk pod przyciskami ekranu rozłączenia. */
	private void addReconnect(Minecraft c, Screen screen, int width) {
		reconnectButton = null;
		if (!modules.isOn("reconnect") || lastServer == null) return;
		//#if MC >= 26.1
		List<AbstractWidget> widgets = Screens.getWidgets(screen);
		//#else
		List<AbstractWidget> widgets = Screens.getButtons(screen);
		//#endif
		int bottom = 0;
		//#if MC >= 1.19.3
		for (AbstractWidget w : widgets) bottom = Math.max(bottom, w.getY() + w.getHeight());
		ServerData target = lastServer;
		reconnectButton = Button.builder(Component.literal(Lang.t("reconnect")), b -> reconnect(c, target)).bounds(width / 2 - 100, bottom + 4, 200, 20).build();
		//#else
		for (AbstractWidget w : widgets) bottom = Math.max(bottom, w.y + w.getHeight());
		ServerData target = lastServer;
		reconnectButton = new Button(width / 2 - 100, bottom + 4, 200, 20, Component.literal(Lang.t("reconnect")), b -> reconnect(c, target));
		//#endif
		widgets.add(reconnectButton);
		reconnectAt = boolOpt("reconnect", "auto") ? System.currentTimeMillis() + intOpt("reconnect", "delay") * 1000L : 0;
		hooks.add("reconnect");
	}

	private void tickReconnect(Minecraft c) {
		if (reconnectButton == null || reconnectAt <= 0) return;
		if (!(Input.screen(c) instanceof DisconnectedScreen)) {
			reconnectAt = 0;
			return;
		}
		long left = reconnectAt - System.currentTimeMillis();
		if (left <= 0) {
			reconnectAt = 0;
			reconnect(c, lastServer);
		} else reconnectButton.setMessage(Component.literal(Lang.t("reconnect.in", (int) Math.ceil(left / 1000.0))));
	}

	private static void reconnect(Minecraft c, ServerData server) {
		if (server == null) return;
		//#if MC >= 1.20.5
		ConnectScreen.startConnecting(new JoinMultiplayerScreen(new TitleScreen()), c, ServerAddress.parseString(server.ip), server, false, null);
		//#elif MC >= 1.20
		ConnectScreen.startConnecting(new JoinMultiplayerScreen(new TitleScreen()), c, ServerAddress.parseString(server.ip), server, false);
		//#elif MC >= 1.17
		ConnectScreen.startConnecting(new JoinMultiplayerScreen(new TitleScreen()), c, ServerAddress.parseString(server.ip), server);
		//#else
		c.setScreen(new ConnectScreen(new JoinMultiplayerScreen(new TitleScreen()), c, server));
		//#endif
	}

	/** Custom chat: godzina przed wiadomością. */
	public Component chatMessage(Component message) {
		if (!modules.isOn("custom_chat") || !boolOpt("custom_chat", "time")) return message;
		hooks.add("chat");
		LocalTime t = LocalTime.now();
		String time = boolOpt("custom_chat", "seconds") ? String.format("[%02d:%02d:%02d] ", t.getHour(), t.getMinute(), t.getSecond())
				: String.format("[%02d:%02d] ", t.getHour(), t.getMinute());
		return Component.empty().append(Component.literal(time).withStyle(ChatFormatting.DARK_GRAY)).append(message);
	}

	public int chatHistory(int max) {
		return modules.isOn("custom_chat") && boolOpt("custom_chat", "long_history") ? Math.max(max, 500) : max;
	}

	/** Viewmodel: przesunięcie (po 0,02 bloku) i rozmiar ręki; lewa ręka w lustrzanym odbiciu. */
	public void viewmodel(PoseStack pose, boolean mainHand) {
		if (!modules.isOn("viewmodel")) return;
		hooks.add("viewmodel");
		pose.translate(intOpt("viewmodel", "x") * 0.02f * (mainHand ? 1 : -1), intOpt("viewmodel", "y") * 0.02f, intOpt("viewmodel", "z") * -0.02f);
		float sc = intOpt("viewmodel", "scale") / 100f;
		pose.scale(sc, sc, sc);
	}

	// ===== Kosmetyki =====

	/** Założone kosmetyki z launchera (peleryna, czapka, maska, skrzydła, aura) trafiają do tekstur gry (tylko gdy się zmienią). */
	private void tickCosmetics(Minecraft c) {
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
			} catch (IllegalArgumentException e) {
				applyCosmetic(type, null, null);
			}
		}
	}

	/** Rejestruje teksturę peleryny (PNG 64×32) albo ją zdejmuje (png = null). Publiczne dla testu gry. */
	public void applyCape(String key, byte[] png) {
		applyCosmetic("cape", key, png);
	}

	/** Tekstura własnego kosmetyku danego typu albo jego zdjęcie (png = null); key to „id:cokolwiek” (z id aura bierze ruch). Publiczne dla testu gry. */
	public void applyCosmetic(String type, String key, byte[] png) {
		if (Objects.equals(key, ownKeys.get(type))) return;
		if (key == null) ownKeys.remove(type);
		else ownKeys.put(type, key);
		releaseTextures(ownTex.remove(type));
		MibId[] t = png == null ? null : registerFrames(type + "/" + Integer.toHexString(key.hashCode()), png);
		if (t != null) ownTex.put(type, t);
	}

	/** Tekstura z PNG pod mibclient:path albo null, gdy obrazek jest zły. */
	static MibId registerTexture(String path, byte[] png) {
		try {
			// read(byte[]) do 1.21.3 kopiuje plik na stos LWJGL (64 KB) — większe obrazki (ekran ładowania) go przepełniają
			return register(path, NativeImage.read(new java.io.ByteArrayInputStream(png)));
		} catch (Exception e) {
			return null;
		}
	}

	/**
	 * Tekstura kosmetyku: jedna klatka albo animacja (klatki 2:1 jedna pod drugą, każda pod mibclient:path/i);
	 * null, gdy obrazek jest zły.
	 */
	static MibId[] registerFrames(String path, byte[] png) {
		try {
			NativeImage img = NativeImage.read(new java.io.ByteArrayInputStream(png));
			int w = img.getWidth(), n = Cosmetics.frames(w, img.getHeight());
			MibId[] out;
			if (n <= 1) out = new MibId[] {register(path, img)};
			else {
				out = new MibId[n];
				int fh = w / 2;
				for (int i = 0; i < n; i++) {
					NativeImage f = new NativeImage(w, fh, true);
					//#if MC >= 1.19.3
					img.copyRect(f, 0, i * fh, 0, 0, w, fh, false, false);
					//#else
					for (int y = 0; y < fh; y++) for (int x = 0; x < w; x++) f.setPixelRGBA(x, y, img.getPixelRGBA(x, i * fh + y));
					//#endif
					out[i] = register(path + "/" + i, f);
				}
				img.close();
				hooks.add("cos_anim");
			}
			if (Cosmetics.fairyWings(w)) for (MibId id : out) WIDE.add(id);
			pl.mibclient.mod.core.CosmeticModel model = pl.mibclient.mod.core.CosmeticModel.parse(png);
			if (model != null) for (MibId id : out) MODELS.put(id, model);
			return out;
		} catch (Exception e) {
			return null;
		}
	}

	/**
	 * Tekstury szerokie na co najmniej 128 pikseli: jako skrzydła rysują się jak u wróżki (FairyWingsLayer), nie jak elytra,
	 * a jako czapka — wysoka czapka z drugą kostką (HatLayer).
	 */
	private static final java.util.Set<MibId> WIDE = java.util.concurrent.ConcurrentHashMap.newKeySet();

	/** Modele 3D z tekstur (kawałek „mib-model” w PNG, od 0.33.0): czapka albo maska rysuje się jako model (HatLayer). */
	private static final java.util.Map<MibId, pl.mibclient.mod.core.CosmeticModel> MODELS = new java.util.concurrent.ConcurrentHashMap<MibId, pl.mibclient.mod.core.CosmeticModel>();

	/** Model 3D tej tekstury albo null. */
	static pl.mibclient.mod.core.CosmeticModel model(MibId id) {
		return id == null ? null : MODELS.get(id);
	}

	/** Czy tekstura jest szeroka na co najmniej 128 pikseli (skrzydła wróżki, wysoka czapka). */
	static boolean wide(MibId id) {
		return id != null && WIDE.contains(id);
	}

	/**
	 * Tekstury moda do 1.21.4. Starsze TextureManager.release kasuje teksturę w OpenGL, ale obiekt zostaje w spisie gry ze starym
	 * numerem; numer dostaje następna tekstura, a ponowne użycie tej samej nazwy kasuje ją drugi raz — kosmetyk robił się czarny.
	 * Dlatego teksturę zamyka mod: zamknięta nie skasuje już cudzego numeru.
	 */
	private static final java.util.Map<MibId, DynamicTexture> TEXTURES = new java.util.concurrent.ConcurrentHashMap<>();

	/** Folder mib (ustawienia moda i pliki od launchera). */
	static File mibDir;

	/** Figurki świąt zmniejszone do rozmiaru na ekranie (najwyżej 40, najdawniej rysowane są zwalniane). */
	private static final java.util.LinkedHashMap<String, MibId> FIGURES = new java.util.LinkedHashMap<>(16, 0.75f, true);

	static MibId figure(String file, int size, boolean flip) {
		String key = file + "/" + size + (flip ? "/l" : "/r");
		if (FIGURES.containsKey(key)) return FIGURES.get(key);
		MibId id = null;
		try (java.io.InputStream in = MibClient.class.getResourceAsStream("/assets/mibclient/textures/gui/holiday/" + file)) {
			if (in != null) id = registerTexture("figure/" + key.replace('.', '_'), pl.mibclient.mod.core.Figures.png(new java.io.BufferedInputStream(in), size, flip));
		} catch (java.io.IOException e) {
			id = null;
		}
		FIGURES.put(key, id);
		if (id != null) hooks.add("figure");
		if (FIGURES.size() > 40) {
			String old = FIGURES.keySet().iterator().next();
			releaseTexture(FIGURES.remove(old));
		}
		return id;
	}

	/** Scena motywu z pliku od launchera, przycięta i przeskalowana do okna w×h pikseli (bez rozmycia i bez schodków); null = brak. */
	static MibId registerScene(String path, File file, int w, int h) {
		if (!file.isFile()) return null;
		try (java.io.InputStream in = new java.io.BufferedInputStream(new java.io.FileInputStream(file)); NativeImage img = NativeImage.read(in)) {
			int[] c = pl.mibclient.mod.core.Scenes.crop(img.getWidth(), img.getHeight(), w, h);
			NativeImage out = new NativeImage(w, h, false);
			img.resizeSubRectTo(c[0], c[1], c[2], c[3], out);
			return register(path, out);
		} catch (Exception e) {
			return null;
		}
	}

	private static MibId register(String path, NativeImage img) {
		MibId id = MibId.fromNamespaceAndPath("mibclient", path);
		//#if MC >= 1.21.5
		Minecraft.getInstance().getTextureManager().register(id, new DynamicTexture(() -> "mibclient " + path, img));
		//#else
		DynamicTexture t = new DynamicTexture(img);
		Minecraft.getInstance().getTextureManager().register(id, t);
		TEXTURES.put(id, t);
		//#endif
		return id;
	}

	/** Klatka animacji na teraz (jedna klatka: zawsze ta sama) albo null. */
	static MibId frameOf(MibId[] t) {
		return t == null ? null : t[Cosmetics.frame(t.length, System.currentTimeMillis())];
	}

	static void releaseTexture(MibId id) {
		if (id == null) return;
		WIDE.remove(id);
		MODELS.remove(id);
		DynamicTexture t = TEXTURES.remove(id);
		if (t != null) {
			// bez release: ono pyta zamkniętą teksturę o numer, a ta dostaje wtedy nowy — i błąd wraca
			t.close();
			return;
		}
		Minecraft.getInstance().getTextureManager().release(id);
	}

	static void releaseTextures(MibId[] t) {
		if (t != null) for (MibId id : t) releaseTexture(id);
	}

	/** Peleryna MiB dla tego gracza: własna założona albo innego gracza MiB (z launchera); null = peleryna ze skórki. */
	public MibId capeFor(AbstractClientPlayer player) {
		return cosmeticFor(player, "cape");
	}

	/** Kosmetyk MiB danego typu (cape, hat, wings) dla tego gracza: własny albo innego gracza MiB; null = brak. */
	public MibId cosmeticFor(AbstractClientPlayer player, String type) {
		MibId[] all;
		if (player == Minecraft.getInstance().player) all = tryTex.containsKey(type) ? tryTex.get(type) : ownTex.get(type);
		else all = players.cosmeticOf(player.getUUID(), player.getScoreboardName(), type);
		MibId t = frameOf(all);
		if (t != null) hooks.add(type);
		return t;
	}

	/** Skrzydła MiB rysowane jak elytra (tekstura w skórce gracza) albo null. */
	public MibId elytraWingsFor(AbstractClientPlayer player) {
		MibId t = cosmeticFor(player, "wings");
		return t == null || WIDE.contains(t) ? null : t;
	}

	/** Skrzydła MiB jak u wróżki (FairyWingsLayer) albo null. */
	public MibId fairyWingsFor(AbstractClientPlayer player) {
		MibId t = cosmeticFor(player, "wings");
		return t != null && WIDE.contains(t) ? t : null;
	}

	/** Ruch aury tego gracza (Auras.SOULS…) z id założonej albo przymierzanej aury; Auras.NONE = bez aury. */
	public int auraStyleFor(AbstractClientPlayer player) {
		String id;
		if (player == Minecraft.getInstance().player) {
			String key = ownKeys.get("aura");
			id = tryIds.containsKey("aura") ? tryIds.get("aura") : key == null ? null : key.substring(0, Math.max(0, key.lastIndexOf(':')));
		} else id = players.cosmeticIdOf(player.getUUID(), player.getScoreboardName(), "aura");
		return pl.mibclient.mod.core.Auras.style(id);
	}

	@Override
	public void tryOn(String type, String id) {
		releaseTextures(tryTex.remove(type));
		tryIds.remove(type);
		if (id == null) return;
		Cosmetics cs = cosmetics();
		Cosmetics.Item it = null;
		if (cs != null) for (Cosmetics.Item i : cs.items) if (i.id.equals(id) && i.type.equals(type)) it = i;
		if (it == null || it.png == null) return;
		MibId[] t;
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

	/** Koniec przymiarki (menu zamknięte). Publiczne dla testu gry. */
	public void endTryOn() {
		for (MibId[] t : tryTex.values()) releaseTextures(t);
		tryTex.clear();
		tryIds.clear();
	}

	@Override
	public Cosmetics cosmetics() {
		if (testCosmetics != null) return testCosmetics;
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

	@Override
	public void equip(String type, String id) {
		if (bridge == null) return;
		equipAt = System.currentTimeMillis();
		bridge.requestEquip(type, id);
		cosMessage = Lang.t("cos.working");
		cosReadAt = 0;
	}

	// ===== Pety (od 0.34.0) =====

	/** Ostatni ruch każdego widocznego gracza: x, y, z i czas — pet zasypia po Pets.SLEEP_MS bez ruchu. */
	private final java.util.Map<java.util.UUID, double[]> stillSince = new java.util.HashMap<java.util.UUID, double[]>();

	private void tickPets(Minecraft c) {
		if (c.level == null) {
			stillSince.clear();
			return;
		}
		long now = System.currentTimeMillis();
		java.util.Set<java.util.UUID> seen = new java.util.HashSet<java.util.UUID>();
		for (net.minecraft.world.entity.player.Player p : c.level.players()) {
			seen.add(p.getUUID());
			double[] s = stillSince.get(p.getUUID());
			if (s == null || Math.abs(s[0] - p.getX()) + Math.abs(s[1] - p.getY()) + Math.abs(s[2] - p.getZ()) > 0.05) stillSince.put(p.getUUID(), new double[] {p.getX(), p.getY(), p.getZ(), now});
		}
		stillSince.keySet().retainAll(seen);
	}

	/** Czy pet gracza śpi (gracz stoi bez ruchu co najmniej Pets.SLEEP_MS). */
	public boolean petSleeping(AbstractClientPlayer p) {
		double[] s = stillSince.get(p.getUUID());
		return s != null && Pets.sleeping(System.currentTimeMillis() - (long) s[3]);
	}

	/** Tryb i strona peta gracza: własne z launchera, innych z players.json; {Pets.FLY…, +1/−1}. */
	public int[] petSettings(AbstractClientPlayer p) {
		if (p == Minecraft.getInstance().player) {
			Cosmetics cs = cosmetics();
			return cs == null ? new int[] {Pets.FLY, 1} : new int[] {cs.petMode, cs.petSide};
		}
		MibPlayers.Entry e = players.entryOf(p.getUUID(), p.getScoreboardName());
		return e == null ? new int[] {Pets.FLY, 1} : new int[] {e.petMode, e.petSide};
	}

	/** Imię peta gracza albo null. */
	public String petName(AbstractClientPlayer p) {
		if (p == Minecraft.getInstance().player) {
			Cosmetics cs = cosmetics();
			return cs == null ? null : cs.petName;
		}
		MibPlayers.Entry e = players.entryOf(p.getUUID(), p.getScoreboardName());
		return e == null ? null : e.petName;
	}

	// ===== Ruch kosmetyków i emotki innych graczy (od 1.2.0) =====
	private int emotesTick;
	private pl.mibclient.mod.core.PlayerEmotes otherEmotes = pl.mibclient.mod.core.PlayerEmotes.NONE;
	private boolean emotesFixed;

	/** Test gry: emotki innych graczy bez launchera. */
	public void emotesForTest(pl.mibclient.mod.core.PlayerEmotes e) {
		otherEmotes = e;
		emotesFixed = true;
	}

	/** Emotka innego gracza MiB (z launchera, emotes.json) jako poza ciała albo null. */
	public float[] emoteFor(AbstractClientPlayer p) {
		if (p == Minecraft.getInstance().player || !modules.isOn("emotes")) return null;
		float[] pose = otherEmotes.pose(p.getUUID(), p.getScoreboardName(), System.currentTimeMillis());
		if (pose != null) hooks.add("emote_other");
		return pose;
	}

	/** Gracz w powietrzu (skok, spadanie): skrzydła machają; nie przy szybowaniu na elytrze, w wodzie i na wierzchowcu. */
	public static boolean airborne(net.minecraft.world.entity.LivingEntity p) {
		//#if MC >= 1.20
		boolean ground = p.onGround();
		//#else
		boolean ground = p.isOnGround();
		//#endif
		return !ground && !p.isFallFlying() && !p.isInWater() && !p.isPassenger();
	}

	@Override
	public boolean cosMotion() {
		return config == null || config.cosMotion();
	}

	@Override
	public void setCosMotion(boolean on) {
		if (config == null) return;
		config.setCosMotion(on);
		config.save();
	}

	/** Odchylenie peleryny w stopniach (Motion.cape: bieg, deszcz, burza) albo 0 przy wyłączonym ruchu. */
	public float capeWave(AbstractClientPlayer p) {
		if (!cosMotion()) return 0;
		double dx = p.getX() - p.xo, dz = p.getZ() - p.zo;
		Minecraft c = Minecraft.getInstance();
		int wind = c.level == null ? 0 : Motion.wind(c.level.isRaining(), c.level.isThundering());
		hooks.add("cape_wave");
		return Motion.cape(System.currentTimeMillis() / 1000.0, Math.sqrt(dx * dx + dz * dz), wind, p.getUUID().hashCode());
	}

	/** Rozłożenie skrzydeł MiB (jak elytra) przy skoku i spadaniu (Motion.wingSpread) albo NaN. */
	public float wingSpread(AbstractClientPlayer p) {
		if (!cosMotion() || elytraWingsFor(p) == null) return Float.NaN;
		float s = Motion.wingSpread(System.currentTimeMillis() / 1000.0, airborne(p), p.getUUID().hashCode());
		if (!Float.isNaN(s)) hooks.add("wings_flap");
		return s;
	}

	/** Skrzydła wróżki w powietrzu machają szybciej (przy wyłączonym ruchu zawsze jak na ziemi). */
	public boolean fairyAir(AbstractClientPlayer p) {
		return cosMotion() && airborne(p);
	}

	/** Tekstura peta do narysowania: własny zawsze, innych graczy tylko przy włączonym „Pety innych graczy”. */
	public MibId petFor(AbstractClientPlayer p) {
		if (p != Minecraft.getInstance().player && !showPets()) return null;
		return cosmeticFor(p, "pet");
	}

	@Override
	public void setPet(int mode, int side) {
		if (bridge == null) return;
		equipAt = System.currentTimeMillis();
		bridge.requestPet(mode, side);
		cosMessage = Lang.t("cos.working");
		cosReadAt = 0;
	}

	@Override
	public boolean showPets() {
		return config == null || config.showPets();
	}

	@Override
	public void setShowPets(boolean on) {
		if (config == null) return;
		config.setShowPets(on);
		config.save();
	}

	@Override
	public void wearOutfit(long id) {
		if (bridge == null) return;
		equipAt = System.currentTimeMillis();
		bridge.requestOutfit(id);
		cosMessage = Lang.t("cos.working");
		cosReadAt = 0;
	}

	@Override
	public void claimGift(long id) {
		if (bridge == null) return;
		equipAt = System.currentTimeMillis();
		bridge.requestClaim(id);
		cosMessage = Lang.t("cos.working");
		cosReadAt = 0;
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

	// ===== Znajomi i rozmowy (MenuActions) =====

	/** Obrazki od launchera (główki, miniatury): tekstura i data pliku; sprawdzane najwyżej co 2 s. */
	private final java.util.Map<String, Object[]> images = new java.util.HashMap<>();

	@Override
	public Object image(String dir, String file) {
		if (bridge == null || file == null) return null;
		String key = dir + "/" + file;
		Object[] e = images.get(key);
		long now = System.currentTimeMillis();
		if (e != null && now - (Long) e[2] < 2000) return e[0];
		java.io.File f = bridge.imageFile(dir, file);
		long mod = f == null ? -1 : f.lastModified();
		if (e != null && e[1].equals(mod)) {
			e[2] = now;
			return e[0];
		}
		if (e != null && e[0] != null) releaseTextures(new MibId[] {(MibId) e[0]});
		MibId tex = null;
		if (f != null) {
			try {
				tex = registerTexture("img/" + dir + "/" + file.replace('.', '_'), java.nio.file.Files.readAllBytes(f.toPath()));
			} catch (Exception ex) {
				tex = null;
			}
			if (tex != null) hooks.add("image_" + dir);
		}
		images.put(key, new Object[] {tex, mod, now});
		return tex;
	}

	@Override
	public Friends friends() {
		if (testFriends != null) return testFriends;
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
		if (testChat != null) return friendId.equals(testChat.with) ? testChat : null;
		if (bridge == null) return null;
		long now = System.currentTimeMillis();
		// launcher odświeża rozmowę, póki prośba jest świeża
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
		// wiadomości w drodze: znikają, gdy launcher zapisze rozmowę po ich wysłaniu
		List<String> wait = new java.util.ArrayList<>();
		for (java.util.Iterator<Object[]> it = pending.iterator(); it.hasNext();) {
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

	/** Wiadomości po kolei do launchera: następna, gdy launcher odebrał poprzednią. */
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

	@Override
	public void languageChosen(String code) {
		config.setLanguage(code);
		config.save();
	}

	@Override
	public void openHudEditor(String moduleId) {
		Input.open(Minecraft.getInstance(), new HudEditorScreen(this));
	}

	/** Konta z launchera; plik czytany najwyżej co 2 s, bo menu pyta o nie w każdej klatce. */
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
	public String worldKey() {
		return Extras.worldKey(Minecraft.getInstance());
	}

	@Override
	public String dimension() {
		return Extras.dimension(Minecraft.getInstance());
	}

	@Override
	public int[] playerBlockPos() {
		Minecraft c = Minecraft.getInstance();
		if (c.player == null) return null;
		net.minecraft.core.BlockPos p = c.player.blockPosition();
		return new int[] {p.getX(), p.getY(), p.getZ()};
	}

	@Override
	public pl.mibclient.mod.core.GameInfo gameInfo() {
		return info;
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

	/**
	 * Test uruchomienia dla wersji bez testu klienta Fabric (-Dmib.smoketest): po wczytaniu gry otwiera menu
	 * i edytor HUD, wczytuje klasy z wstawkami (błąd wstawki = awaria), wypisuje [MIB-SMOKE] ok i zamyka grę.
	 */
	/** Przyciski i suwaki święta do 1.20.1 (null poza świętem i od 1.20.2 — tam paczka zasobów). */
	public static MibId legacyWidgets, legacySlider;

	private final class SmokeTest {
		private int ticks, step, wait;
		private boolean texturesOk = true;
		// od 1.1.0 (-Dmib.smokeworld, wersje bez testu klienta Fabric): potem płaski świat, gra, menu i edytor HUD w świecie
		//#if MC < 1.21.4
		private final boolean world = System.getProperty("mib.smokeworld") != null;
		//#else
		private final boolean world = false;
		//#endif

		void tick(Minecraft c) {
			//#if MC >= 26.2
			boolean loading = false;
			//#else
			boolean loading = c.getOverlay() != null;
			//#endif
			if (step == 0 && (loading || Input.screen(c) == null)) return;
			if (step == 5) {
				// czekanie na świat (ekran wczytywania znika, gracz stoi w świecie), najwyżej 5 minut
				boolean in = c.level != null && c.player != null && Input.screen(c) == null;
				if (!in && ++wait < 6000) return;
				if (!in) {
					System.out.println("[MIB-SMOKE] world false");
					System.out.println("[MIB-SMOKE] ok");
					c.stop();
					step = 99;
					return;
				}
				if (++ticks < 100) return;
			} else if (++ticks < 40) return;
			ticks = 0;
			switch (step++) {
				case 0:
					// najpierw ekran tytułowy (przy pierwszym uruchomieniu gra pokazuje ekran dostępności): logo MiB, ozdoby święta
					if (!(Input.screen(c) instanceof TitleScreen)) Input.open(c, new TitleScreen());
					break;
				case 1:
					shot(c, "00-title");
					// nazwy Mojanga: środowisko deweloperskie i gra od 26.1; gra 1.21.x z launchera ma nazwy pośrednie
					// (od 0.47.0 test działa też w grze z launchera — test z popularnymi modami)
					try {
						Class.forName("net.minecraft.client.player.AbstractClientPlayer");
						System.out.println("[MIB-SMOKE] names mojang");
					} catch (ClassNotFoundException e) {
						System.out.println("[MIB-SMOKE] names intermediary");
					}
					Input.open(c, new MenuScreen(MibClient.this, null));
					break;
				case 2:
					System.out.println("[MIB-SMOKE] menu " + (Input.screen(c) instanceof MenuScreen m && m.frames() > 0));
					shot(c, "01-menu");
					if (Input.screen(c) instanceof MenuScreen m) m.view().openSettings("fps");
					break;
				case 3:
					shot(c, "02-settings");
					openHudEditor(null);
					break;
				case 4:
					System.out.println("[MIB-SMOKE] hud " + (Input.screen(c) instanceof HudEditorScreen h && h.frames() > 0));
					shot(c, "03-hud");
					// od 1.1.0: wczytanie wszystkich klas gry z wstawkami (także świata i postaci, których menu nie
					// otwiera) — wstawka bez miejsca w tej wersji gry = błąd już w teście uruchomienia
					try {
						org.spongepowered.asm.mixin.MixinEnvironment.getCurrentEnvironment().audit();
						System.out.println("[MIB-SMOKE] audit true");
					} catch (Throwable e) {
						System.out.println("[MIB-SMOKE] audit false " + e);
						e.printStackTrace();
					}
					if (world) {
						Input.open(c, null);
						createWorld(c);
						break;
					}
					System.out.println("[MIB-SMOKE] ok");
					c.stop();
					break;
				case 5:
					System.out.println("[MIB-SMOKE] world true");
					shot(c, "04-game");
					Input.open(c, new MenuScreen(MibClient.this, null));
					break;
				case 6:
					System.out.println("[MIB-SMOKE] menu-game " + (Input.screen(c) instanceof MenuScreen m && m.frames() > 0));
					shot(c, "05-menu-game");
					openHudEditor(null);
					break;
				case 7:
					System.out.println("[MIB-SMOKE] hud-game " + (Input.screen(c) instanceof HudEditorScreen h && h.frames() > 0));
					shot(c, "06-hud-game");
					Input.open(c, null);
					// kosmetyki MiB jak po założeniu w menu (obrazki z mod/fabric/smoke, te same co w teście gry od 1.21.4)
					applyCape("test:cape", cos("cape_anim"));
					applyCosmetic("wings", "test:wings", cos("cape"));
					applyCosmetic("hat", "test:hat", cos("cape"));
					c.options.setCameraType(net.minecraft.client.CameraType.THIRD_PERSON_BACK);
					// skok ze skrzydłami MiB (od 1.2.0): w powietrzu machają
					c.player.setDeltaMovement(0, 0.42, 0);
					break;
				case 8:
					shot(c, "07-cape");
					c.options.setCameraType(net.minecraft.client.CameraType.THIRD_PERSON_FRONT);
					break;
				case 9:
					shot(c, "08-hat");
					applyCosmetic("wings", "test:fairy", cos("fairy"));
					applyCosmetic("aura", "test:dziendziecka_aura_banki_souls:1", cos("aura"));
					applyCosmetic("mask", "test:mask", cos("cape"));
					applyCosmetic("hat", "test:tall", cos("fairy"));
					c.options.setCameraType(net.minecraft.client.CameraType.THIRD_PERSON_BACK);
					break;
				case 10:
					shot(c, "09-fairy-aura");
					applyCosmetic("hat", "test:smiglo", cos("model_hat"));
					applyCosmetic("mask", "test:kotylion", cos("model_body"));
					c.options.setCameraType(net.minecraft.client.CameraType.THIRD_PERSON_FRONT);
					break;
				case 11:
					shot(c, "10-hat3d");
					applyCosmetic("pet", "test:pet", cos("pet"));
					applyCosmetic("tail", "test:tail", cos("tail"));
					applyCosmetic("back", "test:back", cos("back"));
					c.options.setCameraType(net.minecraft.client.CameraType.THIRD_PERSON_BACK);
					break;
				case 12:
					shot(c, "11-pet");
					//#if MC < 1.21.5
					// każda tekstura moda nadal istnieje w OpenGL (skasowana rysuje się na czarno, a haki tego nie widzą)
					for (var e : TEXTURES.entrySet()) if (!org.lwjgl.opengl.GL11.glIsTexture(e.getValue().getId())) {
						System.out.println("[MIB-SMOKE] skasowana tekstura " + e.getKey());
						texturesOk = false;
					}
					//#endif
					c.options.setCameraType(net.minecraft.client.CameraType.FIRST_PERSON);
					Input.open(c, new net.minecraft.client.gui.screens.PauseScreen(true));
					break;
				case 13: {
					shot(c, "12-pause");
					Input.open(c, null);
					java.util.List<String> miss = new java.util.ArrayList<>();
					for (String h : new String[] {"cape", "wings_drawn", "hat_drawn", "mask_drawn", "tall_hat_drawn", "model_hat_drawn", "pet_drawn", "tail_drawn",
							"back_drawn", "cape_pushed", "fairy_drawn", "aura_drawn", "cape_wave", "wings_flap"}) if (!hooks.contains(h)) miss.add(h);
					if (!texturesOk) miss.add("textures");
					System.out.println("[MIB-SMOKE] cosmetics " + miss.isEmpty() + (miss.isEmpty() ? "" : " " + miss));
					// motyw świąteczny (-Dmib.theme): ozdoby na ekranie ładowania, tytułowym i w pauzie, przyciski święta
					miss.clear();
					String id = pl.mibclient.mod.core.Theme.ID;
					if (pl.mibclient.mod.core.Theme.HALLOWEEN) miss.addAll(java.util.Arrays.asList("halloween_loading", "halloween_title", "halloween_pause", "halloween_dusk"));
					else if (!id.isEmpty()) miss.addAll(java.util.Arrays.asList("holiday_loading", "holiday_title", "holiday_pause"));
					if (!id.isEmpty()) miss.add("figure");
					if ("primaaprilis".equals(id)) miss.add("logo_upside_down");
					if (!pl.mibclient.mod.core.Scenes.ID.isEmpty()) miss.addAll(java.util.Arrays.asList("scene_title", "scene_loading"));
					miss.removeIf(hooks::contains);
					boolean pack = !id.isEmpty();
					//#if MC >= 1.20.2
					int buttons = c.getResourceManager().getResourceStack(MibId.fromNamespaceAndPath("minecraft", "textures/gui/sprites/widget/button.png")).size();
					if (pack ? buttons < 2 : buttons != 1) miss.add("buttons=" + buttons);
					//#else
					if (pack != hooks.contains("holiday_buttons")) miss.add("holiday_buttons");
					//#endif
					System.out.println("[MIB-SMOKE] theme " + (id.isEmpty() ? "none " : id + " ") + miss.isEmpty() + (miss.isEmpty() ? "" : " " + miss));
					System.out.println("[MIB-SMOKE] ok");
					c.stop();
					break;
				}
				default:
					break;
			}
		}

		//#if MC < 1.19
		private static net.minecraft.client.gui.screens.worldselection.WorldPreset flatPreset() {
			for (java.lang.reflect.Field f : net.minecraft.client.gui.screens.worldselection.WorldPreset.class.getDeclaredFields()) {
				if (!java.lang.reflect.Modifier.isStatic(f.getModifiers()) || f.getType() != net.minecraft.client.gui.screens.worldselection.WorldPreset.class) continue;
				try {
					f.setAccessible(true);
					net.minecraft.client.gui.screens.worldselection.WorldPreset p = (net.minecraft.client.gui.screens.worldselection.WorldPreset) f.get(null);
					if (p.description() instanceof net.minecraft.network.chat.TranslatableComponent t && "generator.flat".equals(t.getKey())) return p;
				} catch (Exception e) {
					// następne pole
				}
			}
			return net.minecraft.client.gui.screens.worldselection.WorldPreset.NORMAL;
		}
		//#endif

		/** Nowy płaski świat w trybie kreatywnym (jak „Utwórz nowy świat” w grze). */
		private void createWorld(Minecraft c) {
			//#if MC < 1.19
			// do 1.18.2 płaski świat z WorldPreset ekranu tworzenia świata (FLAT jest prywatne — szukany po nazwie generatora)
			//#if MC >= 1.18.2
			net.minecraft.core.RegistryAccess ra = net.minecraft.core.RegistryAccess.BUILTIN.get();
			//#else
			net.minecraft.core.RegistryAccess.RegistryHolder ra = net.minecraft.core.RegistryAccess.builtin();
			//#endif
			net.minecraft.world.level.LevelSettings ls = new net.minecraft.world.level.LevelSettings("MiB test", net.minecraft.world.level.GameType.CREATIVE,
					false, net.minecraft.world.Difficulty.PEACEFUL, true, new net.minecraft.world.level.GameRules(), net.minecraft.world.level.DataPackConfig.DEFAULT);
			c.createLevel("mib-smoke-" + System.currentTimeMillis(), ls, ra, flatPreset().create(ra, 1L, false, false));
			//#elif MC < 1.19.3
			// do 1.19.2 świat z ustawień generatora (WorldGenSettings) z wbudowanych rejestrów
			net.minecraft.core.RegistryAccess ra = net.minecraft.core.RegistryAccess.BUILTIN.get();
			net.minecraft.world.level.LevelSettings ls = new net.minecraft.world.level.LevelSettings("MiB test", net.minecraft.world.level.GameType.CREATIVE,
					false, net.minecraft.world.Difficulty.PEACEFUL, true, new net.minecraft.world.level.GameRules(), net.minecraft.world.level.DataPackConfig.DEFAULT);
			c.createWorldOpenFlows().createFreshLevel("mib-smoke-" + System.currentTimeMillis(), ls, ra,
					ra.registryOrThrow(net.minecraft.core.Registry.WORLD_PRESET_REGISTRY).getHolderOrThrow(net.minecraft.world.level.levelgen.presets.WorldPresets.FLAT)
							.value().createWorldGenSettings(1L, false, false));
			//#elif MC < 1.21.4
			//#if MC >= 1.21.2
			net.minecraft.world.level.GameRules rules = new net.minecraft.world.level.GameRules(net.minecraft.world.flag.FeatureFlags.DEFAULT_FLAGS);
			//#else
			net.minecraft.world.level.GameRules rules = new net.minecraft.world.level.GameRules();
			//#endif
			net.minecraft.world.level.LevelSettings ls = new net.minecraft.world.level.LevelSettings("MiB test", net.minecraft.world.level.GameType.CREATIVE,
					false, net.minecraft.world.Difficulty.PEACEFUL, true, rules, net.minecraft.world.level.WorldDataConfiguration.DEFAULT);
			c.createWorldOpenFlows().createFreshLevel("mib-smoke-" + System.currentTimeMillis(), ls, new net.minecraft.world.level.levelgen.WorldOptions(1L, false, false),
					//#if MC >= 1.21.2
					ra -> ra.lookupOrThrow(net.minecraft.core.registries.Registries.WORLD_PRESET).getOrThrow(net.minecraft.world.level.levelgen.presets.WorldPresets.FLAT).value().createWorldDimensions()
					//#else
					ra -> ra.registryOrThrow(net.minecraft.core.registries.Registries.WORLD_PRESET).getHolderOrThrow(net.minecraft.world.level.levelgen.presets.WorldPresets.FLAT).value().createWorldDimensions()
					//#endif
					//#if MC >= 1.20.3
					, new TitleScreen());
					//#else
					);
					//#endif
			//#endif
		}

		/** Obrazek testowego kosmetyku (-Dmib.smokecos=<katalog>/<nazwa>.png) albo null. */
		private byte[] cos(String name) {
			try {
				return java.nio.file.Files.readAllBytes(java.nio.file.Paths.get(System.getProperty("mib.smokecos", "."), name + ".png"));
			} catch (Exception e) {
				System.out.println("[MIB-SMOKE] brak obrazka " + name + ": " + e);
				return null;
			}
		}

		// zrzuty ekranu w <gra>/screenshots (CI dołącza je do artefaktu) — tylko wersje bez testu klienta Fabric ze zrzutami
		private void shot(Minecraft c, String name) {
			//#if MC < 1.21.4 && MC >= 1.17
			net.minecraft.client.Screenshot.grab(c.gameDirectory, "mib-" + name + ".png", c.getMainRenderTarget(), msg -> System.out.println("[MIB-SMOKE] shot " + name));
			//#elif MC < 1.17
			net.minecraft.client.Screenshot.grab(c.gameDirectory, "mib-" + name + ".png", c.getWindow().getWidth(), c.getWindow().getHeight(), c.getMainRenderTarget(),
					msg -> System.out.println("[MIB-SMOKE] shot " + name));
			//#endif
		}
	}
}
