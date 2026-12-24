# Keep CSV parsing and validation in the build. The client only reads the two embedded tables.
function Read-StrongholdLocalization([string]$ProjectDir) {
    $tables = @{}
    $arity = [Collections.Generic.Dictionary[string,int]]::new([StringComparer]::Ordinal)
    $format = [regex]'\{\{|\}\}|\{(0|[1-9][0-9]*)\}|[{}]'
    foreach ($language in 'en','zh') {
        $path = Join-Path $ProjectDir "localization/$language.csv"
        $table = [Collections.Generic.Dictionary[string,string]]::new([StringComparer]::Ordinal)
        $csv = [Microsoft.VisualBasic.FileIO.TextFieldParser]::new($path, [Text.UTF8Encoding]::new($false,$true))
        $csv.SetDelimiters(',')
        $csv.TrimWhiteSpace = $false
        try {
            $header = $csv.ReadFields()
            if ($header.Count -ne 2 -or $header[0] -cne 'id' -or $header[1] -cne 'text') {
                throw "Expected id,text columns in $language.csv"
            }
            while (!$csv.EndOfData) {
                $fields = $csv.ReadFields()
                $id, $value = $fields
                if ($fields.Count -ne 2 -or $id -cnotmatch '\A[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*){2,}\z' -or
                    [string]::IsNullOrWhiteSpace($value) -or !$table.TryAdd($id, $value)) {
                    throw "Invalid, duplicate or empty entry in $language.csv [$id]"
                }
                # Repetition and reordering are fine. Contiguous slots mean equal counts imply equal sets.
                $slots = [Collections.Generic.HashSet[int]]::new()
                foreach ($m in $format.Matches($value)) {
                    if ($m.Groups[1].Success) { [void]$slots.Add([int]$m.Groups[1].Value) }
                    elseif ($m.Length -eq 1) { throw "Invalid placeholder in $language.csv [$id]" }
                }
                for ($i = 0; $i -lt $slots.Count; $i++) {
                    if (!$slots.Contains($i)) { throw "Missing placeholder {$i} in $language.csv [$id]" }
                }
                if ($language -eq 'en') { $arity.Add($id, $slots.Count) }
                elseif (!$arity.ContainsKey($id)) { throw "Missing English ID $id" }
                elseif ($arity[$id] -ne $slots.Count) { throw "Mismatched placeholders for $id" }
            }
        } finally { $csv.Dispose() }
        if (!$table.Count) { throw "Empty catalog $path" }
        $tables[$language] = $table
    }
    foreach ($id in $arity.Keys) {
        if (!$tables.zh.ContainsKey($id)) { throw "Missing Chinese ID $id" }
    }
    return @{ Tables = $tables; Arity = $arity }
}

function Test-StrongholdTextCalls($Compilation, $Catalog) {
    # Resolve real ModText calls so comments, JSON keys and unrelated Format methods are ignored.
    $textType = $Compilation.GetTypeByMetadataName('Stronghold.ModText')
    if (!$textType) { throw 'Missing Stronghold localization type' }
    foreach ($tree in $Compilation.SyntaxTrees) {
        $model = $Compilation.GetSemanticModel($tree)
        foreach ($call in $tree.GetRoot().DescendantNodes()) {
            if ($call -isnot [Microsoft.CodeAnalysis.CSharp.Syntax.InvocationExpressionSyntax] -or
                $call.Expression.Name.Identifier.ValueText -cnotin 'T','Format') { continue }
            $method = $model.GetSymbolInfo($call).Symbol
            if ($method.ContainingType -ne $textType) { continue }
            $where = $call.GetLocation().GetLineSpan()
            $arguments = $call.ArgumentList.Arguments
            $key = $arguments[0].Expression
            if ($key -isnot [Microsoft.CodeAnalysis.CSharp.Syntax.LiteralExpressionSyntax]) {
                throw "Use an explicit localization ID at $where"
            }
            $id = $key.Token.ValueText
            if (!$Catalog.Arity.ContainsKey($id)) { throw "Unknown localization ID $id at $where" }
            if ($Catalog.Arity[$id] -ne $arguments.Count - 1) {
                throw "Expected $($Catalog.Arity[$id]) arguments for $id at $where"
            }
        }
    }
}

function New-StrongholdTextResources([string]$ProjectDir, $Compilation) {
    $catalog = Read-StrongholdLocalization $ProjectDir
    Test-StrongholdTextCalls $Compilation $catalog
    foreach ($language in 'en','zh') {
        $json = ConvertTo-Json -InputObject $catalog.Tables[$language] -Compress
        $bytes = [Text.Encoding]::UTF8.GetBytes($json)
        $open = [Func[IO.Stream]]({ [IO.MemoryStream]::new($bytes, $false) }.GetNewClosure())
        [Microsoft.CodeAnalysis.ResourceDescription]::new("Stronghold.Localization.$language", $open, $true)
    }
}
