# Exercise the installer in a temporary tree using text-only stand-ins.
# The generated fixture script has neither Steam discovery nor a real profile.
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
$temp=Join-Path ([IO.Path]::GetTempPath()) ('stronghold-setup-check-'+[Guid]::NewGuid().ToString('N'))
$null=[IO.Directory]::CreateDirectory($temp)
try {
    $fake=Join-Path $temp 'Game'
    $null=[IO.Directory]::CreateDirectory($fake)
    [IO.File]::WriteAllText((Join-Path $fake 'Probably Stolen.exe'),'placeholder')
    $archive=Join-Path $temp 'candidate.zip'
    $zip=[IO.Compression.ZipFile]::Open($archive,[IO.Compression.ZipArchiveMode]::Create)
    try {
        function Add-StrongholdStandIn([string]$Name,[string]$Value) {
            $entry=$zip.CreateEntry("Stronghold/$Name")
            $stream=$entry.Open()
            try {
                $bytes=[Text.Encoding]::UTF8.GetBytes($Value)
                $stream.Write($bytes,0,$bytes.Length)
            } finally { $stream.Dispose() }
        }
        Add-StrongholdStandIn 'manifest.xml' '<Manifest><ID>lemocuber_stronghold</ID></Manifest>'
        foreach ($file in 'Stronghold.dll','LICENSE','NOTICE.md','PORT-NOTICE.md','THIRD-PARTY-NOTICES.md','Content/catalog.txt') {
            Add-StrongholdStandIn $file 'example'
        }
        for($n=1;$n -le 446;$n++) { Add-StrongholdStandIn "Content/set-$n.resources" "file$n" }
    } finally { $zip.Dispose() }
    $script=Join-Path $temp 'Install-Test.ps1'
    $source=[IO.File]::ReadAllText((Join-Path $PSScriptRoot '../scripts/Install.ps1'))
    $source=$source.Replace('@@VERSION@@','fixture').Replace('@@SHA256@@',(Get-FileHash $archive).Hash)
    $source=$source.Replace("[Environment]::GetFolderPath('UserProfile')",'$PSScriptRoot')
    $source=$source.Replace('if (!$GameDir) { $GameDir=Find-StrongholdGame }','if (!$GameDir) { throw "Game directory required" }')
    if ($source.Contains('GetFolderPath') -or !$source.Contains('$root=Join-Path ($PSScriptRoot)') -or $source.Contains('=Find-StrongholdGame')) {
        throw 'Could not isolate the synthetic installation'
    }
    [IO.File]::WriteAllText($script,$source)
    $root=Join-Path $temp 'AppData/LocalLow/Questing Goose Studio/Probably Stolen/ModData/lemocuber_stronghold'
    $item=Join-Path $root 'Media/0.4.2/Content/set-2.resources'
    $profile=Join-Path $root 'profile-v1.json'
    & $script -GameDir $fake -Package $archive 6>$null
    if ([IO.File]::ReadAllText($item) -cne 'file2') {throw 'Fresh setup failed'}
    [IO.File]::WriteAllText($profile,'{"example":1}')
    $stamp=[DateTime]::UtcNow.AddDays(-3)
    [IO.File]::SetLastWriteTimeUtc($item,$stamp)
    & $script -GameDir $fake -Package $archive 6>$null
    if ([Math]::Abs(([IO.File]::GetLastWriteTimeUtc($item)-$stamp).TotalSeconds) -gt 2) {throw 'Matching media replaced'}
    if ((Get-ChildItem -Path "$root/Media" -Filter 'backup-*').Count) {throw 'Redundant media backup'}
    [IO.File]::WriteAllText($item,'fileX')
    & $script -GameDir $fake -Package $archive 6>$null
    if ([IO.File]::ReadAllText($item) -cne 'file2') {throw 'Same-length corruption survived'}
    $prior=Get-ChildItem -Path "$root/Media" -Directory -Filter 'backup-*'
    if (@($prior).Count -ne 1 -or [IO.File]::ReadAllText((Join-Path $prior.FullName 'Content/set-2.resources')) -cne 'fileX') {
        throw 'Previous media missing'
    }
    [IO.File]::Delete($item)
    & $script -GameDir $fake -Package $archive 6>$null
    if ([IO.File]::ReadAllText($item) -cne 'file2') {throw 'Missing file was not restored'}
    if ([IO.File]::ReadAllText($profile) -cne '{"example":1}') {throw 'Profile changed'}
    Write-Host 'PASS clean install, matching media reuse, same-size change, missing file, backup and profile preservation'
} finally {
    [IO.Directory]::Delete($temp,$true)
}
