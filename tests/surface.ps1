param(
    [string]$GameDir=$env:PROBABLY_STOLEN_GAME_DIR,
    [string]$Node='node.exe',
    [ValidateSet('en','zh')][string]$Lang='en',
    [switch]$Offline,
    [switch]$Finish
)
$ErrorActionPreference='Stop'
. "$PSScriptRoot/peer.ps1"
if ($Offline -and $Finish) { throw 'Choose the offline menu or the full match.' }
if (!(Get-Process steam -ErrorAction SilentlyContinue)) { throw 'Start Steam first.' }
if (Get-Process 'Probably Stolen' -ErrorAction SilentlyContinue) { throw 'Close the game before this isolated test.' }
$dir=Join-Path $GameDir 'Probably Stolen_Data'
$root=Split-Path -Parent $PSScriptRoot
$steam=Join-Path $dir 'Managed/com.rlabrecque.steamworks.net.dll'
[void][Reflection.Assembly]::LoadFrom($steam)
[void][System.Runtime.InteropServices.NativeLibrary]::Load((Join-Path $dir 'Plugins/x86_64/steam_api64.dll'))
$refs=@((Get-ChildItem "$PSHOME/ref/*.dll").FullName)+@($steam,[Newtonsoft.Json.Linq.JObject].Assembly.Location)
Add-Type -Path "$PSScriptRoot/Native.cs" -ReferencedAssemblies $refs -CompilerOptions "/nowarn:1701"
$original=[Environment]::CurrentDirectory
$temp=[IO.Directory]::CreateTempSubdirectory('pm-stronghold-').FullName
$server=$null
$seed=''
try {
    [Environment]::CurrentDirectory=$temp
    [IO.File]::WriteAllText("$temp/steam_appid.txt",'480')
    if (!$Offline) {
        $peer=Start-StrongholdTestPeer $Node
        $server=$peer.Process
        $seed=$peer.Seed
    }
    $ok=[StrongholdTest.Native]::Trial($root,$temp,$seed,$Lang,$Offline.IsPresent,$Finish.IsPresent)
    if (!$ok) { throw 'Incomplete Steam Surface run' }
} finally {
    Stop-StrongholdTestPeer $server
    [Environment]::CurrentDirectory=$original
    $out=Join-Path $root 'build/checks'
    $null=New-Item -ItemType Directory -Force $out
    foreach ($file in Get-ChildItem -Path "$temp/*.bgra") {
        $img=[Drawing.Bitmap]::new(1920,1080,[Drawing.Imaging.PixelFormat]::Format32bppRgb)
        try {
            $bits=$img.LockBits([Drawing.Rectangle]::new(0,0,1920,1080),[Drawing.Imaging.ImageLockMode]::WriteOnly,$img.PixelFormat)
            try {
                $bytes=[IO.File]::ReadAllBytes($file.FullName)
                [Runtime.InteropServices.Marshal]::Copy($bytes,0,$bits.Scan0,$bytes.Length)
            } finally { $img.UnlockBits($bits) }
            $img.Save("$out/steam-$($file.BaseName).png",[Drawing.Imaging.ImageFormat]::Png)
        } finally { $img.Dispose() }
    }
    Remove-Item -LiteralPath $temp -Recurse -Force
}
