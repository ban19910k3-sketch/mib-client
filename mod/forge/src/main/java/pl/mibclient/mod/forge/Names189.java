package pl.mibclient.mod.forge;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.ThreadFactory;
import java.util.concurrent.atomic.AtomicInteger;
import net.minecraft.client.Minecraft;
import net.minecraft.client.entity.EntityPlayerSP;
import net.minecraft.entity.EntityLivingBase;
import net.minecraft.entity.player.EntityPlayer;
import net.minecraft.scoreboard.ScoreObjective;
import net.minecraft.scoreboard.Team;
import net.minecraftforge.client.event.RenderLivingEvent;
import net.minecraftforge.event.entity.player.PlayerEvent;
import net.minecraftforge.fml.common.eventhandler.SubscribeEvent;
import pl.mibclient.mod.core.Lang;
import pl.mibclient.mod.core.MibPlayers;
import pl.mibclient.mod.core.Setting;
import pl.mibclient.mod.core.modules.Labels;
import pl.mibclient.mod.core.modules.Tiers;

/**
 * Nicki nad głowami na 1.8.9 (jak Players.decorate w kopii Fabric): logo MiB (i ikonka party) przed nickiem graczy MiB,
 * zdrowie za nickiem (Player overlay), tier MCTiers (Tier tagger), Nick hider. Napis zmienia zdarzenie NameFormat
 * (odstęp na logo), a logo rysuje mod w tym odstępie po napisie gry; własny nick widać w trzeciej osobie.
 */
final class Names189 {
	/** Odstęp na logo MiB (12 px + przerwa) i na logo z ikonką party (12 + 9 px); spacja ma zawsze 4 px. */
	private static final String GAP = "    ", GAP_PARTY = "      ";

	private final Mib189 mib;
	private final Tier189 tiers = new Tier189();

	Names189(Mib189 mib) {
		this.mib = mib;
	}

	private boolean self(UUID id) {
		EntityPlayerSP p = Minecraft.getMinecraft().thePlayer;
		return p != null && p.getUniqueID().equals(id);
	}

	private MibPlayers.Entry entry(EntityPlayer p) {
		return mib.players.entryOf(p.getUniqueID(), p.getName());
	}

	private boolean isMib(EntityPlayer p) {
		return self(p.getUniqueID()) || entry(p) != null;
	}

	/** Napis nad głową gracza (tylko postacie w świecie gracza, nie te po stronie serwera w grze jednoosobowej). */
	@SubscribeEvent
	public void onName(PlayerEvent.NameFormat e) {
		EntityPlayer p = e.entityPlayer;
		if (p == null || p.worldObj == null || !p.worldObj.isRemote) return;
		String out = e.displayname;
		if (isMib(p)) {
			Mib189.hooks.add("badge");
			if (self(p.getUniqueID()) && mib.modules.isOn("nick_hider")) out = Lang.pl() ? "Ty" : "You";
			MibPlayers.Entry en = entry(p);
			out = (en != null && en.party ? GAP_PARTY : GAP) + out;
		}
		String hp = health(p);
		if (hp != null) out = out + hp;
		if (mib.modules.isOn("tier_tagger")) {
			String mode = ((Setting.ChoiceSetting) mib.modules.def("tier_tagger").setting("mode")).get(mib.modules.state("tier_tagger"));
			String t = tiers.tier(p.getUniqueID(), mode);
			if (t != null) {
				Mib189.hooks.add("tier");
				out = out + " " + Label189.code(Tiers.color(t)) + t + "§r";
			}
		}
		e.displayname = out;
	}

	/** Player overlay: „ ❤ 20” (i złote serca absorpcji) w kolorze zdrowia albo null. */
	private String health(EntityPlayer p) {
		Minecraft c = Minecraft.getMinecraft();
		if (!mib.modules.isOn("player_overlay") || c.thePlayer == null || p.isInvisible()) return null;
		int r = mib.intOpt("player_overlay", "radius");
		if (p != c.thePlayer && p.getDistanceSqToEntity(c.thePlayer) > (double) r * r) return null;
		Mib189.hooks.add("player_overlay");
		float hp = p.getHealth(), abs = p.getAbsorptionAmount();
		String out = " " + Label189.code(Labels.healthColor(hp, p.getMaxHealth())) + "❤ " + Labels.health(hp);
		if (abs > 0) out += " §6+" + Labels.health(abs);
		return out + "§r";
	}

	/** Co tick: gra pamięta napis, więc trzeba go policzyć od nowa (zdrowie, logo, tier). */
	void tick(Minecraft c) {
		if (c.theWorld == null) return;
		for (EntityPlayer p : c.theWorld.playerEntities) p.refreshDisplayName();
	}

