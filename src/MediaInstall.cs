using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;
using System.Threading;

namespace Stronghold;

// One installer belongs to a single Desk. Its worker has no Unity or filesystem
// access. The caller services private file reads and writes on the main thread.
internal sealed class MediaInstall : IDisposable
{
    internal const string Marker="complete.txt";
    internal delegate byte[] Storage(string path,byte[] write,CancellationToken token);
    internal delegate void Download(int part,bool proxy,int start,int end,int total,CancellationToken token,Action<Stream> consume);
    private readonly Func<Action<CancellationToken>,bool> schedule;
    private readonly Storage storage;
    private readonly Download download;
    private readonly HashSet<Library.Pack> complete=new();
    private CancellationTokenSource job;
    private volatile bool closed;
    private bool proxy,english;
    private int coreLeft,englishLeft,total,done;
    internal sealed class State
    {
        internal string Stage,Error;
        internal int Done,Total,Core,Optional;
        internal bool Proxy,English;
    }
    internal volatile State Current=new() { Stage="checking" };

    internal MediaInstall(Func<Action<CancellationToken>,bool> schedule,Storage storage,Download download) {
        this.schedule=schedule;
        this.storage=storage;
        this.download=download;
    }

    private void Report(string stage,string error=null) {
        if (closed) return;
        Current=new State {Stage=stage,Error=error,Done=done,Total=total,Core=coreLeft,
            Optional=englishLeft,Proxy=proxy,English=english};
    }
    private void Run(Action<CancellationToken> task) {
        job?.Dispose();
        job=new CancellationTokenSource();
        var cancel=job.Token;
        if (!schedule(loader=>{
            using var active=CancellationTokenSource.CreateLinkedTokenSource(loader,cancel);
            try { task(active.Token); }
            catch (OperationCanceledException) { Recount(); Report("choose"); }
            catch (Exception) { Report("error",cancel.IsCancellationRequested?null:"storage"); }
        })) throw new InvalidOperationException("Media worker unavailable");
    }

    internal void Check(HashSet<string> files,string marker,bool preferEnglish,bool preferProxy) {
        proxy=preferProxy;
        english=preferEnglish || marker=="both";
        Report("checking");
        Run(token=>{
            complete.Clear();
            total=Library.Packs.Count;
            done=0;
            foreach (var pack in Library.Packs) {
                token.ThrowIfCancellationRequested();
                var path="Content/"+pack.File;
                if (files.Contains(path)) {
                    bool installed=marker=="both" || marker=="base" && !pack.English;
                    if (installed || pack.Valid(storage(path,null,token))) complete.Add(pack);
                }
                done++;
                Report("checking");
            }
            Recount();
            if (coreLeft==0 && (!english || englishLeft==0)) {
                if (marker==(english?"both":"base")) Report("ready");
                else Finish(token);
            }
            else Report("choose");
        });
    }
    private void Recount() {
        coreLeft=englishLeft=0;
        foreach (var pack in Library.Packs) if (!complete.Contains(pack)) {
            if (pack.English) englishLeft+=pack.Wire;
            else coreLeft+=pack.Wire;
        }
        if (englishLeft==0) english=true;
        total=coreLeft+(english?englishLeft:0);
        done=0;
    }
    private void Finish(CancellationToken token) {
        storage(Marker,Encoding.ASCII.GetBytes(english?"both":"base"),token);
        Report("ready");
    }

    internal void AddEnglish() {
        if (Current.Stage!="ready" || english) return;
        english=true;
        Recount();
        Report("choose");
    }
    internal void Pause() {
        if (Current.Stage=="download") job.Cancel();
    }
    internal void Start(bool useProxy,bool includeEnglish) {
        if (Current.Stage is not ("choose" or "error")) return;
        proxy=useProxy;
        english=includeEnglish;
        Recount();
        Report("download");
        Run(token=>{
            storage("source.txt",Encoding.ASCII.GetBytes(proxy?"proxy":"direct"),token);
            // Clear the completion shortcut before the first replacement.
            storage(Marker,Array.Empty<byte>(),token);
            foreach (var part in Library.Packs.GroupBy(p=>p.Part).OrderBy(p=>p.First().English)) {
                if (!english && part.First().English) continue;
                int length=part.Sum(p=>p.Wire);
                int attempts=0;
                while (true) {
                    token.ThrowIfCancellationRequested();
                    var need=part.Where(p=>!complete.Contains(p)).ToArray();
                    if (need.Length==0) break;
                    int end=need.Last().Offset+need.Last().Wire;
                    int committed=done;
                    bool writing=false;
                    try {
                        download(part.Key,proxy,need[0].Offset,end,length,token,stream=>{
                            foreach (var pack in part.Where(p=>p.Offset>=need[0].Offset && p.Offset<end)) {
                                bool skip=complete.Contains(pack);
                                var data=MediaSource.Read(stream,pack,token,n=>{
                                    if (!skip && n+committed-done>=65536) { done=committed+n; Report("download"); }
                                });
                                if (skip) continue;
                                writing=true;
                                string path="Content/"+pack.File;
                                storage(path,data,token);
                                if (!pack.Valid(storage(path,null,token))) throw new IOException();
                                writing=false;
                                complete.Add(pack);
                                committed+=pack.Wire;
                                done=committed;
                                attempts=0;
                                Report("download");
                            }
                        });
                    } catch (Exception e) {
                        done=committed;
                        token.ThrowIfCancellationRequested();
                        if (writing) { Recount(); Report("error","storage"); return; }
                        if (++attempts>=3) {
                            Recount();
                            Report("error",e is InvalidDataException?"integrity":"network");
                            return;
                        }
                        token.WaitHandle.WaitOne(attempts*1000);
                    }
                }
            }
            Finish(token);
        });
    }

    public void Dispose() {
        if (closed) return;
        closed=true;
        job?.Cancel();
        job?.Dispose();
    }
}
