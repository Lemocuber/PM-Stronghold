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
        foreach ($file in 'Stronghold.dll','LICENSE','NOTICE.md','PORT-NOTICE.md','THIRD-PARTY-NOTICES.md') {
            Add-StrongholdStandIn $file 'example'
        }
    } finally { $zip.Dispose() }
    $script=Join-Path $temp 'Install-Test.ps1'
    $source=[IO.File]::ReadAllText((Join-Path $PSScriptRoot '../scripts/Install.ps1'))
    $source=$source.Replace('@@VERSION@@','fixture').Replace('@@SHA256@@',(Get-FileHash $archive).Hash)
    if ($source.Contains('GetFolderPath') -or $source.Contains('ModData')) { throw 'Installer touches private files' }
    [IO.File]::WriteAllText($script,$source)
    $mod=Join-Path $fake 'Mods/Stronghold'
    & $script -GameDir $fake -Package $archive 6>$null
    if ([IO.Directory]::GetFiles($mod).Count -ne 6) {throw 'Missing release files'}
    [IO.File]::WriteAllText((Join-Path $mod 'Stronghold.dll'),'previous')
    & $script -GameDir $fake -Package $archive 6>$null
    $previous=(Get-ChildItem -Path "$fake/ModBackups" -Directory -Filter 'Stronghold-*').FullName
    if ([IO.File]::ReadAllText("$previous/Stronghold.dll") -cne 'previous') {throw 'Previous client backup missing'}
    if ([IO.File]::ReadAllText("$mod/Stronghold.dll") -cne 'example') {throw 'Client update failed'}
    if (Test-Path "$mod/Content") {throw 'Bundled media'}
    Write-Host 'PASS clean client install and backup with no media'
} finally {
    [IO.Directory]::Delete($temp,$true)
}
