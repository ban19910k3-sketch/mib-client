package pl.mibclient.mod.core;

import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

import pl.mibclient.mod.core.Setting.BoolSetting;
import pl.mibclient.mod.core.Setting.ChoiceSetting;
import pl.mibclient.mod.core.Setting.ColorSetting;
import pl.mibclient.mod.core.Setting.IntSetting;
import pl.mibclient.mod.core.Setting.TextSetting;
import pl.mibclient.mod.core.modules.Waypoints;

/**
 * Menu pod prawym Shiftem (od 1.4.0 jedno okno): pasek z zakładkami (Moduły, Kosmetyki, Znajomi z rozmowami, Konta),
 * wyszukiwarką i językiem; na zakładce modułów lewe menu (włączone, ulubione, kategorie), kafelki z podglądem na żywo —
 * klik włącza moduł, zębatka otwiera jego ustawienia w panelu po prawej.
 * Rysuje przez Canvas w jednostkach menu; kliknięcia trafiają w te same prostokąty, które zostały narysowane.
 */
public final class MenuView {
	/** SETTINGS = kafelki z otwartymi ustawieniami modułu. */
	public enum Page { GRID, SETTINGS, ACCOUNTS, COSMETICS, FRIENDS, CHAT }

	public static final int KEY_ESCAPE = 256, KEY_BACKSPACE = 259, KEY_ENTER = 257;
	private static final int FAINT = Theme.FAINT, WHITE = 0xFFFFFFFF;
	/** Linia między wierszami ustawień. */
	private static final int ROW_LINE = Theme.ROW_LINE;

	private static final class Hit {
		final String name;
		final int[] r;
		final Runnable action;

		Hit(String name, int[] r, Runnable action) {
			this.name = name;
			this.r = r;
			this.action = action;
		}
	}

	private final ModuleManager modules;
	private final MenuActions actions;
	private final List<Hit> hits = new ArrayList<Hit>();
	private Page page = Page.GRID;
	private String query = "";
	private Category category;
	/** Lista z lewego menu zamiast kategorii: ON (włączone), FAV (ulubione) albo null, i jej moduły w chwili otwarcia. */
	private String filter;
	private final Set<String> kept = new HashSet<String>();
	/** Kafelek, który po zmianie liczby kolumn ma zostać na ekranie. */
	private String reveal;
	/** Kafelek pod kursorem i od kiedy (opis pokazuje się po chwili). */
	private String hovered;
	private long hoveredAt;
	/** Ustawienia modułu sprzed „Przywróć domyślne” (do „Cofnij”). */
	private Map<String, Object> undo;
	private String selected;
	/** Klucz pola tekstowego, do którego trafia pisanie (TextSetting), albo null. */
	private String editing;
	private int scroll, settingsScroll, maxSettingsScroll, cosScroll, maxCosScroll, friendsScroll, maxFriendsScroll, chatScroll, maxChatScroll;
	/** Rozmowa otwarta na stronie CHAT (id znajomego) i pisana wiadomość. */
	private String chatWith, draft = "";
	private MenuLayout layout;
	/** Podglądy elementów HUD na kartach. */
	private final HudView hud;
	/** Piksele okna na jednostkę menu (ostrość podglądów). */
	private int pixels = 2;
	/** Święto w menu (Theme.ID; podgląd w testach ustawia inne). */
	String holiday = Theme.ID == null ? "" : Theme.ID;
	private boolean closeRequested;
	/** Podpowiedź pod kursorem (np. nad zębatką) i jej miejsce; rysowana na końcu, nad wszystkim. */
	private String tip;
	private int[] tipAt;

	public MenuView(ModuleManager modules, MenuActions actions) {
		this.modules = modules;
		this.actions = actions;
		this.hud = new HudView(modules);
	}

	public Page page() {
		return page;
	}

	public String query() {
		return query;
	}

	public Category category() {
		return category;
	}

	public String selected() {
		return selected;
	}

	public MenuLayout layout() {
		return layout;
	}

	/** Wiadomość, którą gracz właśnie pisze w rozmowie. */
	public String draft() {
		return draft;
	}

	/** Otwiera rozmowę ze znajomym (strona CHAT). */
	public void openChat(String friendId) {
		if (!friendId.equals(chatWith)) draft = "";
		chatWith = friendId;
		chatScroll = 0;
		page = Page.CHAT;
	}

	/** Prostokąt elementu z ostatniego rysowania, np. "card:fps", "pill:fps", "gear:fps", "fav:fps", "cat:PVP", "edit_hud", "back". */
	public int[] hitRect(String name) {
		for (Hit h : hits) if (h.name.equals(name)) return h.r;
		return null;
	}

	public void openSettings(String id) {
		if (modules.def(id) == null) return;
		if (!id.equals(selected)) undo = null;
		selected = reveal = id;
		editing = null;
		settingsScroll = 0;
		page = Page.SETTINGS;
	}

	private void closeSettings() {
		reveal = selected;
		editing = null;
		undo = null;
		page = Page.GRID;
	}

	/** Szukanie obejmuje wszystkie moduły, bez względu na wybraną kategorię. */
	private boolean searching() {
		return !query.trim().isEmpty();
	}

	/** Moduły widoczne w siatce: wyniki wyszukiwania ze wszystkich modułów albo wybrana lista, grupami kategorii. */
	public List<ModuleDef> visible() {
		List<ModuleDef> l = new ArrayList<ModuleDef>();
		for (ModuleDef m : modules.all()) if (searching() ? Search.matches(m, query) : listed(m)) l.add(m);
		Collections.sort(l, new Comparator<ModuleDef>() {
			@Override
			public int compare(ModuleDef a, ModuleDef b) {
				return a.category.compareTo(b.category); // sortowanie stabilne: w grupie kolejność z katalogu
			}
		});
		return l;
	}

	/** Wyłączony albo odznaczony moduł zostaje na liście, dopóki gracz jej nie otworzy od nowa. */
	private boolean listed(ModuleDef m) {
		if ("ON".equals(filter)) return modules.isOn(m.id) || kept.contains(m.id);
		if ("FAV".equals(filter)) return modules.config().favourite(m.id) || kept.contains(m.id);
		return category == null || m.category == category;
	}

	private void openList(String f, Category k) {
		filter = f;
		category = k;
		kept.clear();
		for (ModuleDef m : modules.all()) if (f != null && listed(m)) kept.add(m.id);
		query = "";
		scroll = 0;
		reveal = null;
		if (page != Page.SETTINGS) page = Page.GRID;
	}

	private List<Category> categories() {
		List<Category> l = new ArrayList<Category>();
		for (Category k : Category.values()) {
			for (ModuleDef m : modules.all()) {
				if (m.category == k) {
					l.add(k);
					break;
				}
			}
		}
		return l;
	}

	// ===== Rysowanie =====

	/** Piksele okna na jednostkę menu (MenuScreen): zaokrąglenia i podgląd HUD na kartach liczą się w pikselach okna. */
	public void pixelScale(int s) {
		pixels = Math.max(1, s);
	}

	/** Czy kliknięto krzyżyk w rogu (MenuScreen zamyka wtedy menu); odczyt kasuje prośbę. */
	public boolean takeClose() {
		boolean r = closeRequested;
		closeRequested = false;
		return r;
	}

	/** Zakładka modułów: siatka kart albo strona ustawień jednego modułu. */
	private boolean modulesTab() {
		return page == Page.GRID || page == Page.SETTINGS;
	}

	// Okno nad rozmytą grą (kolory z Theme, więc działają też motywy świąteczne i motywy launchera)
	private static final int WINDOW = Theme.alpha(Theme.SLAB, 0xEA), BOX = Theme.alpha(Theme.SLAB2, 0xF0), BOX_HOVER = Theme.mix(Theme.SLAB2, Theme.EDGE, 0.8),
			CARD = Theme.mix(Theme.SLAB, Theme.SLAB2, 0.8), CARD_HOVER = Theme.mix(Theme.SLAB2, Theme.EDGE, 0.7), CARD_ON = Theme.mix(Theme.SLAB2, Theme.AM_LO, 0.22),
			CARD_ON_HOVER = Theme.mix(Theme.SLAB2, Theme.AM_LO, 0.32), LINE = Theme.alpha(Theme.EDGE2, 0xA0), ACCENT_BG = Theme.mix(Theme.SLAB2, Theme.AM_LO, 0.5);
	/** Tło podglądu: zawsze ciemne (elementy HUD mają jasne napisy), także w jasnym motywie. */
	private static final int INSET = (Theme.VOID & 0xFF) + (Theme.VOID >> 8 & 0xFF) + (Theme.VOID >> 16 & 0xFF) > 360 ? 0xFF2B3446 : Theme.mix(Theme.VOID, 0xFF000000, 0.25);

	/** Promień zaokrąglenia: u jednostek menu w pikselach okna. */
	private int rad(double u) {
		return (int) Math.round(u * pixels);
	}

	/** Zaokrąglone pole (tło i ramka 1 px). */
	private void box(Canvas c, int x, int y, int w, int h, int bg, int border) {
		Shapes.round(c, x, y, w, h, rad(3), pixels, bg, border);
	}

