# Used by "Start RetroShelf.bat": downloads the official Node build into this folder (no installer, no admin).
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'   # the progress bar makes downloads very slow in Windows PowerShell
Set-Location $PSScriptRoot
$version = 'v22.12.0'
$arch = if ($env:PROCESSOR_ARCHITECTURE -eq 'ARM64') { 'arm64' } else { 'x64' }
$name = "node-$version-win-$arch"
$base = "https://nodejs.org/dist/$version/"
try {
  Invoke-WebRequest -UseBasicParsing ($base + "$name.zip") -OutFile node.zip
  $sums = (Invoke-WebRequest -UseBasicParsing ($base + 'SHASUMS256.txt')).Content
  $line = ($sums -split "`n") | Where-Object { $_.Trim().EndsWith("  $name.zip") } | Select-Object -First 1
  if (-not $line) { throw 'No checksum for the Node download.' }
  $want = $line.Trim().Split(' ')[0].ToLower()
  $have = (Get-FileHash node.zip -Algorithm SHA256).Hash.ToLower()
  if ($want -ne $have) { throw 'The Node download did not match its checksum, so it was thrown away.' }
  if (Test-Path node-unzip) { Remove-Item node-unzip -Recurse -Force }
  Expand-Archive node.zip -DestinationPath node-unzip
  if (Test-Path node) { Remove-Item node -Recurse -Force }
  Move-Item (Join-Path node-unzip $name) node
} catch {
  Write-Host $_.Exception.Message
  exit 1
} finally {
  if (Test-Path node.zip) { Remove-Item node.zip -Force }
  if (Test-Path node-unzip) { Remove-Item node-unzip -Recurse -Force }
}
