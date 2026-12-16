# Запуск уже собранного реестра в PowerShell.
# Учётка ПТУЗ спрашивается в этом окне и в файл не пишется.
$ErrorActionPreference = "Stop"
Set-Location (Join-Path $PSScriptRoot "..")

if (-not (Test-Path ".next")) {
  Write-Host "Сборки ещё нет. В этом каталоге выполните: npm ci; npm run build"
  exit 1
}

function Read-Required([string]$Prompt, [switch]$Secret) {
  while ($true) {
    if ($Secret) {
      $secure = Read-Host $Prompt -AsSecureString
      $ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
      try { $value = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr) }
      finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr) }
    } else {
      $value = Read-Host $Prompt
    }
    $value = $value.Trim()
    if ($value) { return $value }
    Write-Host "Пустое значение не принимается."
  }
}

Write-Host "Сборка уже есть. Учётка ПТУЗ будет запрошена здесь и в файл не записывается."
$env:FERZL_CLIENT_ID = Read-Required "Client ID"
$env:FERZL_CLIENT_SECRET = Read-Required "Client Secret" -Secret
$env:FERZL_PTUZ_LOGIN = Read-Required "Логин ПТУЗ"
while ($true) {
  $env:FERZL_PTUZ_PASSWORD = Read-Required "Пароль ПТУЗ" -Secret
  $again = Read-Required "Пароль ПТУЗ ещё раз" -Secret
  if ($env:FERZL_PTUZ_PASSWORD -eq $again) { break }
  Write-Host "Пароли не совпали."
}

$soap = Read-Host "Адрес SOAP [https://client-iam.prod.pd20.foms.gtp]"
if (-not $soap) { $soap = "https://client-iam.prod.pd20.foms.gtp" }
$env:FERZL_SOAP_HOST = $soap.TrimEnd("/")

$env:FERZL_MODE = "live"
$env:FERZL_CONTOUR = "prod"
$env:FERZL_API_VERSION = "24.1.2"
$env:FERZL_TLS_INSECURE = "1"
$env:FERZL_COOKIE_SECURE = "0"
$env:PGLITE_DATA = Join-Path (Get-Location) ".pglite"

Write-Host "Учётка принята: $($env:FERZL_PTUZ_LOGIN). В файл не записана, в страницу пароль не подставляется."
Write-Host "Запуск. Окно не закрывайте. Страница: http://127.0.0.1:3847"
& npx.cmd next start -H 127.0.0.1 -p 3847
