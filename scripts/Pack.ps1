# Keep all paths explicit. Read each source exactly once and verify the compressed
# archive again before replacing a previously successful package.
Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Security.Cryptography;

public static class StrongholdPackage
{
    private static string Hash(byte[] data) => Convert.ToHexString(SHA256.HashData(data));
    public static void Build(string root, string path)
    {
        var expected=new[]{"LICENSE","NOTICE.md","PORT-NOTICE.md","Stronghold.dll","THIRD-PARTY-NOTICES.md","manifest.xml"};
        if (Directory.GetFiles(root,"*",SearchOption.AllDirectories).Length!=expected.Length)
            throw new InvalidDataException("Unexpected client file count");
        var hashes=new Dictionary<string,string>(StringComparer.Ordinal);
        string tmp=path+".partial";
        if(File.Exists(tmp))File.Delete(tmp);
        using(var zip=ZipFile.Open(tmp,ZipArchiveMode.Create)) {
            foreach(var leaf in expected) {
                var data=File.ReadAllBytes(Path.Combine(root,leaf));
                var name="Stronghold/"+leaf;
                hashes.Add(name,Hash(data));
                var entry=zip.CreateEntry(name,CompressionLevel.Optimal);
                entry.LastWriteTime=new DateTimeOffset(2026,1,1,0,0,0,TimeSpan.Zero);
                using var output=entry.Open();
                output.Write(data);
            }
        }
        using(var zip=ZipFile.OpenRead(tmp)) {
            foreach(var item in zip.Entries) {
                using var source=item.Open();
                if (!hashes.Remove(item.FullName,out string want) ||
                    Convert.ToHexString(SHA256.HashData(source))!=want)
                    throw new InvalidDataException("Archive mismatch: "+item.FullName);
            }
        }
        if (hashes.Count!=0)throw new InvalidDataException("Incomplete archive");
        File.Move(tmp,path,true);
        Console.WriteLine("Verified "+expected.Length+" files in "+path);
    }
}
'@
function New-StrongholdPackage([string]$Directory,[string]$Path) {
    [StrongholdPackage]::Build($Directory,$Path)
    Get-FileHash -LiteralPath $Path | Select-Object Algorithm,Hash
}
