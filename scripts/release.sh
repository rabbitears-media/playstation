#!/usr/bin/env bash
# Builds the tag's app and attaches its zip to the tag's GitHub release.
#
#   release.sh v<version>
set -euo pipefail
cd "$(dirname "$0")/.."

die() { echo "error: $*" >&2; exit 1; }

tag="${1:?usage: release.sh v<version>}"
[ -n "${CI:-}" ] || die "releases are produced by CI only; cut one with: make deploy"
[ -n "${GH_TOKEN:-}" ] || die "GH_TOKEN is not set"
scripts/cut-release.sh --check "$tag"
version="${tag#v}"

make --no-print-directory build

# The bundle states the version the build stamped, as a quoted string, which must be the tag's.
grep -rqF -e "\"$version\"" -e "'$version'" -e "\`$version\`" build/app/assets ||
    die "build/app/assets does not state version $version"
asset="build/rabbit-ears-playstation-$tag.zip"
cp build/rabbit-ears-playstation.zip "$asset"
echo "built $asset"

# A re-run finds the release its first attempt made.
notes="$(scripts/release-notes.sh "$tag")"
timeout 120 gh release create "$tag" "$asset" --verify-tag --title "PlayStation $version" --notes "$notes" ||
    timeout 120 gh release upload "$tag" "$asset" --clobber
