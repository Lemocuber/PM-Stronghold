// Standalone test, never compiled into the mod. Drive the release's actual
// loopback host, WSS client and Steam Surface without loading a Unity save.
using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Threading;
using System.Threading.Tasks;
using Newtonsoft.Json.Linq;
using Steamworks;

namespace StrongholdTest;

public static class Native
{
    const BindingFlags Flags=BindingFlags.Instance|BindingFlags.Public|BindingFlags.NonPublic;
    static Assembly release;
    static object New(string type,params object[] args) => Activator.CreateInstance(release.GetType("Stronghold."+type),Flags,null,args,null);
    static object Call(object target,string name,params object[] args) => target.GetType().GetMethod(name,Flags).Invoke(target,args);
    static object Field(object target,string name) => target.GetType().GetField(name,Flags).GetValue(target);
    public static bool Trial(string root,string temp,string config,string lang,bool offline,bool finish)
    {
        var folder=Path.Combine(root,"build/client/Stronghold");
        release=Assembly.Load(File.ReadAllBytes(Path.Combine(folder,"Stronghold.dll")));
        var init=SteamAPI.InitEx(out var error);
        if((int)init!=0) throw new Exception("Steam initialization "+init);
        try {
            using var cancel=new CancellationTokenSource();
            var workers=new List<Task>();
            Func<Action<CancellationToken>,bool> work=op=>{
                workers.Add(Task.Run(()=>op(cancel.Token)));
                return true;
            };
            Func<string,byte[]> file=path=>File.ReadAllBytes(Path.Combine(root,"build/cache",path));
            var boot=new { type="boot",offline,lang,name="Night Watch",code="NORTH",prefs=new JObject { ["sp.pref.settings"]=new JObject {
                ["muted"]=true,["bgm"]=0,["sfx"]=0,["voice"]=0
            }.ToString() } };
            using var host=(IDisposable)New("PageHost",boot,file,work);
            var actions=(ConcurrentQueue<JObject>)Field(host,"Actions");
            var seed=offline?null:JObject.Parse(config);
            using var link=offline?null:(IDisposable)New("PartyLink",(string)seed["endpoint"],null,(string)seed["roundId"],(string)seed["ticket"],work);
            var inbox=offline?null:(ConcurrentQueue<(JObject,double)>)Field(link,"Inbox");
            var url=(string)host.GetType().GetProperty("Url",Flags).GetValue(host);
            using var browser=(IDisposable)New("Surface");
            int frames=0;
            var frame=new byte[1920*1080*4];
            Action<IntPtr> paint=p=>{ Marshal.Copy(p,frame,0,frame.Length);frames++; };
            Call(browser,"Open",url,paint);
            var watch=Stopwatch.StartNew();
            int step=0,round=0,buys=0; bool reported=false;
            double next=0;
            bool mounted=false, result=false, settled=false, requestedReturn=false, savedRecord=false;
            string phase=null;
            void Click(int x,int y) {
                Call(browser,"Pointer",x,y,true,true,0,false,false);
                Call(browser,"Pointer",x,y,false,false,0,false,false);
            }
            void Capture(string name) {
                File.WriteAllBytes(Path.Combine(temp,name+".bgra"),frame);
                Console.WriteLine($"Capture {name} after {watch.Elapsed.TotalSeconds:F2}s, frames {frames}");
            }
            // Test-only input for the variable number of turns after the
            // pointer and keyboard sequence. These click the visible page
            // controls. Never inject packets or change the simulation clock.
            void PressVisible(string selectors) {
                var script="(()=>{ for(const q of '"+selectors+"'.split('|')){ const b=document.querySelector(q);"+
                    "if(b && b.getBoundingClientRect().width && !b.disabled){b.click();break;} }})()";
                SteamHTMLSurface.ExecuteJavascript((HHTMLBrowser)Field(browser,"browser"),script);
            }
            while(watch.Elapsed.TotalSeconds<(finish?340:85)) {
                SteamAPI.RunCallbacks();
                double now=watch.Elapsed.TotalSeconds;
                if ((bool)Field(host,"Failed") || (bool)browser.GetType().GetProperty("Failed",Flags).GetValue(browser)) {
                    Console.WriteLine("View failed");break;
                }
                while(actions.TryDequeue(out var p)) {
                    var type=(string)p["type"];
                    if(type=="return")requestedReturn=true;
                    if(type=="save" && p["prefs"]?["sp.pref.stats"]!=null) savedRecord=true;
                    if(type=="mounted") { mounted=true;next=now+2.3; Console.WriteLine($"Mounted at {now:F2}s"); }
                    if(type=="game" || type=="stickers" || type=="react" || type=="return") {
                        if(!offline)Call(link,"Send",p);
                        if((string)p["data"]?["t"]=="b.result") reported=true;
                        if((string)p["data"]?["t"]=="g.buy")buys++;
                        if(type=="game" && (string)p["data"]?["t"]!="ping") Console.WriteLine("Action "+p["data"]?["t"]);
                    }
                    if(type=="failed") throw new Exception("View reported failure");
                }
                if(!offline)while(inbox.TryDequeue(out var item)) {
                    var p=item.Item1;
                    if ((string)p["type"]=="end") {
                        result=settled && requestedReturn && savedRecord && (bool?)p["failed"]==false;
                        if (!result)throw new Exception("Missing settlement, record or return");
                        Console.WriteLine("PASS Steam settlement, saved record and individual return");
                        break;
                    }
                    if ((string)p["type"]=="offline") throw new Exception("Disconnected");
                    if ((string)p["type"]=="connected") continue;
                    if ((string)p["type"]=="welcome") Call(link,"Send",new {type="media",stage="ready",percent=100});
                    if ((string)p["data"]?["t"]=="m.public") {
                        round=(int)p["data"]["round"];string nextPhase=(string)p["data"]["phase"];
                        if(phase!=nextPhase) { phase=nextPhase;Console.WriteLine("Phase "+phase);next=now+1.9; }
                    }
                    if((string)p["data"]?["t"]=="b.end" && (string)p["data"]["reason"]=="takeover")throw new Exception("Server fallback during browser run");
                    if((string)p["data"]?["t"]=="m.result") {
                        settled=true;
                        next=now+5;
                    }
                    if((string)p["data"]?["t"]=="error") Console.WriteLine("Rejected "+p["data"]["code"]);
                    Call(host,"Push",p);
                }
                if (result)break;
                if(mounted && now>=next) {
                    if(step==0) {
                        Capture(offline?"menu":"lobby");
                        if(offline) { Click(1635,263);next=now+3;step++; }
                        else { Click(1670,1008);step++;next=now+4; }
                    } else if(offline) { Capture("loadout"); result=true;break; }
                    else if(step==1 && phase=="INFO_CHECK") {
                        Capture("briefing");Click(1660,916);next=now+3;step++;
                    } else if(step==2 && phase=="BAND_DRAFT") {
                        Capture("draft");Click(1026,318);next=now+1;step++;
                    } else if(step==3) {
                        Capture("strategy");Click(1570,962);next=now+3;step++;
                    } else if(step==4 && phase=="CUSTOM_CHECK") {
                        Capture("custom");Click(1660,1010);next=now+4;step++;
                    } else if(step==5 && phase=="PREP") {
                        next=now+4;step++;
                    } else if(step==6 && phase=="PREP") {
                        Capture("field");Click(892,940);next=now+2;step++;
                    } else if(step==7) {
                        Click(902,930);next=now+1;step++;
                    } else if(step==8) {
                        Capture("purchase");Click(1132,930);next=now+.42;step++;
                    } else if(step==9) {
                        Click(1132,930);next=now+1;step++;
                    } else if(step==10) {
                        Capture("bench");
                        Call(browser,"Key",(uint)32,true,(EHTMLKeyModifiers)0);
                        Call(browser,"Key",(uint)32,false,(EHTMLKeyModifiers)0);
                        next=now+1.2;step++;
                    } else if(step==11) {
                        if(phase=="PREP"){ Capture("prompt"); Click(1110,700); }
                        next=now+1.6;step++;
                    } else if(step==12 && phase=="COMBAT") {
                        Capture("combat");step++;
                    } else if(step>=20) {
                        if (settled && step==20) {
                            Capture("personal");
                            PressVisible(".settle__next");
                            next=now+3;step++;
                        } else if(settled) {
                            if (step==21) Capture("results");
                            Click(1650,1000);
                            next=now+2;step++;
                        } else if(phase=="COMBAT") next=now+.5;
                        else {
                            PressVisible(".modal__actions button:last-child|.draft-confirm:enabled|.spov__confirm:enabled|.spcard.is-pickable:not(.is-taken)|.readybtn:not(.is-on):enabled");
                            next=now+.7;
                        }
                    } else if(step>=11 && round>1 && reported && buys>=1) {
                        Capture("round2");
                        if(!finish){result=true;break;}
                        step=20;next=now+.6;
                    }
                }
                Thread.Sleep(9);
            }
            if (!result) Capture("error");
            browser.Dispose();
            host.Dispose();
            link?.Dispose();
            cancel.Cancel();
            if (!Task.WaitAll(workers.ToArray(),3500)) throw new Exception("Worker teardown timeout");
            return result;
        } finally { SteamAPI.Shutdown(); }
    }
}
