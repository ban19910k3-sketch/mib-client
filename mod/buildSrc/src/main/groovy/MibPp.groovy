import org.gradle.api.GradleException

/**
 * Preprocesor adaptera moda: jedno źródło (mod/fabric/src) dla wszystkich wersji gry.
 * Bloki: //#if MC >= 1.21.9 (warunki łączone &&), //#elif ..., //#else, //#endif.
 * Wycięte linie zostają puste, więc numery linii w błędach kompilacji zgadzają się ze źródłem.
 * Słowa z mapy names (np. MibGraphics) są zamieniane na nazwy klas tej wersji.
 * Adapter Forge (mod/forge, loader 'forge': 1.8.9 i 1.12.2) pisany jest nazwami 1.8.9 — forgeNames/forgeCalls/forgeRegex
 * zamieniają je na nazwy nowszej wersji (pola zdarzeń na metody, przeniesione klasy), reszta różnic w blokach //#if.
 */
class MibPp {
	static int[] parse(String v) {
		List<Integer> p = v.tokenize('.').collect { it as int }
		while (p.size() < 3) p << 0
		return p as int[]
	}

	static int cmp(String a, String b) {
		int[] x = parse(a), y = parse(b)
		for (int i = 0; i < 3; i++) if (x[i] != y[i]) return x[i] <=> y[i]
		return 0
	}

	static boolean test(String expr, String mc, String where) {
		return expr.split('&&').every { String t ->
			def m = (t.trim() =~ /^MC\s*(>=|<=|>|<|==|!=)\s*([0-9.]+)$/)
			if (!m.matches()) throw new GradleException("$where: zły warunek '$t'")
			int c = cmp(mc, m.group(2))
			switch (m.group(1)) {
				case '>=': return c >= 0
				case '<=': return c <= 0
				case '>': return c > 0
				case '<': return c < 0
				case '==': return c == 0
				default: return c != 0
			}
		}
	}

	/** Nazwy klas, które różnią się między wersjami, a nie zmieniają kodu wokół (słowo w całości). */
	static Map<String, String> names(String mc) {
		return [
			// do 1.19.4: własna klasa z tymi samymi metodami (fabric/compat/MibGraphics.java)
			MibGraphics: cmp(mc, '26.1') >= 0 ? 'GuiGraphicsExtractor' : cmp(mc, '1.20') >= 0 ? 'GuiGraphics' : 'MibGraphics',
			MibId      : cmp(mc, '1.21.11') >= 0 ? 'Identifier' : 'ResourceLocation',
			MibHud     : cmp(mc, '26.2') >= 0 ? 'Hud' : 'Gui',
			// parametr metod gry, które rysują interfejs: od 1.20 GuiGraphics, do 1.19.4 PoseStack (Gfx.of robi z niego MibGraphics)
			MibGfx     : cmp(mc, '26.1') >= 0 ? 'GuiGraphicsExtractor' : cmp(mc, '1.20') >= 0 ? 'GuiGraphics' : 'PoseStack',
			// do 1.19.2 gra bez JOML: obrót to com.mojang.math.Quaternion (import zamienia calls)
			Quaternionf: cmp(mc, '1.19.3') >= 0 ? 'Quaternionf' : 'Quaternion',
			// do 1.17.1 ekran klawiszy to ControlsScreen z listą ControlList
			KeyBindsList: cmp(mc, '1.18') >= 0 ? 'KeyBindsList' : 'ControlList',
			KeyBindsScreen: cmp(mc, '1.18') >= 0 ? 'KeyBindsScreen' : 'ControlsScreen',
		]
	}