	public void render(Canvas c, int w, int h, int mx, int my) {
		hits.clear();
		tip = null;
		if (page == Page.SETTINGS && modules.def(selected) == null || page == Page.CHAT && chatWith == null) page = Page.GRID;
		List<ModuleDef> vis = visible();
		// „Wszystkie” w grupach kategorii, pozostałe listy jako jedna grupa
		boolean grouped = !searching() && filter == null && category == null;
		List<String> titles = new ArrayList<String>();
		List<Integer> sizes = new ArrayList<Integer>();
		if (grouped) for (Category k : categories()) {
			int n = 0;
			for (ModuleDef m : vis) if (m.category == k) n++;
			titles.add(k.label());
			sizes.add(n);
		} else {
			titles.add(searching() ? Lang.t("menu.results") : filter != null ? Lang.t("menu.list_" + filter.toLowerCase(java.util.Locale.ROOT)) : category.label());
			sizes.add(vis.size());
		}
		int[] groups = new int[sizes.size()];
		for (int i = 0; i < groups.length; i++) groups[i] = sizes.get(i);
		int garland = Festive.margin(holiday, h, pixels);
		layout = MenuLayout.compute(w, h, groups, scroll, modulesTab(), page == Page.SETTINGS, garland);
		if (reveal != null && layout.grid != null) {
			for (int i = 0; i < vis.size(); i++) if (vis.get(i).id.equals(reveal)) {
				int[] r = layout.cards.get(i), g = layout.grid;
				int d = r[1] < g[1] ? r[1] - g[1] - MenuLayout.GROUP_H : Math.max(0, r[1] + r[3] + 4 - g[1] - g[3]);
				if (d != 0) layout = MenuLayout.compute(w, h, groups, layout.scroll + d, true, page == Page.SETTINGS, garland);
			}
			reveal = null;
		}
		if (layout.grid != null) scroll = layout.scroll;
		int f0 = c.font();
		c.font(Canvas.UI);
		c.fill(0, 0, w, h, Theme.alpha(Theme.DIM, 0x58));
		Festive.menu(holiday, c, w, h, pixels, System.currentTimeMillis());
		int[] p = layout.panel, t = layout.top;
		Shapes.round(c, p[0], p[1], p[2], p[3], rad(7), pixels, WINDOW, LINE);
		Festive.edge(holiday, c, p, h, pixels);
		c.fill(t[0] + 1, t[1] + t[3] - 1, t[0] + t[2] - 1, t[1] + t[3], LINE);
		topBar(c, mx, my);
		String over = hovered;
		hovered = null;
		if (modulesTab()) {
			sidebar(c, h, mx, my);
			if (layout.grid != null) grid(c, vis, titles, mx, my);
			if (page == Page.SETTINGS) settings(c, mx, my);
		} else if (page == Page.ACCOUNTS) accounts(c, mx, my);
		else if (page == Page.COSMETICS) cosmetics(c, mx, my);
		else if (page == Page.FRIENDS) friends(c, mx, my);
		else chat(c, mx, my);
		// opis modułu po chwili trzymania kursora na kafelku
		long now = System.currentTimeMillis();
		if (hovered == null || !hovered.equals(over)) hoveredAt = now;
		else if (tip == null && now - hoveredAt > 450 && modules.def(hovered) != null) {
			tip = modules.def(hovered).desc();
			tipAt = new int[] {mx + 8, Math.min(my + 14, h - 18)};
		}
		if (tip != null) {
			tip = Shapes.ellipsize(c, tip, w - 20, false);
			int tw = c.textWidth(tip) + 12, x = Math.max(2, Math.min(tipAt[0], w - tw - 2));
			c.lift(1);
			box(c, x, tipAt[1], tw, 15, Theme.alpha(Theme.VOID, 0xF0), LINE);
			c.text(tip, x + 6, tipAt[1] + 4, Theme.TEXT, false);
			c.lift(-1);
		}
		c.font(f0);
	}

	private static boolean in(int[] r, double x, double y) {
		return x >= r[0] && x < r[0] + r[2] && y >= r[1] && y < r[1] + r[3];
	}

	/** Zakładka na pasku u góry. */
	private static final class Tab {
		final String name, icon, label;
		final Page page;
		final boolean alert;

		Tab(String name, String icon, String label, Page page, boolean alert) {
			this.name = name;
			this.icon = icon;
			this.label = label;
			this.page = page;
			this.alert = alert;
		}
	}

	/** Zakładki: Moduły zawsze, a Kosmetyki, Znajomi i Konta tylko, gdy są dostępne (launcher, profil MiB, konta). */
	private List<Tab> tabs() {
		List<Tab> tabs = new ArrayList<Tab>();
		tabs.add(new Tab("modules", "sliders", Lang.t("menu.tab_modules"), Page.GRID, false));
		if (actions.cosmetics() != null) tabs.add(new Tab("cosmetics", "shirt", Lang.t("menu.cosmetics"), Page.COSMETICS, false));
		Friends fs = actions.friends();
		if (fs != null) tabs.add(new Tab("friends", "users", Lang.t("menu.friends") + (fs.unread() > 0 ? " (" + fs.unread() + ")" : ""), Page.FRIENDS,
				fs.unread() > 0 && page != Page.FRIENDS && page != Page.CHAT));
		if (!actions.accounts().isEmpty()) tabs.add(new Tab("accounts", "user", Lang.t("menu.tab_accounts"), Page.ACCOUNTS, false));
		return tabs;
	}

	/** Logo MiB („M” z launchera) w pikselach: # = kolor, wyżej jaśniejszy. */
	private static final String[] LOGO = {
			".....####...####.....",
			"....#####...#####....",
			"....######.######....",
			"...#######.#######...",
			"...###.#######.###...",
			"..###..#######..###..",
			"..###...#####...###..",
			".###....#####....###.",
			".###....#####....###.",
			"###......###......###"};
	private static void logo(Canvas c, int x, int y, int k) {
		for (int j = 0; j < LOGO.length; j++) {
			int col = Theme.mix(Theme.AM_HI, Theme.AM, j / (double) (LOGO.length - 1));
			String row = LOGO[j];
			for (int i = 0; i < row.length(); i++) {
				if (row.charAt(i) != '#') continue;
				int s = i;
				while (i + 1 < row.length() && row.charAt(i + 1) == '#') i++;
				c.fill(x + s * k, y + j * k, x + (i + 1) * k, y + (j + 1) * k, col);
			}
		}
	}

	/** Pasek u góry: logo (klik = wszystkie moduły), zakładki, wyszukiwarka (moduły), język i krzyżyk. */
	private void topBar(Canvas c, int mx, int my) {
		int[] t = layout.top;
		int lx = t[0] + 10, cy = t[1] + t[3] / 2, x = lx + LOGO[0].length() + 9;
		logo(c, lx, cy - LOGO.length / 2, 1);
		if (Holidays.valid(holiday)) { // figurka święta obok logo, a w wąskim oknie mały znaczek
			if (t[2] >= 480) {
				Festive.badge(holiday, c, x - 4, cy - 10, 20, pixels);
				x += 19;
			} else {
				Holidays.badge(holiday, c, x - 5, cy - 4);
				x += 9;
			}
		}
		hits.add(new Hit("home", new int[] {lx - 4, t[1], LOGO[0].length() + 8, t[3]}, new Runnable() {
			@Override
			public void run() {
				page = Page.GRID;
				openList(null, null);
			}
		}));

		int[] close = layout.close;
		boolean closeHover = in(close, mx, my);
		if (closeHover) Shapes.round(c, close[0], close[1], close[2], close[3], rad(3), pixels, Theme.EDGE2, 0);
		Shapes.icon(c, "close", close[0] + 3, close[1] + 3, closeHover ? Theme.TEXT : Theme.MUTED);
		hits.add(new Hit("close", close, new Runnable() {
			@Override
			public void run() {
				closeRequested = true;
			}
		}));
		int right = language(c, close[0] - 4, close[1], close[3], mx, my) - 6;
		if (modulesTab()) {
			int[] s = layout.search;
			right = s[0] - 6;
			box(c, s[0], s[1], s[2], s[3], Theme.VOID, searching() ? Theme.AM : in(s, mx, my) ? Theme.EDGE2 : LINE);
			Shapes.icon(c, "search", s[0] + 5, s[1] + (s[3] - 12) / 2, searching() ? Theme.AM_HI : Theme.MUTED);
			String shown = query.isEmpty() ? Lang.t("menu.search") : query + "_";
			if (!query.isEmpty() && c.textWidth(shown) > s[2] - 38) shown = tail(c, shown, s[2] - 38);
			c.text(Shapes.ellipsize(c, shown, s[2] - (query.isEmpty() ? 26 : 36), false), s[0] + 21, s[1] + (s[3] - 8) / 2, query.isEmpty() ? FAINT : Theme.TEXT, false);
			hits.add(new Hit("search", s, null));
			if (!query.isEmpty()) {
				int[] x0 = {s[0] + s[2] - 16, s[1] + 1, 16, 16};
				c.push(0.75f, x0[0] + 3, x0[1] + 3);
				Shapes.icon(c, "close", x0[0] + 3, x0[1] + 3, in(x0, mx, my) ? Theme.TEXT : Theme.MUTED);
				c.pop();
				hits.add(new Hit("search_clear", x0, new Runnable() {
					@Override
					public void run() {
						clearQuery();
					}
				}));
			}
		}

		// zakładki: ikona z nazwą; gdy się nie mieszczą, nazwę ma tylko otwarta
		List<Tab> tabs = tabs();
		int all = 0;
		for (Tab tb : tabs) all += c.textWidth(tb.label) + 30;
		boolean icons = x + all > right;
		for (Tab tb : tabs) {
			boolean on = tb.page == Page.GRID ? modulesTab() : tb.page == Page.FRIENDS ? page == Page.FRIENDS || page == Page.CHAT : page == tb.page;
			int[] r = {x, cy - 10, icons && (!on || pixels < 1) ? 20 : Math.max(20, Math.min(c.textWidth(tb.label) + 28, icons ? 62 : 200)), 20};
			boolean hover = in(r, mx, my), named = r[2] > 20;
			if (on || hover) Shapes.round(c, r[0], r[1], r[2], r[3], rad(4), pixels, on ? Theme.EDGE2 : BOX_HOVER, 0);
			int col = on || hover ? Theme.TEXT : tb.alert ? Theme.AM_HI : Theme.MUTED;
			Shapes.icon(c, tb.icon, r[0] + (named ? 7 : 4), r[1] + 4, col);
			if (named) c.text(Shapes.ellipsize(c, tb.label, r[2] - 27, false), r[0] + 22, r[1] + 6, col, false);
			else if (tb.alert) Shapes.round(c, r[0] + 14, r[1] + 1, 5, 5, rad(2.5), pixels, Theme.AM_HI, 0);
			if (hover && !named) {
				tip = tb.label;
				tipAt = new int[] {r[0], r[1] + 22};
			}
			final Page target = tb.page;
			hits.add(new Hit(tb.name, r, new Runnable() {
				@Override
				public void run() {
					page = target;
					editing = null;
				}
			}));
			x += r[2] + 2;
		}
	}

