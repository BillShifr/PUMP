#!/usr/bin/env bash
# Запускает уже собранный реестр. Учётку ПТУЗ спрашивает в консоли и в файл не пишет.
set -euo pipefail

cd "$(dirname "$0")/.."

if [[ ! -d .next ]]; then
  echo "Сборки ещё нет. Сначала выполните: bash scripts/install.sh" >&2
  exit 1
fi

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
    value="${value//$'\r'/}"
    value="${value#"${value%%[![:space:]]*}"}"
    value="${value%"${value##*[![:space:]]}"}"
    if [[ -n "$value" ]]; then
      printf -v "$__var" '%s' "$value"
      return
    fi
    echo "Пустое значение не принимается."
  done
}

echo "Сборка уже есть. Заново нужен только ввод учётки ПТУЗ, в файл она не пишется."

prompt_required FERZL_CLIENT_ID "Client ID" 0
prompt_required FERZL_CLIENT_SECRET "Client Secret" 1
prompt_required FERZL_PTUZ_LOGIN "Логин ПТУЗ" 0

while true; do
  prompt_required FERZL_PTUZ_PASSWORD "Пароль ПТУЗ" 1
  read -rsp "Пароль ПТУЗ ещё раз: " password_again
  echo
  password_again="${password_again//$'\r'/}"
  if [[ "$FERZL_PTUZ_PASSWORD" == "$password_again" ]]; then
    unset password_again
    break
  fi
  echo "Пароли не совпали."
  FERZL_PTUZ_PASSWORD=""
done

read -rp "Адрес SOAP [https://client-iam.prod.pd20.foms.gtp]: " soap_host
soap_host="${soap_host//$'\r'/}"
FERZL_SOAP_HOST="${soap_host:-https://client-iam.prod.pd20.foms.gtp}"
unset soap_host
FERZL_SOAP_HOST="${FERZL_SOAP_HOST%/}"

read -rp "Порт [3847]: " port_value
port_value="${port_value//$'\r'/}"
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
echo "Запуск на порту ${PORT}. Окно не закрывайте: так реестр останавливается."
echo "С вашего компьютера страница открывается через туннель: http://127.0.0.1:3487"
exec npm run start