	/** Wywołania, które w starszych wersjach mają inną postać (dosłowny tekst → zamiennik), przed zamianą słów. */
	static Map<String, String> calls(String mc) {
		if (cmp(mc, '1.21') >= 0) return [:]
		// do 1.20.6 identyfikator tworzy konstruktor (fromNamespaceAndPath/parse są od 1.21)
		Map<String, String> m = ['MibId.fromNamespaceAndPath(': 'new MibId(', 'MibId.parse(': 'new MibId(']
		// do 1.19.4: GuiGraphics nie ma — import własnej klasy zastępczej
		if (cmp(mc, '1.20') < 0) {
			m['net.minecraft.client.gui.MibGraphics'] = 'pl.mibclient.mod.fabric.compat.MibGraphics'
			m['net.minecraft.client.gui.MibGfx'] = 'com.mojang.blaze3d.vertex.PoseStack'
			// opisy metod w wstawkach (mixin): GuiGraphics w parametrach gry → PoseStack
			m['Lnet/minecraft/client/gui/MibGraphics;'] = 'Lcom/mojang/blaze3d/vertex/PoseStack;'
		}
		if (cmp(mc, '1.19.3') < 0) {
			// do 1.19.2 gra bez JOML (obroty: com.mojang.math.Vector3f.XP.rotationDegrees → Quaternion) i bez BuiltInRegistries
			m['import org.joml.Quaternionfc;'] = ''
			m['import com.mojang.math.Axis;'] = ''
			for (String a : ['XP', 'YP', 'ZP', 'XN', 'YN', 'ZN']) m["Axis.${a}.rotationDegrees(".toString()] = "com.mojang.math.Vector3f.${a}.rotationDegrees(".toString()
			m['org.joml.Quaternionf'] = 'com.mojang.math.Quaternion'
			m['Lorg/joml/Quaternionf;'] = 'Lcom/mojang/math/Quaternion;'
			m['net.minecraft.core.registries.BuiltInRegistries'] = 'net.minecraft.core.Registry'
			m['BuiltInRegistries.'] = 'Registry.'
		}
		if (cmp(mc, '1.19') < 0) {
			// do 1.18.2 napisy jako klasy (TextComponent, TranslatableComponent), ustawienia gry jako pola Options
			m['Component.literal('] = 'new net.minecraft.network.chat.TextComponent('
			m['Component.translatable('] = 'new net.minecraft.network.chat.TranslatableComponent('
			m['Component.empty()'] = 'new net.minecraft.network.chat.TextComponent("")'
			for (String o : ['toggleSprint', 'toggleCrouch', 'bobView', 'fov']) {
				m[".${o}().get()".toString()] = ".${o}".toString()
				m[".${o}().set(".toString()] = ".${o} = (".toString()
			}
		}
		if (cmp(mc, '1.17') < 0) {
			// do 1.16.5: klawisze jako stałe GLFW, obrót i ekwipunek jako pola, kolor stylu przez TextColor, log4j zamiast slf4j
			Map<String, String> keys = [KEY_BACKSPACE: 'KEY_BACKSPACE', KEY_ESCAPE: 'KEY_ESCAPE', KEY_RETURN: 'KEY_ENTER', KEY_RSHIFT: 'KEY_RIGHT_SHIFT',
				KEY_LALT: 'KEY_LEFT_ALT', KEY_B: 'KEY_B', KEY_C: 'KEY_C', KEY_J: 'KEY_J', KEY_N: 'KEY_N', KEY_Z: 'KEY_Z',
				MOUSE_BUTTON_LEFT: 'MOUSE_BUTTON_LEFT', MOUSE_BUTTON_RIGHT: 'MOUSE_BUTTON_RIGHT', PRESS: 'PRESS']
			keys.each { k, v -> m["InputConstants.${k}".toString()] = "org.lwjgl.glfw.GLFW.GLFW_${v}".toString() }
			m['player.getYRot()'] = 'player.yRot'
			m['player().getYRot()'] = 'player().yRot'
			m['player.getXRot()'] = 'player.xRot'
			m['p.getInventory()'] = 'p.inventory'
			m['.getEyePosition()'] = '.getEyePosition(1f)'
			m['.hasLineOfSight('] = '.canSee('
			m['st.withColor('] = 'pl.mibclient.mod.fabric.compat.Txt.color(st, '
			m['org.slf4j.LoggerFactory.getLogger('] = 'org.apache.logging.log4j.LogManager.getLogger('
			m['org.slf4j.Logger'] = 'org.apache.logging.log4j.Logger'
			// budowanie modeli (od 1.17 w grze) — odpowiedniki w compat (PartDefinition.bake na ModelPart gry)
			m['net.minecraft.client.model.geom.builders.'] = 'pl.mibclient.mod.fabric.compat.'
			m['net.minecraft.client.model.geom.PartPose'] = 'pl.mibclient.mod.fabric.compat.PartPose'
			m['HumanoidModel.createMesh('] = 'pl.mibclient.mod.fabric.compat.MeshDefinition.humanoid('
			// stały potok OpenGL: tekstura przez TextureManager.bind, kolor przez color4f
			m['RenderSystem.setShaderTexture(0, '] = 'pl.mibclient.mod.fabric.compat.Gl.texture('
			m['RenderSystem.setShaderColor('] = 'RenderSystem.color4f('
		}
		return m
	}

