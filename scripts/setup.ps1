# Project-local SDKs for Windows x64. No machine PATH changes.
$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot)
New-Item -ItemType Directory -Path .tools -Force | Out-Null
function Get-VerifiedArchive([string]$Url, [string]$File, [string]$Algorithm, [string]$Hash) {
    if (-not (Test-Path $File)) {
        curl.exe -fsSL --retry 2 $Url -o $File
        if ($LASTEXITCODE) { throw "Download failed: $Url" }
    }
    if ((Get-FileHash -LiteralPath $File -Algorithm $Algorithm).Hash -ne $Hash) {
        throw "Checksum mismatch: $File"
    }
}
if (-not (Test-Path .tools/dotnet/dotnet.exe)) {
    Get-VerifiedArchive 'https://builds.dotnet.microsoft.com/dotnet/Sdk/10.0.405/dotnet-sdk-10.0.405-win-x64.zip' '.tools/sdk.zip' 'SHA512' '0f6f74b00a3a610520f722ae54ef00fdd5039df797eae23f42ed705a0d7d156759ca4aedbf888f5039d60d75e9a547e330e03e3f73a567a06c519fb09237c282'
    New-Item -ItemType Directory -Path .tools/dotnet -Force | Out-Null
    tar.exe -xf .tools/sdk.zip -C .tools/dotnet
    if ($LASTEXITCODE) { throw 'SDK extraction failed' }
}
if (-not (Test-Path .tools/node/npm.cmd)) {
    Get-VerifiedArchive 'https://nodejs.org/dist/v24.24.0/node-v24.24.0-win-x64.zip' '.tools/node.zip' 'SHA256' '97cde0e6f2bfc44422cdb37ea507ca06f257b8bd70852ee532d44684e46561fc'
    tar.exe -xf .tools/node.zip -C .tools
    if ($LASTEXITCODE) { throw 'Node extraction failed' }
    Rename-Item -LiteralPath .tools/node-v24.24.0-win-x64 -NewName node
}
