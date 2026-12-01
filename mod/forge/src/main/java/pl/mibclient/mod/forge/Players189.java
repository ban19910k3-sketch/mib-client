package pl.mibclient.mod.forge;

import java.io.File;
import java.lang.reflect.Field;
import java.lang.reflect.Method;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.WeakHashMap;
import net.minecraft.client.Minecraft;
import net.minecraft.client.entity.AbstractClientPlayer;
import net.minecraft.client.multiplayer.ServerData;
import net.minecraft.client.network.NetworkPlayerInfo;
import net.minecraft.entity.player.EntityPlayer;
import net.minecraft.util.ResourceLocation;
import net.minecraftforge.fml.relauncher.ReflectionHelper;
import pl.mibclient.mod.core.MibPlayers;

/**
 * Gracze MiB na 1.8.9 (players.json od launchera, jak Players w kopii Fabric) i peleryny MiB: 1.8.9 rysuje pelerynę
 * z NetworkPlayerInfo.locationCape (pobranej ze skórki Mojanga), więc mod co tick wpisuje tam teksturę peleryny MiB,
 * a po jej zdjęciu przywraca pelerynę Mojanga.
 */
final class Players189 {
	/** NetworkPlayerInfo.locationCape (field_178862_f w grze, nazwa MCP w środowisku deweloperskim). */
	//#if MC >= 1.12
	/** Od 1.12 tekstury gracza (skórka, peleryna, elytra) są w mapie NetworkPlayerInfo.playerTextures. */
	private static final Field TEXTURES = ReflectionHelper.findField(NetworkPlayerInfo.class, "playerTextures", "field_187107_a");
	//#else
	private static final Field CAPE = ReflectionHelper.findField(NetworkPlayerInfo.class, "locationCape", "field_178862_f");
	//#endif
	/**
	 * AbstractClientPlayer.getPlayerInfo: postać pamięta swój wpis z listy graczy, a serwer przy wejściu wysyła go dwa razy —
	 * wtedy lista ma już nowszy wpis niż ten, z którego gra rysuje pelerynę.
	 */
	//#if MC >= 1.12
	private static final Method INFO = ReflectionHelper.findMethod(AbstractClientPlayer.class, "getPlayerInfo", "func_175155_b");
	//#else
	private static final Method INFO = ReflectionHelper.findMethod(AbstractClientPlayer.class, null, new String[] {"getPlayerInfo", "func_175155_b"});
	//#endif

	private final Mib189 mib;
	private MibPlayers list = MibPlayers.NONE;
	private final Map<String, ResourceLocation[]> capes = new HashMap<String, ResourceLocation[]>();
	private final Map<String, Long> capeStamps = new HashMap<String, Long>();
	private final Map<String, Long> capeMissingAt = new HashMap<String, Long>();
	/** Peleryna Mojanga sprzed wpisania peleryny MiB (do przywrócenia). */
	private final Map<NetworkPlayerInfo, ResourceLocation[]> original = new WeakHashMap<NetworkPlayerInfo, ResourceLocation[]>();
	private int ticks;

	Players189(Mib189 mib) {
		this.mib = mib;
	}

	void tick(Minecraft c) {
		applyCapes(c);
		if (mib.bridge == null || c.getNetHandler() == null) {
			list = MibPlayers.NONE;
			return;
		}
		ticks++;
		if (ticks % 40 == 0) list = mib.bridge.players();
		if (ticks % 100 == 1) {
			List<MibPlayers.Seen> seen = new ArrayList<MibPlayers.Seen>();
			UUID self = c.thePlayer == null ? null : c.thePlayer.getUniqueID();
			for (NetworkPlayerInfo p : c.getNetHandler().getPlayerInfoMap()) {
				UUID id = p.getGameProfile().getId();
				if (id != null && !id.equals(self)) seen.add(new MibPlayers.Seen(id, p.getGameProfile().getName()));
			}
			mib.bridge.requestPlayers(MibPlayers.request(seen));
			ServerData sd = c.getCurrentServerData();
			mib.bridge.writeStatus(sd == null || c.isSingleplayer() ? null : sd.serverIP, System.currentTimeMillis());
		}
		if (ticks % 200 == 0) {
			for (String id : new ArrayList<String>(capes.keySet())) {
				File f = mib.bridge.capeFile(id);
				Long stamp = capeStamps.get(id);
				if (f == null || f.lastModified() != (stamp == null ? 0L : stamp)) {
					Mib189.release(capes.remove(id));
					capeStamps.remove(id);
				}
			}
		}
	}

