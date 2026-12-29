#!/usr/bin/env bash
# Build docs/img/demo.gif from the frames of tests/docs-shots-body.sh.
#   tools/docs-gif.sh /some/shots [out.gif]
# The frames were taken with every animation 5x slower, about 4.5 a second; 22 fps plays them back at about
# normal speed.
set -eu
SHOTS="${1:?usage: $0 <shots-dir> [out.gif]}"
OUT="${2:-$(cd "$(dirname "$0")/.." && pwd)/docs/img/demo.gif}"
ffmpeg -loglevel error -y -framerate 22 -i "$SHOTS/gif/f%04d.png" \
    -vf "scale=840:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=200:stats_mode=diff[p];[b][p]paletteuse=dither=sierra2_4a:diff_mode=rectangle" \
    -loop 0 "$OUT"
echo "$OUT: $(du -h "$OUT" | cut -f1)"
