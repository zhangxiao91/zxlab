#!/bin/zsh
set -eu
cd "${0:A:h}"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
if command -v fnm >/dev/null; then
  eval "$(fnm env --shell zsh)"
  fnm use --silent-if-unchanged
fi
note_file=$(osascript -e 'POSIX path of (choose file with prompt "选择一篇要预览的 Markdown 笔记" of type {"md", "net.daringfireball.markdown"})') || exit 0
if [[ -n "$(git status --porcelain --untracked-files=no)" ]]; then
  echo "发布工具中还有未保存的代码变动，请先检查。"
  exit 1
fi
git pull --ff-only origin site/zxai-trade
if [[ ! -x node_modules/.bin/astro || package-lock.json -nt node_modules/.package-lock.json ]]; then
  npm ci
fi
git submodule update --init --recursive
node --env-file=sites/zxai-trade/public.env --run build:yuzi
exec node --experimental-strip-types scripts/notes-desk.ts "$note_file"
