#!/bin/zsh
set -eu
cd "$(dirname "$0")"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
if ! command -v node >/dev/null; then
  echo "Skyfoil needs Node.js 22.13 or later."
  exit 1
fi
node scripts/control.mjs start
/usr/bin/open "http://localhost:5386/?us=1&chart=sectional"

