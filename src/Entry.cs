using System;
using System.Net.Security;
using Newtonsoft.Json.Linq;
using UnityEngine;

[assembly: System.Reflection.AssemblyVersion("1.0.0.0")]
namespace Stronghold;

public sealed partial class Entry : IMod
{
    internal const string Id = "lemocuber_stronghold", Mode = "stronghold";
    internal static ModLog Log;
    private bool enabled;
    private Action unregister;
    private GameObject root;
    private Desk desk;
    private MediaSession media;

    public void Init(ModManifest manifest) => Log = new ModLog(manifest);

    public void OnEnable()
    {
        enabled = true;
        ModHelper.RunOnMainThread(Id,Register);
    }

    private void Register()
    {
        if (!enabled || unregister != null) return;
        try {
            ModHelper.Expose(Id,"party-mode",Tuple.Create(PartyLink.GameplayProtocol,
                (Action<JObject,RemoteCertificateValidationCallback,Action<GameObject>,Action>)Launch,
                (Action)Stop));
            unregister = (Action)ModReflect.CallStatic("ProbablyMultiplayer.PartyRegistry","Register",Id,Mode);
            Log.Log("Registered Stronghold with Probably Multiplayer.");
        } catch (Exception e) { Log.Warning("Party registration failed: "+e.GetType().Name); }
        media=new MediaSession(work=>ModHelper.RunInBackground(Id,work),MediaSource.Fetch,
            ()=>ModHelper.ListModDataFiles(Id),(path,write)=>{
                if (write==null) return ModHelper.ReadModDataFileBytes(Id,path);
                ModHelper.WriteModDataFileBytes(Id,path,write);
                return null;
            });
        ModHelper.StartCoroutine(Id,MenuLoop());
        StartLocalChecks();
    }

    // No implementation or call remains in the distributed assembly.
    partial void StartLocalChecks();

    private void Launch(JObject data,RemoteCertificateValidationCallback validate,Action<GameObject> capture,Action failed)
    {
        Stop();
        GameObject owner = null;
        void Fail() {
            if (!ReferenceEquals(owner,root)) return;
            Stop();
            failed?.Invoke();
        }
        string Field(string key,bool empty=false) {
            var value = data?[key];
            if (value?.Type != JTokenType.String || (!empty && string.IsNullOrWhiteSpace((string)value)))
                throw new FormatException();
            return (string)value;
        }
        try {
            string lang = Field("language"), name = Field("name",true), fallback = Field("displayName");
            if (!enabled || lang is not ("en" or "zh")) throw new InvalidOperationException();
            owner = root = new GameObject("Stronghold",typeof(RectTransform));
            desk = owner.AddComponent<Desk>();
            desk.Open(media,lang=="zh",name.Length>0 ? name : fallback,Field("code"),Fail);
            capture(owner);
            if (ReferenceEquals(root,owner)) desk.Connect(Field("endpoint"),validate,Field("roundId"),Field("ticket"));
        } catch (Exception e) {
            Log.Warning("Party launch failed: "+e.GetType().Name);
            Fail();
        }
    }

    private void Stop()
    {
        var old = root;
        root = null;
        local = false;
        desk?.Close();
        desk = null;
        if (old != null) {
            old.SetActive(false);
            UnityEngine.Object.Destroy(old);
        }
    }

    public void OnDisable()
    {
        enabled = false;
        ClearMenu();
        try { unregister?.Invoke(); }
        finally {
            unregister = null;
            try { Stop(); }
            finally { media?.Dispose(); media=null; }
        }
    }
}
