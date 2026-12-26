#!/bin/bash
# Schedule the daily SPY snapshot on macOS (launchd). Run from the repo with its venv active:
#   bash scripts/install_snapshot_mac.sh            install (or update)
#   bash scripts/install_snapshot_mac.sh uninstall  remove
# It runs on weekdays at 16:30, 18:30 and 20:30 New York time, converted to this Mac's time zone
# when installed; once a day is saved, later runs do nothing. launchd starts a missed run when the
# Mac wakes, but a day is lost if the Mac stays asleep until after midnight in New York.
set -euo pipefail
label="com.volsurface.snapshot"
plist="$HOME/Library/LaunchAgents/$label.plist"
repo="$(cd "$(dirname "$0")/.." && pwd)"

launchctl bootout "gui/$(id -u)/$label" 2>/dev/null || true
if [ "${1:-}" = "uninstall" ]; then
  rm -f "$plist"
  echo "removed $label"
  exit 0
fi

python="$(command -v python)"
"$python" -c "import volsurface.snapshot, yfinance" || {
  echo 'activate the venv and run: pip install -e ".[fetch]"' >&2
  exit 1
}
mkdir -p "$(dirname "$plist")" "$repo/data/snapshots"
"$python" - "$plist" "$label" "$python" "$repo" <<'PY'
import plistlib
import sys
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

plist, label, python, repo = sys.argv[1:]
monday = datetime.now(ZoneInfo("America/New_York"))
monday -= timedelta(days=monday.weekday())
times = []
for day in range(5):
    for hour in (16, 18, 20):
        ny = (monday + timedelta(days=day)).replace(hour=hour, minute=30)
        local = ny.astimezone()
        times.append(
            {"Weekday": local.isoweekday() % 7, "Hour": local.hour, "Minute": local.minute}
        )
log = f"{repo}/data/snapshots/snapshot.log"
job = {
    "Label": label,
    "ProgramArguments": [python, "-m", "volsurface.snapshot"],
    "WorkingDirectory": repo,
    "StartCalendarInterval": times,
    "StandardOutPath": log,
    "StandardErrorPath": log,
}
with open(plist, "wb") as fh:
    plistlib.dump(job, fh)
PY
launchctl bootstrap "gui/$(id -u)" "$plist"
echo "scheduled; log: $repo/data/snapshots/snapshot.log"
