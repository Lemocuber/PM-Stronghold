// Compile these tests with the same media sources and embedded inventory as the
// release. Exercise the complete worker on Mono without installing a mod.
using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Threading;
using Stronghold;

public static class MediaCheck
{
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
        if(job.Current.Stage!="choose" || job.Current.Total!=789890627-Library.Packs[0].Wire)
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
        if(job.Current.Stage!="choose" || job.Current.Total!=missing.Wire)throw new Exception("Missing voice file not detected");
        job.Start(true);
        if(calls!=requests+1 || writes!=Library.Packs.Count+1 || job.Current.Stage!="ready")throw new Exception("Repair");
        Console.WriteLine("Verified offline reuse and single-pack repair");
    }
}
