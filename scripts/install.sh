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

prompt_required() {
  local __var="$1"
  local prompt="$2"
  local silent="$3"
  local value=""
  while true; do
    if [[ "$silent" == 1 ]]; then
      read -rsp "$prompt: " value
      echo
    else
      read -rp "$prompt: " value
    fi
    value="${value#"${value%%[![:space:]]*}"}"
    value="${value%"${value##*[![:space:]]}"}"
    if [[ -n "$value" ]]; then
      printf -v "$__var" '%s' "$value"
      return
    fi
    echo "Пустое значение не принимается."
  done
}

prompt_required FERZL_CLIENT_ID "Client ID" 0
prompt_required FERZL_CLIENT_SECRET "Client Secret" 1
prompt_required FERZL_PTUZ_LOGIN "Логин ПТУЗ" 0

while true; do
  prompt_required FERZL_PTUZ_PASSWORD "Пароль ПТУЗ" 1
  read -rsp "Пароль ПТУЗ ещё раз: " password_again
  echo
  if [[ "$FERZL_PTUZ_PASSWORD" == "$password_again" ]]; then
    unset password_again
    break
  fi
  echo "Пароли не совпали."
  FERZL_PTUZ_PASSWORD=""
done

read -rp "Адрес SOAP [https://client-iam.prod.pd20.foms.gtp]: " soap_host
FERZL_SOAP_HOST="${soap_host:-https://client-iam.prod.pd20.foms.gtp}"
unset soap_host
FERZL_SOAP_HOST="${FERZL_SOAP_HOST%/}"

read -rp "Порт [3847]: " port_value
PORT="${port_value:-3847}"
unset port_value

export FERZL_MODE=live
export FERZL_CONTOUR=prod
export FERZL_API_VERSION=24.1.2
export FERZL_TLS_INSECURE=1
export FERZL_COOKIE_SECURE=0
export FERZL_SOAP_HOST
export FERZL_CLIENT_ID
export FERZL_CLIENT_SECRET
export FERZL_PTUZ_LOGIN
export FERZL_PTUZ_PASSWORD
export HOST=0.0.0.0
export PORT
export PGLITE_DATA="${PWD}/.pglite"

echo
echo "Запуск на ${HOST}:${PORT}. Страница: http://<адрес этой машины в ViPNet>:${PORT}"
echo "Первый экран спросит логин сотрудника реестра. Это не учётная запись ПТУЗ."
exec npm run start
