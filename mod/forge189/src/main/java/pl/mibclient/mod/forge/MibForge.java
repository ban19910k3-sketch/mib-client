package pl.mibclient.mod.forge;

import net.minecraftforge.common.MinecraftForge;
import net.minecraftforge.fml.common.FMLCommonHandler;
import net.minecraftforge.fml.common.Mod;
import net.minecraftforge.fml.common.event.FMLInitializationEvent;

/** Wejście moda MiB dla Forge 1.8.9 (tylko klient). Całość w Mib189. */
@Mod(modid = "mibclient", name = "MiB Client", version = "1.1.0", clientSideOnly = true, acceptedMinecraftVersions = "[1.8.9]")
public class MibForge {
	@Mod.EventHandler
	public void init(FMLInitializationEvent e) {
		Mib189 mib = new Mib189();
		// zdarzenia Forge i FML (tick, sieć) — na 1.8.9 to dwie szyny; zapisanie drugi raz na tej samej nic nie zmienia
		MinecraftForge.EVENT_BUS.register(mib);
		FMLCommonHandler.instance().bus().register(mib);
		Layers189.register(mib);
		Theme189.register(mib);
		System.out.println("[MIB] mod MiB 1.8.9 gotowy");
	}
}
