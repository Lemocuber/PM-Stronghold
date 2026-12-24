using System;
using System.Collections.Generic;
using System.IO;
using System.Resources;
using System.Security.Cryptography;

namespace Stronghold;

// Paths only select entries in an immutable catalog. All scripts, markup and
// game rules are embedded with the code. Resource files contain only media.
internal sealed class Library : IDisposable
{
    private sealed class Pack
    {
        internal string File,Digest;
        internal int Length;
    }
    private sealed class EntryInfo
    {
        internal string Name;
        internal int Size;
        internal Pack Group;
    }
    private sealed class Page
    {
        internal Pack Group;
        internal ResourceReader Reader;
    }

    private const int Budget=64*1024*1024;
    private static readonly Lazy<Dictionary<string,EntryInfo>> Inventory=new(ReadInventory);
    private readonly Func<string,byte[]> read;
    private readonly LinkedList<Page> recent=new();
    private int used;
    internal Library(Func<string,byte[]> reader) { read=reader; }

    private static Stream Embedded(string name)=>typeof(Library).Assembly.GetManifestResourceStream(name);
    private static Dictionary<string,EntryInfo> ReadInventory()
    {
        var entries=new Dictionary<string,EntryInfo>(StringComparer.Ordinal);
        using var reader=new StreamReader(Embedded("Stronghold.Media.tsv"));
        Pack pack=null;
        string line;
        while ((line=reader.ReadLine())!=null) {
            var f=line.Split('\t');
            if (f[0].StartsWith("@",StringComparison.Ordinal)) {
                pack=new Pack { File=f[0].Substring(1), Length=int.Parse(f[1]), Digest=f[2] };
            } else entries.Add(f[0],new EntryInfo { Name=f[0],Size=int.Parse(f[1]),Group=pack });
        }
        return entries;
    }

    internal static string Mime(string path)
    {
        int dot=path.LastIndexOf('.');
        return (dot<0?"":path.Substring(dot).ToLowerInvariant()) switch {
            ".html"=>"text/html; charset=utf-8", ".css"=>"text/css; charset=utf-8",
            ".js" or ".mjs"=>"text/javascript; charset=utf-8",
            ".json"=>"application/json", ".png"=>"image/png", ".ico"=>"image/x-icon",
            ".svg"=>"image/svg+xml", ".jpg" or ".jpeg"=>"image/jpeg", ".webp"=>"image/webp",
            ".mp3"=>"audio/mpeg", ".woff2"=>"font/woff2", ".ttf"=>"font/ttf", ".otf"=>"font/otf",
            ".atlas" or ".obj"=>"text/plain; charset=utf-8", _=>"application/octet-stream"
        };
    }

    private void Evict()
    {
        Page old=recent.Last.Value;
        recent.RemoveLast();
        used-=old.Group.Length;
        old.Reader.Close();
    }
    public void Dispose() { while (recent.Count!=0) Evict(); }

    // This cache belongs to just one worker and one browser lifetime.
    private ResourceReader Load(Pack pack)
    {
        for (var node=recent.First;node!=null;node=node.Next) {
            if (node.Value.Group!=pack) continue;
            recent.Remove(node);
            recent.AddFirst(node);
            return node.Value.Reader;
        }
        while (recent.Count!=0 && used+pack.Length>Budget) Evict();
        var bytes=read("Content/"+pack.File);
        if (bytes==null || bytes.Length!=pack.Length) throw new InvalidDataException(pack.File);
        using var hash=SHA256.Create();
        string digest=BitConverter.ToString(hash.ComputeHash(bytes)).Replace("-","");
        if (digest!=pack.Digest) throw new InvalidDataException(pack.File);
        var reader=new ResourceReader(new MemoryStream(bytes,false));
        recent.AddFirst(new Page { Group=pack,Reader=reader });
        used+=pack.Length;
        return reader;
    }

    internal byte[] Get(string path,out string mime)
    {
        if (path.StartsWith("media/",StringComparison.Ordinal) || path.StartsWith("assets/",StringComparison.Ordinal)
                || path.StartsWith("fonts/",StringComparison.Ordinal)) {
            int split=path.IndexOf('/')+1;
            if (path.Length>split && path[split]=='~') {
                int slash=path.IndexOf('/',split);
                if (slash>split) path=path.Remove(split,slash-split+1);
            }
            if (path.StartsWith("media/",StringComparison.Ordinal)) path="assets/audio/"+path.Substring(6)+".mp3";
            mime=Mime(path);
            if (!Inventory.Value.TryGetValue(path,out var item)) return null;
            // GetResourceData returns raw length-prefixed bytes, no object deserialization.
            Load(item.Group).GetResourceData(item.Name,out string type,out byte[] data);
            if (type!="ResourceTypeCode.ByteArray" || data.Length!=item.Size+4 || BitConverter.ToInt32(data,0)!=item.Size)
                throw new InvalidDataException(path);
            var result=new byte[item.Size];
            Buffer.BlockCopy(data,4,result,0,result.Length);
            return result;
        }
        mime=Mime(path);
        using var stream=Embedded("web/"+path);
        if (stream==null) return null;
        byte[] bytes=new byte[stream.Length];
        int n=0;
        while (n<bytes.Length) {
            int size=stream.Read(bytes,n,bytes.Length-n);
            if (size<=0) throw new EndOfStreamException();
            n+=size;
        }
        return bytes;
    }
}
