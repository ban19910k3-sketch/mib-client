#!/usr/bin/env bash
# Zasoby gry dla testu w kliencie: bash assets.sh <polecenie Gradle z downloadAssets>
# Spis zasobów do 1.19.4 ma minecraft.icns pod dwiema nazwami i Loom pobiera go dwa razy naraz do tego samego pliku .part
# (FileAlreadyExists, urwany plik). Dlatego ten jeden plik pobieramy wcześniej sami: gotowego, z dobrą sumą, Loom nie rusza.
set -euo pipefail
H=f00657542252858a721e715a2e888a9226404e35
T=$(mktemp)
if curl -fsSL --retry 5 --retry-all-errors --max-time 60 -o "$T" "https://resources.download.minecraft.net/${H:0:2}/$H" && echo "$H  $T" | sha1sum -c --quiet; then
  for d in fabric-loom essential-loom; do mkdir -p ~/.gradle/caches/$d/assets/objects/${H:0:2}; cp "$T" ~/.gradle/caches/$d/assets/objects/${H:0:2}/$H; done
else
  echo "::warning::Nie udało się wcześniej pobrać minecraft.icns"
fi
find ~/.gradle/caches/*-loom/assets -name '*.part' -delete
"$@"
