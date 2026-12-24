# Optional development helper. Workshop users need no installer.
param([string]$GameDir=$env:PROBABLY_STOLEN_GAME_DIR,
      [string]$Package=(Join-Path $PSScriptRoot 'Stronghold-@@VERSION@@.zip'))
$ErrorActionPreference='Stop'
function Find-StrongholdGame {
    $steam=(Get-ItemProperty -Path 'HKCU:\Software\Valve\Steam' -ErrorAction SilentlyContinue).SteamPath
    if (!$steam) { return }
    $libraries=@($steam)
    $config=Join-Path $steam 'steamapps/libraryfolders.vdf'
    if(Test-Path -LiteralPath $config) {
        foreach($line in [IO.File]::ReadLines($config)) {
            if($line -match '^\s*"path"\s*"([^"]+)"') { $libraries+=$Matches[1].Replace('\\','\') }
        }
    }
    foreach ($folder in $libraries) {
        $dir=Join-Path $folder 'steamapps/common/Probably Stolen'
        if(Test-Path -LiteralPath (Join-Path $dir 'Probably Stolen.exe')) { return $dir }
    }
}
function Confirm-StrongholdGameClosed {
    if (Get-Process -Name 'Probably Stolen' -ErrorAction SilentlyContinue) { throw 'Please close Probably Stolen first.' }
}
Confirm-StrongholdGameClosed
if (!$GameDir) { $GameDir=Find-StrongholdGame }
if (!$GameDir -or !(Test-Path -LiteralPath (Join-Path $GameDir 'Probably Stolen.exe'))) {
    throw 'Could not locate Probably Stolen. Supply its game folder with -GameDir.'
}
$GameDir=(Resolve-Path -LiteralPath $GameDir).Path
$Package=(Resolve-Path -LiteralPath $Package).Path
$expected='@@SHA256@@'
Write-Host 'Verifying the release ZIP...'
if ((Get-FileHash -LiteralPath $Package -Algorithm SHA256).Hash -cne $expected) { throw 'Incorrect release SHA-256. Installation cancelled.' }
$stamp=[Guid]::NewGuid().ToString('N')
$mod=Join-Path $GameDir 'Mods/Stronghold'
$newMod=Join-Path $GameDir "Stronghold-stage-$stamp"
$oldMod=Join-Path $GameDir "ModBackups/Stronghold-$stamp"
if(Test-Path -LiteralPath $mod) {
    [xml]$prior=[IO.File]::ReadAllText((Join-Path $mod 'manifest.xml'))
    if ($prior.Manifest.ID -cne 'lemocuber_stronghold') { throw 'Another mod occupies the Stronghold folder.' }
}
foreach($folder in @($mod)) {
    if ((Test-Path -LiteralPath $folder) -and ((Get-Item -LiteralPath $folder).Attributes -band [IO.FileAttributes]::ReparsePoint)) {
        throw "Select an ordinary directory for installation. Link found at $folder"
    }
}
Add-Type -AssemblyName System.IO.Compression.FileSystem
$null=[IO.Directory]::CreateDirectory((Join-Path $GameDir 'Mods'))
$null=[IO.Directory]::CreateDirectory($newMod)
try {
    $zip=[IO.Compression.ZipFile]::OpenRead($Package)
    try {
        foreach($entry in $zip.Entries) {
            if ($entry.FullName -cmatch '^Stronghold/(manifest\.xml|Stronghold\.dll|LICENSE|NOTICE\.md|PORT-NOTICE\.md|THIRD-PARTY-NOTICES\.md)$') {
                $out=Join-Path $newMod $Matches[1]
            } else { throw 'Unexpected release entry.' }
            [IO.Compression.ZipFileExtensions]::ExtractToFile($entry,$out,$false)
            if ((Get-Item -LiteralPath $out).Length -ne $entry.Length) { throw "Incomplete extraction at $out" }
        }
    } finally { $zip.Dispose() }
    if ([IO.Directory]::GetFiles($newMod).Length -ne 6) { throw 'This release is missing files.' }
    Confirm-StrongholdGameClosed
    if (Test-Path -LiteralPath $mod) {
        $null=[IO.Directory]::CreateDirectory((Join-Path $GameDir 'ModBackups'))
        [IO.Directory]::Move($mod,$oldMod)
        Write-Host "Previous mod backed up in $oldMod"
    }
    [IO.Directory]::Move($newMod,$mod)
} catch {
    if ((Test-Path -LiteralPath $oldMod) -and !(Test-Path -LiteralPath $mod)) { [IO.Directory]::Move($oldMod,$mod) }
    throw
} finally {
    foreach ($stage in @($newMod)) {
        if (Test-Path -LiteralPath $stage) { [IO.Directory]::Delete($stage,$true) }
    }
}
Write-Host "Installed Stronghold @@VERSION@@ in $mod"
Write-Host 'Enable Probably Multiplayer and Stronghold Protocol in Mods. Restart the game. Open Stronghold with F6 on the main menu.'
