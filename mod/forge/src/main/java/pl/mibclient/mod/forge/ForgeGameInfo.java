package pl.mibclient.mod.forge;

import java.lang.management.ManagementFactory;
import java.util.ArrayList;
import java.util.Calendar;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import net.minecraft.block.Block;
import net.minecraft.block.state.IBlockState;
import net.minecraft.client.Minecraft;
import net.minecraft.client.entity.EntityPlayerSP;
import net.minecraft.client.multiplayer.ServerData;
import net.minecraft.client.network.NetworkPlayerInfo;
import net.minecraft.client.resources.I18n;
import net.minecraft.client.resources.ResourcePackRepository;
import net.minecraft.entity.Entity;
import net.minecraft.entity.EntityLivingBase;
import net.minecraft.entity.SharedMonsterAttributes;
import net.minecraft.entity.passive.EntityHorse;
import net.minecraft.item.Item;
import net.minecraft.item.ItemStack;
import net.minecraft.potion.Potion;
import net.minecraft.potion.PotionEffect;
import net.minecraft.util.EnumChatFormatting;
import net.minecraft.util.MovingObjectPosition;
import pl.mibclient.mod.core.GameInfo;
import pl.mibclient.mod.core.modules.CombatTracker;
import pl.mibclient.mod.core.modules.CpsCounter;
import pl.mibclient.mod.core.modules.Meters;

/** Dane gry 1.8.9 dla HUD części wspólnej (te same co FabricGameInfo). */
public final class ForgeGameInfo implements GameInfo {
	private final Mib189 mib;
	private final long sessionStart;
	private double cpu = -1;
	private long cpuAt;

	ForgeGameInfo(Mib189 mib, long sessionStart) {
		this.mib = mib;
		this.sessionStart = sessionStart;
	}

	private static Minecraft mc() {
		return Minecraft.getMinecraft();
	}

	private static EntityPlayerSP player() {
		return mc().thePlayer;
	}

	@Override
	public int fps() {
		return Minecraft.getDebugFPS();
	}

	@Override
	public int ping() {
		Minecraft c = mc();
		if (c.getCurrentServerData() == null || c.getNetHandler() == null || c.thePlayer == null) return -1;
		NetworkPlayerInfo e = c.getNetHandler().getPlayerInfo(c.thePlayer.getUniqueID());
		return e == null ? -1 : e.getResponseTime();
	}

	@Override
	public double x() {
		return player() == null ? 0 : player().posX;
	}

	@Override
	public double y() {
		return player() == null ? 0 : player().getEntityBoundingBox().minY;
	}

	@Override
	public double z() {
		return player() == null ? 0 : player().posZ;
	}

	@Override
	public float yaw() {
		return player() == null ? 0 : player().rotationYaw;
	}

	@Override
	public String biome() {
		Minecraft c = mc();
		if (c.theWorld == null || c.thePlayer == null) return null;
		return c.theWorld.getBiomeGenForCoords(c.thePlayer.getPosition()).biomeName;
	}

	@Override
	public String serverAddress() {
		ServerData s = mc().getCurrentServerData();
		return s == null ? null : s.serverIP;
	}

	@Override
	public List<Effect> effects() {
		List<Effect> out = new ArrayList<Effect>();
		if (player() == null) return out;
		for (PotionEffect e : player().getActivePotionEffects()) {
			//#if MC >= 1.12
			Potion p = e.getPotion();
			if (p == null || !e.doesShowParticles() && !p.hasStatusIcon()) continue;
			//#else
			Potion p = Potion.potionTypes[e.getPotionID()];
			if (p == null || !e.getIsShowParticles() && !p.hasStatusIcon()) continue;
			//#endif
			out.add(new Effect(I18n.format(e.getEffectName()), e.getAmplifier(), e.getDuration(), false, p));
		}
		return out;
	}

	@Override
	public List<Gear> gear() {
		List<Gear> out = new ArrayList<Gear>();
		EntityPlayerSP p = player();
		if (p == null) return out;
		for (int i = 3; i >= 0; i--) add(out, p.inventory.armorInventory[i], false);
		add(out, p.getHeldItem(), true);
		return out;
	}

	private static void add(List<Gear> out, ItemStack s, boolean held) {
		if (s == null) return;
		out.add(new Gear(s, s.isItemStackDamageable() ? s.getMaxDamage() : 0, s.isItemStackDamageable() ? s.getItemDamage() : 0, held, id(s)));
	}

	private static String id(ItemStack s) {
		Object k = Item.itemRegistry.getNameForObject(s.getItem());
		return k == null ? "minecraft:air" : k.toString();
	}

	@Override
	public boolean key(Key k) {
		net.minecraft.client.settings.GameSettings o = mc().gameSettings;
		switch (k) {
			case FORWARD: return o.keyBindForward.isKeyDown();
			case BACK: return o.keyBindBack.isKeyDown();
			case LEFT: return o.keyBindLeft.isKeyDown();
			case RIGHT: return o.keyBindRight.isKeyDown();
			case JUMP: return o.keyBindJump.isKeyDown();
			case ATTACK: return o.keyBindAttack.isKeyDown();
			case USE: return o.keyBindUseItem.isKeyDown();
			default: return false;
		}
	}

