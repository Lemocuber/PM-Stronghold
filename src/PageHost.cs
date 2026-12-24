using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;

namespace Stronghold;

// One short-lived, loopback-only origin per view. PM tickets, endpoint,
// certificate callback and the loader APIs are never visible to web content.
internal sealed class PageHost : IDisposable
{
    private static readonly UTF8Encoding Utf8 = new(false,true);
    // The single inline script is the pinned Preact import map. Pixi compiles its shaders locally.
    private const string Policy = "default-src 'none'; script-src 'self' 'unsafe-eval' 'sha256-1uYrcMBNGAkjmjp1bQXeaBtaR8wknxDwAOpSfYpywwc='; "+
        "style-src 'self' 'unsafe-inline'; connect-src 'self' blob: data:; img-src 'self' blob: data:; font-src 'self' data:; "+
        "media-src 'self' blob: data:; worker-src 'self' blob:; base-uri 'none'; frame-ancestors 'none'; form-action 'none'";
    private readonly TcpListener listener = new(IPAddress.Loopback,0);
    private readonly ConcurrentQueue<string> messages = new();
    internal readonly ConcurrentQueue<JObject> Actions = new();
    private readonly Library library;
    private readonly string host, key;
    internal string Url => "http://"+host+"/"+key+"/";
    internal volatile bool Failed;
    private volatile bool closed;
    private long last;
    internal long LastSync => Interlocked.Read(ref last);
    private int backlogged;

    internal PageHost(object boot,Func<string,byte[]> read,Func<Action<CancellationToken>,bool> schedule)
    {
        library=new Library(read);
        Push(boot);
        var bytes=new byte[24];
        using (var random=RandomNumberGenerator.Create()) random.GetBytes(bytes);
        key=BitConverter.ToString(bytes).Replace("-","");
        try {
            listener.Start(24);
            host="127.0.0.1:"+((IPEndPoint)listener.LocalEndpoint).Port;
            if (!schedule(Run)) throw new InvalidOperationException("Page worker unavailable");
        } catch { Dispose(); throw; }
    }

    internal void Push(object data)
    {
        string line=JsonConvert.SerializeObject(data,Formatting.None);
        if (messages.Count>=512 || Interlocked.Add(ref backlogged,line.Length)>12*1024*1024) { Failed=true;return; }
        messages.Enqueue(line);
    }

    // Chromium can open speculative connections before writing any header.
    // Poll the pending list on a loader-owned worker instead of blocking on one.
    private sealed class Request : IDisposable
    {
        internal readonly TcpClient Client;
        internal readonly Stopwatch Age=Stopwatch.StartNew();
        internal byte[] Buffer=new byte[16384];
        internal int Count, End, Length;
        internal Request(TcpClient client) {
            Client=client;
            client.SendTimeout=3000;
            client.NoDelay=true;
        }
        public void Dispose() => Client.Close();
        internal bool Reply(int code,string mime,byte[] data=null,bool headOnly=false,int start=0,int stop=-1)
        {
            data??=Array.Empty<byte>();
            if (stop<0) stop=data.Length-1;
            var reason=code switch {200=>"OK",206=>"Partial Content",403=>"Forbidden",404=>"Not Found",
                416=>"Range Not Satisfiable",_=>"Internal Server Error"};
            string range=code==206?$"Content-Range: bytes {start}-{stop}/{data.Length}\r\n":"";
            int count=stop-start+1;
            var header=Encoding.ASCII.GetBytes($"HTTP/1.1 {code} {reason}\r\nContent-Length: {count}\r\n"+
                $"Content-Type: {mime}\r\n{range}Content-Security-Policy: {Policy}\r\nCache-Control: no-store\r\n"+
                "Accept-Ranges: bytes\r\nConnection: close\r\nReferrer-Policy: no-referrer\r\nX-Content-Type-Options: nosniff\r\n"+
                "Cross-Origin-Resource-Policy: same-origin\r\n\r\n");
            var stream=Client.GetStream();
            stream.Write(header,0,header.Length);
            if (!headOnly && count>0) stream.Write(data,start,count);
            return true;
        }
    }

    private void Run(CancellationToken token)
    {
        var pending=new List<Request>();
        try {
            while (!closed && !token.IsCancellationRequested) {
                bool progressed=false;
                for (int n=0;n<12 && listener.Pending();n++) {
                    var client=listener.AcceptTcpClient();
                    if (pending.Count>=24) client.Close();
                    else pending.Add(new Request(client));
                }
                for (int i=pending.Count-1;i>=0;i--) {
                    var r=pending[i];
                    try {
                        if (r.Age.ElapsedMilliseconds<8000 && !Process(r)) continue;
                    } catch (Exception) { /* malformed input or the browser closed early */ }
                    r.Dispose();
                    pending.RemoveAt(i);
                    progressed=true;
                }
                if (!progressed && !listener.Pending()) listener.Server.Poll(pending.Count==0?5000:500,SelectMode.SelectRead);
            }
        } catch (Exception) { if (!closed && !token.IsCancellationRequested) Failed=true; }
        finally {
            foreach(var r in pending) r.Dispose();
            library.Dispose();
            listener.Stop();
        }
    }

