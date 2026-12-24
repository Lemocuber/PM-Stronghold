# Optional read-only comparison of the release and development installation.
param([string]$GameDir=$env:PROBABLY_STOLEN_GAME_DIR)
$ErrorActionPreference='Stop'
$build=Join-Path $PSScriptRoot '../build'
$mod=Join-Path $GameDir 'Mods/Stronghold'
$client=Join-Path $build 'Stronghold-1.0.0.zip'

function Compare-StrongholdEntry([IO.Compression.ZipArchiveEntry]$Entry,[string]$Path) {
    if (!$Entry -or $Entry.Length -ne (Get-Item -LiteralPath $Path).Length) { throw "Incomplete file $Path" }
    $inputStream=$Entry.Open()
    try {
        $expected=[System.Security.Cryptography.SHA256]::HashData($inputStream)
    } finally { $inputStream.Dispose() }
    $actual=(Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash
    if ($actual -cne [Convert]::ToHexString($expected)) { throw "Different file $Path" }
    return $actual
}

$zip=[IO.Compression.ZipFile]::OpenRead($client)
try {
    if ($zip.Entries.Count -ne 6 -or [IO.Directory]::GetFiles($mod,'*',[IO.SearchOption]::AllDirectories).Length -ne 6) {
        throw 'Unexpected installed layout'
    }
    foreach ($entry in $zip.Entries) {
        if ($entry.FullName -cnotmatch '^Stronghold/([A-Za-z0-9_.-]+)$') {throw 'Unexpected client entry'}
        $null=Compare-StrongholdEntry $entry (Join-Path $mod $Matches[1])
    }
    Write-Host "PASS six client files verified byte for byte"
} finally { $zip.Dispose() }