	/** Lewe menu zakładki modułów: włączone, ulubione, kategorie z licznikami i „Ustaw HUD” na dole. */
	private void sidebar(Canvas c, int h, int mx, int my) {
		int[] s = layout.sidebar;
		c.fill(s[0] + s[2], s[1], s[0] + s[2] + 1, s[1] + s[3] - 1, LINE);
		int on = 0, favs = 0;
		for (ModuleDef m : modules.all()) {
			if (modules.isOn(m.id)) on++;
			if (modules.config().favourite(m.id)) favs++;
		}
		category(c, 0, "ON", null, "check", Lang.t("menu.list_on"), String.valueOf(on), mx, my);
		category(c, 1, "FAV", null, "star", Lang.t("menu.list_fav"), String.valueOf(favs), mx, my);
		int[] first = layout.category(2);
		c.fill(s[0] + 10, first[1] - 4, s[0] + s[2] - 10, first[1] - 3, LINE);
		category(c, 2, "ALL", null, "grid-3x3", Lang.t("menu.all"), on + "/" + modules.all().size(), mx, my);
		int i = 3;
		for (Category k : categories()) {
			int n = 0, kon = 0;
			for (ModuleDef m : modules.all()) if (m.category == k) {
				n++;
				if (modules.isOn(m.id)) kon++;
			}
			category(c, i++, k.name(), k, k.icon, k.label(), kon + "/" + n, mx, my);
		}
		int[] e = layout.sidebarButton(), fig = Holidays.valid(holiday) ? layout.figureSpot() : null;
		if (fig != null) Festive.spot(holiday, c, fig[0], fig[1], fig[2], fig[3], h, pixels);
		button(c, e, "move", Lang.t("menu.edit_hud"), false, in(e, mx, my));
		hits.add(new Hit("edit_hud", e, new Runnable() {
			@Override
			public void run() {
				actions.openHudEditor(null);
			}
		}));
	}

	private void category(Canvas c, int i, final String id, final Category k, String icon, String label, String count, int mx, int my) {
		int[] r = layout.category(i);
		final String f = "ON".equals(id) || "FAV".equals(id) ? id : null;
		boolean on = !searching() && (f != null ? f.equals(filter) : filter == null && category == k), hover = in(r, mx, my);
		if (on || hover) Shapes.round(c, r[0], r[1], r[2], r[3], rad(4), pixels, on ? Theme.BTN_HOVER : BOX_HOVER, 0);
		int col = on ? WHITE : hover ? Theme.TEXT : Theme.MUTED, ty = r[1] + (r[3] - 8) / 2, cw = c.textWidth(count);
		Shapes.icon(c, icon, r[0] + 4, r[1] + (r[3] - 12) / 2, col);
		c.text(Shapes.ellipsize(c, label, r[2] - 26 - cw, false), r[0] + 20, ty, col, false);
		c.text(count, r[0] + r[2] - 5 - cw, ty, on ? WHITE : FAINT, false);
		hits.add(new Hit("cat:" + id, r, new Runnable() {
			@Override
			public void run() {
				openList(f, k);
			}
		}));
	}

	/** Język menu obok krzyżyka (prawa krawędź right): PL / EN / AUTO, kliknięcie zmienia na następny; zwraca lewą krawędź. */
	private int language(Canvas c, int right, int y, int h, int mx, int my) {
		String cur = Lang.chosen(), label = "auto".equals(cur) ? "AUTO" : cur.toUpperCase(java.util.Locale.ROOT);
		int w = 32;
		final int[] r = {right - w, y, w, h};
		boolean hover = in(r, mx, my);
		if (hover) Shapes.round(c, r[0], r[1], r[2], r[3], rad(3), pixels, Theme.EDGE2, 0);
		label = Shapes.ellipsize(c, label, w, false);
		c.text(label, r[0] + (w - c.textWidth(label)) / 2, r[1] + (h - 8) / 2, hover ? Theme.TEXT : Theme.MUTED, false);
		if (hover) {
			tip = Lang.t("menu.language");
			tipAt = new int[] {r[0], r[1] + r[3] + 3};
		}
		hits.add(new Hit("lang", r, new Runnable() {
			@Override
			public void run() {
				String cur = Lang.chosen(), next = "auto".equals(cur) ? "pl" : "pl".equals(cur) ? "en" : "auto";
				Lang.choose(next);
				actions.languageChosen(next);
			}
		}));
		return r[0];
	}

	/** Przycisk: główny (fiolet) albo zwykły (szkło z ramką). */
	private void button(Canvas c, int[] r, String icon, String label, boolean primary, boolean hover) {
		if (primary) Shapes.round(c, r[0], r[1], r[2], r[3], rad(3), pixels, hover ? Theme.mix(Theme.BTN_HOVER, WHITE, 0.12) : Theme.BTN_HOVER, 0);
		else box(c, r[0], r[1], r[2], r[3], hover ? BOX_HOVER : BOX, hover ? Theme.AM : LINE);
		int iw = icon == null ? 0 : 15;
		String t = Shapes.ellipsize(c, label, r[2] - 10 - iw, false);
		int x = r[0] + (r[2] - iw - c.textWidth(t)) / 2;
		if (icon != null) Shapes.icon(c, icon, x, r[1] + (r[3] - 12) / 2, primary ? WHITE : Theme.TEXT);
		c.text(t, x + iw, r[1] + (r[3] - 8) / 2, primary ? WHITE : Theme.TEXT, false);
	}

	/** Kafelki modułów w grupach, przewijane; z paskiem przewijania po prawej. */
	private void grid(Canvas c, List<ModuleDef> vis, List<String> titles, int mx, int my) {
		int[] g = layout.grid;
		if (vis.isEmpty()) {
			String t = Lang.t(searching() ? "menu.empty" : "FAV".equals(filter) ? "menu.no_fav" : "menu.no_on");
			int y = g[1] + 50;
			for (String l : Shapes.wrap(c, t, g[2] - 20, 3)) {
				c.text(l, g[0] + (g[2] - c.textWidth(l)) / 2, y, Theme.MUTED, false);
				y += 11;
			}
			return;
		}
		c.scissor(g[0], g[1], g[0] + g[2], g[1] + g[3]);
		c.font(Canvas.BOLD);
		for (int i = 0; i < titles.size(); i++) {
			int[] r = layout.heads.get(i);
			if (r[3] > 0 && r[1] + r[3] > g[1] && r[1] < g[1] + g[3]) c.text(titles.get(i), r[0] + 1, r[1] + 5, Theme.TEXT, false);
		}
		c.font(Canvas.UI);
		for (int i = 0; i < vis.size(); i++) {
			int[] r = layout.cards.get(i);
			if (r[1] + r[3] <= g[1] || r[1] >= g[1] + g[3]) continue;
			card(c, vis.get(i), r, mx, my, in(g, mx, my));
		}
		c.unscissor();
		if (layout.maxScroll > 0) scrollbar(c, g[0] + g[2] + 4, g[1] + 3, g[3] - 6, layout.scroll, layout.maxScroll);
	}

	private void scrollbar(Canvas c, int x, int y, int h, int at, int max) {
		int thumb = Math.max(12, h * h / (h + max));
		Shapes.round(c, x, y, 2, h, rad(1), pixels, Theme.alpha(Theme.EDGE, 0x90), 0);
		Shapes.round(c, x, y + (h - thumb) * at / max, 2, thumb, rad(1), pixels, Theme.AM_LO, 0);
	}

	/** Klik w część kafelka widoczną w siatce (kafelki na brzegu są częściowo schowane). */
	private void gridHit(String name, int[] r, Runnable action) {
		int[] g = layout.grid;
		int y1 = Math.max(r[1], g[1]), y2 = Math.min(r[1] + r[3], g[1] + g[3]);
		if (y2 > y1) hits.add(new Hit(name, new int[] {r[0], y1, r[2], y2 - y1}, action));
	}

	/**
	 * Kafelek modułu (od 1.4.0): podgląd na żywo (element HUD z danymi gry, celownik albo ikona), pod nim nazwa i przełącznik.
	 * Klik w kafelek włącza i wyłącza moduł, zębatka w rogu podglądu otwiera i zamyka ustawienia, gwiazdka dodaje do ulubionych.
	 */
	private void card(Canvas c, final ModuleDef m, int[] r, int mx, int my, boolean mouseInGrid) {
		boolean on = modules.isOn(m.id), blocked = modules.isBlocked(m.id), hover = mouseInGrid && in(r, mx, my);
		final boolean open = page == Page.SETTINGS && m.id.equals(selected);
		int x = r[0], y = r[1], w = r[2], h = r[3];
		box(c, x, y, w, h, on ? hover ? CARD_ON_HOVER : CARD_ON : hover ? CARD_HOVER : CARD, open ? Theme.AM_HI : on ? Theme.AM_LO : LINE);
		int[] b = {x + 3, y + 3, w - 6, h - 24};
		preview(c, m, b, false);
		c.lift(0.1f); // przyciemnienie nad napisami podglądu
		if (!on) Shapes.round(c, b[0], b[1], b[2], b[3], rad(3), pixels, Theme.alpha(INSET, 0x80), 0);
		if (blocked) {
			String t = Shapes.ellipsize(c, Lang.t("menu.blocked_short"), b[2] - 22, false);
			c.text(t, b[0] + (b[2] - c.textWidth(t)) / 2, b[1] + b[3] - 11, Theme.MUTED, false);
		}
		c.font(Canvas.BOLD);
		c.text(Shapes.ellipsize(c, m.name, w - 38, false), x + 7, y + h - 15, on ? Theme.TEXT : Theme.MUTED, false);
		c.font(Canvas.UI);
		if (blocked) Shapes.icon(c, "lock", x + w - 18, y + h - 17, FAINT);
		else toggle(c, x + w - 26, y + h - 15, on);
		int[] gear = {x + w - 20, y + 4, 16, 16}, star = {gear[0] - 16, y + 4, 16, 16};
		boolean gearHover = mouseInGrid && in(gear, mx, my), starHover = mouseInGrid && in(star, mx, my), fav = modules.config().favourite(m.id);
		if (gearHover || open) Shapes.round(c, gear[0], gear[1], gear[2], gear[3], rad(3), pixels, Theme.EDGE2, 0);
		Shapes.icon(c, "settings-cog", gear[0] + 2, gear[1] + 2, gearHover || open ? Theme.TEXT : Theme.MUTED);
		if (fav || hover) Shapes.icon(c, fav ? "star" : "star-outline", star[0] + 2, star[1] + 2, fav ? Theme.WARN : starHover ? Theme.TEXT : Theme.MUTED);
		if (gearHover || starHover) {
			tip = gearHover ? Lang.t("menu.settings_of", m.name) : Lang.t(fav ? "menu.fav_remove" : "menu.fav_add");
			tipAt = new int[] {gear[0] - 20, gear[1] + gear[3] + 3};
		} else if (hover) hovered = m.id;
		c.lift(-0.1f);
		Runnable toggle = new Runnable() {
			@Override
			public void run() {
				if (!modules.isBlocked(m.id)) modules.toggle(m.id);
			}
		};
		gridHit("card:" + m.id, r, toggle);
		gridHit("pill:" + m.id, new int[] {x + w - 29, y + h - 20, 28, 19}, toggle);
		gridHit("gear:" + m.id, gear, new Runnable() {
			@Override
			public void run() {
				if (open) closeSettings();
				else openSettings(m.id);
			}
		});
		gridHit("fav:" + m.id, star, favourite(m.id));
	}