	/** Peleryna MiB (klatka animacji na teraz) w informacjach o graczach widocznych w świecie. */
	private void applyCapes(Minecraft c) {
		if (c.theWorld == null) return;
		for (EntityPlayer e : c.theWorld.playerEntities) {
			if (!(e instanceof AbstractClientPlayer)) continue;
			ResourceLocation cape = mib.cosmeticFor((AbstractClientPlayer) e, "cape");
			NetworkPlayerInfo own = null;
			try {
				own = (NetworkPlayerInfo) INFO.invoke(e);
			} catch (Exception ex) {
				// bez dostępu: tylko wpis z listy graczy
			}
			NetworkPlayerInfo listed = Mib189.infoOf(e.getUniqueID());
			if (own != null) setCape(own, cape);
			if (listed != null && listed != own) setCape(listed, cape);
		}
	}

	private void setCape(NetworkPlayerInfo info, ResourceLocation cape) {
		try {
			//#if MC >= 1.12
			@SuppressWarnings("unchecked")
			Map<com.mojang.authlib.minecraft.MinecraftProfileTexture.Type, ResourceLocation> tex =
					(Map<com.mojang.authlib.minecraft.MinecraftProfileTexture.Type, ResourceLocation>) TEXTURES.get(info);
			com.mojang.authlib.minecraft.MinecraftProfileTexture.Type k = com.mojang.authlib.minecraft.MinecraftProfileTexture.Type.CAPE;
			ResourceLocation now = tex.get(k);
			if (cape != null) {
				if (!original.containsKey(info)) original.put(info, new ResourceLocation[] {now});
				if (!cape.equals(now)) tex.put(k, cape);
			} else if (original.containsKey(info)) {
				ResourceLocation was = original.remove(info)[0];
				if (was == null) tex.remove(k);
				else tex.put(k, was);
			}
			//#else
			ResourceLocation now = (ResourceLocation) CAPE.get(info);
			if (cape != null) {
				if (!original.containsKey(info)) original.put(info, new ResourceLocation[] {now});
				if (!cape.equals(now)) CAPE.set(info, cape);
			} else if (original.containsKey(info)) {
				CAPE.set(info, original.remove(info)[0]);
			}
			//#endif
		} catch (IllegalAccessException ex) {
			// pole bez dostępu: peleryna MiB się nie pokaże, gra działa dalej
		}
	}

	//#if MC >= 1.12
	/** Na czas r peleryna gracza sprzed peleryny MiB (elytra bez peleryny MiB, gdy gracz tego nie chce). */
	void withoutMibCape(AbstractClientPlayer p, Runnable r) {
		NetworkPlayerInfo info = null;
		try {
			info = (NetworkPlayerInfo) INFO.invoke(p);
		} catch (Exception ex) {
			// bez dostępu: rysowanie bez zmian
		}
		ResourceLocation[] was = info == null ? null : original.get(info);
		if (was == null) {
			r.run();
			return;
		}
		try {
			@SuppressWarnings("unchecked")
			Map<com.mojang.authlib.minecraft.MinecraftProfileTexture.Type, ResourceLocation> tex =
					(Map<com.mojang.authlib.minecraft.MinecraftProfileTexture.Type, ResourceLocation>) TEXTURES.get(info);
			com.mojang.authlib.minecraft.MinecraftProfileTexture.Type k = com.mojang.authlib.minecraft.MinecraftProfileTexture.Type.CAPE;
			ResourceLocation mibCape = tex.get(k);
			if (was[0] == null) tex.remove(k);
			else tex.put(k, was[0]);
			try {
				r.run();
			} finally {
				if (mibCape != null) tex.put(k, mibCape);
			}
		} catch (IllegalAccessException ex) {
			r.run();
		}
	}
	//#endif

	MibPlayers.Entry entryOf(UUID id, String name) {
		return list.find(id, name);
	}

	String cosmeticIdOf(UUID id, String name, String type) {
		MibPlayers.Entry e = list.find(id, name);
		return e == null ? null : e.cosmetic(type);
	}

	/** Kosmetyk innego gracza MiB danego typu (klatki tekstury z pliku od launchera) albo null. */
	ResourceLocation[] cosmeticOf(UUID id, String name, String type) {
		if (mib.bridge == null) return null;
		String cid = cosmeticIdOf(id, name, type);
		if (cid == null) return null;
		if (capes.containsKey(cid)) return capes.get(cid);
		long now = System.currentTimeMillis();
		Long missing = capeMissingAt.get(cid);
		if (missing != null && now - missing < 2000) return null;
		File f = mib.bridge.capeFile(cid);
		if (f == null) {
			capeMissingAt.put(cid, now);
			return null;
		}
		capeMissingAt.remove(cid);
		ResourceLocation[] t;
		try {
			t = Mib189.registerFrames("cape/p_" + cid, Files.readAllBytes(f.toPath()));
		} catch (Exception ex) {
			t = null;
		}
		capes.put(cid, t);
		capeStamps.put(cid, f.lastModified());
		return t;
	}

	void reset() {
		list = MibPlayers.NONE;
		ticks = 0;
	}
}