	/** Forge: nazwy z 1.8.9 → nazwy tej wersji (słowo w całości). */
	static Map<String, String> forgeNames(String mc) {
		if (cmp(mc, '1.12') < 0) return [:]
		return [thePlayer: 'player', theWorld: 'world', worldObj: 'world', fontRendererObj: 'fontRenderer', WorldRenderer: 'BufferBuilder',
			getWorldRenderer: 'getBuffer', Vec3: 'Vec3d', xCoord: 'x', yCoord: 'y', zCoord: 'z', MovingObjectPosition: 'RayTraceResult',
			MovingObjectType: 'Type', ChatComponentText: 'TextComponentString', IChatComponent: 'ITextComponent',
			EnumChatFormatting: 'TextFormatting', getChatStyle: 'getStyle', RendererLivingEntity: 'RenderLivingBase',
			S03PacketTimeUpdate: 'SPacketTimeUpdate', getNetHandler: 'getConnection', getEntityItem: 'getItem', stackSize: 'getCount()',
			getCurrentEquippedItem: 'getHeldItemMainhand', ridingEntity: 'getRidingEntity()', yPosition: 'y', xPosition: 'x',
			livingPlayer: 'renderViewEntity', getChatFormat: 'getColor', mcDataDir: 'gameDir', setRecordPlaying: 'setOverlayMessage',
			itemRegistry: 'REGISTRY', getDistanceSqToEntity: 'getDistanceSq', getDimensionId: 'getDimension',
			movementSpeed: 'MOVEMENT_SPEED', IScoreObjectiveCriteria: 'IScoreCriteria', getValueFromObjective: 'getOrCreateScore',
			spawnEntityInWorld: 'spawnEntity', clamp_int: 'clamp', renderEntityWithPosYaw: 'renderEntity',
			getUnformattedTextForChat: 'getUnformattedComponentText', setChatStyle: 'setStyle',
			getResourceDomain: 'getNamespace', getResourcePath: 'getPath']
	}

	/** Forge: dosłowne zamiany (importy przeniesionych klas) przed zamianą słów. */
	static Map<String, String> forgeCalls(String mc) {
		if (cmp(mc, '1.12') < 0) return [:]
		return ['net.minecraft.util.Vec3;': 'net.minecraft.util.math.Vec3d;', 'net.minecraft.util.BlockPos;': 'net.minecraft.util.math.BlockPos;',
			'net.minecraft.util.AxisAlignedBB;': 'net.minecraft.util.math.AxisAlignedBB;', 'net.minecraft.util.MathHelper;': 'net.minecraft.util.math.MathHelper;',
			'net.minecraft.util.MovingObjectPosition;': 'net.minecraft.util.math.RayTraceResult;',
			'net.minecraft.util.ChatComponentText;': 'net.minecraft.util.text.TextComponentString;',
			'net.minecraft.util.IChatComponent;': 'net.minecraft.util.text.ITextComponent;',
			'net.minecraft.util.EnumChatFormatting;': 'net.minecraft.util.text.TextFormatting;',
			'net.minecraft.client.resources.model.IBakedModel;': 'net.minecraft.client.renderer.block.model.IBakedModel;',
			'riddenByEntity != null': 'isBeingRidden()', 'net.minecraft.util.BlockPos': 'net.minecraft.util.math.BlockPos',
			'net.minecraft.client.renderer.entity.RenderItem;': 'net.minecraft.client.renderer.RenderItem;',
			'.getBiomeGenForCoords(': '.getBiome(', '.biomeName': '.getBiomeName()', 'armorInventory[i]': 'armorInventory.get(i)',
			'getHeldItem()': 'getHeldItemMainhand()', 'WorldSettings.GameType': 'net.minecraft.world.GameType', 'tnt.fuse = 2000;': 'tnt.setFuse(2000);', 'Items.golden_apple': 'Items.GOLDEN_APPLE',
			'((EntityTNTPrimed) en).fuse': '((EntityTNTPrimed) en).getFuse()', 'Potion.blindness': 'net.minecraft.init.MobEffects.BLINDNESS',
			'Material.water': 'Material.WATER', 'Material.lava': 'Material.LAVA', 'Material.air': 'Material.AIR',
			'GlStateManager.setFog(GL11.GL_LINEAR)': 'GlStateManager.setFog(GlStateManager.FogMode.LINEAR)',
			'ItemCameraTransforms.TransformType.GROUND)': 'ItemCameraTransforms.TransformType.GROUND, false)',
			'b.drawButton(mc, mouseX, mouseY)': 'b.drawButton(mc, mouseX, mouseY, partialTicks)', '0, 0, 0, 0f, 1f)': '0, 0, 0, 0f, 1f, false)']
	}