	private Runnable favourite(final String id) {
		return new Runnable() {
			@Override
			public void run() {
				modules.config().setFavourite(id, !modules.config().favourite(id));
				modules.config().save();
			}
		};
	}

	/**
	 * Podgląd modułu w ciemnej ramce b: element HUD z przykładową treścią (jak w edytorze HUD, czcionką gry), celownik
	 * albo duża ikona modułu.
	 */
	private void preview(Canvas c, ModuleDef m, int[] b, boolean big) {
		box(c, b[0], b[1], b[2], b[3], INSET, 0);
		int[] g = big ? null : layout.grid; // kafelek na brzegu siatki: wycinek nie wychodzi poza siatkę
		int sy1 = g == null ? b[1] + 1 : Math.max(b[1] + 1, g[1]), sy2 = g == null ? b[1] + b[3] - 1 : Math.min(b[1] + b[3] - 1, g[1] + g[3]);
		if (sy2 <= sy1) return;
		c.scissor(b[0] + 1, sy1, b[0] + b[2] - 1, sy2);
		boolean drawn = false;
		if ("custom_crosshair".equals(m.id)) {
			crosshair(c, m, b);
			drawn = true;
		} else if (m.hud && actions.gameInfo() != null) {
			c.font(Canvas.GAME);
			drawn = hud.preview(c, actions.gameInfo(), m, b[0] + 4, b[1] + 3, b[2] - 8, b[3] - 6, pixels);
			c.font(Canvas.UI);
		}
		if (!drawn) {
			int k = big ? 4 : 2, ox = b[0] + (b[2] - 12 * k) / 2, oy = b[1] + (b[3] - 12 * k) / 2;
			c.push(k, ox, oy);
			Shapes.icon(c, m.icon, ox, oy, modules.isOn(m.id) ? Theme.AM_HI : Theme.MUTED);
			c.pop();
		}
		c.unscissor();
	}

	/** Nagłówek rozmowy: strzałka powrotu i nick. */
	private void header(Canvas c, String title, int mx, int my) {
		int[] ct = layout.content, back = {ct[0], ct[1] - 2, 18, 18};
		boolean bh = in(back, mx, my);
		box(c, back[0], back[1], back[2], back[3], bh ? BOX_HOVER : BOX, bh ? Theme.AM : LINE);
		Shapes.icon(c, "arrow-left", back[0] + 3, back[1] + 3, Theme.TEXT);
		hits.add(new Hit("back", back, new Runnable() {
			@Override
			public void run() {
				page = Page.FRIENDS;
			}
		}));
		c.font(Canvas.BOLD);
		c.text(title, ct[0] + 24, ct[1] + 3, Theme.TEXT, false);
		c.font(Canvas.UI);
	}

	/** Przełącznik: zaokrąglona pigułka z kółkiem. */
	private void toggle(Canvas c, int x, int y, boolean on) {
		Shapes.round(c, x, y, 20, 10, rad(5), pixels, on ? Theme.AM : Theme.OFF, 0);
		Shapes.round(c, on ? x + 11 : x + 1, y + 1, 8, 8, rad(4), pixels, on ? WHITE : FAINT, 0);
	}

	/** Custom crosshair: celownik na środku ramki, powiększony (najwyżej ×2), zmienia się od razu z ustawieniami. */
	private void crosshair(Canvas c, ModuleDef m, int[] b) {
		ModuleState st = modules.state(m.id);
		int cx = b[0] + b[2] / 2, cy = b[1] + b[3] / 2;
		int color = ((Setting.ColorSetting) m.setting("color")).get(st);
		java.util.List<int[]> rects = pl.mibclient.mod.core.modules.CrosshairShape.rects(((Setting.ChoiceSetting) m.setting("shape")).get(st),
				((Setting.IntSetting) m.setting("size")).get(st), ((Setting.IntSetting) m.setting("thickness")).get(st),
				((Setting.IntSetting) m.setting("gap")).get(st), ((Setting.BoolSetting) m.setting("dot")).get(st),
				((Setting.BoolSetting) m.setting("outline")).get(st));
		int ext = 1;
		for (int[] r : rects) ext = Math.max(ext, Math.max(Math.max(-r[0], r[2]), Math.max(-r[1], r[3])));
		float k = Math.min(2f, (Math.min(b[2], b[3]) / 2f - 4) / ext);
		c.push(k, cx, cy);
		for (int[] r : rects) c.fill(cx + r[0], cy + r[1], cx + r[2], cy + r[3], r[4] == 1 ? 0xFF000000 : color);
		c.pop();
	}

	/** Wysokość wiersza ustawienia w szerokości w: kontrolka, która nie mieści się obok nazwy, jest pod nią. */
	private static int rowH(Canvas c, Setting<?> s, int w) {
		int lab = c.textWidth(s.label());
		if (s instanceof BoolSetting) return 18 + 10 * (Shapes.wrap(c, s.label(), w - 28, 4).length - 1);
		if (s instanceof IntSetting) return lab + 6 + SLIDER_W + 26 <= w ? 18 : 32;
		if (s instanceof ColorSetting) return lab + 6 + ColorSetting.PALETTE.length * 14 <= w ? 18 : 32;
		if (s instanceof ChoiceSetting) {
			int sw = segments(c, (ChoiceSetting) s);
			return sw > w || lab + 8 + sw <= w ? 18 : 34;
		}
		return 32;
	}

	private static final int SLIDER_W = 56;

	/** Szerokość wszystkich wartości wyboru obok siebie. */
	private static int segments(Canvas c, ChoiceSetting s) {
		int w = 2;
		for (String v : s.values) w += c.textWidth(s.valueLabel(v)) + 9;
		return w;
	}

	/** Czy wszystkie opcje modułu mają wartości domyślne (wtedy nie ma czego przywracać). */
	private static boolean defaults(ModuleDef m, ModuleState st) {
		for (Setting<?> s : m.settings) if (!s.def.equals(s.get(st))) return false;
		return true;
	}

	/**
	 * Ustawienia modułu w panelu po prawej, obok kafelków: nazwa, gwiazdka, przełącznik i krzyżyk, opis, duży podgląd,
	 * przewijana lista opcji i na dole „Ustaw na ekranie” (albo dodawanie punktu) i „Przywróć domyślne”.
	 */
	private void settings(Canvas c, int mx, int my) {
		final ModuleDef m = modules.def(selected);
		final ModuleState st = modules.state(m.id);
		final boolean blocked = modules.isBlocked(m.id);
		int[] d = layout.details;
		c.fill(d[0], d[1], d[0] + 1, d[1] + d[3] - 1, LINE);
		int left = d[0] + 10, right = d[0] + d[2] - 10, w = right - left, y = d[1] + 9;
		hits.add(new Hit("details", d, null));

		int[] back = {right - 13, y - 3, 18, 18};
		boolean bh = in(back, mx, my);
		if (bh) Shapes.round(c, back[0], back[1], back[2], back[3], rad(3), pixels, Theme.EDGE2, 0);
		Shapes.icon(c, "close", back[0] + 3, back[1] + 3, bh ? Theme.TEXT : Theme.MUTED);
		hits.add(new Hit("back", back, new Runnable() {
			@Override
			public void run() {
				closeSettings();
			}
		}));
		int tx = back[0] - 25;
		if (blocked) Shapes.icon(c, "lock", tx + 4, y, FAINT);
		else {
			toggle(c, tx, y + 1, modules.isOn(m.id));
			hits.add(new Hit("toggle", new int[] {tx - 2, y - 3, 24, 18}, new Runnable() {
				@Override
				public void run() {
					modules.toggle(m.id);
				}
			}));
		}
		c.font(Canvas.BOLD);
		int room = tx - 20 - left;
		float k = c.textWidth(m.name) * 1.25f <= room ? 1.25f : 1f;
		String name = Shapes.ellipsize(c, m.name, (int) (room / k), false);
		int nw = Math.round(c.textWidth(name) * k), ny = k > 1 ? y + 1 : y + 2;
		c.push(k, left, ny);
		c.text(name, left, ny, Theme.TEXT, false);
		c.pop();
		c.font(Canvas.UI);
		int[] star = {left + nw + 3, y - 2, 16, 16};
		boolean fav = modules.config().favourite(m.id);
		Shapes.icon(c, fav ? "star" : "star-outline", star[0] + 2, star[1] + 2, fav ? Theme.WARN : in(star, mx, my) ? Theme.TEXT : Theme.MUTED);
		hits.add(new Hit("fav", star, favourite(m.id)));
		y += 18;
		if (blocked) for (String l : Shapes.wrap(c, Lang.t("menu.blocked"), w, 2)) {
			c.text(l, left, y, Theme.BAD, false);
			y += 10;
		}
		for (String l : Shapes.wrap(c, m.desc(), w, 3)) {
			c.text(l, left, y, Theme.MUTED, false);
			y += 10;
		}
		y += 4;
		int ph = d[3] < 220 ? 34 : 60;
		preview(c, m, new int[] {left, y, w, ph}, true);
		y += ph + 6;

		// dół: przyciski (obok siebie, gdy się mieszczą) i nad nimi podpowiedź
		final boolean wp = "waypoints".equals(m.id);
		final String world = wp ? actions.worldKey() : null, dim = wp ? actions.dimension() : null;
		final List<Waypoints.Point> points = world == null ? java.util.Collections.<Waypoints.Point>emptyList() : Waypoints.in(st, world, dim);
		int bottom = d[1] + d[3] - 9;
		String main = m.hud ? Lang.t("menu.place") : wp && world != null ? Lang.t("wp.add") : null;
		boolean def = defaults(m, st);
		if (!def) undo = null;
		String reset = !def ? Lang.t("menu.reset") : undo != null ? Lang.t("menu.undo") : null;
		int mw = main == null ? 0 : c.textWidth(main) + 27, rw = reset == null ? 0 : c.textWidth(reset) + 12;
		boolean side = main == null || reset == null || mw + 4 + rw <= w;
		if (reset != null) {
			int[] b = {side && main != null ? left + mw + 4 : left, bottom - 18, side ? Math.min(rw, w) : w, 18};
			button(c, b, null, reset, false, in(b, mx, my));
			hits.add(new Hit("reset", b, new Runnable() {
				@Override
				public void run() {
					Map<String, Object> was = undo;
					Map<String, Object> now = new HashMap<String, Object>();
					for (Setting<?> s : m.settings) {
						now.put(s.key, st.option(s.key));
						st.setOption(s.key, was == null ? null : was.get(s.key));
					}
					undo = was == null ? now : null;
					editing = null;
					modules.touched(m.id);
				}
			}));
		}
		if (main != null) {
			int[] b = {left, side ? bottom - 18 : bottom - 40, side ? Math.min(mw, w) : w, 18};
			button(c, b, m.hud ? "move" : "flag", main, true, in(b, mx, my));
			hits.add(new Hit(m.hud ? "place" : "wp_add", b, new Runnable() {
				@Override
				public void run() {
					if (m.hud) {
						actions.openHudEditor(m.id);
						return;
					}
					int[] p = actions.playerBlockPos();
					if (p != null && Waypoints.add(st, world, dim, p[0], p[1], p[2], Lang.t("wp.name"))) modules.touched(m.id);
				}
			}));
		}
		if (main != null || reset != null) bottom -= side ? 24 : 46;
		boolean keyHint = "zoom".equals(m.id) || "perspective".equals(m.id);
		if (keyHint || wp && world == null) {
			String[] hint = Shapes.wrap(c, Lang.t(keyHint ? "menu.key_hint" : "wp.no_world"), w, 3);
			bottom -= hint.length * 10;
			for (int i = 0; i < hint.length; i++) c.text(hint[i], left, bottom + i * 10, FAINT, false);
			bottom -= 4;
		}

		int top = y, inner = w - 6, listH = 0;
		for (Setting<?> s : m.settings) listH += rowH(c, s, inner);
		if (wp) listH += (1 + Math.max(1, points.size())) * 18;
		maxSettingsScroll = Math.max(0, listH - (bottom - top));
		settingsScroll = Math.max(0, Math.min(maxSettingsScroll, settingsScroll));
		if (m.settings.isEmpty() && !wp) c.text(Lang.t("menu.no_options"), left, top + 5, FAINT, false);
		if (bottom <= top) return;
		c.scissor(left - 2, top, right + 2, bottom);
		int ry = top - settingsScroll;
		for (Setting<?> s : m.settings) {
			int rh = rowH(c, s, inner);
			if (ry + rh > top && ry < bottom) row(c, m, st, s, ry, rh, left, right, mx, my, ry >= top && ry + rh <= bottom);
			ry += rh;
		}
		if (wp) waypointRows(c, st, world, dim, points, ry, top, bottom, left, right, mx, my);
		c.unscissor();
		if (maxSettingsScroll > 0) scrollbar(c, right + 4, top, bottom - top, settingsScroll, maxSettingsScroll);
	}

