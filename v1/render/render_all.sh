#!/bin/zsh
# Full film + finish stills, then web-ready WebP sequences in public/film.
set -e
cd "$(dirname "$0")/.."
blender -b -P render/jali.py -- --out render/out/film --res 1920 --samples 128
for f in hairline mirror gold bronze titanium black; do
  blender -b -P render/jali.py -- --out render/out/fin --still --finish $f --list 222 --res 1920 --samples 192
done
python3 -I render/to_webp.py render/out public/film
echo DONE
