#!/usr/bin/env python3
"""Logo MiB i ikonka party jako znaki czcionki gry na Forge 1.8.9 i 1.12.2 (od 1.1.1).

Stara czcionka gry rysuje znaki spoza ASCII ze stron textures/font/unicode_page_XX.png (16×16 komórek, na ekranie
8×8 px), a szerokość bierze z tablicy glyphWidth. Ten skrypt układa w stronie E0 (512×512, komórka 32 px):
U+E000 — logo MiB (badge.png z czcionki mibclient:badge wersji Fabric), U+E001 — ikonka party (party.png).
Szerokości tych dwóch znaków ustawia mod (Tab189.glyphs).

Uruchomienie: python3 mod/tools/badge_glyphs.py (z katalogu repozytorium).
"""
import os
from PIL import Image

ROOT = os.path.join(os.path.dirname(__file__), '..')
SRC = os.path.join(ROOT, 'fabric', 'src', 'main', 'resources', 'assets', 'mibclient', 'textures', 'font')
OUT = os.path.join(ROOT, 'forge', 'src', 'main', 'resources', 'assets', 'minecraft', 'textures', 'font', 'unicode_page_e0.png')
CELL = 32

page = Image.new('RGBA', (16 * CELL, 16 * CELL), (0, 0, 0, 0))
# logo: cała szerokość komórki (8 px na ekranie), wyśrodkowane na wysokości wielkich liter (0–7 px)
badge = Image.open(os.path.join(SRC, 'badge.png')).convert('RGBA')
h = round(badge.height * CELL / badge.width)
page.paste(badge.resize((CELL, h), Image.LANCZOS), (0, round(3.5 * CELL / 8 - h / 2)))
# party: piksele powiększone 3× (bez rozmycia), wyśrodkowane
party = Image.open(os.path.join(SRC, 'party.png')).convert('RGBA')
p = party.resize((party.width * 3, party.height * 3), Image.NEAREST)
page.paste(p, (CELL + (CELL - p.width) // 2, round(3.5 * CELL / 8 - p.height / 2)))
os.makedirs(os.path.dirname(OUT), exist_ok=True)
page.save(OUT, optimize=True)
print(OUT)
