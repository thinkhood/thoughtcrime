#!/usr/bin/env bash
# Deploy Thoughtcrime to Gno: mainnet (gnoland-1) by default, or testnet Onyx (onyx-1) with NET=onyx.
# Usage: ./deploy.sh [key-name] [namespace-path] [logic-name] [what]
#   namespace-path  default gno.land/r/thoughtcrime   (you need the namespace registered;
#                   a sub-path such as gno.land/r/nym-x001/tc2 works for test deployments)
#   logic-name      default v1                        (a version suffix: package name = element before it)
#   what            all (default): config, storage, logic  |  logic: only a new logic realm
#
# Realms: <ns>/config (fees + which logic realm may write; owner = deploying key),
#         <ns>/storage (all data), <ns>/<logic-name> (validation, fees, Render, JSON).
# None is private: deployed code can never change. A new logic version is a new
# realm (e.g. v2) deployed with what=logic, then activated by the owner with
#   gnokey maketx call -pkgpath <ns>/config -func SetWriter -args <ns>/v2 ...
# which takes effect after config.WriterDelay (72 h).
# Paths are only free once: addpkg refuses an existing path, so test under another namespace first.
set -euo pipefail
KEY=${1:-perun}
NS=${2:-gno.land/r/thoughtcrime}
LOGIC=${3:-v1}
WHAT=${4:-all}
# Network: mainnet by default; for the Onyx testnet: NET=onyx ./deploy.sh ...
# SIMULATE=only runs the transactions on the node without broadcasting (prints gas and deposit).
NET=${NET:-mainnet}
case $NET in
  onyx)    REMOTE=https://rpc.onyx.testnets.gno.land:443; CHAIN=onyx-1 ;;
  mainnet) REMOTE=https://rpc.gno.land:443; CHAIN=gnoland-1 ;;
  *) echo "unknown NET=$NET (onyx|mainnet)" >&2; exit 1 ;;
esac
GAS_WANTED=${GAS_WANTED:-100000000}
# 200000ugnot for 100M gas = 2ugnot/1000gas (chain minimum 1); lower GAS_WANTED (~50M suffices for v1) to pay less
GAS_FEE=${GAS_FEE:-200000ugnot}
SIMULATE=${SIMULATE:-test}
ROOT=$(cd "$(dirname "$0")" && pwd)
# gnokey v1.7.1+ is required (older ones fail with "non-canonical encoding of std.Tx");
# prefer the one installed into ./bin by: GOBIN=$PWD/bin go install github.com/gnolang/gno/gno.land/cmd/gnokey@latest
GNOKEY=gnokey; [ -x "$ROOT/bin/gnokey" ] && GNOKEY=$ROOT/bin/gnokey

# Work on a copy, so the sources keep their canonical paths.
BUILD=$(mktemp -d)
trap 'rm -rf "$BUILD"' EXIT
cp -r "$ROOT/config" "$ROOT/storage" "$ROOT/v1" "$ROOT/gnowork.toml" "$BUILD/"
[ "$LOGIC" = v1 ] || mv "$BUILD/v1" "$BUILD/$LOGIC"

# Package name = last path element; for a version suffix (v1, v2, ...) the element before it,
# e.g. gno.land/r/thoughtcrime/v1 -> thoughtcrime. It must be a valid identifier.
pkgname() {
  local p=$1 last=${1##*/}
  if [[ $last =~ ^v(0|[1-9][0-9]*)$ ]]; then p=${p%/*}; last=${p##*/}; fi
  [[ $last =~ ^[a-z_][a-z0-9_]*$ ]] || { echo "package name '$last' (from $1) is not a valid identifier; use a sub-path such as gno.land/r/nym-x001/tc" >&2; exit 1; }
  echo "$last"
}
for d in config storage "$LOGIC"; do pkgname "$NS/$d" >/dev/null; done

for d in config storage "$LOGIC"; do
  cd "$BUILD/$d"
  sed -i "s#^package .*#package $(pkgname "$NS/$d")#" *.gno
  sed -i "s#^module = .*#module = \"$NS/$d\"#" gnomod.toml
  sed -i "s#\"gno.land/r/thoughtcrime/\(config\|storage\)\"#\"$NS/\1\"#" *.gno
done
# initial writer (config) and the tests that expect it
sed -i "s#\"gno.land/r/thoughtcrime/v1\"#\"$NS/$LOGIC\"#g" "$BUILD/config/config.gno" "$BUILD/config/config_test.gno"
sed -i "s#only gno.land/r/thoughtcrime/v1 may#only $NS/$LOGIC may#" "$BUILD/storage/storage_test.gno"
sed -i "s#^const realmPath = .*#const realmPath = \"/${NS#gno.land/}/$LOGIC\"#" "$BUILD/$LOGIC/forum.gno"

DIRS="config storage $LOGIC"
[ "$WHAT" = logic ] && DIRS=$LOGIC
for d in config storage "$LOGIC"; do (cd "$BUILD/$d" && gno lint . && gno test .); done

for d in $DIRS; do
  echo "== addpkg $NS/$d"
  (cd "$BUILD/$d" && "$GNOKEY" maketx addpkg -pkgpath "$NS/$d" -pkgdir . \
    -gas-fee "$GAS_FEE" -gas-wanted "$GAS_WANTED" -broadcast -simulate "$SIMULATE" \
    -chainid "$CHAIN" -remote "$REMOTE" "$KEY")
done
