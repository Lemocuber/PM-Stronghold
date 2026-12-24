using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using Newtonsoft.Json.Linq;

namespace Stronghold;

public sealed partial class Desk
{
    // The loader resolves private paths through Unity's persistentDataPath.
    // Dispatch at most one pack read or write per frame. Workers perform all
    // HTTPS, decompression, hashing and resource indexing.
    private readonly ConcurrentQueue<(string Path,byte[] Write,TaskCompletionSource<byte[]> Data)> loads=new();
    private MediaInstall media;
    private MediaInstall.State shown;
    private double nextReport;
    private bool preparing,gameStarted;

    private byte[] ReadMedia(string path)=>Access(path,null,CancellationToken.None);
    private byte[] Access(string path,byte[] write,CancellationToken token) {
        token.ThrowIfCancellationRequested();
        var job=new TaskCompletionSource<byte[]>();
        loads.Enqueue((MediaSource.Root+path,write,job));
        if (closed || failed || !job.Task.Wait(15000,token)) throw new TimeoutException();
        return job.Task.Result;
    }
    private void CancelLoads() {
        media?.Dispose();
        while (loads.TryDequeue(out var load)) load.Data.TrySetCanceled();
    }
    private void LoadOne() {
        if (!loads.TryDequeue(out var load)) return;
        try {
            if (load.Write!=null) {
                ModHelper.WriteModDataFileBytes(Entry.Id,load.Path,load.Write);
                load.Data.TrySetResult(null);
            } else load.Data.TrySetResult(ModHelper.ReadModDataFileBytes(Entry.Id,load.Path));
        } catch (Exception e) { load.Data.TrySetException(e); }
    }

    private void CheckMedia(bool verify) {
        var paths=new HashSet<string>(StringComparer.Ordinal);
        foreach (var file in ModHelper.ListModDataFiles(Entry.Id)) {
            var path=file.Replace('\\','/');
            if (path.StartsWith(MediaSource.Root,StringComparison.Ordinal)) paths.Add(path.Substring(MediaSource.Root.Length));
        }
        string Setting(string name)=>paths.Contains(name)?ModHelper.ReadModDataFileText(Entry.Id,MediaSource.Root+name):null;
        media=new MediaInstall(Worker,Access,MediaSource.Fetch);
        media.Check(paths,verify?null:Setting(MediaInstall.Marker),Setting("source.txt")=="proxy");
    }

    private void MediaAction(JObject action) {
        if (leaving) return;
        switch ((string)action["op"]) {
            case "open": preparing=true; return;
            case "pause": media.Pause(); return;
            case "start":
                if ((string)action["source"] is "direct" or "proxy") media.Start((string)action["source"]=="proxy");
                return;
        }
    }
    private void ReportMedia(double now) {
        var s=media.Current;
        if (leaving || s==shown || now<nextReport && s.Stage==shown?.Stage) return;
        shown=s;
        nextReport=now+350;
        host.Push(new { type="media",stage=s.Stage,error=s.Error,done=s.Done,total=s.Total,
            source=s.Proxy?"proxy":"direct" });
        int percent=s.Total>0?(int)(100L*s.Done/s.Total):0;
        link?.Send(new {type="media",stage=s.Stage,percent=s.Stage=="ready"?100:percent});
        if (s.Stage=="ready" && local && !mounted) deadline=now+42000;
    }
}