	/** Waypoints: nagłówek i punkty tego świata (kolor, nazwa, współrzędne, usuwanie). */
	private void waypointRows(Canvas c, final ModuleState st, final String world, final String dim, List<Waypoints.Point> points, int y, int top,
			int bottom, int left, int right, int mx, int my) {
		if (world == null) return; // podpowiedź „Wejdź do świata” jest pod listą
		c.text(Lang.t("wp.title"), left + 3, y + 7, Theme.AM_HI, false);
		y += 18;
		if (points.isEmpty()) {
			c.text(Shapes.ellipsize(c, Lang.t("wp.none"), right - left - 6, false), left + 3, y + 5, FAINT, false);
			return;
		}
		for (int i = 0; i < points.size(); i++, y += 18) {
			if (y + 18 <= top || y >= bottom) continue;
			Waypoints.Point p = points.get(i);
			c.fill(left, y + 17, right, y + 18, ROW_LINE);
			Shapes.pixelRect(c, left + 6, y + 5, 8, 8, p.color);
			c.text(Shapes.ellipsize(c, p.name, (right - left) / 2 - 24, false), left + 20, y + 5, Theme.TEXT, false);
			String xyz = p.x + " " + p.y + " " + p.z;
			c.text(xyz, right - 26 - c.textWidth(xyz), y + 5, Theme.MUTED, false);
			final int[] del = {right - 20, y + 2, 14, 14};
			Shapes.icon(c, "close", del[0] + 1, del[1] + 1, in(del, mx, my) ? Theme.BAD : FAINT);
			final int index = i;
			if (y >= top && y + 18 <= bottom) hits.add(new Hit("wp_del:" + i, del, new Runnable() {
				@Override
				public void run() {
					Waypoints.remove(st, world, dim, index);
					modules.touched("waypoints");
				}
			}));
		}
	}

	/**
	 * Wiersz ustawienia wysokości rh: nazwa z lewej i kontrolka z prawej, a w wąskiej kolumnie (rh = 32) suwak, kolory i pole
	 * tekstowe pod nazwą, na całą szerokość.
	 */
	private void row(Canvas c, final ModuleDef m, final ModuleState st, final Setting<?> s, int y, int rh, int left, int right, int mx, int my,
			boolean clickable) {
		// wiersz podświetlony pod myszą, cienka linia między wierszami, treść z wcięciem
		if (clickable && mx >= left && mx < right && my >= y && my < y + rh) Shapes.round(c, left, y, right - left, rh - 1, rad(2), pixels, BOX_HOVER, 0);
		c.fill(left, y + rh - 1, right, y + rh, ROW_LINE);
		int inset = 3;
		left += inset;
		right -= inset;
		boolean stacked = rh > 18;
		if (s instanceof BoolSetting) {
			final BoolSetting b = (BoolSetting) s;
			String[] lines = Shapes.wrap(c, s.label(), right - left - 28, 4);
			for (int i = 0; i < lines.length; i++) c.text(lines[i], left, y + 5 + i * 10, Theme.TEXT, false);
			toggle(c, right - 20, y + (rh - 10) / 2, b.get(st));
			if (clickable) hits.add(new Hit("setting:" + s.key, new int[] {left - inset, y, right - left + 2 * inset, rh}, new Runnable() {
				@Override
				public void run() {
					b.toggle(st);
					modules.touched(m.id);
				}
			}));
		} else if (s instanceof IntSetting) {
			final IntSetting is = (IntSetting) s;
			int v = is.get(st);
			String val = String.valueOf(v);
			label(c, s, left, y, right - left - (stacked ? c.textWidth(val) + 6 : SLIDER_W + 26));
			c.text(val, right - c.textWidth(val), y + 5, Theme.MUTED, false);
			final int tx = stacked ? left : right - 24 - SLIDER_W, tw = stacked ? right - left : SLIDER_W, ty = stacked ? y + 21 : y + 8;
			Shapes.round(c, tx, ty, tw, 2, rad(1), pixels, Theme.OFF, 0);
			int kx = tx + (int) Math.round((v - is.min) / (double) Math.max(1, is.max - is.min) * tw);
			if (kx > tx) Shapes.round(c, tx, ty, kx - tx, 2, rad(1), pixels, Theme.AM, 0);
			Shapes.round(c, kx - 4, ty - 3, 8, 8, rad(4), pixels, Theme.AM, 0);
			if (clickable) hits.add(new Hit("setting:" + s.key, new int[] {tx - 3, ty - 8, tw + 6, 18}, new IntClick(is, st, m.id, tx, tw)));
		} else if (s instanceof ChoiceSetting) {
			final ChoiceSetting cs = (ChoiceSetting) s;
			int segW = segments(c, cs);
			if (segW <= right - left) { // wszystkie wartości obok siebie, obok nazwy albo pod nią
				label(c, s, left, y, stacked ? right - left : right - left - segW - 6);
				int sx = stacked ? left : right - segW, sy = stacked ? y + 15 : y + 1;
				Shapes.round(c, sx, sy, segW, 15, rad(4), pixels, Theme.VOID, 0);
				sx++;
				for (final String val : cs.values) {
					String t = cs.valueLabel(val);
					int[] r = {sx, sy + 1, c.textWidth(t) + 9, 13};
					boolean on = val.equals(cs.get(st)), hover = in(r, mx, my);
					if (on) Shapes.round(c, r[0], r[1], r[2], r[3], rad(3), pixels, Theme.EDGE2, 0);
					c.text(t, r[0] + 5, r[1] + 3, on || hover ? Theme.TEXT : Theme.MUTED, false);
					if (clickable) hits.add(new Hit("setting:" + s.key + ":" + val, r, new Runnable() {
						@Override
						public void run() {
							cs.set(st, val);
							modules.touched(m.id);
						}
					}));
					sx += r[2];
				}
				return;
			}
			String t = Shapes.ellipsize(c, cs.valueLabel(cs.get(st)), right - left - 46, false);
			int bw = c.textWidth(t) + 16;
			int[] r = {right - bw, y + 1, bw, 16};
			label(c, s, left, y, right - left - bw - 8);
			box(c, r[0], r[1], r[2], r[3], in(r, mx, my) ? BOX_HOVER : BOX, LINE);
			c.text(t, r[0] + 8, r[1] + 4, Theme.TEXT, false);
			if (clickable) hits.add(new Hit("setting:" + s.key, r, new Runnable() {
				@Override
				public void run() {
					cs.next(st);
					modules.touched(m.id);
				}
			}));
		} else if (s instanceof TextSetting) {
			final TextSetting ts = (TextSetting) s;
			label(c, s, left, y, right - left);
			boolean active = s.key.equals(editing) && m.id.equals(selected);
			final int[] r = {left, y + 15, right - left, 15};
			box(c, r[0], r[1], r[2], r[3], Theme.VOID, active ? Theme.AM : in(r, mx, my) ? Theme.AM_LO : Theme.EDGE2);
			String v = ts.get(st) + (active ? "_" : "");
			String shown = c.textWidth(v) > r[2] - 10 ? "…" + tail(c, v, r[2] - 16) : v;
			c.text(shown, r[0] + 5, r[1] + (r[3] - 8) / 2, v.isEmpty() ? FAINT : Theme.TEXT, false);
			if (clickable) hits.add(new Hit("setting:" + s.key, r, new Runnable() {
				@Override
				public void run() {
					editing = ts.key;
				}
			}));
		} else if (s instanceof ColorSetting) {
			final ColorSetting cs = (ColorSetting) s;
			int cur = cs.get(st);
			int[] pal = ColorSetting.PALETTE;
			label(c, s, left, y, stacked ? right - left : right - left - pal.length * 14 - 6);
			for (int i = 0; i < pal.length; i++) {
				final int color = pal[i];
				int x = stacked ? left + 2 + i * 14 : right - (pal.length - i) * 14 + 4, sy = stacked ? y + 16 : y + 2;
				if (color == cur) Shapes.pixelFrame(c, x - 2, sy, 14, 14, 1, WHITE);
				Shapes.pixelRect(c, x, sy + 2, 10, 10, color);
				if (clickable) hits.add(new Hit("setting:" + s.key + ":" + i, new int[] {x - 2, sy, 14, 14}, new Runnable() {
					@Override
					public void run() {
						cs.set(st, color);
						modules.touched(m.id);
					}
				}));
			}
		}
	}

