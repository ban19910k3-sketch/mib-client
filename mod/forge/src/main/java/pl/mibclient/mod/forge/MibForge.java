package pl.mibclient.mod.forge;

import net.minecraftforge.common.MinecraftForge;
import net.minecraftforge.fml.common.FMLCommonHandler;
import net.minecraftforge.fml.common.Mod;
import net.minecraftforge.fml.common.event.FMLInitializationEvent;
import net.minecraftforge.fml.common.event.FMLServerStoppedEvent;
import net.minecraftforge.fml.common.event.FMLServerStoppingEvent;

/** Wejście moda MiB dla Forge 1.8.9 (tylko klient). Całość w Mib189. */
//#if MC >= 1.12
@Mod(modid = "mibclient", name = "MiB Client", version = "1.1.0", clientSideOnly = true, acceptedMinecraftVersions = "[1.12.2]")
//#else
@Mod(modid = "mibclient", name = "MiB Client", version = "1.1.0", clientSideOnly = true, acceptedMinecraftVersions = "[1.8.9]")
//#endif
public class MibForge {
	private Mib189 mib;

	@Mod.EventHandler
	public void init(FMLInitializationEvent e) {
		mib = new Mib189();
		// zdarzenia Forge i FML (tick, sieć) — na 1.8.9 to dwie szyny; na każdej działają tylko jej zdarzenia
		for (Object l : mib.listeners()) {
			MinecraftForge.EVENT_BUS.register(l);
			FMLCommonHandler.instance().bus().register(l);
		}
		Layers189.register(mib);
		Emotes189.install();
		Items189.install(mib);
		Hand189.install(mib);
		Theme189.register(mib);
		System.out.println("[MIB] mod MiB " + net.minecraftforge.common.ForgeVersion.mcVersion + " gotowy");
	}

	/** Backups: świat jednoosobowy, który się zamyka, i kopia po jego zamknięciu. */
	@Mod.EventHandler
	public void stopping(FMLServerStoppingEvent e) {
		if (mib != null) mib.world.serverStopping(net.minecraft.client.Minecraft.getMinecraft().getIntegratedServer());
	}

	@Mod.EventHandler
	public void stopped(FMLServerStoppedEvent e) {
		if (mib != null) mib.world.serverStopped();
	}
}
