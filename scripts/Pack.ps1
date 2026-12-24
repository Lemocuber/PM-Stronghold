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
        var expected=new SortedDictionary<string,string>(StringComparer.Ordinal);
        foreach (string leaf in new[]{"manifest.xml","Stronghold.dll","LICENSE","NOTICE.md","THIRD-PARTY-NOTICES.md","PORT-NOTICE.md"})
            expected.Add(leaf,null);
        var index=Path.GetFullPath(Path.Combine(root,"..","..","packed.tsv"));
        string catalog=File.ReadAllText(Path.Combine(root,"Content","catalog.txt"));
        if (catalog.Trim()!=Hash(File.ReadAllBytes(index)))throw new InvalidDataException("Incorrect media catalog");
        expected.Add("Content/catalog.txt",null);
        int count=0;
        foreach (string line in File.ReadLines(index)) {
            if(line[0]!='@') { count++;continue; }
            var f=line.Split('\t');
            expected.Add("Content/"+f[0].Substring(1),f[2]);
        }
        if (count!=39429 || Directory.GetFiles(root,"*",SearchOption.AllDirectories).Length!=expected.Count)
            throw new InvalidDataException("Unexpected client file count");
        var hashes=new Dictionary<string,string>(StringComparer.Ordinal);
        string tmp=path+".partial";
        if(File.Exists(tmp))File.Delete(tmp);
        using(var zip=ZipFile.Open(tmp,ZipArchiveMode.Create)) {
            foreach(var pair in expected) {
                var data=File.ReadAllBytes(Path.Combine(root,pair.Key));
                var name="Stronghold/"+pair.Key;
                var hash=Hash(data);
                if (pair.Value!=null && hash!=pair.Value)
                    throw new InvalidDataException("Content mismatch: "+name);
                hashes.Add(name,hash);
                var level=name.StartsWith("Stronghold/Content/audio-")?CompressionLevel.NoCompression:CompressionLevel.Optimal;
                var entry=zip.CreateEntry(name,level);
                entry.LastWriteTime=new DateTimeOffset(2026,1,1,0,0,0,TimeSpan.Zero);
                using var output=entry.Open();
                output.Write(data);
                if (hashes.Count%100==0) Console.WriteLine($"Packaged {hashes.Count} files");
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
        Console.WriteLine("Verified "+expected.Count+" files in "+path);
    }
}
'@
function New-StrongholdPackage([string]$Directory,[string]$Path) {
    [StrongholdPackage]::Build($Directory,$Path)
    Get-FileHash -LiteralPath $Path | Select-Object Algorithm,Hash
}
