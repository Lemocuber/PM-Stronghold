// Compile these tests with the same media sources and embedded inventory as the
// release. Exercise the complete worker on Mono without installing a mod.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Threading;
using System.Threading.Tasks;
using Stronghold;

public static class MediaCheck
{
    private static void CheckRate()
    {
        var rate=new TransferRate();
        void Sample(double ms,int done,int expected) {
            rate.Sample(ms,done);
            if (rate.BytesPerSecond!=expected) throw new Exception("Unexpected transfer rate at "+ms);
        }
        Sample(0,9000000,0); // Resume with verified bytes.
        Sample(500,10000000,0);
        Sample(1000,11000000,2000000);
        Sample(2000,11000000,1000000);
        Sample(10000,11000000,0);
        Sample(11000,12000000,1000000);
        Sample(11200,11000000,0); // Retry drops a partial pack.
        Sample(12200,11500000,500000);
        Sample(12300,-1,0);
        Sample(12400,11500000,0);
        Sample(13400,11564000,64000);
    }

    private static void CheckBackground(string firstPart)
    {
        // Only the first two packs are missing. Drive the same frame pump as
        // the mod with no page open and attach another view midway through.
        var clock=Stopwatch.StartNew();
        int main=Thread.CurrentThread.ManagedThreadId,checks=0,requests=0,writes=0;
        var paths=new HashSet<string>(Library.Packs.Skip(2).Select(p=>MediaSource.Root+"Content/"+p.File));
        paths.Add(MediaSource.Root+MediaInstall.Marker);
        byte[] last=null;
        byte[] Storage(string path,byte[] data) {
            if (Thread.CurrentThread.ManagedThreadId!=main) throw new Exception("Storage off main thread");
            if (path.EndsWith(MediaInstall.Marker)) return System.Text.Encoding.ASCII.GetBytes("complete");
            if (path.EndsWith("source.txt")) return null;
            if (data==null) return last;
            paths.Add(path);
            writes++;
            return last=data;
        }
        void Fetch(int part,bool proxy,int start,int stop,int length,CancellationToken token,Action<Stream> receive) {
            requests++;
            using var file=File.OpenRead(firstPart);
            file.Position=start;
            receive(file);
        }
        bool Work(Action<CancellationToken> work) { Task.Run(()=>work(CancellationToken.None));return true; }
        using var session=new MediaSession(Work,Fetch,()=>{checks++;return paths;},Storage);
        void Until(Func<bool> condition) {
            while (!condition()) {
                if (clock.ElapsedMilliseconds>10000) throw new Exception("Background timeout "+session.Install.Current.Stage);
                session.Tick(clock.Elapsed.TotalMilliseconds);
                Thread.Sleep(1);
            }
        }
        session.Open(false);
        Until(()=>session.Install.Current.Stage=="choose");
        var initial=session.Install.Current;
        session.Install.Start(true);
        session.Install.Pause();
        Until(()=>session.Install.Current.Stage=="choose");
        if (requests!=0 || session.Install.Current.Done!=initial.Done)
            throw new Exception("Paused transfer lost verified progress");
        session.Install.Start(false);
        Until(()=>writes==1);
        session.Open(false);
        session.Install.Start(true);
        Until(()=>session.Install.Current.Stage=="ready");
        if (checks!=1 || requests!=1 || writes!=2 || session.Install.Current.Proxy)
            throw new Exception("Reopening interrupted or duplicated the transfer");
        Console.WriteLine("Verified background storage, pause, reattachment, rate, stall and retry");
    }

    public static void Run(string dll,string dir)
    {
        using var catalog=Assembly.LoadFrom(dll).GetManifestResourceStream("Stronghold.Media.tsv");
        using var compiled=Assembly.GetExecutingAssembly().GetManifestResourceStream("Stronghold.Media.tsv");
        using var sha=System.Security.Cryptography.SHA256.Create();
        if(!sha.ComputeHash(catalog).SequenceEqual(sha.ComputeHash(compiled)))throw new Exception("Stale media plan");
        if(MediaSource.Allowed(new Uri("http://github.com/"),true)
           || MediaSource.Allowed(new Uri("https://github.com.example.org"),false)
           || MediaSource.Allowed(new Uri("https://gh-proxy.com"),false)) throw new Exception("Unapproved redirect");
        string filename(int part)=>Path.Combine(dir,$"Stronghold-Media-{part:00}.bin");
        CheckRate();
        CheckBackground(filename(1));
        bool Work(Action<CancellationToken> work) { work(CancellationToken.None);return true; }
        var files=new HashSet<string>();
        string marker=null;
        int writes=0;
        string last=null;
        byte[] data=null;
        byte[] Storage(string path,byte[] bytes,CancellationToken token) {
            if(path=="source.txt")return null;
            if(path==MediaInstall.Marker) {marker=System.Text.Encoding.ASCII.GetString(bytes);return null;}
            if(bytes==null)return path==last?data:null;
            files.Add(path);
            writes++;
            last=path;data=bytes;
            return null;
        }
        int failures=0,calls=0;
        void Fetch(int part,bool proxy,int start,int stop,int length,CancellationToken token,Action<Stream> receive) {
            calls++;
            byte[] body=File.ReadAllBytes(filename(part));
            if(length!=body.Length)throw new Exception("Size mismatch");
            if(failures<3) {
                // The second pack is corrupted. The first must survive all retries.
                body[Library.Packs[0].Wire]^=1;
                failures++;
            } else if(!proxy)throw new Exception("Source switch failed");
            using var s=new MemoryStream(body,start,stop-start,false);
            receive(s);
        }
        using var job=new MediaInstall(Work,Storage,Fetch);
        job.Check(files,null,false);
        if(job.Current.Stage!="choose" || job.Current.Total!=789890627)throw new Exception("Incorrect full download prompt");
        job.Start(false);
        if(job.Current.Error!="integrity" || writes!=1 || calls!=3)throw new Exception("Corruption check "+job.Current.Error+" "+writes+" "+calls);
        // Simulate reopening after an interruption. Revalidate and keep the first pack.
        job.Check(files,marker,true);
        if(job.Current.Stage!="choose" || job.Current.Total!=789890627 || job.Current.Done!=Library.Packs[0].Wire)
            throw new Exception("Incorrect resume size");
        job.Start(true);
        if(job.Current.Stage!="ready" || files.Count!=351 || writes!=Library.Packs.Count ||
           !files.Any(f=>f.StartsWith("Content/audio-voice-en-")) || !files.Any(f=>f.StartsWith("Content/audio-voice-cn-")))
            throw new Exception("Incomplete media "+writes+" "+job.Current.Error);
        Console.WriteLine($"Verified one download with both dubs, corruption, retry and resume for {writes} packs");
        int requests=calls;
        job.Check(files,marker,true);
        if(job.Current.Stage!="ready" || calls!=requests)throw new Exception("Warm cache");
        var missing=Library.Packs.First(p=>p.File.StartsWith("audio-voice-en-"));
        files.Remove("Content/"+missing.File);
        job.Check(files,marker,true);
        if(job.Current.Stage!="choose" || job.Current.Total-job.Current.Done!=missing.Wire)throw new Exception("Missing voice file not detected");
        job.Start(true);
        if(calls!=requests+1 || writes!=Library.Packs.Count+1 || job.Current.Stage!="ready")throw new Exception("Repair");
        Console.WriteLine("Verified offline reuse and single-pack repair");
    }
}