	/**
	 * Forge: pola zdarzeń (1.8.9) → metody (1.12): przypisanie e.pole = x → e.setPole(x), odczyt e.pole → e.getPole();
	 * tylko zmienna zdarzenia „e”.
	 */
	static List<List<String>> forgeRegex(String mc) {
		if (cmp(mc, '1.12') < 0) return []
		List<List<String>> r = []
		r << [/\be\.(message|displayname|newfov|gui)\s*=(?!=)\s*([^;]+);/, 'SET']
		r << [/\be\.block\b(?!\s*\()/, 'e.getState()']
		r << [/\be\.buttonstate\b(?!\s*\()/, 'e.isButtonstate()']
		r << [/\be\.showAdvancedItemTooltips\b/, 'e.getFlags().isAdvanced()']
		r << [/\be\.(type|resolution|gui|entityPlayer|entity|x|y|z|target|partialTicks|renderPartialTicks|button|toolTip|left|right|farPlaneDistance|dwheel|subID|player|manager|itemStack|buttonList|mouseX|mouseY|message|displayname|newfov|renderer)\b(?!\s*\()/, 'GET']
		return r
	}

	static String regex(String line, List<List<String>> rx) {
		for (List<String> p : rx) {
			if (p[1] == 'SET') line = line.replaceAll(p[0]) { all, f, v -> "e.set${f.capitalize()}(${v});" }
			else if (p[1] == 'GET') line = line.replaceAll(p[0]) { all, f -> "e.get${f.capitalize()}()" }
			else line = line.replaceAll(p[0], p[1])
		}
		return line
	}

	static String run(String text, String mc, String where, String loader = 'fabric') {
		boolean forge = loader == 'forge'
		Map<String, String> nm = forge ? forgeNames(mc) : names(mc)
		Map<String, String> cl = forge ? forgeCalls(mc) : calls(mc)
		List<List<String>> rx = forge ? forgeRegex(mc) : []
		def word = nm.isEmpty() ? null : ~/\b(${nm.keySet().join('|')})\b/
		StringBuilder out = new StringBuilder()
		List<boolean[]> stack = []   // [aktywny zewnętrzny blok, któraś gałąź już wzięta]
		boolean active = true
		String[] lines = text.split('\n', -1)
		for (int i = 0; i < lines.length; i++) {
			String line = lines[i]
			def d = (line =~ /^\s*\/\/#(if|elif|else|endif)\b\s*(.*?)\s*$/)
			String at = "$where:${i + 1}"
			if (d.matches()) {
				String kind = d.group(1), expr = d.group(2)
				if (kind == 'if') {
					boolean cond = active && test(expr, mc, at)
					stack << ([active, cond] as boolean[])
					active = cond
				} else {
					if (stack.isEmpty()) throw new GradleException("$at: //#$kind bez //#if")
					boolean[] top = stack[-1]
					if (kind == 'elif') {
						boolean cond = top[0] && !top[1] && test(expr, mc, at)
						if (cond) top[1] = true
						active = cond
					} else if (kind == 'else') {
						active = top[0] && !top[1]
						top[1] = true
					} else {
						stack.remove(stack.size() - 1)
						active = top[0]
					}
				}
				line = ''
			} else if (!active) {
				line = ''
			} else {
				cl.each { k, v -> line = line.replace(k, v) }
				if (!rx.isEmpty()) line = regex(line, rx)
				if (word != null) line = line.replaceAll(word) { all, name -> nm[name] }
			}
			out.append(line)
			if (i < lines.length - 1) out.append('\n')
		}
		if (!stack.isEmpty()) throw new GradleException("$where: brak //#endif")
		return out.toString()
	}

	/** Test gry: scena motywu z motywy/gra jak od launchera (sceneFiles w lib/scenes.js) — scene.png i przyciemniona scene-load.png. */
	static void scene(File jpg, File mibDir) {
		def img = javax.imageio.ImageIO.read(jpg)
		mibDir.mkdirs()
		javax.imageio.ImageIO.write(img, 'png', new File(mibDir, 'scene.png'))
		def d = new java.awt.image.BufferedImage((int) (img.width / 2), (int) (img.height / 2), java.awt.image.BufferedImage.TYPE_INT_RGB)
		def g = d.createGraphics()
		g.drawImage(img, 0, 0, d.width, d.height, null)
		g.dispose()
		javax.imageio.ImageIO.write(new java.awt.image.RescaleOp(0.3f, 0f, null).filter(d, null), 'png', new File(mibDir, 'scene-load.png'))
	}

	/** Przetwarza cały katalog: pliki .java i .json przez preprocesor, reszta kopiowana bez zmian. */
	static void tree(File src, File out, String mc, String loader = 'fabric') {
		out.deleteDir()
		src.eachFileRecurse(groovy.io.FileType.FILES) { File f ->
			String rel = src.toPath().relativize(f.toPath()).toString()
			File t = new File(out, rel)
			t.parentFile.mkdirs()
			if (f.name.endsWith('.java') || f.name.endsWith('.json')) t.setText(run(f.getText('UTF-8'), mc, rel, loader), 'UTF-8')
			else t.bytes = f.bytes
		}
	}
}
