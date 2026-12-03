package pl.mibclient.mod.core;

/**
 * Ruch kosmetyków (od 1.2.0): falowanie peleryny zależne od biegu i wiatru (deszcz, burza) i machanie skrzydłami przy skoku
 * i spadaniu. Funkcje czasu bez stanu — Fabric (wszystkie wersje) i Forge liczą to samo; przełącznik „Ruch peleryny i skrzydeł”
 * w menu Kosmetyki (Config.cosMotion).
 */
public final class Motion {
	private Motion() {
	}

	/** Wiatr: 0 pogodnie, 1 deszcz albo śnieg, 2 burza. */
	public static int wind(boolean rain, boolean thunder) {
		return thunder ? 2 : rain ? 1 : 0;
	}

	/**
	 * Dodatkowe odchylenie peleryny od pleców w stopniach w chwili t (sekundy): speed — prędkość pozioma w blokach na tick
	 * (chód ok. 0,22, bieg ok. 0,28), wind z wind(), seed — liczba gracza (każdy faluje trochę inaczej). Zawsze ≥ 0
	 * (peleryna nie wchodzi w plecy), przy biegu i wietrze szybciej i mocniej.
	 */
	public static float cape(double t, double speed, int wind, int seed) {
		double run = Math.max(0, Math.min(1, speed / 0.28)), w = Math.max(0, Math.min(2, wind));
		double phase = ((seed & 1023) / 1023.0) * 2 * Math.PI;
		double amp = 2.0 + 4.0 * run + 2.5 * w, hz = 0.6 + 1.1 * run + 0.4 * w;
		double wave = Math.sin(2 * Math.PI * hz * t + phase) + 0.35 * Math.sin(2 * Math.PI * hz * 2.3 * t + phase * 1.7);
		return (float) Math.max(0, amp * (0.75 + 0.55 * wave));
	}

	/**
	 * Skrzydła jak elytra (od 1.2.0) przy skoku i spadaniu: rozłożenie 0 (złożone jak zwykle) … 1 (rozłożone jak w locie),
	 * machanie 2,6 razy na sekundę; na ziemi albo w locie na elytrze NaN (zostaje zwykły ruch gry).
	 */
	public static float wingSpread(double t, boolean air, int seed) {
		if (!air) return Float.NaN;
		double phase = ((seed & 1023) / 1023.0) * 2 * Math.PI;
		return (float) (0.5 + 0.5 * Math.sin(2 * Math.PI * 2.6 * t + phase));
	}

	/** Kąty skrzydła elytry {xRot, zRot} dla rozłożenia s (0 — złożone jak w grze, 1 — jak przy szybowaniu). */
	public static float[] elytraWing(float s) {
		double x = 0.2617994 + (0.3490659 - 0.2617994) * s, z = -0.2617994 + (-Math.PI / 2 + 0.2617994) * s;
		return new float[] {(float) x, (float) z};
	}

	/** Skrzydła wróżki: odchylenie (yRot) w chwili t — na ziemi powoli (jak w launcherze), w powietrzu szybko i szeroko. */
	public static float fairy(double t, boolean air) {
		return air ? (float) (0.8 + 0.45 * Math.sin(t * 13.0)) : (float) (0.8 + 0.22 * Math.sin(t * 4.2));
	}
}
