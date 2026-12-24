param([string]$GameDir=$env:PROBABLY_STOLEN_GAME_DIR,[string]$Python='python.exe',[string]$ContentRoot,
    [switch]$Downloads,[switch]$Party,[string]$Node='node.exe',
    [string]$Folder=(Join-Path $PSScriptRoot '../build/client/Stronghold'))
$ErrorActionPreference='Stop'
. "$PSScriptRoot/peer.ps1"
$managed=Join-Path $GameDir 'Probably Stolen_Data/Managed'
Add-Type -Path "$PSHOME/Microsoft.CodeAnalysis.dll"
Add-Type -Path "$PSHOME/Microsoft.CodeAnalysis.CSharp.dll"
[Microsoft.CodeAnalysis.MetadataReference[]]$refs=foreach ($lib in Get-ChildItem "$managed/*.dll") {
    [Microsoft.CodeAnalysis.MetadataReference]::CreateFromFile($lib.FullName)
}
[Microsoft.CodeAnalysis.SyntaxTree[]]$trees=foreach ($file in 'LoaderCheck.cs','TransportCheck.cs','MediaCheck.cs',
    'RegistrationCheck.cs','../src/PartyRegistration.cs',
    '../src/Library.cs','../src/MediaSource.cs','../src/MediaInstall.cs','../src/MediaSession.cs') {
    [Microsoft.CodeAnalysis.CSharp.CSharpSyntaxTree]::ParseText([IO.File]::ReadAllText("$PSScriptRoot/$file"))
}
$options=[Microsoft.CodeAnalysis.CSharp.CSharpCompilationOptions]::new([Microsoft.CodeAnalysis.OutputKind]::ConsoleApplication)
$build=[Microsoft.CodeAnalysis.CSharp.CSharpCompilation]::Create('LoaderCheck',$trees,$refs,$options)
$temp=[IO.Directory]::CreateTempSubdirectory('pm-stronghold-scan-').FullName
$peer=$null
$originalRoot=$env:PM_TEST_CONTENT_ROOT
$originalParty=$env:PM_TEST_PARTY
$originalDownloads=$env:PM_TEST_DOWNLOADS
try {
    $output=Join-Path $temp 'LoaderCheck.exe'
    $stream=[IO.File]::Create($output)
    $open=[Func[IO.Stream]]({ [IO.File]::OpenRead("$PSScriptRoot/../build/packed.tsv") }.GetNewClosure())
    $resource=[Microsoft.CodeAnalysis.ResourceDescription]::new('Stronghold.Media.tsv',$open,$true)
    try { $result=$build.Emit($stream,$null,$null,$null,[Microsoft.CodeAnalysis.ResourceDescription[]]@($resource)) } finally { $stream.Dispose() }
    if(!$result.Success) { $result.Diagnostics|ForEach-Object{Write-Host $_}; throw 'Test compilation failed.' }
    $env:PM_TEST_DOWNLOADS=if ($Downloads) { "$PSScriptRoot/../build/downloads" }
    $env:PM_TEST_CONTENT_ROOT=if ($ContentRoot) { (Resolve-Path -LiteralPath $ContentRoot).Path }
    $env:PM_TEST_PARTY=if ($Party) { '1' }
    $target=(Resolve-Path -LiteralPath $Folder).Path
    if ($Party) {
        $peer=Start-StrongholdTestPeer $Node
        $peer.Seed | & $Python "$PSScriptRoot/mono_check.py" $GameDir $output $target
    } else {
        & $Python "$PSScriptRoot/mono_check.py" $GameDir $output $target
    }
    if($LASTEXITCODE -ne 0) { throw "Loader check returned exit code $LASTEXITCODE" }
} finally {
    $env:PM_TEST_CONTENT_ROOT=$originalRoot
    $env:PM_TEST_DOWNLOADS=$originalDownloads
    $env:PM_TEST_PARTY=$originalParty
    Stop-StrongholdTestPeer $peer.Process
    Remove-Item -LiteralPath $temp -Recurse -Force
}
