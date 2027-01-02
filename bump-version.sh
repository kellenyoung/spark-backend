#!/bin/sh
# Give every page a new version stamp after changing the site, so browsers
# fetch the new files and open tabs refresh themselves (see config.js).
# Usage: ./bump-version.sh            (uses the current date and time)
set -e
cd "$(dirname "$0")"
OLD=$(sed -n 's/.*"v": *"\([0-9]*\)".*/\1/p' version.json)
NEW=$(date +%Y%m%d%H%M)
[ "$OLD" = "$NEW" ] && { echo "Already $NEW"; exit 0; }
for f in *.html *.js version.json; do
  grep -q "v=$OLD\|\"$OLD\"" "$f" && sed -i '' "s/v=$OLD/v=$NEW/g; s/\"$OLD\"/\"$NEW\"/g" "$f"
done
echo "$OLD -> $NEW"
