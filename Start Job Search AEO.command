#!/bin/zsh
cd "${0:A:h}" || exit 1
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
export PORT=4317
url=http://127.0.0.1:4317
if curl --noproxy '*' -fs "$url/" | grep -q 'Job Search AEO · Candidate visibility'; then
  open "$url"
  exit
fi
if [ ! -d node_modules ]; then npm ci || exit 1; fi
(sleep 1; open "$url") &
exec node server.cjs