	private static void label(Canvas c, Setting<?> s, int x, int y, int maxW) {
		c.text(Shapes.ellipsize(c, s.label(), Math.max(12, maxW), false), x, y + 5, Theme.TEXT, false);
	}

	/** Koniec tekstu mieszczący się w maxW (pole tekstowe pokazuje to, co się właśnie pisze). */
	private static String tail(Canvas c, String s, int maxW) {
		int i = 0;
		while (i < s.length() && c.textWidth(s.substring(i)) > maxW) i++;
		return s.substring(i);
	}

	/** Kliknięcie w suwak: wartość z miejsca kliknięcia (pozycja myszy znana dopiero przy kliknięciu). */
	private final class IntClick implements Runnable {
		final IntSetting s;
		final ModuleState st;
		final String id;
		final int tx, tw;
		double mx;

		IntClick(IntSetting s, ModuleState st, String id, int tx, int tw) {
			this.s = s;
			this.st = st;
			this.id = id;
			this.tx = tx;
			this.tw = tw;
		}

		@Override
		public void run() {
			double f = Math.max(0, Math.min(1, (mx - tx) / Math.max(1, tw)));
			s.set(st, (int) Math.round(s.min + f * (s.max - s.min)));
			modules.touched(id);
		}
	}

	private void accounts(Canvas c, int mx, int my) {
		int[] ct = layout.content;
		c.text(Lang.t("acc.hint"), ct[0], ct[1], Theme.MUTED, false);
		List<Account> list = actions.accounts();
		int y = ct[1] + 16;
		for (final Account a : list) {
			box(c, ct[0], y, ct[2], 20, BOX, a.active ? Theme.AM_LO : LINE);
			c.text(Shapes.ellipsize(c, a.name, ct[2] - 90, false), ct[0] + 8, y + 6, Theme.TEXT, false);
			if (a.active) {
				String t = Lang.t("acc.active");
				c.text(t, ct[0] + ct[2] - 8 - c.textWidth(t), y + 6, Theme.AM_HI, false);
			} else {
				String t = Lang.t("acc.switch");
				int[] b = {ct[0] + ct[2] - 4 - (c.textWidth(t) + 16), y + 2, c.textWidth(t) + 16, 16};
				button(c, b, null, t, true, in(b, mx, my));
				hits.add(new Hit("acc:" + a.id, b, new Runnable() {
					@Override
					public void run() {
						actions.switchAccount(a.id);
					}
				}));
			}
			y += 24;
		}
		String msg = actions.switchMessage();
		if (msg != null) for (String l : Shapes.wrap(c, msg, ct[2], 3)) {
			c.text(l, ct[0], y + 4, msg.equals(Lang.t("acc.working")) ? Theme.AM_HI : Theme.BAD, false);
			y += 10;
		}
	}

	/**
	 * Kosmetyki z profilu MiB: z lewej obracająca się postać gracza (przodem i tyłem), z prawej lista. Klik w przedmiot
	 * to przymiarka (widać ją na postaci, do zamknięcia menu), „Załóż” zakłada go naprawdę. Prezenty od MiB są na górze
	 * listy z przyciskiem „Odbierz”.
	 */
	private void cosmetics(Canvas c, int mx, int my) {
		int[] ct = layout.content;
		Cosmetics cs = actions.cosmetics();
		int y = ct[1] + 16;
		if (cs == null || !cs.loggedIn || cs.items.isEmpty() && cs.gifts.isEmpty()) {
			int ty = ct[1];
			for (String l : Shapes.wrap(c, Lang.t(cs == null || !cs.loggedIn ? "cos.login" : "cos.empty"), ct[2], 3)) {
				c.text(l, ct[0], ty, Theme.MUTED, false);
				ty += 10;
			}
			return;
		}
		c.text(Lang.t("cos.hint"), ct[0], ct[1], Theme.MUTED, false);
		String msg = actions.cosmeticMessage();
		y = petRows(c, cs, ct, y, mx, my);
		int top = y, bottom = ct[1] + ct[3] - (msg != null ? 22 : 0);
		// podgląd postaci: obrót 50° na sekundę, więc co kilka sekund widać pelerynę i skrzydła z tyłu
		int pw = ct[2] >= 300 ? 84 : 0, lx = ct[0] + (pw > 0 ? pw + 8 : 0), lw = ct[2] - (lx - ct[0]);
		if (pw > 0) {
			box(c, ct[0], top, pw, bottom - top, BOX, LINE);
			int size = Math.max(20, Math.min(pw * 2 / 5, (bottom - top) * 2 / 7));
			c.playerTurned(ct[0] + 2, top + 2, ct[0] + pw - 2, bottom - 2, size, (System.currentTimeMillis() / 20) % 360);
		}
		// kategorie (od 0.40.0): Wszystko i rodzaje, które gracz ma, z liczbą przedmiotów
		List<String> kinds = new ArrayList<String>();
		for (String k : COS_KINDS) for (Cosmetics.Item it : cs.items) if (k.equals(kindOf(it))) {
			kinds.add(k);
			break;
		}
		if (cosKind != null && !kinds.contains(cosKind)) cosKind = null;
		int cx = lx, cy = top;
		for (int i = -1; i < kinds.size(); i++) {
			final String k = i < 0 ? null : kinds.get(i);
			int n = 0;
			for (Cosmetics.Item it : cs.items) if (k == null || k.equals(kindOf(it))) n++;
			String t = Lang.t(k == null ? "cos.kinds.all" : "cos.kinds." + k) + " " + n;
			int[] r = {cx, cy, c.textWidth(t) + 14, 16};
			if (r[0] + r[2] > lx + lw && cx > lx) {
				cx = lx;
				cy += 20;
				r[0] = cx;
				r[1] = cy;
			}
			boolean on = k == null ? cosKind == null : k.equals(cosKind), hover = in(r, mx, my);
			box(c, r[0], r[1], r[2], r[3], on ? ACCENT_BG : hover ? BOX_HOVER : BOX, on ? Theme.AM : hover ? Theme.EDGE2 : LINE);
			c.text(t, r[0] + 7, r[1] + 4, on ? WHITE : hover ? Theme.TEXT : Theme.MUTED, false);
			hits.add(new Hit("kind:" + (k == null ? "all" : k), r, new Runnable() {
				@Override
				public void run() {
					cosKind = k;
					cosScroll = 0;
				}
			}));
			cx += r[2] + 4;
		}
		// zestawy (od 0.47.3, zapisane w launcherze): klik zakłada cały strój
		if (!cs.outfits.isEmpty()) {
			cx = lx;
			cy += 20;
			String lab = Lang.t("cos.outfits");
			c.text(lab, cx, cy + 4, Theme.MUTED, false);
			cx += c.textWidth(lab) + 6;
			for (final Cosmetics.Outfit o : cs.outfits) {
				String t = Shapes.ellipsize(c, o.name, 96, false);
				int[] r = {cx, cy, c.textWidth(t) + 14, 16};
				if (r[0] + r[2] > lx + lw && cx > lx) {
					cx = lx;
					cy += 20;
					r[0] = cx;
					r[1] = cy;
				}
				boolean hover = in(r, mx, my);
				box(c, r[0], r[1], r[2], r[3], hover ? BOX_HOVER : BOX, hover ? Theme.AM : LINE);
				c.text(t, r[0] + 7, r[1] + 4, hover ? Theme.AM_HI : Theme.TEXT, false);
				hits.add(new Hit("outfit:" + o.id, r, new Runnable() {
					@Override
					public void run() {
						actions.wearOutfit(o.id);
					}
				}));
				cx += r[2] + 4;
			}
		}
		int listTop = cy + 22;
		// kafelki: peleryny na początku, potem reszta; tylko wybrany rodzaj
		List<Cosmetics.Item> items = new ArrayList<Cosmetics.Item>();
		for (Cosmetics.Item it : cs.items) if ("cape".equals(it.type) && (cosKind == null || cosKind.equals(kindOf(it)))) items.add(it);
		for (Cosmetics.Item it : cs.items) if (!"cape".equals(it.type) && (cosKind == null || cosKind.equals(kindOf(it)))) items.add(it);
		int cols = Math.max(1, (lw + TILE_GAP) / (TILE_W + TILE_GAP)), tw = (lw - TILE_GAP * (cols - 1)) / cols;
		int rows = (items.size() + cols - 1) / cols;
		int contentH = cs.gifts.size() * 24 + (rows == 0 ? 0 : rows * (TILE_H + TILE_GAP) - TILE_GAP);
		maxCosScroll = Math.max(0, contentH - (bottom - listTop));
		cosScroll = Math.max(0, Math.min(maxCosScroll, cosScroll));
		c.scissor(lx, listTop, lx + lw, bottom);
		y = listTop - cosScroll;
		for (final Cosmetics.Gift g : cs.gifts) {
			if (y + 20 > listTop && y < bottom) {
				box(c, lx, y, lw, 20, BOX, Theme.AM);
				Shapes.icon(c, "archive", lx + 6, y + 4, Theme.AM_HI);
				String t = Lang.t("cos.claim");
				int[] b = {lx + lw - 4 - (c.textWidth(t) + 16), y + 2, c.textWidth(t) + 16, 16};
				c.text(Shapes.ellipsize(c, Lang.t("cos.gift", g.name), b[0] - lx - 30, false), lx + 22, y + 6, Theme.AM_HI, false);
				button(c, b, null, t, true, in(b, mx, my));
				if (y >= listTop && y + 20 <= bottom) hits.add(new Hit("gift:" + g.id, b, new Runnable() {
					@Override
					public void run() {
						actions.claimGift(g.id);
					}
				}));
			}
			y += 24;
		}
		for (int i = 0; i < items.size(); i++) {
			int tx = lx + (i % cols) * (tw + TILE_GAP), ty = y + (i / cols) * (TILE_H + TILE_GAP);
			if (ty + TILE_H <= listTop || ty >= bottom) continue;
			tile(c, items.get(i), new int[] {tx, ty, tw, TILE_H}, ty >= listTop && ty + TILE_H <= bottom, mx, my);
		}
		c.unscissor();
		y = bottom + 2;
		if (msg != null) for (String l : Shapes.wrap(c, msg, ct[2], 2)) {
			c.text(l, ct[0], y, msg.equals(Lang.t("cos.working")) ? Theme.AM_HI : Theme.BAD, false);
			y += 10;
		}
	}

