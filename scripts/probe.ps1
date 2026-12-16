$ErrorActionPreference = "Stop"
Set-Location (Join-Path $PSScriptRoot "..")

function Read-Plain([string]$Prompt, [switch]$Secret) {
  if ($Secret) {
    $secure = Read-Host $Prompt -AsSecureString
    $ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
    try { return [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr) }
    finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr) }
  }
  return (Read-Host $Prompt).Trim()
}

$id = Read-Plain "Client ID"
$secret = Read-Plain "Client Secret" -Secret
$login = Read-Plain "PTUZ login"
$password = Read-Plain "PTUZ password" -Secret

Write-Host "token..."
$raw = & curl.exe -sS --connect-timeout 10 --max-time 20 -X POST "https://auth.ffoms.gov.ru/auth/realms/FomsAuth/protocol/openid-connect/token" -H "Content-Type: application/x-www-form-urlencoded" --data-urlencode "grant_type=password" --data-urlencode "client_id=$id" --data-urlencode "client_secret=$secret" --data-urlencode "username=$login" --data-urlencode "password=$password"
$parsed = $raw | ConvertFrom-Json
if (-not $parsed.access_token) {
  Write-Host $parsed.error_description
  exit 1
}

$urls = @(
  "https://ferzl.ffoms.gov.ru/erzl/api/ws/26.2.3/wsdl/mpiAsyncOperationsServiceWs.wsdl",
  "https://ferzl.ffoms.gov.ru/erzl/api/mo/ws/24.3.3/wsdl/mpiAsyncOperationsServiceWs.wsdl",
  "https://ferzl.ffoms.gov.ru/erzl/api/mo/ws/24.3.3/mpiAsyncOperationsServiceWs",
  "https://ferzl.ffoms.gov.ru/erzl/api/mo/ws/24.1.4/mpiAsyncOperationsServiceWs",
  "https://ferzl.ffoms.gov.ru/erzl/api/mo/ws/26.2.2/mpiAsyncOperationsServiceWs",
  "https://ferzl.ffoms.gov.ru/erzl/api/mo/ws/26.2.3/wsdl/mpiAsyncOperationsServiceWs.wsdl",
  "https://client-iam.prod.pd20.foms.gtp/erzl/api/mo/ws/24.3.3/mpiAsyncOperationsServiceWs",
  "https://client-iam.prod.pd20.foms.gtp/erzl/api/t-foms/integration/ws/24.1.2/wsdl/mpiPersonInfoServiceWs"
)
foreach ($u in $urls) {
  Write-Host "check $u"
  $code = & curl.exe -sS -o NUL -w "%{http_code}" --connect-timeout 8 --max-time 15 -H "Authorization: Bearer $($parsed.access_token)" $u
  Write-Host "$code $u"
}
