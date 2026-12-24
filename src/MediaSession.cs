using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Text;
using System.Threading;
using System.Threading.Tasks;

namespace Stronghold;

// Owned by the enabled mod. Views attach to the same worker and never own its
// lifetime. Only Open and Tick call the loader's main-thread storage methods.
internal sealed class MediaSession : IDisposable
{
    private readonly Func<IEnumerable<string>> list;
    private readonly Func<string,byte[],byte[]> storage;
    private readonly ConcurrentQueue<(string Path,byte[] Write,TaskCompletionSource<byte[]> Data)> loads=new();
    private volatile bool closed;
    private bool initialized;
    internal MediaInstall Install { get; }
    internal readonly TransferRate Rate=new();

    internal MediaSession(Func<Action<CancellationToken>,bool> schedule,MediaInstall.Download download,
        Func<IEnumerable<string>> list,Func<string,byte[],byte[]> storage)
    {
        this.list=list;
        this.storage=storage;
        Install=new MediaInstall(schedule,Access,download);
    }

    internal void Open(bool verify)
    {
        if (closed) throw new ObjectDisposedException(nameof(MediaSession));
        var stage=Install.Current.Stage;
        if (initialized && (stage is "checking" or "download" || (!verify && stage!="ready"))) return;
        var paths=new HashSet<string>(StringComparer.Ordinal);
        foreach (var file in list()) {
            var path=file.Replace('\\','/');
            if (path.StartsWith(MediaSource.Root,StringComparison.Ordinal)) paths.Add(path.Substring(MediaSource.Root.Length));
        }
        string Setting(string name)=>paths.Contains(name)?Encoding.ASCII.GetString(storage(MediaSource.Root+name,null)):null;
        Install.Check(paths,verify?null:Setting(MediaInstall.Marker),Setting("source.txt")=="proxy");
        initialized=true;
    }

    internal byte[] Read(string path)=>Access(path,null,CancellationToken.None);
    private byte[] Access(string path,byte[] write,CancellationToken token)
    {
        token.ThrowIfCancellationRequested();
        var job=new TaskCompletionSource<byte[]>();
        loads.Enqueue((MediaSource.Root+path,write,job));
        try {
            // Scene loads can suspend frames. Installer requests are cancelled
            // by the loader or Pause, while browser reads have a time limit.
            if (closed || !job.Task.Wait(token.CanBeCanceled?Timeout.Infinite:15000,token)) throw new TimeoutException();
            return job.Task.Result;
        } finally { job.TrySetCanceled(); }
    }

    // At most one private pack read or write per frame, even outside a menu.
    internal void Tick(double now)
    {
        var state=Install.Current;
        Rate.Sample(now,state.Stage=="download"?state.Done:-1);
        if (!loads.TryDequeue(out var load) || load.Data.Task.IsCompleted) return;
        try { load.Data.TrySetResult(storage(load.Path,load.Write)); }
        catch (Exception e) { load.Data.TrySetException(e); }
    }

    public void Dispose()
    {
        closed=true;
        Install.Dispose();
        while (loads.TryDequeue(out var load)) load.Data.TrySetCanceled();
    }
}

// Use effective progress over the last few seconds, including verification
// and disk time. A stall ages out even if the network sends no callbacks.
internal sealed class TransferRate
{
    private readonly Queue<(double Time,int Bytes)> samples=new();
    private double lastTime;
    private int lastBytes;
    internal int BytesPerSecond { get; private set; }

    internal void Sample(double now,int bytes)
    {
        if (bytes<0 && samples.Count==0) return;
        if (bytes<0 || bytes<lastBytes) {
            samples.Clear();
            BytesPerSecond=0;
            if (bytes<0) return;
        }
        if (samples.Count!=0 && now-lastTime<500) return;
        while (samples.Count!=0 && now-samples.Peek().Time>8000) samples.Dequeue();
        samples.Enqueue((now,bytes));
        lastTime=now;
        lastBytes=bytes;
        var first=samples.Peek();
        double elapsed=now-first.Time;
        BytesPerSecond=elapsed<1000?0:(int)((bytes-first.Bytes)*1000.0/elapsed);
    }
}
