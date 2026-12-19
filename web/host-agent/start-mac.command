#!/bin/bash
# RetroShelf for Mac. Double-click this file to connect this computer to RetroShelf.
# Close this window (or press Ctrl+C) to disconnect it.
cd "$(dirname "$0")" || exit 1
NODE_VERSION=v22.12.0

stop() { echo; read -n 1 -r -s -p "Press any key to close this window."; echo; exit "${1:-1}"; }

if [ ! -f retroshelf.mjs ] || [ ! -f retroshelf.json ]; then
  echo "Some of the RetroShelf files are missing. Unzip the whole kit again and run this from inside the folder."
  stop
fi

NODE=""
if command -v node >/dev/null 2>&1; then
  major=$(node -p 'process.versions.node.split(".")[0]' 2>/dev/null)
  if [ "${major:-0}" -ge 18 ] 2>/dev/null; then NODE=node; fi
fi
if [ -z "$NODE" ] && [ -x ./node/bin/node ]; then NODE=./node/bin/node; fi

if [ -z "$NODE" ]; then
  case "$(uname -m)" in arm64) ARCH=arm64 ;; *) ARCH=x64 ;; esac
  NAME="node-$NODE_VERSION-darwin-$ARCH"
  echo "RetroShelf runs on Node. Getting it from nodejs.org (about 45 MB, one time only)..."
  if ! curl -fL --progress-bar -o node.tar.gz "https://nodejs.org/dist/$NODE_VERSION/$NAME.tar.gz"; then
    rm -f node.tar.gz
    echo "Could not download Node. Check your internet connection, then double-click Start again."
    stop
  fi
  want=$(curl -fsSL "https://nodejs.org/dist/$NODE_VERSION/SHASUMS256.txt" | grep " $NAME.tar.gz\$" | cut -d ' ' -f 1)
  have=$(shasum -a 256 node.tar.gz | cut -d ' ' -f 1)
  if [ -z "$want" ] || [ "$want" != "$have" ]; then
    rm -f node.tar.gz
    echo "The Node download did not match its checksum, so it was thrown away. Double-click Start to try again."
    stop
  fi
  rm -rf node && mkdir node && tar -xzf node.tar.gz -C node --strip-components 1 && rm -f node.tar.gz
  NODE=./node/bin/node
  echo "Node is ready."
  echo
fi

"$NODE" retroshelf.mjs
stop $?