    private bool Process(Request r)
    {
        var socket=r.Client.Client;
        if (!socket.Poll(0,SelectMode.SelectRead)) return false;
        int count=socket.Receive(r.Buffer,r.Count,r.Buffer.Length-r.Count,SocketFlags.None);
        if (count==0) return true;
        r.Count+=count;
        if (r.End!=0) return Exchange(r);
        int end=0;
        for(int i=3;i<r.Count;i++) {
            if (r.Buffer[i-3]==13 && r.Buffer[i-2]==10 && r.Buffer[i-1]==13 && r.Buffer[i]==10) {end=i+1;break;}
        }
        if (end==0) return r.Count>=8192;
        var lines=Encoding.ASCII.GetString(r.Buffer,0,end-4).Split(new[]{"\r\n"},StringSplitOptions.None);
        var parts=lines[0].Split(' ');
        var headers=new Dictionary<string,string>(StringComparer.OrdinalIgnoreCase);
        for(int i=1;i<lines.Length;i++) {
            int split=lines[i].IndexOf(':');
            if (split<1) return true;
            headers.Add(lines[i].Substring(0,split),lines[i].Substring(split+1).Trim());
        }
        string Header(string name) => headers.TryGetValue(name,out var value)?value:"";
        bool Deny() => r.Reply(403,"text/plain");
        if (parts.Length!=3 || parts[2]!="HTTP/1.1" || Header("Host")!=host || headers.ContainsKey("Transfer-Encoding")
            || !parts[1].StartsWith("/",StringComparison.Ordinal)) return Deny();
        if (parts[0] is "GET" or "HEAD" && r.Count==end) {
            string path=Uri.UnescapeDataString(parts[1].Split('?')[0].Substring(1));
            if (path==key+"/") path="index.html";
            else if (path=="index.html" || path.Contains("..") || path.IndexOfAny(new[]{'\\',':','\0'})>=0) return Deny();
            string mime;
            byte[] body;
            try { body=library.Get(path,out mime); }
            catch (Exception) { Failed=true;return r.Reply(500,"text/plain"); }
            if (body==null) return r.Reply(404,"text/plain");
            string range=Header("Range");
            if (range.StartsWith("bytes=",StringComparison.OrdinalIgnoreCase)) {
                var bounds=range.Substring(6).Split('-');
                int stop=body.Length-1;
                if (bounds.Length!=2 || !int.TryParse(bounds[0],out int start) || start<0 || start>stop ||
                    bounds[1].Length>0 && (!int.TryParse(bounds[1],out stop) || stop<start)) return r.Reply(416,"text/plain");
                return r.Reply(206,mime,body,parts[0]=="HEAD",start,Math.Min(stop,body.Length-1));
            }
            return r.Reply(200,mime,body,parts[0]=="HEAD");
        }
        if (parts[0]!="POST" || parts[1]!="/sync" || Header("Origin")!="http://"+host ||
            Header("X-Stronghold")!=key || Header("Content-Type")!="application/json" ||
            !int.TryParse(Header("Content-Length"),out int length) || length<2 || length>8*1024*1024) return Deny();
        r.End=end;r.Length=length;
        if (end+length>r.Buffer.Length) Array.Resize(ref r.Buffer,end+length);
        return Exchange(r);
    }

    private bool Exchange(Request r)
    {
        if (r.Count<r.End+r.Length) return false;
        if (r.Count!=r.End+r.Length) return r.Reply(403,"text/plain");
        using var reader=new JsonTextReader(new StringReader(Utf8.GetString(r.Buffer,r.End,r.Length))) {
            DateParseHandling=DateParseHandling.None,MaxDepth=48
        };
        var queue=JArray.Load(reader);
        if (queue.Count>24 || Actions.Count+queue.Count>128 || reader.Read()) return r.Reply(403,"text/plain");
        foreach (var action in queue) if (action is JObject obj) Actions.Enqueue(obj);
        Interlocked.Exchange(ref last,(long)PartyLink.Now);
        var output=new StringBuilder("[");
        for(int n=0;n<64 && output.Length<2000000 && messages.TryDequeue(out var msg);n++) {
            Interlocked.Add(ref backlogged,-msg.Length);
            if(n!=0) output.Append(',');
            output.Append(msg);
        }
        return r.Reply(200,"application/json",Utf8.GetBytes(output.Append(']').ToString()));
    }

    public void Dispose()
    {
        closed=true;
        listener.Stop();
    }
}
