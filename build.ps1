param(
    [string]$GameDir=$env:PROBABLY_STOLEN_GAME_DIR,
    [string]$Archive,
    [switch]$CheckOnly,
    [switch]$ReuseMedia,
    [switch]$Install
)
$ErrorActionPreference='Stop'
if (!$GameDir) { throw 'Supply -GameDir or set PROBABLY_STOLEN_GAME_DIR.' }
$managed = Join-Path $GameDir 'Probably Stolen_Data/Managed'
if (!(Test-Path (Join-Path $managed 'Assembly-CSharp.dll'))) { throw "Game assemblies missing in $managed" }
. "$PSScriptRoot/scripts/Compile.ps1"
. "$PSScriptRoot/scripts/Resources.ps1"

$site=Join-Path $PSScriptRoot 'build/site'
$out=Join-Path $PSScriptRoot 'build/client/Stronghold'
$dll=Join-Path $out 'Stronghold.dll'
[xml]$manifest=Get-Content "$PSScriptRoot/manifest.xml" -Raw
if (!(Test-Path "$site/index.html") -or !(Test-Path "$PSScriptRoot/build/media.tsv")) {
    throw 'Stage the release and assemble the browser first. See README.md.'
}
function New-StrongholdResource([string]$Name,[string]$File) {
    $open=[Func[IO.Stream]]({ [IO.File]::OpenRead($File) }.GetNewClosure())
    [Microsoft.CodeAnalysis.ResourceDescription]::new($Name,$open,$true)
}
$null=[IO.Directory]::CreateDirectory($out)
foreach ($name in 'LICENSE','NOTICE.md','THIRD-PARTY-NOTICES.md','PORT-NOTICE.md') {
    Copy-Item "$PSScriptRoot/$name" $out -Force
}
if (!$ReuseMedia) { New-StrongholdMedia $PSScriptRoot $Archive }
$index="$PSScriptRoot/build/packed.tsv"
$pin=[regex]::Match([IO.File]::ReadAllText("$PSScriptRoot/scripts/delivery.py"),"PLAN='([a-f0-9]{64})'").Groups[1].Value
if ((Get-FileHash $index).Hash -ne $pin) { throw 'Catalog does not match the pinned media release.' }
if ((Compare-Object ([IO.File]::ReadAllLines("$PSScriptRoot/build/media.tsv")) ([IO.File]::ReadAllLines($index) | Where-Object { ! $_.StartsWith('@') }) -SyncWindow 0 -CaseSensitive)) {
    throw 'Media inventory mismatch.'
}
$files=[IO.Directory]::GetFiles($site,'*',[IO.SearchOption]::AllDirectories)
[Array]::Sort($files,[StringComparer]::Ordinal)
[Microsoft.CodeAnalysis.ResourceDescription[]]$resources=@(
    New-StrongholdResource 'Stronghold.Media.tsv' $index
    foreach ($file in $files) {
        $name=[IO.Path]::GetRelativePath($site,$file).Replace('\','/')
        New-StrongholdResource "web/$name" $file
    }
)
$source=@(Get-ChildItem "$PSScriptRoot/src/*.cs" | Sort-Object Name | ForEach-Object FullName)
$refs=(Get-ChildItem "$managed/*.dll").FullName
$bytes=Build-StrongholdAssembly $PSScriptRoot $source $refs $resources
[IO.File]::WriteAllBytes($dll,$bytes)
Copy-Item "$PSScriptRoot/manifest.xml" $out -Force
Write-Host "Built Stronghold.dll with $($files.Count) browser resources ($($bytes.Length) bytes)"
foreach ($name in 'DseCecil','0Harmony','UnityEngine.CoreModule','Assembly-CSharp') {
    [void][Reflection.Assembly]::LoadFrom((Join-Path $managed "$name.dll"))
}
[string[]]$allowed=@(Get-ChildItem "$managed/*.dll" | ForEach-Object BaseName)
$scan=[ModScanner]::Scan([string[]]@($dll),$allowed,$out,$false)
if ($scan.Refused -or $scan.Error -or $scan.HardFlags.Count -or $scan.UsesDeprecatedCapability -or $scan.Pending.Count) {
    throw "Loader scan failed. $($scan.Error) $($scan.HardFlags -join ', ') $($scan.Pending -join ', ') $($scan.DeprecatedCapabilities -join ', ')"
}
if (($scan.Capabilities -join ',') -cne 'network,steam' -or ($manifest.Manifest.Capabilities.Capability -join ',') -cne 'network,steam') {
    throw "Expected network and steam only. Scanner found $($scan.Capabilities -join ', ')"
}
Write-Host "Loader scan passed ($($scan.MethodsScanned) methods). Capabilities: $($scan.Capabilities -join ', ')"
if (!$CheckOnly) {
    . "$PSScriptRoot/scripts/Pack.ps1"
    New-StrongholdPackage $out "$PSScriptRoot/build/Stronghold-$($manifest.Manifest.ModVersion).zip"
}
if (!$CheckOnly) {
    $hash=(Get-FileHash "$PSScriptRoot/build/Stronghold-$($manifest.Manifest.ModVersion).zip").Hash
    $installer=[IO.File]::ReadAllText("$PSScriptRoot/scripts/Install.ps1").Replace('@@SHA256@@',$hash).Replace('@@VERSION@@',$manifest.Manifest.ModVersion)
    [IO.File]::WriteAllText("$PSScriptRoot/build/Install-Stronghold.ps1",$installer,[Text.UTF8Encoding]::new($true))
}
if ($Install) {
    if ($CheckOnly) { throw 'Choose either -Install or -CheckOnly.' }
    & "$PSScriptRoot/build/Install-Stronghold.ps1" -GameDir $GameDir
}
