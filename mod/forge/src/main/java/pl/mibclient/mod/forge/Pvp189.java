package pl.mibclient.mod.forge;

import io.netty.channel.ChannelHandlerContext;
import io.netty.channel.ChannelInboundHandlerAdapter;
import io.netty.channel.ChannelPipeline;
import java.lang.ref.WeakReference;
import net.minecraft.client.Minecraft;
import net.minecraft.client.audio.PositionedSoundRecord;
import net.minecraft.client.entity.EntityPlayerSP;
import net.minecraft.entity.Entity;
import net.minecraft.entity.EntityLivingBase;
import net.minecraft.network.NetworkManager;
import net.minecraft.network.play.server.S03PacketTimeUpdate;
import net.minecraft.util.AxisAlignedBB;
import net.minecraft.util.ResourceLocation;
import net.minecraft.util.Vec3;
import net.minecraftforge.event.entity.player.AttackEntityEvent;
import net.minecraftforge.fml.common.eventhandler.SubscribeEvent;

/**
 * PvP na 1.8.9 (jak Pvp w kopii Fabric): uderzenia z AttackEntityEvent (gra wysyła je też po stronie gracza), trafienia
 * i obrażenia celu oraz własne obrażenia co tick (hurtTime), TPS z pakietów czasu świata — mod wpina się w kanał
 * połączenia przed obsługę pakietów gry, więc nie zmienia jej kodu.
 */
final class Pvp189 {
	private final Mib189 mib;
	private int prevHurt;
	private WeakReference<EntityLivingBase> target = new WeakReference<EntityLivingBase>(null);
	private int targetPrevHurt;
	private float targetPrevHealth = -1;

	Pvp189(Mib189 mib) {
		this.mib = mib;
	}

	/** Uderzenie gracza: zasięg od oczu do najbliższego punktu ramki celu (zdarzenie przychodzi też z serwera w tej samej grze). */
	@SubscribeEvent
	public void onAttack(AttackEntityEvent e) {
		Minecraft c = Minecraft.getMinecraft();
		if (e.entityPlayer != c.thePlayer || e.target == null) return;
		Mib189.hooks.add("attack");
		Entity t = e.target;
		Vec3 eye = e.entityPlayer.getPositionEyes(1f);
		AxisAlignedBB b = t.getEntityBoundingBox();
		double dx = Math.max(0, Math.max(b.minX - eye.xCoord, eye.xCoord - b.maxX));
		double dy = Math.max(0, Math.max(b.minY - eye.yCoord, eye.yCoord - b.maxY));
		double dz = Math.max(0, Math.max(b.minZ - eye.zCoord, eye.zCoord - b.maxZ));
		mib.combat.onAttack(t.getEntityId(), Math.sqrt(dx * dx + dy * dy + dz * dz), System.currentTimeMillis());
		if (t instanceof EntityLivingBase) {
			EntityLivingBase le = (EntityLivingBase) t;
			target = new WeakReference<EntityLivingBase>(le);
			targetPrevHurt = le.hurtTime;
			targetPrevHealth = le.getHealth();
		}
	}

	/** TPS: pakiety czasu świata (serwer wysyła je co 20 swoich ticków) liczone w wątku gry. */
	void listen(NetworkManager manager) {
		try {
			ChannelPipeline p = manager.channel().pipeline();
			if (p.get("mib_tps") != null || p.get("packet_handler") == null) return;
			p.addBefore("packet_handler", "mib_tps", new ChannelInboundHandlerAdapter() {
				@Override
				public void channelRead(ChannelHandlerContext ctx, Object msg) throws Exception {
					//#if MC >= 1.12
					// totem nieśmiertelności zużyty przez istotę (zdarzenie 35 od serwera)
					if (msg instanceof net.minecraft.network.play.server.SPacketEntityStatus
							&& ((net.minecraft.network.play.server.SPacketEntityStatus) msg).getOpCode() == 35) {
						final net.minecraft.network.play.server.SPacketEntityStatus st = (net.minecraft.network.play.server.SPacketEntityStatus) msg;
						Minecraft.getMinecraft().addScheduledTask(new Runnable() {
							@Override
							public void run() {
								Minecraft c = Minecraft.getMinecraft();
								Entity en = c.theWorld == null ? null : st.getEntity(c.theWorld);
								if (en == null) return;
								Mib189.hooks.add("totem");
								mib.combat.onTotemPop(en.getName(), System.currentTimeMillis());
							}
						});
					}
					//#endif
					if (msg instanceof S03PacketTimeUpdate) {
						final long time = ((S03PacketTimeUpdate) msg).getTotalWorldTime();
						Minecraft.getMinecraft().addScheduledTask(new Runnable() {
							@Override
							public void run() {
								Mib189.hooks.add("tps");
								mib.meters.tps.onTime(time, System.currentTimeMillis());
							}
						});
					}
					super.channelRead(ctx, msg);
				}
			});
		} catch (Exception ex) {
			// bez TPS: gra działa dalej
		}
	}

	/** Ostatnio uderzona istota (do 5 s) albo null. */
	EntityLivingBase lastTarget() {
		EntityLivingBase t = target.get();
		return t != null && mib.combat.lastTarget(System.currentTimeMillis()) == t.getEntityId() ? t : null;
	}

	void tick(Minecraft c) {
		long now = System.currentTimeMillis();
		EntityPlayerSP p = c.thePlayer;
		if (p == null) return;
		// gra ustawia hurtTime na 10 przy otrzymaniu obrażeń i odlicza do zera
		if (p.hurtTime > prevHurt) mib.combat.onSelfHurt();
		prevHurt = p.hurtTime;
		EntityLivingBase t = target.get();
		if (t != null) {
			float hp = t.getHealth();
			if (t.hurtTime > targetPrevHurt) {
				float lost = targetPrevHealth >= 0 ? targetPrevHealth - hp : -1;
				if (mib.combat.onTargetHurt(t.getEntityId(), lost > 0 ? lost : -1, now)) hit(c);
			} else if (targetPrevHealth >= 0 && hp < targetPrevHealth) mib.combat.onTargetHealthDrop(t.getEntityId(), targetPrevHealth - hp, now);
			targetPrevHurt = t.hurtTime;
			targetPrevHealth = hp;
		}
	}

	/** Trafienie: dźwięk z Hit indicator (znacznik rysuje HudView.overlay). */
	private void hit(Minecraft c) {
		Mib189.hooks.add("hit");
		if (mib.modules.isOn("hit_indicator") && mib.boolOpt("hit_indicator", "sound")) {
			//#if MC >= 1.12
			c.getSoundHandler().playSound(PositionedSoundRecord.getMasterRecord(net.minecraft.init.SoundEvents.ENTITY_ARROW_HIT_PLAYER, 1.0f));
			//#else
			c.getSoundHandler().playSound(PositionedSoundRecord.create(new ResourceLocation("random.successful_hit"), 1.0f));
			//#endif
		}
	}

	void reset() {
		mib.combat.reset();
		mib.meters.tps.reset();
		mib.meters.speed.reset();
		target = new WeakReference<EntityLivingBase>(null);
		prevHurt = 0;
	}
}
