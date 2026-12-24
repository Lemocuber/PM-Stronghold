# Read-only comparison of the player download, client archive and local install.
param([string]$GameDir=$env:PROBABLY_STOLEN_GAME_DIR,
      [string]$PrivateDir=(Join-Path ([Environment]::GetFolderPath('UserProfile')) 'AppData/LocalLow/Questing Goose Studio/Probably Stolen/ModData/lemocuber_stronghold'))
$ErrorActionPreference='Stop'
$build=Join-Path $PSScriptRoot '../build'
$mod=Join-Path $GameDir 'Mods/Stronghold'
$media=Join-Path $PrivateDir 'Media/0.4.2'
$client=Join-Path $build 'Stronghold-1.0.0.zip'
$setup=Join-Path $build 'Install-Stronghold.ps1'
$package=Join-Path $build 'Stronghold-Windows-1.0.0.zip'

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

$zip=[IO.Compression.ZipFile]::OpenRead($package)
try {
    if ($zip.Entries.Count -ne 3) { throw 'Unexpected installer layout' }
    $parent='Stronghold-Windows-1.0.0/'
    if (!$zip.GetEntry($parent+'README.txt')) { throw 'Missing installation guide' }
    $null=Compare-StrongholdEntry $zip.GetEntry($parent+'Install-Stronghold.ps1') $setup
    $pin=Compare-StrongholdEntry $zip.GetEntry($parent+'Stronghold-1.0.0.zip') $client
    if (![IO.File]::ReadAllText($setup).Contains($pin)) { throw 'Installer and client are from different releases' }
} finally { $zip.Dispose() }
Write-Host 'PASS Windows download, installer and pinned inner ZIP'

$zip=[IO.Compression.ZipFile]::OpenRead($client)
try {
    $code=0
    $assets=0
    foreach ($entry in $zip.Entries) {
        if ($entry.FullName -cmatch '^Stronghold/(Content/[A-Za-z0-9_-]+\.(resources|txt))$') {
            $path=Join-Path $media $Matches[1]
            $assets++
        } elseif ($entry.FullName -cmatch '^Stronghold/([A-Za-z0-9_.-]+)$') {
            $path=Join-Path $mod $Matches[1]
            $code++
        } else { throw 'Unexpected client entry' }
        $null=Compare-StrongholdEntry $entry $path
    }
    if ($code -ne 6 -or $assets -ne 447 -or
        [IO.Directory]::GetFiles($mod,'*',[IO.SearchOption]::AllDirectories).Length -ne $code -or
        [IO.Directory]::GetFiles($media,'*',[IO.SearchOption]::AllDirectories).Length -ne $assets) { throw 'Unexpected installed layout' }
    Write-Host "PASS $code mod files and $assets private content files verified byte for byte"
} finally { $zip.Dispose() }
