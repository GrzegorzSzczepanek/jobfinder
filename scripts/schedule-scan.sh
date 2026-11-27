#!/bin/sh
# Daily career-ops scan on macOS (launchd). Zero model tokens.
#   sh scripts/schedule-scan.sh install [hour]   # default 9
#   sh scripts/schedule-scan.sh remove
set -eu
label=local.jobfinder.scan
plist="$HOME/Library/LaunchAgents/$label.plist"
core="$(cd "$(dirname "$0")/../career-ops" && pwd)"

case "${1:-}" in
install)
    hour="${2:-9}"
    case "$hour" in [0-9] | 1[0-9] | 2[0-3]) ;; *) echo "hour must be 0-23" >&2; exit 1 ;; esac
    node="$(command -v node)"
    case "$core$node" in *[\<\>\&]*) echo "paths with < > & are not supported" >&2; exit 1 ;; esac
    mkdir -p "$HOME/Library/LaunchAgents" "$core/data"
    cat >"$plist" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>$label</string>
  <key>ProgramArguments</key><array><string>$node</string><string>scan.mjs</string><string>--quiet</string></array>
  <key>WorkingDirectory</key><string>$core</string>
  <key>StartCalendarInterval</key><dict><key>Hour</key><integer>$hour</integer><key>Minute</key><integer>0</integer></dict>
  <key>StandardOutPath</key><string>$core/data/scan.log</string>
  <key>StandardErrorPath</key><string>$core/data/scan.log</string>
</dict></plist>
EOF
    launchctl bootout "gui/$(id -u)/$label" 2>/dev/null || true
    launchctl bootstrap "gui/$(id -u)" "$plist"
    echo "scan scheduled daily at $hour:00, log: $core/data/scan.log"
    ;;
remove)
    launchctl bootout "gui/$(id -u)/$label" 2>/dev/null || true
    rm -f "$plist"
    echo "schedule removed"
    ;;
*)
    echo "usage: sh scripts/schedule-scan.sh install [hour] | remove" >&2
    exit 1
    ;;
esac
