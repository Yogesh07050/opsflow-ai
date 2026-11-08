#!/usr/bin/env bash
# Loudness-normalise the rendered film for web/social delivery (-16 LUFS integrated, -1.5 dBTP),
# keeping the video stream untouched. Two-pass loudnorm for accurate measurement.
#
#   ./scripts/master.sh [in.mp4] [out.mp4]
set -euo pipefail

IN="${1:-out/opsflow-showcase.mp4}"
OUT="${2:-out/opsflow-showcase-final.mp4}"
TARGET_I=-16
TARGET_TP=-1.5
TARGET_LRA=11

[[ -f "$IN" ]] || { echo "input not found: $IN" >&2; exit 1; }

echo "▶ measuring loudness of $IN"
STATS=$(ffmpeg -hide_banner -nostats -i "$IN" -af "loudnorm=I=$TARGET_I:TP=$TARGET_TP:LRA=$TARGET_LRA:print_format=json" -f null - 2>&1 \
  | sed -n '/^{/,/^}/p')
read -r I TP LRA THRESH OFFSET < <(python3 - "$STATS" <<'PY'
import json, sys
d = json.loads(sys.argv[1])
print(d["input_i"], d["input_tp"], d["input_lra"], d["input_thresh"], d["target_offset"])
PY
)
echo "  measured: I=${I} LUFS  TP=${TP} dBTP  LRA=${LRA} LU"

echo "▶ writing $OUT"
ffmpeg -hide_banner -loglevel error -y -i "$IN" \
  -af "loudnorm=I=$TARGET_I:TP=$TARGET_TP:LRA=$TARGET_LRA:measured_I=$I:measured_TP=$TP:measured_LRA=$LRA:measured_thresh=$THRESH:offset=$OFFSET:linear=true:print_format=summary" \
  -c:v copy -c:a aac -b:a 192k -ar 48000 -movflags +faststart "$OUT"

echo "▶ result"
ffmpeg -hide_banner -nostats -i "$OUT" -af ebur128=peak=true -f null - 2>&1 | grep -E 'I:|Peak:' | tail -2
ls -la "$OUT"
