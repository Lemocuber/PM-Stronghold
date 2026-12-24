# Offline performance test for the game team. Never bundled with the mod.
# The standalone Mono process only calls the public read-only Compute API.
param(
    [string]$GameDir=$env:PROBABLY_STOLEN_GAME_DIR,
    [string]$Python='python.exe',
    [string]$Folder=(Join-Path $PSScriptRoot '../build/client/Stronghold'),
    [switch]$CompareDesktop
)
$ErrorActionPreference='Stop'
$managed=Join-Path $GameDir 'Probably Stolen_Data/Managed'
$root=(Resolve-Path -LiteralPath $Folder).Path
$paths=Get-ChildItem -LiteralPath $root -Recurse -File
Write-Host "$($paths.Count) files, $(($paths | Measure-Object Length -Sum).Sum) bytes"
Add-Type -Path "$PSHOME/Microsoft.CodeAnalysis.dll"
Add-Type -Path "$PSHOME/Microsoft.CodeAnalysis.CSharp.dll"
[Microsoft.CodeAnalysis.MetadataReference[]]$refs=foreach ($dll in Get-ChildItem "$managed/*.dll") {
    [Microsoft.CodeAnalysis.MetadataReference]::CreateFromFile($dll.FullName)
}
$source=@'
using System;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using System.Xml;

static class MeasureFingerprint
{
    static int Main(string[] args)
    {
        string root = args[0];
        var xml = new XmlDocument { XmlResolver = null };
        xml.Load(Path.Combine(root, "manifest.xml"));
        var manifest = new ModManifest {
            ID = xml.SelectSingleNode("Manifest/ID").InnerText,
            Assemblies = xml.SelectNodes("Manifest/Assemblies/Assembly")
                .Cast<XmlElement>().Select(e => e.InnerText).ToList()
        };
        var watch = Stopwatch.StartNew();
        var main = ModFingerprint.Compute(root, manifest, false);
        if (main == null || string.IsNullOrEmpty(main.FolderHash)) return 2;
        Console.WriteLine($"Mono synchronous {watch.Elapsed.TotalSeconds:F2}s");
        Console.Out.Flush();

        // A timer loop models a responsive caller. No Unity rendering runs here.
        watch.Restart();
        var task = Task.Run(() => ModFingerprint.Compute(root, manifest, false));
        int ticks = 0;
        long previous = 0, worst = 0;
        while (!task.IsCompleted) {
            Thread.Sleep(16);
            long now = watch.ElapsedMilliseconds;
            worst = Math.Max(worst, now - previous);
            previous = now;
            ++ticks;
        }
        var worker = task.GetAwaiter().GetResult();
        Console.WriteLine($"Mono worker {watch.Elapsed.TotalSeconds:F2}s, {ticks} caller ticks, longest gap {worst} ms");
        if (worker == null || main.Combined != worker.Combined ||
            main.ManifestHash != worker.ManifestHash || main.FolderHash != worker.FolderHash ||
            !main.Files.SequenceEqual(worker.Files)) return 3;
        Console.WriteLine("Identical manifest, file, folder and combined results");
        return 0;
    }
}
'@
$options=[Microsoft.CodeAnalysis.CSharp.CSharpCompilationOptions]::new([Microsoft.CodeAnalysis.OutputKind]::ConsoleApplication)
$compilation=[Microsoft.CodeAnalysis.CSharp.CSharpCompilation]::Create('MeasureFingerprint',
    [Microsoft.CodeAnalysis.SyntaxTree[]]@([Microsoft.CodeAnalysis.CSharp.CSharpSyntaxTree]::ParseText($source)),
    $refs,$options)
$temp=[IO.Directory]::CreateTempSubdirectory('stronghold-timing-').FullName
try {
    $exe=Join-Path $temp 'MeasureFingerprint.exe'
    $stream=[IO.File]::Create($exe)
    try { $result=$compilation.Emit($stream) } finally { $stream.Dispose() }
    if (!$result.Success) { throw ($result.Diagnostics -join [Environment]::NewLine) }
    & $Python "$PSScriptRoot/../tests/mono_check.py" $GameDir $exe $root
    if ($LASTEXITCODE) { throw "Standalone test returned $LASTEXITCODE" }
} finally { Remove-Item -LiteralPath $temp -Recurse -Force }

if ($CompareDesktop) {
    # Same public API and directory in PowerShell's runtime. This is only a
    # performance comparison. All release checks use the game's own runtime.
    foreach ($name in 'DseCecil','0Harmony','UnityEngine.CoreModule','Assembly-CSharp') {
        [void][Reflection.Assembly]::LoadFrom((Join-Path $managed "$name.dll"))
    }
    [xml]$xml=Get-Content "$root/manifest.xml" -Raw
    $manifest=[ModManifest]::new()
    $manifest.ID=$xml.Manifest.ID
    $manifest.Assemblies=[System.Collections.Generic.List[string]]@($xml.Manifest.Assemblies.Assembly)
    $timer=[Diagnostics.Stopwatch]::StartNew()
    $fp=[ModFingerprint]::Compute($root,$manifest,$false)
    if (!$fp -or !$fp.FolderHash) { throw 'Desktop fingerprint failed' }
    Write-Host ("{0} synchronous {1:F2}s" -f [System.Runtime.InteropServices.RuntimeInformation]::FrameworkDescription,$timer.Elapsed.TotalSeconds)
}