	/** Rodzaje kosmetyków w kolejności kategorii (od 0.40.0); nieznany rodzaj liczy się jako peleryna. */
	private static final String[] COS_KINDS = {"cape", "hat", "mask", "wings", "aura", "pet", "tail", "back"};
	/** Ikona zastępcza kafelka, gdy launcher nie dał jeszcze miniatury. */
	private static final String[][] COS_ICONS = {{"cape", "flag"}, {"hat", "crown"}, {"mask", "smile"}, {"wings", "feather"}, {"aura", "zap"},
			{"pet", "heart"}, {"tail", "move"}, {"back", "backpack"}};
	private static final int TILE_W = 84, TILE_H = 100, TILE_GAP = 6;
	/** Wybrana kategoria kosmetyków (null = wszystko). */
	private String cosKind;

	private static String kindOf(Cosmetics.Item it) {
		return java.util.Arrays.asList(COS_KINDS).contains(it.type) ? it.type : "cape";
	}

	/**
	 * Kafelek kosmetyku (od 0.40.0): miniatura z launchera (jak w sklepie launchera; bez niej ikona rodzaju), nazwa, stan
	 * (Założona / Przymierzasz albo rodzaj) i Załóż/Zdejmij. Klik w kafelek przymierza (gdy jest tekstura), w przycisk zakłada.
	 */
	private void tile(Canvas c, final Cosmetics.Item it, int[] r, boolean clickable, int mx, int my) {
		final boolean trying = it.id.equals(actions.tryingOn(it.type));
		boolean hover = clickable && in(r, mx, my);
		box(c, r[0], r[1], r[2], r[3], hover ? CARD_HOVER : CARD, it.equipped ? Theme.AM : trying ? Theme.AM_HI : hover ? Theme.EDGE2 : LINE);
		int ts = 48, ix = r[0] + (r[2] - ts) / 2, iy = r[1] + 5;
		box(c, ix, iy, ts, ts, INSET, 0);
		Object img = it.thumb == null ? null : actions.image("thumbs", it.thumb);
		if (img != null) c.image(img, ix, iy, ts, ts);
		else {
			String icon = "flag";
			for (String[] p : COS_ICONS) if (p[0].equals(kindOf(it))) icon = p[1];
			c.push(2, ix + 12, iy + 12);
			Shapes.icon(c, icon, ix + 12, iy + 12, it.equipped ? Theme.AM_HI : Theme.MUTED);
			c.pop();
		}
		String name = Shapes.ellipsize(c, it.name, r[2] - 8, false);
		c.text(name, r[0] + (r[2] - c.textWidth(name)) / 2, r[1] + 57, Theme.TEXT, false);
		String st = it.equipped ? Lang.t("cos.on") : trying ? Lang.t("cos.trying") : Lang.t("cos." + kindOf(it));
		st = Shapes.ellipsize(c, st, r[2] - 8, false);
		c.text(st, r[0] + (r[2] - c.textWidth(st)) / 2, r[1] + 67, it.equipped || trying ? Theme.AM_HI : FAINT, false);
		// przymiarka: cały kafelek (przycisk niżej ma pierwszeństwo, bo sprawdzany jest od końca)
		if (clickable && it.png != null && !it.equipped) hits.add(new Hit("try:" + it.id, r, new Runnable() {
			@Override
			public void run() {
				actions.tryOn(it.type, trying ? null : it.id);
			}
		}));
		String t = Lang.t(it.equipped ? "cos.unequip" : "cos.equip");
		int[] b = {r[0] + 5, r[1] + r[3] - 21, r[2] - 10, 16};
		button(c, b, null, t, !it.equipped, clickable && in(b, mx, my));
		if (clickable) hits.add(new Hit("cos:" + it.id, b, new Runnable() {
			@Override
			public void run() {
				if (trying) actions.tryOn(it.type, null);
				actions.equip(it.type, it.equipped ? null : it.id);
			}
		}));
	}

	/**
	 * Nad listą kosmetyków (od 0.34.0): przy założonym pecie jego tryb (lata, ramię, chodzi) i strona, a zawsze przełącznik
	 * „Pety innych graczy”. Zwraca y pod tymi wierszami.
	 */
	private int petRows(Canvas c, Cosmetics cs, int[] ct, int y, int mx, int my) {
		int x = ct[0], w = ct[2];
		if (cs.equipped("pet") != null) {
			box(c, x, y, w, 20, BOX, LINE);
			c.text(Lang.t("cos.pet"), x + 8, y + 6, Theme.TEXT, false);
			int bx = x + w - 4;
			final int mode = cs.petMode, side = cs.petSide;
			int[][] opts = {{1, -1}, {1, 1}, {0, Pets.WALK}, {0, Pets.SHOULDER}, {0, Pets.FLY}};
			for (int[] o : opts) {
				final boolean isSide = o[0] == 1;
				final int v = o[1];
				String t = Lang.t(isSide ? (v < 0 ? "cos.pet_right" : "cos.pet_left") : "cos.pet_" + Pets.modeName(v));
				int bw = c.textWidth(t) + 12;
				bx -= bw;
				int[] b = {bx, y + 2, bw, 16};
				boolean on = isSide ? side == v : mode == v;
				button(c, b, null, t, on, in(b, mx, my));
				hits.add(new Hit("pet:" + (isSide ? "side" : "mode") + v, b, new Runnable() {
					@Override
					public void run() {
						actions.setPet(isSide ? mode : v, isSide ? v : side);
					}
				}));
				bx -= isSide && v > 0 ? 10 : 3;
			}
			y += 24;
		}
		// dwa przełączniki w jednym wierszu: pety innych graczy i ruch peleryny i skrzydeł (od 1.2.0)
		box(c, x, y, w, 20, BOX, LINE);
		int half = w / 2;
		c.text(Shapes.ellipsize(c, Lang.t("cos.show_pets"), half - 40, false), x + 8, y + 6, Theme.TEXT, false);
		final boolean show = actions.showPets();
		toggle(c, x + half - 26, y + 5, show);
		hits.add(new Hit("pet:show", new int[] {x, y, half, 20}, new Runnable() {
			@Override
			public void run() {
				actions.setShowPets(!show);
			}
		}));
		c.fill(x + half, y + 4, x + half + 1, y + 16, LINE);
		c.text(Shapes.ellipsize(c, Lang.t("cos.motion"), w - half - 40, false), x + half + 8, y + 6, Theme.TEXT, false);
		final boolean motion = actions.cosMotion();
		toggle(c, x + w - 26, y + 5, motion);
		hits.add(new Hit("cos:motion", new int[] {x + half, y, w - half, 20}, new Runnable() {
			@Override
			public void run() {
				actions.setCosMotion(!motion);
			}
		}));
		return y + 26;
	}

	/** Znajomi: lista (najpierw w grze, potem w launcherze, offline), klik otwiera rozmowę; licznik nowych wiadomości. */
	private void friends(Canvas c, int mx, int my) {
		int[] ct = layout.content;
		Friends fs = actions.friends();
		if (fs == null || !fs.loggedIn || fs.list.isEmpty()) {
			int ty = ct[1];
			for (String l : Shapes.wrap(c, Lang.t(fs == null || !fs.loggedIn ? "friends.login" : "friends.empty"), ct[2], 3)) {
				c.text(l, ct[0], ty, Theme.MUTED, false);
				ty += 10;
			}
			return;
		}
		c.text(Lang.t("friends.hint"), ct[0], ct[1], Theme.MUTED, false);
		List<Friends.Friend> list = new ArrayList<Friends.Friend>(fs.list);
		Collections.sort(list, new Comparator<Friends.Friend>() {
			@Override
			public int compare(Friends.Friend a, Friends.Friend b) {
				int d = rank(a) - rank(b);
				return d != 0 ? d : a.nick.compareToIgnoreCase(b.nick);
			}
		});
		int top = ct[1] + 16, bottom = ct[1] + ct[3];
		maxFriendsScroll = Math.max(0, list.size() * 24 - 4 - (bottom - top));
		friendsScroll = Math.max(0, Math.min(maxFriendsScroll, friendsScroll));
		c.scissor(ct[0], top, ct[0] + ct[2], bottom);
		int y = top - friendsScroll;
		for (final Friends.Friend f : list) {
			if (y + 20 <= top || y >= bottom) {
				y += 24;
				continue;
			}
			final int[] r = {ct[0], y, ct[2], 20};
			boolean clickable = y >= top && y + 20 <= bottom, hover = clickable && in(r, mx, my);
			box(c, r[0], y, r[2], 20, hover ? BOX_HOVER : BOX, f.unread > 0 ? Theme.AM : hover ? Theme.EDGE2 : LINE);
			// party (od 0.38.0): ikonka grupy zamiast kropki statusu, członkowie zamiast statusu; od 0.40.0 główka skina
			// znajomego z kropką statusu w rogu (bez konta Minecraft albo zanim launcher ją pobierze — sama kropka)
			int dot = "game".equals(f.status) ? Theme.GOOD : "launcher".equals(f.status) ? Theme.AM : Theme.OFF;
			Object head = f.party ? null : actions.image("heads", f.headFile());
			if (f.party) Shapes.icon(c, "users", r[0] + 4, y + 4, "game".equals(f.status) ? Theme.GOOD : Theme.AM_HI);
			else if (head != null) {
				c.image(head, r[0] + 3, y + 4, 12, 12);
				Shapes.round(c, r[0] + 11, y + 12, 6, 6, rad(3), pixels, dot, Theme.alpha(Theme.SLAB, 0xFF));
			} else Shapes.round(c, r[0] + 7, y + 7, 6, 6, rad(3), pixels, dot, 0);
			String right = f.unread > 0 ? Lang.t("friends.new", f.unread) : null;
			int rw = right != null ? c.textWidth(right) + 12 : 16;
			String nick = Shapes.ellipsize(c, f.nick, Math.min(110, r[2] / 3), false);
			c.text(nick, r[0] + 19, y + 6, f.party ? Theme.AM_HI : Theme.TEXT, false);
			int sx = r[0] + 19 + c.textWidth(nick) + 10;
			c.text(Shapes.ellipsize(c, f.statusText(), r[0] + r[2] - rw - 8 - sx, false), sx, y + 6, f.party ? Theme.TEXT : "game".equals(f.status) ? Theme.GOOD : FAINT, false);
			if (right != null) c.text(right, r[0] + r[2] - 8 - c.textWidth(right), y + 6, Theme.AM_HI, false);
			else Shapes.icon(c, "message", r[0] + r[2] - 16, y + 4, hover ? Theme.AM_HI : FAINT);
			if (clickable) hits.add(new Hit("friend:" + f.id, r, new Runnable() {
				@Override
				public void run() {
					openChat(f.id);
				}
			}));
			y += 24;
		}
		c.unscissor();
	}

