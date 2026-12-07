#!/bin/zsh
# Live render progress bar: refreshes every second. Ctrl+C to quit.
cd "$(dirname "$0")"
TOTAL=326   # 320 film frames + 6 finish stills
START=$(stat -f %B out/film/f0000.jpg 2>/dev/null || date +%s)
while true; do
  n=$(( $(ls out/film 2>/dev/null | wc -l) + $(ls out/fin 2>/dev/null | wc -l) ))
  pct=$(( n * 100 / TOTAL )); fill=$(( pct / 2 ))
  bar=$(printf "%${fill}s" | tr ' ' '█')$(printf "%$((50 - fill))s" | tr ' ' '░')
  el=$(( $(date +%s) - START )); eta=$(( n > 0 ? el * (TOTAL - n) / n / 60 : 0 ))
  printf "\r  [%s] %3d%%  %d/%d frames  ~%d min left   " "$bar" $pct $n $TOTAL $eta
  grep -aq "^DONE" render.log 2>/dev/null && { printf "\n  ✔ Render finished\n"; break; }
  sleep 1
done
