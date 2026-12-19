param(
  [ValidateSet('100', '250', '500', '1000')][string]$Vus = '100',
  [string]$Hold = '1m'
)

$envFile = Join-Path $PSScriptRoot '.env'
if (-not (Test-Path -LiteralPath $envFile)) { throw 'Copy .env.example to load-testing/.env and configure it first.' }
foreach ($line in Get-Content -LiteralPath $envFile) {
  if ($line -match '^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=(.*)$') {
    $key = $matches[1]
    $value = $matches[2].Trim().Trim('"').Trim("'")
    [Environment]::SetEnvironmentVariable($key, $value, 'Process')
  }
}

$required = @('DEVTRACK_BASE_URL', 'LOAD_TEST_DB_URI', 'LOAD_TEST_JWT_SECRET', 'LOAD_TEST_PRIMARY_EMAIL', 'LOAD_TEST_PRIMARY_PASSWORD', 'LOAD_TEST_SECOND_EMAIL', 'LOAD_TEST_SECOND_PASSWORD')
foreach ($key in $required) {
  if (-not [Environment]::GetEnvironmentVariable($key, 'Process')) { throw "Required variable $key is missing from load-testing/.env." }
}
if ($env:LOAD_TEST_DB_URI -notmatch 'devtrack_loadtest') { throw 'LOAD_TEST_DB_URI must name a dedicated devtrack_loadtest database.' }

$env:LOAD_TEST_VUS = $Vus
$env:LOAD_TEST_HOLD = $Hold
$k6 = (Get-Command k6 -ErrorAction SilentlyContinue).Source
if (-not $k6) { $k6 = 'C:\Program Files\k6\k6.exe' }
if (-not (Test-Path -LiteralPath $k6)) { throw 'Install k6, then retry.' }
$reportPath = Join-Path $PSScriptRoot "reports-$Vus.json"
& $k6 run --summary-export $reportPath (Join-Path $PSScriptRoot 'devtrack.js')
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
