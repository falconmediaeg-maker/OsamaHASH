#!/bin/bash
set -e
echo "=== YoussefBot Setup ==="

curl -fsSL https://deb.nodesource.com/setup_20.x | bash -
apt-get install -y nodejs
echo "Node.js: $(node -v)"

npm i

npx puppeteer browsers install chrome

CHROME_PATH=$(find /root/.cache/puppeteer -name chrome -type f 2>/dev/null | head -1)
if [ -z "$CHROME_PATH" ]; then
  CHROME_PATH=$(find ~/.cache/puppeteer -name chrome -type f 2>/dev/null | head -1)
fi
echo "Chrome: $CHROME_PATH"

npm run db:push

cat > ecosystem.config.cjs << EOF2
module.exports = {
  apps: [{
    name: 'yousefbot',
    script: 'npm',
    args: 'run dev',
    env: {
      NODE_ENV: 'development',
      PORT: '3000',
      DATABASE_URL: '$DATABASE_URL',
      WEBSHARE_PROXY_URL: '$WEBSHARE_PROXY_URL',
      CHROMIUM_PATH: '$CHROME_PATH'
    }
  }]
};
EOF2

echo "=== Done! ==="
echo "Chrome path: $CHROME_PATH"
echo ""
echo "Now run:"
echo "  pm2 start ecosystem.config.cjs"
echo "  pm2 save"
echo "  ufw allow 3000"
