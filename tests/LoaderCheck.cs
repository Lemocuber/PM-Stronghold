// Separate managed test program for the installed game's public mod checks.
// This program only reads the candidate folder. It does not load or enable mods.
using System;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Xml;

public static class LoaderCheck
{
    public static int Main(string[] args)
    {
        string root=args[0],managed=args[1];
        var timer=Stopwatch.StartNew();
        void Print(string line) { Console.WriteLine(line);Console.Out.Flush(); }
        try {
            var xml=new XmlDocument();
            xml.Load(Path.Combine(root,"manifest.xml"));
            var manifest=new ModManifest { ID=xml.SelectSingleNode("Manifest/ID").InnerText,
                Assemblies=xml.SelectNodes("Manifest/Assemblies/Assembly").Cast<XmlElement>().Select(e=>e.InnerText).ToList() };
            if(manifest.Assemblies.Count==0)throw new InvalidDataException("Manifest contains no assembly");
            var dlls=manifest.Assemblies.Select(s=>Path.Combine(root,s)).ToArray();
            string[] allowed=System.IO.Directory.GetFiles(managed,"*.dll").Select(p=>Path.GetFileNameWithoutExtension(p)).ToArray();
            Print($"Test {manifest.ID} assemblies {dlls.Length}");
            timer.Restart();
            var fingerprint=ModFingerprint.Compute(root,manifest,false);
            Print($"Fingerprint {timer.Elapsed.TotalSeconds:F2}s");
            if(fingerprint==null) return 2;
            timer.Restart();
            var scan=ModScanner.Scan(dlls,allowed,root,false);
            Print($"Scan {timer.Elapsed.TotalSeconds:F2}s, {scan.MethodsScanned} methods, {string.Join(",",scan.Capabilities)}");
            if(scan.Refused || !string.IsNullOrEmpty(scan.Error) || scan.Pending.Count!=0 || scan.HardFlags.Count!=0) {
                Print(scan.Error+" "+string.Join(", ",scan.HardFlags));
                return 3;
            }
            Stronghold.Entry.CheckRegistration();
            Print("Party proof, private launch, wake filtering, rematch and cleanup passed");
            // Optional release-only check of the compiled media reader. This
            // never instantiates IMod, touches a profile, or starts Steam.
            string packaged=Environment.GetEnvironmentVariable("PM_TEST_CONTENT_ROOT");
            if (!string.IsNullOrEmpty(packaged)) {
                timer.Restart();
                var type=Assembly.LoadFrom(dlls.Single()).GetType("Stronghold.Library",true);
                var flags=BindingFlags.Instance|BindingFlags.NonPublic;
                Func<string,byte[]> get=relative=>File.ReadAllBytes(Path.Combine(packaged,relative));
                using var library=(IDisposable)Activator.CreateInstance(type,flags,null,new object[]{get},null);
                byte[] Read(string path)=>(byte[])type.GetMethod("Get",flags).Invoke(library,new object[]{path,null});
                string[] paths={"index.html","js/main.js","fonts/fonts.css","assets/local/ui/season/act3autochess/group_season_background.png",
                    "media/bgm/m_sys_act3autochess_loop","assets/local/scene/act3autochess_m12/scene.bin"};
                foreach (string path in paths) {
                    byte[] bytes=Read(path);
                    if(bytes==null || bytes.Length<1) throw new InvalidDataException(path);
                }
                if (Read("missing")!=null) throw new InvalidDataException("Absent path");
                Print($"Compiled archive reader {paths.Length} files in {timer.Elapsed.TotalSeconds:F2}s");
                // Simulate a missing or damaged pack entirely in memory. Never
                // modify the installed assets or the player's mod preferences.
                foreach(bool missing in new[]{true,false}) {
                    Func<string,byte[]> broken=relative=>{
                        if(missing)return null;
                        var copy=get(relative);
                        copy[copy.Length-1]^=1;
                        return copy;
                    };
                    using var bad=(IDisposable)Activator.CreateInstance(type,flags,null,new object[]{broken},null);
                    try {
                        type.GetMethod("Get",flags).Invoke(bad,new object[]{paths[3],null});
                        throw new Exception("Broken resource accepted");
                    } catch(TargetInvocationException e) when (e.InnerException is InvalidDataException) { }
                }
                Print("Missing and damaged packs rejected");
            }
            if (Environment.GetEnvironmentVariable("PM_TEST_PARTY")=="1") {
                timer.Restart();
                TransportCheck.Run(dlls.Single(),Console.ReadLine());
                Print($"Mono Party transport joined, confirmed, entered briefing and returned in {timer.Elapsed.TotalSeconds:F2}s");
            }
            string downloads=Environment.GetEnvironmentVariable("PM_TEST_DOWNLOADS");
            if (!string.IsNullOrEmpty(downloads)) MediaCheck.Run(dlls.Single(),downloads);
            return 0;
        } catch(Exception e) { Print(e.ToString());return 4; }
    }
}
