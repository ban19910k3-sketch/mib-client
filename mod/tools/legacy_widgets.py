#!/usr/bin/env python3
"""Przyciski i suwaki świąt dla gry 1.20–1.20.1 (od 1.1.0).

Do 1.20.1 gra nie ma osobnych obrazków przycisków (sprites/widget, od 1.20.2): przycisk to wycinek 200×20 z
widgets.png (y 46 wyłączony, 66 zwykły, 86 pod kursorem), suwak — slider.png (y 0 tło, 20 tło zaznaczone,
40 uchwyt, 60 uchwyt pod kursorem; uchwyt też 200 szeroki, gra bierze z niego tylko brzegi). Ten skrypt układa
w takie arkusze 256×256 nasze obrazki z wbudowanych paczek świąt (resourcepacks/<święto>/…/sprites/widget),
bez grafik Mojanga; mod rysuje je zamiast arkuszy gry (LegacyButtonMixin, LegacySliderMixin).

Uruchomienie: python3 mod/tools/legacy_widgets.py (z katalogu repozytorium).
"""
import os
from PIL import Image

RES = os.path.join(os.path.dirname(__file__), '..', 'fabric', 'src', 'main', 'resources')
PACKS = ['halloween', 'boze']


def stretch_handle(img):
    """Uchwyt 8×20 → 200×20: lewe i prawe 4 piksele na brzegach, środek rozciągnięty."""
    w, h = img.size
    out = Image.new('RGBA', (200, h), (0, 0, 0, 0))
    out.paste(img.crop((0, 0, 4, h)), (0, 0))
    out.paste(img.crop((w - 4, 0, w, h)), (196, 0))
    mid = img.crop((3, 0, w - 3, h)).resize((192, h), Image.NEAREST)
    out.paste(mid, (4, 0))
    return out


for pack in PACKS:
    src = os.path.join(RES, 'resourcepacks', pack, 'assets', 'minecraft', 'textures', 'gui', 'sprites', 'widget')
    sprite = lambda n: Image.open(os.path.join(src, n + '.png')).convert('RGBA')
    dst = os.path.join(RES, 'assets', 'mibclient', 'textures', 'gui', 'legacy', pack)
    os.makedirs(dst, exist_ok=True)
    widgets = Image.new('RGBA', (256, 256), (0, 0, 0, 0))
    for y, n in [(46, 'button_disabled'), (66, 'button'), (86, 'button_highlighted')]:
        widgets.paste(sprite(n), (0, y))
    widgets.save(os.path.join(dst, 'widgets.png'), optimize=True)
    slider = Image.new('RGBA', (256, 256), (0, 0, 0, 0))
    slider.paste(sprite('slider'), (0, 0))
    slider.paste(sprite('slider_highlighted'), (0, 20))
    slider.paste(stretch_handle(sprite('slider_handle')), (0, 40))
    slider.paste(stretch_handle(sprite('slider_handle_highlighted')), (0, 60))
    slider.save(os.path.join(dst, 'slider.png'), optimize=True)
    print(pack, 'ok')
