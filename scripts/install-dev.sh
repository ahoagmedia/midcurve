#!/usr/bin/env bash
# Midcurve — developer install for macOS.
# Enables unsigned CEP extensions (PlayerDebugMode) and links the extension into the user CEP folder.
set -euo pipefail
HERE="$(cd "$(dirname "$0")/.." && pwd)"
SRC="$HERE/extension"
DEST="$HOME/Library/Application Support/Adobe/CEP/extensions/com.ahoagmedia.midcurve"

for v in 9 10 11 12 13; do
  defaults write "com.adobe.CSXS.$v" PlayerDebugMode 1
done

mkdir -p "$(dirname "$DEST")"
if [ -e "$DEST" ] || [ -L "$DEST" ]; then rm -rf "$DEST"; fi
if [ "${1:-}" = "--copy" ]; then cp -R "$SRC" "$DEST"; else ln -s "$SRC" "$DEST"; fi

echo "Installed to: $DEST"
echo "Restart After Effects, then open Window > Extensions > Midcurve Graph Editor."
