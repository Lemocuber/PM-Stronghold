# .NET's standard resource format, one explicitly named byte[] per original
# media file. Keep packs small enough to page in on demand during a match.
Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Resources;
using System.Security.Cryptography;
using System.Text;

public static class StrongholdMedia
{
    private const int Target=4*1024*1024, MaxFiles=192;
    private static string Digest(byte[] data) => Convert.ToHexString(SHA256.HashData(data));
    public static void Build(string build,string media,string output)
    {
        using var zip=File.Exists(media)?ZipFile.OpenRead(media):null;
        byte[] Read(string relative) {
            if(zip==null)return File.ReadAllBytes(Path.Combine(media,relative));
            var entry=zip.GetEntry("Stronghold-Protocol/public/"+relative)??throw new FileNotFoundException(relative);
            using var input=entry.Open();
            if(entry.Length>64000000)throw new InvalidDataException(relative);
            var data=new byte[entry.Length];
            input.ReadExactly(data);
            return data;
        }
        string current=null;
        var index=new StringBuilder();
        var group=new List<(string Path,byte[] Bytes,string Hash)>();
        var packs=new HashSet<string>(StringComparer.Ordinal);
        long bytes=0;
        int count=0;
        Directory.CreateDirectory(output);
        string releases=Path.Combine(build,"downloads");
        Directory.CreateDirectory(releases);
        int part=0;
        bool previousEnglish=false;
        using var shard=new MemoryStream();
        void WritePart() {
            if(shard.Length==0)return;
            string file=$"Stronghold-Media-{++part:00}.bin";
            File.WriteAllBytes(Path.Combine(releases,file),shard.ToArray());
            shard.SetLength(0);
        }
        void WriteGroup() {
            if(group.Count==0)return;
            string file=$"{current}-{packs.Count+1:0000}.resources";
            string dest=Path.Combine(output,file);
            var stream=new MemoryStream();
            using (var writer=new ResourceWriter(stream)) {
                foreach(var entry in group) writer.AddResource(entry.Path,entry.Bytes);
            }
            byte[] content=stream.ToArray();
            using (var reader=new ResourceReader(new MemoryStream(content,false))) {
                foreach(var entry in group) {
                    reader.GetResourceData(entry.Path,out string type,out byte[] raw);
                    if(type!="ResourceTypeCode.ByteArray" || BitConverter.ToInt32(raw,0)!=entry.Bytes.Length ||
                        !raw.AsSpan(4).SequenceEqual(entry.Bytes))
                        throw new InvalidDataException("Media roundtrip: "+entry.Path);
                }
            }
            string hash=Digest(content);
            if (!File.Exists(dest) || Digest(File.ReadAllBytes(dest))!=hash) File.WriteAllBytes(dest,content);
            packs.Add(file);
            using var encoded=new MemoryStream();
            using (var compressor=new DeflateStream(encoded,CompressionLevel.Optimal,true)) compressor.Write(content);
            byte[] wire=encoded.Length<content.Length?encoded.ToArray():content;
            // Keep the part boundaries of the published media-v0.4.2-1 inventory.
            bool english=current=="audio-voice-en";
            if(english!=previousEnglish || shard.Length+wire.Length>32*1024*1024)WritePart();
            previousEnglish=english;
            shard.Write(wire);
            index.Append('@').Append(file).Append('\t').Append(content.Length).Append('\t').Append(hash)
                .Append('\t').Append(part+1).Append('\t').Append(wire.Length).Append('\t').Append(Digest(wire)).Append('\n');
            foreach(var entry in group)
                index.Append(entry.Path).Append('\t').Append(entry.Bytes.Length).Append('\t').Append(entry.Hash).Append('\n');
            group.Clear();bytes=0;
        }
        foreach(string line in File.ReadLines(Path.Combine(build,"media.tsv"))) {
            var f=line.Split('\t');
            string path=f[0];
            if(path.StartsWith("/")||path.Contains("..")||path.Contains("\\")||path.Contains(":"))throw new InvalidDataException(path);
            var parts=path.Split('/');
            string category=parts[0]=="fonts"?"fonts":parts[1] switch {
                "local" or "audio"=>parts[1]+"-"+parts[2], _=>parts[1]
            };
            if (category=="audio-voice") {
                if(parts[3]!="cn" && parts[3]!="en")throw new InvalidDataException(path);
                category+="-"+parts[3];
            }
            if (category.Any(c=>!(char.IsAsciiLetterOrDigit(c)||c=='-'||c=='_'))) throw new InvalidDataException(category);
            int length=int.Parse(f[1]);
            if(category!=current || bytes+length>Target || group.Count>=MaxFiles)WriteGroup();
            current=category;
            var data=Read(path);
            if(data.Length!=length || !string.Equals(Digest(data),f[2],StringComparison.OrdinalIgnoreCase))
                throw new InvalidDataException("Input changed: "+path);
            group.Add((path,data,f[2]));
            bytes+=length;
            count++;
        }
        WriteGroup();
        WritePart();
        if(Directory.GetFiles(releases).Length!=part)throw new InvalidDataException("Unexpected files in build/downloads");
        if(count!=31626)throw new InvalidDataException("Incomplete release");
        foreach(string path in Directory.GetFiles(output,"*.resources"))
            if(!packs.Contains(Path.GetFileName(path)))File.Delete(path);
        File.WriteAllText(Path.Combine(build,"packed.tsv"),index.ToString(),new UTF8Encoding(false));
        Console.WriteLine($"Verified {count} media files in {packs.Count} resource files and {part} release parts");
    }
}
'@
function New-StrongholdMedia([string]$ProjectDir,[string]$Archive) {
    if (!$Archive) { $Archive=Join-Path $ProjectDir '.local/asset-resource/Stronghold-Protocol-v0.4.2.zip' }
    if (!(Test-Path -LiteralPath $Archive)) { $Archive=Join-Path $ProjectDir 'build/media' }
    [StrongholdMedia]::Build("$ProjectDir/build",$Archive,"$ProjectDir/build/cache/Content")
}
