#!/usr/bin/env bash
set -euo pipefail
test "$(dpkg --print-architecture)" = amd64
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq --no-install-recommends \
  ca-certificates curl xz-utils git procps python3 python3-venv \
  xvfb openbox chromium chromium-sandbox xdotool x11-utils scrot imagemagick xclip x11vnc \
  python3-websocket dbus-x11 fonts-liberation
NODE_VERSION=24.18.0
curl --fail --silent --show-error --max-time 120 "https://nodejs.org/dist/v${NODE_VERSION}/node-v${NODE_VERSION}-linux-x64.tar.xz" -o /tmp/bot-node.tar.xz
curl --fail --silent --show-error --max-time 30 "https://nodejs.org/dist/v${NODE_VERSION}/SHASUMS256.txt" -o /tmp/bot-node-shasums
expected=$(awk '/ node-v24.18.0-linux-x64.tar.xz$/{print $1}' /tmp/bot-node-shasums)
test ${#expected} -eq 64
printf '%s  /tmp/bot-node.tar.xz\n' "$expected" | sha256sum --check --status
install -d /opt/bot-node
tar -xJf /tmp/bot-node.tar.xz -C /opt/bot-node --strip-components=1
test "$(/opt/bot-node/bin/node --version)" = v24.18.0
/opt/bot-node/bin/node /opt/render-cli.ts --install-render-bots-cli
python3 -c 'import websocket'
useradd -m -s /bin/bash bot
useradd -m -s /bin/bash desktop
install -d -o bot -g bot /home/bot/workspace/outputs
install -d -o desktop -g desktop /home/desktop/Downloads /home/desktop/.config/openbox /home/desktop/.cache
printf '%s\n' '{"contractVersion":1,"nodeVersion":"24.18.0","architecture":"amd64","desktopTransport":"vnc-relay"}' > /opt/render-bots-image.json
chmod 644 /opt/render-bots-image.json
rm -rf /var/lib/apt/lists/* /tmp/bot-node.tar.xz /tmp/bot-node-shasums
