# Generated with the matching release hash. Run in the same Windows account
# as Probably Stolen. Installs no programs, services or developer tools.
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
function Test-StrongholdMediaMatch($Archive,[string]$Directory) {
    # Verify every existing file before a code-only update. A stale marker
    # alone must never prevent a repair. Leave any other files untouched.
    $content=Join-Path $Directory 'Content'
    if (!(Test-Path -LiteralPath $content -PathType Container)) { return $false }
    if ((Get-Item -LiteralPath $content).Attributes -band [IO.FileAttributes]::ReparsePoint) { return $false }
    $checked=0
    foreach ($item in $Archive.Entries) {
        if ($item.FullName -cnotmatch '^Stronghold/Content/(catalog\.txt|[A-Za-z0-9_-]+\.resources)$') { continue }
        $path=Join-Path $content $Matches[1]
        if (!(Test-Path -LiteralPath $path -PathType Leaf)) { return $false }
        $file=Get-Item -LiteralPath $path
        if ($file.Length -ne $item.Length -or ($file.Attributes -band [IO.FileAttributes]::ReparsePoint)) { return $false }
        $stream=$item.Open()
        try { $expectedHash=(Get-FileHash -InputStream $stream -Algorithm SHA256).Hash }
        finally { $stream.Dispose() }
        if ((Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash -cne $expectedHash) { return $false }
        $checked++
    }
    return $checked -eq 447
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
$root=Join-Path ([Environment]::GetFolderPath('UserProfile')) 'AppData/LocalLow/Questing Goose Studio/Probably Stolen/ModData/lemocuber_stronghold'
$stamp=[Guid]::NewGuid().ToString('N')
$mod=Join-Path $GameDir 'Mods/Stronghold'
$data=Join-Path $root 'Media/0.4.2'
$newMod=Join-Path $GameDir "Stronghold-stage-$stamp"
$newData=Join-Path $root "Media/stage-$stamp"
$oldMod=Join-Path $GameDir "ModBackups/Stronghold-$stamp"
$oldData=Join-Path $root "Media/backup-$stamp"
if(Test-Path -LiteralPath $mod) {
    [xml]$prior=[IO.File]::ReadAllText((Join-Path $mod 'manifest.xml'))
    if ($prior.Manifest.ID -cne 'lemocuber_stronghold') { throw 'Another mod occupies the Stronghold folder.' }
}
foreach($folder in @($mod,$root,$data)) {
    if ((Test-Path -LiteralPath $folder) -and ((Get-Item -LiteralPath $folder).Attributes -band [IO.FileAttributes]::ReparsePoint)) {
        throw "Select an ordinary directory for installation. Link found at $folder"
    }
}
Add-Type -AssemblyName System.IO.Compression.FileSystem
$null=[IO.Directory]::CreateDirectory((Join-Path $GameDir 'Mods'))
$null=[IO.Directory]::CreateDirectory($newMod)
$null=[IO.Directory]::CreateDirectory((Join-Path $newData 'Content'))
$installedData=$false
try {
    $zip=[IO.Compression.ZipFile]::OpenRead($Package)
    try {
        $reuseMedia=Test-StrongholdMediaMatch $zip $data
        if ($reuseMedia) { Write-Host 'All installed media matches the release. Reusing existing files.' }
        foreach($entry in $zip.Entries) {
            if ($entry.FullName -cmatch '^Stronghold/(manifest\.xml|Stronghold\.dll|LICENSE|NOTICE\.md|PORT-NOTICE\.md|THIRD-PARTY-NOTICES\.md)$') {
                $out=Join-Path $newMod $Matches[1]
            } elseif ($entry.FullName -cmatch '^Stronghold/(Content/(?:catalog\.txt|[A-Za-z0-9_-]+\.resources))$') {
                if ($reuseMedia) { continue }
                $out=Join-Path $newData $Matches[1]
            } else { throw 'Unexpected release entry.' }
            [IO.Compression.ZipFileExtensions]::ExtractToFile($entry,$out,$false)
            if ((Get-Item -LiteralPath $out).Length -ne $entry.Length) { throw "Incomplete extraction at $out" }
        }
    } finally { $zip.Dispose() }
    if ([IO.Directory]::GetFiles($newMod).Length -ne 6 -or
        (!$reuseMedia -and ([IO.Directory]::GetFiles("$newData/Content","*.resources").Length -ne 446 -or
        ![IO.File]::Exists("$newData/Content/catalog.txt")))) {
        throw 'This release is missing files.'
    }
    Confirm-StrongholdGameClosed
    if (Test-Path -LiteralPath $mod) {
        $null=[IO.Directory]::CreateDirectory((Join-Path $GameDir 'ModBackups'))
        [IO.Directory]::Move($mod,$oldMod)
        Write-Host "Previous mod backed up in $oldMod"
    }
    if (!$reuseMedia -and (Test-Path -LiteralPath $data)) {
        [IO.Directory]::Move($data,$oldData)
        Write-Host "Previous media backed up in $oldData"
    }
    if (!$reuseMedia) {
        [IO.Directory]::Move($newData,$data)
        $installedData=$true
    }
    [IO.Directory]::Move($newMod,$mod)
} catch {
    if ($installedData) { [IO.Directory]::Move($data,$newData) }
    if ((Test-Path -LiteralPath $oldData) -and !(Test-Path -LiteralPath $data)) { [IO.Directory]::Move($oldData,$data) }
    if ((Test-Path -LiteralPath $oldMod) -and !(Test-Path -LiteralPath $mod)) { [IO.Directory]::Move($oldMod,$mod) }
    throw
} finally {
    foreach ($stage in @($newMod,$newData)) {
        if (Test-Path -LiteralPath $stage) { [IO.Directory]::Delete($stage,$true) }
    }
}
Write-Host "Installed Stronghold @@VERSION@@ in $mod"
Write-Host "Game media in $data"
Write-Host 'Enable Probably Multiplayer and Stronghold Protocol in Mods. Restart the game. Open Stronghold with F6 on the main menu.'
