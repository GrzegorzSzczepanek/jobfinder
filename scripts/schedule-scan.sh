#!/bin/sh
# Daily career-ops scan on macOS (launchd). Zero model tokens.
#   sh scripts/schedule-scan.sh install [hour]   # default 9; minute via SCAN_MINUTE (0-59, default 0)
#   sh scripts/schedule-scan.sh remove
set -eu
label=local.jobfinder.scan
plist="$HOME/Library/LaunchAgents/$label.plist"

# Escape the five XML special characters so values can be interpolated safely.
xml_escape() {
    printf '%s' "$1" | sed \
        -e 's/&/\&amp;/g' \
        -e 's/</\&lt;/g' \
        -e 's/>/\&gt;/g' \
        -e 's/"/\&quot;/g' \
        -e "s/'/\&apos;/g"
}

case "${1:-}" in
install)
    node="$(command -v node || true)"
    if [ -z "$node" ]; then
        echo "error: node not found on PATH; install Node.js first" >&2
        exit 1
    fi
    hour="${2:-9}"
    case "$hour" in [0-9] | 1[0-9] | 2[0-3]) ;; *) echo "hour must be 0-23" >&2; exit 1 ;; esac
    minute="${SCAN_MINUTE:-0}"
    case "$minute" in [0-9] | [1-5][0-9]) ;; *) echo "SCAN_MINUTE must be 0-59" >&2; exit 1 ;; esac
    core="$(cd "$(dirname "$0")/../career-ops" && pwd)"
    node_xml="$(xml_escape "$node")"
    core_xml="$(xml_escape "$core")"
    mkdir -p "$HOME/Library/LaunchAgents" "$core/data"
    cat >"$plist" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>$label</string>
  <key>ProgramArguments</key><array><string>$node_xml</string><string>scan.mjs</string><string>--quiet</string></array>
  <key>WorkingDirectory</key><string>$core_xml</string>
  <key>StartCalendarInterval</key><dict><key>Hour</key><integer>$hour</integer><key>Minute</key><integer>$minute</integer></dict>
  <key>StandardOutPath</key><string>$core_xml/data/scan.log</string>
  <key>StandardErrorPath</key><string>$core_xml/data/scan.log</string>
</dict></plist>
EOF
    launchctl bootout "gui/$(id -u)/$label" 2>/dev/null || true
    launchctl bootstrap "gui/$(id -u)" "$plist"
    echo "scan scheduled daily at $hour:$minute, log: $core/data/scan.log"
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
