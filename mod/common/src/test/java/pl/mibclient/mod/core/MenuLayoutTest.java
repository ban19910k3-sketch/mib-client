package pl.mibclient.mod.core;

import static org.junit.jupiter.api.Assertions.*;

import org.junit.jupiter.api.Test;

class MenuLayoutTest {
	@Test
	void scaleFollowsWindow() {
		assertEquals(2, MenuLayout.scale(1920, 1080), "od 0.40.0 mniejsze menu na dużych ekranach");
		assertEquals(3, MenuLayout.scale(2560, 1440));
		assertEquals(2, MenuLayout.scale(1600, 900));
		assertEquals(2, MenuLayout.scale(1280, 720));
		assertEquals(1, MenuLayout.scale(854, 480));
		assertEquals(1, MenuLayout.scale(320, 240));
		assertEquals(5, MenuLayout.scale(7680, 4320));
	}

	@Test
	void normalWindowHasFourColumnsAndThreeNextToSettings() {
		MenuLayout l = MenuLayout.compute(640, 360, 16, 0);
		assertEquals(4, l.columns);
		assertEquals(620, l.panel[2]);
		for (int[] c : l.cards) assertTrue(c[0] >= l.grid[0] && c[0] + c[2] <= l.grid[0] + l.grid[2], "kafelek w poziomie w siatce");
		assertTrue(l.sidebar[0] + l.sidebar[2] < l.grid[0], "lewe menu obok siatki");
		assertTrue(l.grid[1] > l.top[1] + l.top[3], "siatka pod paskiem");
		assertTrue(l.search[0] + l.search[2] < l.close[0], "wyszukiwarka przed krzyżykiem");
		assertEquals(16, l.cards.size());
		assertNull(l.details);
		MenuLayout o = MenuLayout.compute(640, 360, new int[] {16}, 0, true, true);
		assertEquals(3, o.columns);
		assertTrue(o.grid[0] + o.grid[2] < o.details[0], "ustawienia obok siatki");
		assertEquals(o.panel[0] + o.panel[2], o.details[0] + o.details[2]);
	}

	@Test
	void groupsHaveHeadsAndStartInNewRows() {
		MenuLayout l = MenuLayout.compute(640, 360, new int[] {5, 0, 2}, 0, true, false);
		assertEquals(7, l.cards.size());
		assertEquals(3, l.heads.size());
		assertEquals(0, l.heads.get(1)[3], "pusta grupa bez nagłówka");
		assertEquals(l.grid[0], l.cards.get(5)[0], "nowa grupa od lewej");
		assertTrue(l.heads.get(2)[1] >= l.cards.get(4)[1] + MenuLayout.CARD_H);
		assertTrue(l.cards.get(5)[1] >= l.heads.get(2)[1] + MenuLayout.GROUP_H);
	}

	@Test
	void narrowWindowGivesWholeWidthToSettings() {
		MenuLayout l = MenuLayout.compute(320, 240, new int[] {16}, 0, true, true);
		assertNull(l.grid);
		assertEquals(l.sidebar[0] + l.sidebar[2], l.details[0]);
		assertTrue(l.cards.isEmpty());
	}

	@Test
	void bigWindowUsesUpToFiveColumns() {
		MenuLayout l = MenuLayout.compute(960, 540, 16, 0);
		assertEquals(MenuLayout.MAX_W, l.panel[2]);
		assertEquals(MenuLayout.MAX_H, l.panel[3]);
		assertEquals(5, l.columns);
	}

	@Test
	void otherTabsUseWholeWidth() {
		MenuLayout l = MenuLayout.compute(640, 360, new int[] {16}, 0, false, false);
		assertNull(l.sidebar);
		assertNull(l.grid);
		assertEquals(l.panel[0], l.main[0]);
		assertEquals(l.panel[2], l.main[2]);
		assertTrue(l.content[1] > l.top[1] + l.top[3]);
	}

	@Test
	void tinyWindowUsesFewerColumns() {
		MenuLayout l = MenuLayout.compute(320, 240, 16, 0);
		assertTrue(l.columns <= 2, "kolumny " + l.columns);
		assertTrue(l.maxScroll > 0);
		assertTrue(l.panel[0] >= 0 && l.panel[0] + l.panel[2] <= 320);
		assertTrue(l.panel[1] >= 0 && l.panel[1] + l.panel[3] <= 240);
	}

	@Test
	void scrollIsClampedAndMovesCards() {
		MenuLayout a = MenuLayout.compute(320, 240, 16, 0), b = MenuLayout.compute(320, 240, 16, 99999);
		assertEquals(a.maxScroll, b.scroll);
		assertEquals(a.cards.get(0)[1] - b.scroll, b.cards.get(0)[1]);
		assertEquals(0, MenuLayout.compute(320, 240, 16, -50).scroll);
	}

	@Test
	void sidebarItemsStayInsideColumn() {
		for (int[] w : new int[][] {{640, 360}, {960, 540}, {320, 240}}) {
			MenuLayout l = MenuLayout.compute(w[0], w[1], 16, 0);
			int[] cat = l.category(8), btn = l.sidebarButton();
			assertTrue(cat[1] + cat[3] <= btn[1], "pozycje nad przyciskiem w oknie " + w[0]);
			assertTrue(btn[1] + btn[3] < l.sidebar[1] + l.sidebar[3]);
			assertTrue(l.category(1)[1] + l.category(1)[3] < l.category(2)[1], "miejsce na linię");
		}
	}
}
