// Compile the real PartyRegistration.cs against the public API shape with
// synthetic messages. No PM installation, Steam session or live lobby needed.
using System;
using System.Collections.Generic;
using System.Linq;
using System.Net.Security;
using Newtonsoft.Json.Linq;
using UnityEngine;

namespace Stronghold;

public sealed partial class Entry
{
    private const string Id="lemocuber_stronghold", Mode="stronghold";
    private static class PartyLink { public const int GameplayProtocol=3; }
    private static readonly TestLog Log=new();
    private bool enabled=true,local;
    private int launches,stops;
    private static readonly object handle=new();
    private static readonly Queue<object> commands=new();
    private static Action<string,object> listener;
    private static bool accept,proved;
    private static int claims,releases;
    private static readonly JObject data=new() { ["roundId"]="sample" };
    private static readonly RemoteCertificateValidationCallback validate=(_,_,_,_)=>false;
    private static readonly Action<GameObject> capture=_=>{};
    private static readonly Action failed=()=>{};

    private static void Check(bool ok,string step)
    {
        if (!ok) throw new InvalidOperationException("Registration check failed at "+step);
    }

    private sealed class TestLog
    {
        internal int confirmations,warnings;
        internal void Log(string line) => confirmations++;
        internal void Warning(string line) => warnings++;
    }

    private static class ModHelper
    {
        internal static void OnMessage(string id,string channel,Action<string,object> callback)
        {
            Check(id==Id && channel=="lemocuber_probablymultiplayer:party-wake" && listener==null,"subscribe");
            listener=callback;
        }
        internal static void OffMessage(string id,string channel,Action<string,object> callback)
        {
            Check(id==Id && channel==WakeChannel && callback==listener,"unsubscribe");
            listener=null;
        }
        internal static int SendMessage(string id,string channel,object payload)
        {
            Check(id==Id && channel=="party-proof" && payload is "challenge","only proof on the broadcast");
            listener(PmId,Id);
            proved=accept;
            return 1;
        }
    }

    private static class ModReflect
    {
        internal static object CallStatic(string type,string method,params object[] args)
        {
            Check(type=="ProbablyMultiplayer.PartyRegistry","public registry");
            if (method=="Register") {
                Check(listener!=null && args.SequenceEqual(new object[]{Id,Mode,3,true,true}),"options");
                return Tuple.Create(handle,"challenge");
            }
            Check(args.Length==1 && ReferenceEquals(args[0],handle),"private handle");
            if (method=="IsRegistered") return proved;
            if (method=="Unregister") { releases++;proved=false;return null; }
            Check(method=="TakeCommand" && proved,"claim after confirmation");
            claims++;
            return commands.Count>0 ? commands.Dequeue() : null;
        }
    }

    private void Launch(JObject payload,RemoteCertificateValidationCallback tls,Action<GameObject> root,Action fail)
    {
        Check(ReferenceEquals(payload,data) && tls==validate && root==capture && fail==failed,"launch arguments");
        launches++;
    }
    private void Stop() => stops++;

    internal static void CheckRegistration()
    {
        var client=new Entry();
        client.RegisterParty();
        Check(listener==null && releases==1 && Log.warnings==1 && Log.confirmations==0 && claims==0,"proof rejected");
        accept=true;
        var launch=Tuple.Create("launch",data,validate,capture,failed);
        var stop=Tuple.Create<string,JObject,RemoteCertificateValidationCallback,Action<GameObject>,Action>(
            "stop",null,null,null,null);
        commands.Enqueue(launch);
        client.RegisterParty();
        client.RegisterParty();
        Check(client.launches==1 && claims==2 && Log.confirmations==1,"pending launch, single subscription");
        commands.Enqueue(stop);
        commands.Enqueue(launch);
        listener("other",Id);
        listener(PmId,"other");
        Check(claims==2,"unrelated wake");
        listener(PmId,Id);
        Check(client.stops==1 && client.launches==2 && claims==5,"stop and rematch");
        commands.Enqueue(stop);
        listener(PmId,Id);
        client.local=true;
        commands.Enqueue(stop);
        listener(PmId,Id);
        Check(client.stops==2,"stop preserves offline menu");
        var stale=listener;
        client.UnregisterParty();
        client.UnregisterParty();
        stale(PmId,Id);
        Check(listener==null && releases==2 && Log.warnings==1 && claims==9,"cleanup and stale wake");
    }
}
