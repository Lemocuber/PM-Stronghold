using System;
using System.Globalization;
using System.IO;
using System.IO.Compression;
using System.Net;
using System.Threading;

namespace Stronghold;

// Only the embedded inventory can name an asset, choose its length or supply a digest.
// One HTTPS response can carry several independently verified resource packs.
internal static class MediaSource
{
    internal const string Tag="media-v0.4.2-1";
    internal const string Root="Media/"+Tag+"/";
    private const string Direct="https://github.com/Lemocuber/PM-Stronghold/releases/download/"+Tag+"/";
    internal static Uri Address(int part,bool proxy)=>new((proxy?"https://gh-proxy.com/":"")+Direct+
        "Stronghold-Media-"+part.ToString("00",CultureInfo.InvariantCulture)+".bin");

    internal static bool Allowed(Uri uri,bool proxy) => uri.IsAbsoluteUri && uri.Scheme=="https" &&
        uri.IsDefaultPort && uri.UserInfo.Length==0 && (uri.Host is "github.com" or "release-assets.githubusercontent.com"
        or "objects.githubusercontent.com" || proxy && uri.Host=="gh-proxy.com");

    internal static void Fetch(int part,bool proxy,int start,int end,int total,CancellationToken token,Action<Stream> consume)
    {
        Uri url=Address(part,proxy);
        for (int n=0;n<5 && Allowed(url,proxy);n++) {
            token.ThrowIfCancellationRequested();
            var req=(HttpWebRequest)WebRequest.Create(url);
            req.AllowAutoRedirect=false;
            req.Timeout=20000;
            req.ReadWriteTimeout=20000;
            req.UserAgent="PM-Stronghold/1.0";
            if (start>0 || end!=total) req.AddRange(start,end-1);
            using var abort=token.Register(req.Abort);
            using var response=(HttpWebResponse)req.GetResponse();
            int status=(int)response.StatusCode;
            if (status is 301 or 302 or 303 or 307 or 308) {
                url=new Uri(url,response.Headers["Location"]);
                continue;
            }
            bool partial=status==206;
            string range=FormattableString.Invariant($"bytes {start}-{end-1}/{total}");
            if ((status!=200 && !partial) || partial && response.Headers["Content-Range"]!=range ||
                response.ContentLength>=0 && response.ContentLength!=(partial?end-start:total))
                throw new InvalidDataException();
            using var stream=response.GetResponseStream();
            // Some proxies ignore Range. Skip the prefix in bounded memory.
            if (!partial && start>0) {
                var scratch=new byte[65536];
                for (int left=start;left>0;) {
                    token.ThrowIfCancellationRequested();
                    int read=stream.Read(scratch,0,Math.Min(left,scratch.Length));
                    if (read==0) throw new EndOfStreamException();
                    left-=read;
                }
            }
            consume(stream);
            return;
        }
        throw new InvalidDataException();
    }

    internal static byte[] Read(Stream stream,Library.Pack pack,CancellationToken token,Action<int> progress)
    {
        var data=new byte[pack.Wire];
        for (int offset=0;offset<data.Length;) {
            token.ThrowIfCancellationRequested();
            int count=stream.Read(data,offset,Math.Min(data.Length-offset,65536));
            if (count==0) throw new EndOfStreamException();
            offset+=count;
            progress(offset);
        }
        // Authenticate the compressed bytes before decoding anything supplied by a proxy.
        if (Library.Hash(data)!=pack.WireDigest) throw new InvalidDataException();
        if (pack.Length==pack.Wire) {
            if (pack.Digest!=pack.WireDigest) throw new InvalidDataException();
            return data;
        }
        using var decoder=new DeflateStream(new MemoryStream(data,false),CompressionMode.Decompress);
        var output=new byte[pack.Length];
        for (int offset=0;offset<output.Length;) {
            token.ThrowIfCancellationRequested();
            int count=decoder.Read(output,offset,output.Length-offset);
            if (count==0) throw new InvalidDataException();
            offset+=count;
        }
        if (decoder.ReadByte()!=-1 || !pack.Valid(output)) throw new InvalidDataException();
        return output;
    }
}