	private static int rank(Friends.Friend f) {
		return f.party ? -1 : f.unread > 0 ? 0 : "game".equals(f.status) ? 1 : "launcher".equals(f.status) ? 2 : 3;
	}

	/**
	 * Rozmowa: wiadomości jak w launcherze (moje z prawej na fiolecie, znajomego z lewej), najnowsze na dole, przewijane
	 * kółkiem; na dole pole do pisania (Enter wysyła) i przycisk „Wyślij”.
	 */
	private void chat(Canvas c, int mx, int my) {
		int[] ct = layout.content;
		Friends fs = actions.friends();
		Friends.Friend f = fs == null ? null : fs.get(chatWith);
		if (f == null) { // już nie znajomy albo wylogowany: wraca lista
			page = Page.FRIENDS;
			friends(c, mx, my);
			return;
		}
		header(c, Shapes.ellipsize(c, f.nick, ct[2] / 2 - 30, false), mx, my);
		String st = Shapes.ellipsize(c, f.statusText(), ct[2] / 2, false);
		c.text(st, ct[0] + ct[2] - c.textWidth(st), ct[1] + 4, f.party ? Theme.TEXT : "game".equals(f.status) ? Theme.GOOD : FAINT, false);
		Friends.Chat ch = actions.chat(f.id);
		String err = actions.chatMessage();
		int inputY = ct[1] + ct[3] - 16, top = ct[1] + 22, bottom = inputY - (err != null ? 14 : 4);
		box(c, ct[0], top, ct[2], bottom - top, BOX, LINE);
		int lh = c.lineHeight() + 1, bw = Math.max(60, ct[2] * 3 / 4);
		if (ch == null || ch.messages.isEmpty()) {
			String t = ch == null ? Lang.t("chat.loading") : f.party ? Lang.t("friends.party.hint") : Lang.t("chat.empty", f.nick);
			c.text(Shapes.ellipsize(c, t, ct[2] - 12, false), ct[0] + (ct[2] - Math.min(ct[2] - 12, c.textWidth(t))) / 2, (top + bottom) / 2 - 4, Theme.MUTED, false);
		} else {
			int lastMine = -1;
			for (int i = 0; i < ch.messages.size(); i++) if (ch.messages.get(i).mine && !ch.messages.get(i).pending) lastMine = i;
			List<List<String>> lines = new ArrayList<List<String>>();
			int total = 0;
			for (int i = 0; i < ch.messages.size(); i++) {
				List<String> l = Shapes.wrapAll(c, ch.messages.get(i).body, bw - 12);
				lines.add(l);
				total += l.size() * lh + 6 + 4 + (i == lastMine && ch.messages.get(i).read ? 10 : 0);
			}
			maxChatScroll = Math.max(0, total - (bottom - top - 8));
			chatScroll = Math.max(0, Math.min(maxChatScroll, chatScroll));
			c.scissor(ct[0] + 1, top + 1, ct[0] + ct[2] - 1, bottom - 1);
			int y = bottom - 4 + chatScroll;
			for (int i = ch.messages.size() - 1; i >= 0 && y > top; i--) {
				Friends.Message m = ch.messages.get(i);
				List<String> l = lines.get(i);
				if (i == lastMine && m.read) {
					y -= 10;
					String t = Lang.t("chat.read");
					c.text(t, ct[0] + ct[2] - 6 - c.textWidth(t), y, FAINT, false);
				}
				int w = 0;
				for (String s : l) w = Math.max(w, c.textWidth(s));
				int h = l.size() * lh + 6, x = m.mine ? ct[0] + ct[2] - 6 - (w + 12) : ct[0] + 6;
				y -= h;
				if (y + h > top) {
					if (m.mine) {
						Shapes.round(c, x, y, w + 12, h, rad(4), pixels, m.pending ? Theme.OFF : Theme.AM_LO, 0);
					} else box(c, x, y, w + 12, h, BOX_HOVER, LINE);
					for (int k = 0; k < l.size(); k++) c.text(l.get(k), x + 6, y + 4 + k * lh, m.pending ? Theme.MUTED : m.mine ? WHITE : Theme.TEXT, false);
				}
				y -= 4;
			}
			c.unscissor();
		}
		if (err != null) c.text(Shapes.ellipsize(c, err, ct[2], false), ct[0], inputY - 12, Theme.BAD, false);
		String t = Lang.t("chat.send");
		int[] sb = {ct[0] + ct[2] - (c.textWidth(t) + 16), inputY, c.textWidth(t) + 16, 16};
		int[] field = {ct[0], inputY, sb[0] - 6 - ct[0], 16};
		box(c, field[0], field[1], field[2], field[3], BOX_HOVER, Theme.AM);
		String shown = draft.isEmpty() ? Lang.t("chat.placeholder") : draft + "_";
		if (!draft.isEmpty() && c.textWidth(shown) > field[2] - 10) shown = "…" + tail(c, shown, field[2] - 16);
		c.text(Shapes.ellipsize(c, shown, field[2] - 10, false), field[0] + 5, field[1] + 4, draft.isEmpty() ? FAINT : Theme.TEXT, false);
		hits.add(new Hit("chat_input", field, null));
		button(c, sb, null, t, true, in(sb, mx, my));
		hits.add(new Hit("send", sb, new Runnable() {
			@Override
			public void run() {
				send();
			}
		}));
	}

	private void send() {
		String b = draft.trim();
		if (b.isEmpty() || chatWith == null) return;
		actions.sendMessage(chatWith, b);
		draft = "";
		chatScroll = 0;
	}

	// ===== Wejście =====

	public boolean mouseClicked(double x, double y, int button) {
		editing = null; // kliknięcie poza polem kończy pisanie (kliknięcie w pole włącza je znowu)
		for (int i = hits.size() - 1; i >= 0; i--) {
			Hit h = hits.get(i);
			if (!in(h.r, x, y)) continue;
			if (h.action == null) return true;
			if (button == 1 && h.name.startsWith("card:")) {
				openSettings(h.name.substring(5));
				return true;
			}
			if (button != 0) return true;
			if (h.action instanceof IntClick) ((IntClick) h.action).mx = x;
			h.action.run();
			return true;
		}
		return false;
	}

	/** Kółko myszy w punkcie (x, y) (MenuScreen); na każdej stronie przewija się jej lista. */
	public boolean mouseScrolled(double amount) {
		return mouseScrolled(-1, -1, amount);
	}

	public boolean mouseScrolled(double x, double y, double amount) {
		// kółko nad ustawieniami przewija opcje, obok — kafelki
		if (page == Page.SETTINGS && layout != null && (layout.grid == null || in(layout.details, x, y))) {
			settingsScroll = Math.max(0, Math.min(maxSettingsScroll, settingsScroll - (int) Math.round(amount * 18)));
			return true;
		}
		if (page == Page.COSMETICS) {
			cosScroll = Math.max(0, Math.min(maxCosScroll, cosScroll - (int) Math.round(amount * 24)));
			return true;
		}
		if (page == Page.FRIENDS) {
			friendsScroll = Math.max(0, Math.min(maxFriendsScroll, friendsScroll - (int) Math.round(amount * 24)));
			return true;
		}
		if (page == Page.CHAT) {
			chatScroll = Math.max(0, Math.min(maxChatScroll, chatScroll + (int) Math.round(amount * 20)));
			return true;
		}
		if (!modulesTab() || layout == null) return false;
		scroll = Math.max(0, Math.min(layout.maxScroll, scroll - (int) Math.round(amount * 24)));
		return true;
	}

	public boolean keyPressed(int key) {
		TextSetting ts = editedText();
		if (ts != null) {
			ModuleState st = modules.state(selected);
			if (key == KEY_BACKSPACE) {
				String v = ts.get(st);
				if (!v.isEmpty()) {
					ts.set(st, v.substring(0, v.length() - 1));
					modules.touched(selected);
				}
				return true;
			}
			if (key == KEY_ESCAPE || key == KEY_ENTER) {
				editing = null;
				return true;
			}
		}
		if (page == Page.CHAT) {
			if (key == KEY_BACKSPACE) {
				if (!draft.isEmpty()) draft = draft.substring(0, draft.length() - 1);
				return true;
			}
			if (key == KEY_ENTER) {
				send();
				return true;
			}
			if (key == KEY_ESCAPE) {
				page = Page.FRIENDS;
				return true;
			}
		}
		if (key == KEY_ESCAPE) {
			if (page == Page.GRID) return false;
			if (page == Page.SETTINGS) closeSettings();
			else page = Page.GRID;
			return true;
		}
		if (key == KEY_BACKSPACE && searchable() && !query.isEmpty()) {
			query = query.substring(0, query.length() - 1);
			scroll = 0;
			return true;
		}
		return false;
	}

	/** Czy gracz pisze w polu tekstowym (wtedy klawisze gry nie zamykają menu). */
	public boolean typing() {
		return editedText() != null || page == Page.CHAT;
	}

	/** Pole tekstowe, w którym właśnie się pisze (tylko na stronie ustawień jego modułu). */
	private TextSetting editedText() {
		if (editing == null || page != Page.SETTINGS || modules.def(selected) == null) return null;
		Setting<?> s = modules.def(selected).setting(editing);
		return s instanceof TextSetting ? (TextSetting) s : null;
	}

	public boolean charTyped(char ch) {
		TextSetting ts = editedText();
		if (ts != null) {
			if (ch < 32 || ch == 127) return true;
			ModuleState st = modules.state(selected);
			String v = ts.get(st);
			if (v.length() < ts.maxLength) {
				ts.set(st, v + ch);
				modules.touched(selected);
			}
			return true;
		}
		if (page == Page.CHAT) {
			if (ch >= 32 && ch != 127 && ch != '\u00a7' && draft.length() < (Friends.PARTY.equals(chatWith) ? Friends.MAX_PARTY_MESSAGE : Friends.MAX_MESSAGE)) draft += ch;
			return true;
		}
		if (!searchable() || ch < 32 || ch == 127 || query.length() >= 32) return false;
		query += ch;
		scroll = 0;
		return true;
	}

	/** Pisanie trafia do wyszukiwarki na całej zakładce modułów (poza polem tekstowym ustawień). */
	private boolean searchable() {
		return modulesTab();
	}

	/** Czyści wyszukiwarkę (np. przy ponownym otwarciu menu). */
	public void clearQuery() {
		query = "";
		scroll = 0;
	}

}