	/** Logo MiB w odstępie przed nickiem (po napisie gry) i cały własny napis w trzeciej osobie. */
	@SubscribeEvent
	@SuppressWarnings("rawtypes")
	public void onSpecials(RenderLivingEvent.Specials.Post e) {
		if (!(e.entity instanceof EntityPlayer) || !Minecraft.isGuiEnabled()) return;
		EntityPlayer p = (EntityPlayer) e.entity;
		Minecraft c = Minecraft.getMinecraft();
		boolean own = p == c.getRenderManager().livingPlayer;
		if (own && (p != c.thePlayer || c.gameSettings.thirdPersonView == 0)) return;
		if (!own && !visible(c, p)) return;
		boolean sneaking = p.isSneaking();
		float f = sneaking ? 32f : 64f;
		double d = own ? 0 : p.getDistanceSqToEntity(c.getRenderManager().livingPlayer);
		if (d >= f * f) return;
		String s = p.getDisplayName().getFormattedText();
		double y = e.y - (p.isChild() ? p.height / 2.0 : 0);
		if (!sneaking && d < 100) {
			ScoreObjective o = p.getWorldScoreboard().getObjectiveInDisplaySlot(2);
			if (o != null) y += c.fontRendererObj.FONT_HEIGHT * 1.15f * Label189.SCALE;
		}
		float top = p.height + 0.5f;
		if (own) {
			Mib189.hooks.add("own_name");
			Label189.draw(s, e.x, y, e.z, top, sneaking, null);
		}
		int at = s.indexOf(GAP);
		if (at < 0 || !isMib(p)) return;
		MibPlayers.Entry en = entry(p);
		Object[] icons = en != null && en.party ? new Object[] {Label189.BADGE, 12, Label189.PARTY, 9} : new Object[] {Label189.BADGE, 12};
		int left = -c.fontRendererObj.getStringWidth(s) / 2 + c.fontRendererObj.getStringWidth(s.substring(0, at));
		Label189.iconsAt(e.x, y, e.z, top, sneaking, left, icons);
		Mib189.hooks.add("badge_drawn");
		if (icons.length > 2) Mib189.hooks.add("party_badge");
	}

	/** Czy gra pokazuje nick tego gracza (RendererLivingEntity.canRenderName dla graczy). */
	private static boolean visible(Minecraft c, EntityLivingBase p) {
		EntityPlayerSP me = c.thePlayer;
		if (me == null || p.isInvisibleToPlayer(me) || p.riddenByEntity != null) return false;
		Team team = p.getTeam(), mine = me.getTeam();
		if (team != null) {
			Team.EnumVisible v = team.getNameTagVisibility();
			if (v == Team.EnumVisible.NEVER) return false;
			if (v == Team.EnumVisible.HIDE_FOR_OTHER_TEAMS) return mine == null || team.isSameTeam(mine);
			if (v == Team.EnumVisible.HIDE_FOR_OWN_TEAM) return mine == null || !team.isSameTeam(mine);
		}
		return true;
	}

	/**
	 * Tier tagger na Javie 8 (jak TierCache w kopii Fabric): rankingi z API MCTiers w tle, najwyżej 3 naraz, każdy gracz
	 * raz na 30 minut, po błędzie po 5 minutach; tylko konta Microsoft (UUID w wersji 4).
	 */
	static final class Tier189 {
		private static final long TTL = 30 * 60000L, RETRY = 5 * 60000L;
		private final Map<UUID, String> json = new ConcurrentHashMap<UUID, String>();
		private final Map<UUID, Long> askedAt = new ConcurrentHashMap<UUID, Long>();
		private final Map<UUID, String[]> parsed = new ConcurrentHashMap<UUID, String[]>();
		private final AtomicInteger inFlight = new AtomicInteger();
		private final ExecutorService pool = Executors.newFixedThreadPool(3, new ThreadFactory() {
			@Override
			public Thread newThread(Runnable r) {
				Thread t = new Thread(r, "MiB tiers");
				t.setDaemon(true);
				return t;
			}
		});

		String tier(UUID id, String mode) {
			if (id == null || id.version() != 4) return null;
			String j = json.get(id);
			long now = System.currentTimeMillis();
			Long at = askedAt.get(id);
			if (at == null || now - at > (j == null ? RETRY : TTL)) fetch(id, now);
			if (j == null) return null;
			String[] p = parsed.get(id);
			if (p == null || !p[0].equals(mode)) {
				p = new String[] {mode, Tiers.tier(j, mode)};
				parsed.put(id, p);
			}
			return p[1];
		}

		private void fetch(final UUID id, long now) {
			if (inFlight.get() >= 3) return;
			askedAt.put(id, now);
			inFlight.incrementAndGet();
			pool.execute(new Runnable() {
				@Override
				public void run() {
					try {
						HttpURLConnection h = (HttpURLConnection) new URL(Tiers.API + id + "/rankings").openConnection();
						h.setConnectTimeout(6000);
						h.setReadTimeout(10000);
						h.setRequestProperty("User-Agent", "MiB-Client");
						int code = h.getResponseCode();
						if (code == 200) {
							InputStream in = h.getInputStream();
							ByteArrayOutputStream out = new ByteArrayOutputStream();
							byte[] buf = new byte[4096];
							for (int n; (n = in.read(buf)) > 0;) out.write(buf, 0, n);
							in.close();
							json.put(id, new String(out.toByteArray(), "UTF-8"));
						} else if (code == 404) json.put(id, "{}");
						parsed.remove(id);
					} catch (Exception e) {
						// spróbuje ponownie za 5 minut
					} finally {
						inFlight.decrementAndGet();
					}
				}
			});
		}
	}
}
