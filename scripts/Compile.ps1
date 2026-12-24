# PowerShell 7 supplies Roslyn. Use the same embedded translations for the client and loader tests.
Add-Type -Path (Join-Path $PSHOME 'Microsoft.CodeAnalysis.dll')
Add-Type -Path (Join-Path $PSHOME 'Microsoft.CodeAnalysis.CSharp.dll')
. "$PSScriptRoot/Localization.ps1"

function Build-StrongholdAssembly([string]$ProjectDir, [string[]]$Sources, [string[]]$References,
        [Microsoft.CodeAnalysis.ResourceDescription[]]$Resources = @()) {
    [Microsoft.CodeAnalysis.SyntaxTree[]]$trees = foreach ($path in $Sources) {
        [Microsoft.CodeAnalysis.CSharp.CSharpSyntaxTree]::ParseText([IO.File]::ReadAllText($path), $null, $path)
    }
    [Microsoft.CodeAnalysis.MetadataReference[]]$refs = foreach ($path in $References) {
        [Microsoft.CodeAnalysis.MetadataReference]::CreateFromFile($path)
    }
    $options = [Microsoft.CodeAnalysis.CSharp.CSharpCompilationOptions]::new(
        [Microsoft.CodeAnalysis.OutputKind]::DynamicallyLinkedLibrary
    ).WithDeterministic($true).WithOptimizationLevel([Microsoft.CodeAnalysis.OptimizationLevel]::Release)
    $compilation = [Microsoft.CodeAnalysis.CSharp.CSharpCompilation]::Create('Stronghold', $trees, $refs, $options)
    $Resources += New-StrongholdTextResources $ProjectDir $compilation
    $stream = [IO.MemoryStream]::new()
    try {
        $result = $compilation.Emit($stream, $null, $null, $null, $Resources)
        $result.Diagnostics | Where-Object { $_.Severity -in 'Error','Warning' -and $_.Id -ne 'CS1701' } | ForEach-Object { Write-Host $_ }
        if (!$result.Success) { throw 'Compilation failed.' }
        return ,$stream.ToArray()
    } finally { $stream.Dispose() }
}