	@Override
	public CpsCounter leftCps() {
		return mib.left;
	}

	@Override
	public CpsCounter rightCps() {
		return mib.right;
	}

	@Override
	public long nowMs() {
		return System.currentTimeMillis();
	}

	@Override
	public long sessionStartMs() {
		return sessionStart;
	}

	@Override
	public int[] localTime() {
		Calendar t = Calendar.getInstance();
		return new int[] {t.get(Calendar.HOUR_OF_DAY), t.get(Calendar.MINUTE), t.get(Calendar.SECOND)};
	}

	@Override
	public boolean sprintToggled() {
		return mib.sprintToggled();
	}

	@Override
	public boolean sneakToggled() {
		return mib.sneakToggled();
	}

	@Override
	public boolean sprinting() {
		return player() != null && player().isSprinting();
	}

	@Override
	public boolean sneaking() {
		return player() != null && player().isSneaking();
	}

	@Override
	public boolean hideHud() {
		return mc().gameSettings.hideGUI;
	}

	@Override
	public float health() {
		return player() == null ? 20 : player().getHealth();
	}

	@Override
	public float maxHealth() {
		return player() == null ? 20 : player().getMaxHealth();
	}

	@Override
	public float absorption() {
		return player() == null ? 0 : player().getAbsorptionAmount();
	}

	@Override
	public int armorValue() {
		return player() == null ? 0 : player().getTotalArmorValue();
	}

	//#if MC >= 1.12
	@Override
	public float attackStrength() {
		return player() == null ? 1f : player().getCooledAttackStrength(0f);
	}
	//#endif

	@Override
	public int food() {
		return player() == null ? 20 : player().getFoodStats().getFoodLevel();
	}

	@Override
	public float saturation() {
		return player() == null ? 5 : player().getFoodStats().getSaturationLevel();
	}

	@Override
	public List<Stack> inventory() {
		EntityPlayerSP p = player();
		if (p == null) return Collections.emptyList();
		Map<String, Stack> sum = new LinkedHashMap<String, Stack>();
		for (ItemStack s : p.inventory.mainInventory) {
			if (s == null) continue;
			String id = id(s);
			Stack old = sum.get(id);
			sum.put(id, new Stack(id, (old == null ? 0 : old.count) + s.stackSize, old == null ? s : old.stack));
		}
		return new ArrayList<Stack>(sum.values());
	}

	@Override
	public Target target() {
		Entity e = mc().pointedEntity;
		EntityLivingBase t = e instanceof EntityLivingBase ? (EntityLivingBase) e : mib.lastTarget();
		if (t == null || !t.isEntityAlive()) return null;
		return new Target(t.getEntityId(), t.getName(), t.getHealth(), t.getMaxHealth());
	}

	@Override
	public List<String> resourcePacks() {
		List<String> out = new ArrayList<String>();
		for (ResourcePackRepository.Entry p : mc().getResourcePackRepository().getRepositoryEntries()) {
			String name = EnumChatFormatting.getTextWithoutFormattingCodes(p.getResourcePackName());
			if (name != null && !name.isEmpty()) out.add(0, name.replaceAll("\\.zip$", ""));
		}
		return out;
	}

	@Override
	public double cpuLoad() {
		long now = System.currentTimeMillis();
		if (now - cpuAt > 1000) {
			cpuAt = now;
			try {
				cpu = ((com.sun.management.OperatingSystemMXBean) ManagementFactory.getOperatingSystemMXBean()).getProcessCpuLoad();
			} catch (RuntimeException | LinkageError e) {
				cpu = -1;
			}
		}
		return cpu;
	}

	@Override
	public CombatTracker combat() {
		return mib.combat;
	}

	@Override
	public Meters meters() {
		return mib.meters;
	}

	@Override
	public Looked lookedBlock() {
		Minecraft c = mc();
		MovingObjectPosition hit = c.objectMouseOver;
		if (c.theWorld == null || hit == null || hit.typeOfHit != MovingObjectPosition.MovingObjectType.BLOCK) return null;
		IBlockState state = c.theWorld.getBlockState(hit.getBlockPos());
		Block b = state.getBlock();
		Item item = Item.getItemFromBlock(b);
		ItemStack icon = item == null ? null : new ItemStack(item, 1, b.getMetaFromState(state));
		return new Looked(b.getLocalizedName(), icon);
	}

	@Override
	public double[] lastDeath() {
		return mib.lastDeath();
	}

	/** Koń pod graczem: prędkość w m/s, wysokość skoku w blokach i zdrowie. */
	@Override
	public double[] horse() {
		EntityPlayerSP p = player();
		Entity v = p == null ? null : p.ridingEntity;
		if (!(v instanceof EntityHorse)) return null;
		EntityHorse h = (EntityHorse) v;
		double js = h.getHorseJumpStrength();
		double jump = -0.1817584952 * js * js * js + 3.689713992 * js * js + 2.128599134 * js - 0.343930367;
		return new double[] {h.getEntityAttribute(SharedMonsterAttributes.movementSpeed).getAttributeValue() * 42.16, jump, h.getHealth(), h.getMaxHealth()};
	}
}
