#!/usr/bin/env bash
# usage: cut_sources.sh <segs.txt> <out-dir>   lines: name|url|start_s|duration_s
set -u
out="$2"
cut1() {
  IFS='|' read -r n u s d <<<"$1"
  mkdir -p "$out/$n"
  if ffmpeg -hide_banner -loglevel error -y -ss "$s" -i "$u" -t "$d" -an -c:v libx264 -preset ultrafast -crf 16 -pix_fmt yuv420p "$out/$n/clip.mp4"; then
    echo "$n ok $(du -k "$out/$n/clip.mp4" | cut -f1)KB"
  else
    echo "$n FAILED"
  fi
}
export -f cut1; export out
grep -v '^$' "$1" | xargs -P 4 -I{} bash -c 'cut1 "$1"' _ {}
