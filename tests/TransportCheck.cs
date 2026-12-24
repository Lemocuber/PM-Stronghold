// A standalone integration test for the actual shipped WebSocket client.
// Only the child Node service knows the synthetic control secret.
using System;
using System.Collections.Concurrent;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Net.Security;
using System.Reflection;
using System.Threading;
using System.Threading.Tasks;
using Newtonsoft.Json.Linq;

public static class TransportCheck
{
    public static void Run(string dll,string config,byte[] trust=null,bool reject=false)
    {
        var seed=JObject.Parse(config);
        var scheme=trust==null?"ws":"wss";
        if (!((string)seed["endpoint"]).StartsWith(scheme+"://127.0.0.1:",StringComparison.Ordinal))
            throw new InvalidDataException("Expected a loopback fixture");
        bool checkedIdentity=false;
        RemoteCertificateValidationCallback verify=null;
        if (trust!=null) verify=(sender,cert,chain,errors)=>{
            // Trust exactly the ephemeral test identity without altering any
            // machine, game or process-wide trust settings.
            if (cert==null || (errors & ~SslPolicyErrors.RemoteCertificateChainErrors)!=0 ||
                !cert.GetRawCertData().SequenceEqual(trust)) return false;
            checkedIdentity=true;
            return !reject;
        };
        var type=Assembly.LoadFrom(dll).GetType("Stronghold.PartyLink",true);
        var flags=BindingFlags.Instance|BindingFlags.NonPublic;
        using var cancel=new CancellationTokenSource();
        Task worker=null;
        Func<Action<CancellationToken>,bool> start=work=>{
            worker=Task.Run(()=>work(cancel.Token));
            return true;
        };
        using var link=(IDisposable)Activator.CreateInstance(type,flags,null,new object[]{
            (string)seed["endpoint"],verify,(string)seed["roundId"],(string)seed["ticket"],start},null);
        var queue=(ConcurrentQueue<(JObject,double)>)type.GetField("Inbox",flags).GetValue(link);
        void Send(object p)=>type.GetMethod("Send",flags).Invoke(link,new[]{p});
        var timer=Stopwatch.StartNew();
        string step="join";
        try {
            while(timer.Elapsed.TotalSeconds<24) {
                if (!queue.TryDequeue(out var row)) { Thread.Sleep(5);continue; }
                JObject p=row.Item1;
                string kind=(string)p["type"],eventName=(string)p["data"]?["t"];
                if (reject) {
                    if (kind=="offline" && checkedIdentity) return;
                    throw new IOException("Rejected certificate did not terminate the connection");
                }
                if (kind=="offline" || eventName=="error") throw new IOException("Party failed at "+step);
                if (step=="join" && kind=="welcome" && (int)p["you"]==0) {
                    Send(new {type="media",stage="ready",percent=100});
                    step="lobby";
                }
                if (step=="lobby" && eventName=="room.state") {
                    var room=p["data"];
                    Send(new {type="game",data=new {t="pm.confirm",generation=(int)room["pm"]["generation"],
                        ready=true,cs=(string)room["content"]["cs"]}});
                    step="briefing";
                }
                if (step=="briefing" && eventName=="m.public" && (string)p["data"]["phase"]=="INFO_CHECK") {
                    Send(new {type="return"});
                    step="return";
                }
                if (kind=="end") {
                    if (trust!=null && !checkedIdentity) throw new IOException("Missing certificate callback");
                    if (step!="return" || (bool?)p["failed"]!=false) throw new IOException("Premature end");
                    return;
                }
            }
            throw new TimeoutException("Waiting for "+step);
        } finally {
            link.Dispose();
            cancel.Cancel();
            if (!worker.Wait(4000)) throw new TimeoutException("Transport cleanup");
        }
    }
}
