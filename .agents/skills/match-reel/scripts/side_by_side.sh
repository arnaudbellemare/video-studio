#!/usr/bin/env bash
# usage: side_by_side.sh out.mp4 "label|video.mp4" "label|video.mp4" [...]
# Puts the videos next to each other under a label bar, frame for frame. Size, frame rate and length come
# from the first video; the others are scaled to its size.
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
out="$1"; shift
first="${1#*|}"
read -r w h rate < <(ffprobe -v error -select_streams v:0 -show_entries stream=width,height,r_frame_rate -of csv=p=0 "$first" | tr ',' ' ')
frames=$(ffmpeg -hide_banner -i "$first" -map 0:v:0 -f null - 2>&1 | grep -o 'frame= *[0-9]*' | tail -1 | tr -dc '0-9')
labels=(); inputs=(); chain=""; n=0
for spec in "$@"; do
  labels+=("${spec%%|*}"); inputs+=(-i "${spec#*|}")
  chain+="[$n:v]scale=$w:$h,setsar=1,settb=1/(${rate}),setpts=N[v$n];"; n=$((n + 1))
done
tmp="$(mktemp -t labels.XXXXXX)"; bar="$tmp.png"
swift "$here/label_bar.swift" "$w" "$bar" "${labels[@]}"
stack=""; for i in $(seq 0 $((n - 1))); do stack+="[v$i]"; done
ffmpeg -hide_banner -loglevel error -y "${inputs[@]}" -loop 1 -i "$bar" -filter_complex \
  "${chain}${stack}hstack=inputs=$n[row];[$n:v]settb=1/(${rate}),setpts=N,format=yuv420p[l];[l][row]vstack=inputs=2,format=yuv420p[out]" \
  -map "[out]" -frames:v "$frames" -r "$rate" -c:v libx264 -crf 18 -pix_fmt yuv420p -movflags +faststart "$out"
rm -f "$tmp" "$bar"
echo "$out: $n videos, $frames frames"
