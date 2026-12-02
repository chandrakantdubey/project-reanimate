#!/usr/bin/env bash
# Record the X11 desktop (or a region) with ffmpeg, start/stop style.
#
#   scripts/video/screen.sh start <name> [--mic] [--region WxH+X+Y]
#   scripts/video/screen.sh stop
#
# Output: video/raw/<name>.mp4 (1920x1080 by default, 30 fps, H.264).
# Before recording the Kiro IDE: scroll the chat so no secrets are on screen
# (the session history contains values printed while debugging).
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
OUT="$ROOT/video/raw"
PIDFILE="$OUT/.screen.pid"
mkdir -p "$OUT"

case "${1:-}" in
  start)
    name="${2:?name required}"; shift 2
    mic=0; size="1920x1080"; offset="0,0"
    while [ $# -gt 0 ]; do
      case "$1" in
        --mic) mic=1 ;;
        --region) r="$2"; size="${r%%+*}"; offset="$(echo "${r#*+}" | tr + ,)"; shift ;;
      esac
      shift
    done
    [ -f "$PIDFILE" ] && kill -0 "$(cat "$PIDFILE")" 2>/dev/null && { echo "already recording" >&2; exit 1; }
    audio=()
    [ $mic = 1 ] && audio=(-f pulse -i default -c:a aac -b:a 160k)
    ffmpeg -hide_banner -loglevel error -y \
      -f x11grab -framerate 30 -draw_mouse 1 -video_size "$size" -i "${DISPLAY:-:0.0}+$offset" \
      "${audio[@]}" -c:v libx264 -preset veryfast -crf 20 -pix_fmt yuv420p \
      "$OUT/$name.mp4" </dev/null >/dev/null 2>"$OUT/$name.ffmpeg.log" &
    echo $! > "$PIDFILE"
    echo "recording $OUT/$name.mp4 (pid $(cat "$PIDFILE"))"
    ;;
  stop)
    [ -f "$PIDFILE" ] || { echo "not recording" >&2; exit 1; }
    pid="$(cat "$PIDFILE")"
    kill -INT "$pid" 2>/dev/null || true   # SIGINT lets ffmpeg finalize the file
    for _ in $(seq 1 50); do kill -0 "$pid" 2>/dev/null || break; sleep 0.1; done
    rm -f "$PIDFILE"
    echo "stopped"
    ;;
  *) echo "usage: $0 start <name> [--mic] [--region WxH+X+Y] | stop" >&2; exit 2 ;;
esac
