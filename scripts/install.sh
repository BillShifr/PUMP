#!/usr/bin/env bash
# Спрашивает учётку ПТУЗ в этой консоли и запускает реестр.
# Введённые значения остаются в окружении процесса и никуда не записываются.
set -euo pipefail

cd "$(dirname "$0")/.."

if ! command -v node >/dev/null 2>&1; then
  echo "Нужен Node.js 22 или новее." >&2
  exit 1
fi

node_major="$(node -p "process.versions.node.split('.')[0]")"
if [[ "$node_major" -lt 22 ]]; then
  echo "Нужен Node.js 22 или новее, сейчас $(node -v)." >&2
  exit 1
fi

echo "Имена ФОМС с этой машины:"
for host in auth.ffoms.gov.ru client-iam.prod.pd20.foms.gtp ferzl.ffoms.gov.ru; do
  if getent hosts "$host" >/dev/null 2>&1; then
    echo "  $host находится"
  else
    echo "  $host не находится"
  fi
done

echo
echo "Сборка. Client ID, секрет, логин и пароль ПТУЗ будут запрошены следом и в файл не записываются."
npm ci
npm run build
exec bash scripts/start.sh
