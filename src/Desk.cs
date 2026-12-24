using System;
using System.Collections.Concurrent;
using System.Threading.Tasks;
using System.Net.Security;
using System.Text;
using System.Threading;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;
using Steamworks;
using TMPro;
using UnityEngine;
using UnityEngine.UI;

namespace Stronghold;

public sealed partial class Desk : MonoBehaviour
{
    private const string Profile="profile-v1.json";
    private Action finish;
    // ModHelper resolves the private directory through Unity's persistentDataPath.
    // Read at most one requested pack per frame. Hashing and indexing run on the
    // page worker. A Workshop copy reads its own bundled packs directly.
    private const string MediaFolder="Media/0.4.2/";
    private readonly ConcurrentQueue<(string Path,TaskCompletionSource<byte[]> Data)> loads=new();
    private bool bundled;
    private byte[] ReadMedia(string path)
    {
        if (bundled) return ModHelper.ReadModFileBytes(Entry.Id,path);
        var job=new TaskCompletionSource<byte[]>();
        loads.Enqueue((MediaFolder+path,job));
        if (closed || failed || !job.Task.Wait(6000)) return null;
        return job.Task.Result;
    }
    private void CancelLoads() {
        while (loads.TryDequeue(out var load)) load.Data.TrySetResult(null);
    }
    private void LoadOne() {
        if (!loads.TryDequeue(out var load)) return;
        try { load.Data.TrySetResult(ModHelper.ReadModDataFileBytes(Entry.Id,load.Path)); }
        catch { load.Data.TrySetResult(null); }
    }

    private PartyLink link;
    private PageHost host;
    private Surface surface;
    private Texture2D texture;
    private RawImage view;
    private TextMeshProUGUI notice;
    private ModText ui;
    private volatile bool closed,failed;
    private bool local,leaving,mounted,profileIssue;
    private double opened, deadline, saveBy;
    private JObject prefs;
    private static bool Worker(Action<CancellationToken> work)=>ModHelper.RunInBackground(Entry.Id,work);

    internal static TextMeshProUGUI Label(Transform parent,bool zh,string text,float size)
    {
        var fonts=FontLoader.Instance;
        var item=new GameObject("Text",typeof(RectTransform),typeof(TextMeshProUGUI)).GetComponent<TextMeshProUGUI>();
        item.transform.SetParent(parent,false);
        item.rectTransform.anchorMin=Vector2.zero;
        item.rectTransform.anchorMax=Vector2.one;
        item.rectTransform.sizeDelta=Vector2.zero;
        item.font=(zh?fonts?.simplifiedChineseFont:fonts?.notoSans)??TMP_Settings.defaultFontAsset;
        item.text=text;
        item.fontSize=size;
        item.alignment=TextAlignmentOptions.Center;
        item.raycastTarget=false;
        item.richText=false;
        item.color=new Color32(213,245,236,255);
        return item;
    }

    internal void Open(bool zh,string name,string code,Action done,bool offline=false)
    {
        finish=done;
        local=offline;
        ui=ModText.For(zh);
        opened=PartyLink.Now;
        deadline=opened+42000;
        var canvas=gameObject.AddComponent<Canvas>();
        canvas.renderMode=RenderMode.ScreenSpaceOverlay;
        canvas.sortingOrder=20000;
        var scaler=gameObject.AddComponent<CanvasScaler>();
        scaler.uiScaleMode=CanvasScaler.ScaleMode.ScaleWithScreenSize;
        scaler.referenceResolution=new Vector2(Surface.Width,Surface.Height);
        scaler.screenMatchMode=CanvasScaler.ScreenMatchMode.Expand;
        gameObject.AddComponent<GraphicRaycaster>();
        var cover=new GameObject("Backdrop",typeof(RectTransform),typeof(Image)).GetComponent<Image>();
        cover.transform.SetParent(transform,false);
        cover.color=new Color32(10,16,18,255);
        cover.rectTransform.anchorMin=Vector2.zero;
        cover.rectTransform.anchorMax=Vector2.one;
        cover.rectTransform.sizeDelta=Vector2.zero;
        cover.raycastTarget=true;
        notice=Label(cover.transform,zh,ui.T("stronghold.name.full"),40);
        view=new GameObject("Steam HTML Surface",typeof(RectTransform),typeof(RawImage)).GetComponent<RawImage>();
        view.transform.SetParent(transform,false);
        view.rectTransform.sizeDelta=new Vector2(Surface.Width,Surface.Height);
        view.raycastTarget=false;
        view.uvRect=new Rect(0,1,1,-1);
        view.enabled=false;
        try {
            if (!SystemInfo.SupportsTextureFormat(TextureFormat.BGRA32)) throw new NotSupportedException();
            texture=new Texture2D(Surface.Width,Surface.Height,TextureFormat.BGRA32,false);
            view.texture=texture;
            prefs=ReadPreferences();
            bundled=ModHelper.ModFileExists(Entry.Id,"Content/catalog.txt");
            if (!bundled && !ModHelper.ModDataFileExists(Entry.Id,MediaFolder+"Content/catalog.txt"))
                throw new InvalidOperationException("Media absent");
            host=new PageHost(new {type="boot",offline,lang=zh?"zh":"en",name,code,prefs},
                ReadMedia,Worker);
            surface=new Surface();
            surface.Open(host.Url,Paint);
        } catch (Exception e) {
            Entry.Log.Warning("View startup failed: "+e.GetType().Name);
            Fail();
        }
    }

    private void Paint(IntPtr pixels)
    {
        if (closed || failed) return;
        texture.LoadRawTextureData(pixels,Surface.Width*Surface.Height*4);
        texture.Apply(false,false);
        view.enabled=true;
    }

    internal void Connect(string url,RemoteCertificateValidationCallback validate,string id,string ticket)
    {
        if (!failed && !closed) link=new PartyLink(url,validate,id,ticket,Worker);
    }

    private static bool Pref(string key) => key.StartsWith("sp.pref.",StringComparison.Ordinal) && key.Length<150;

    private JObject ReadPreferences()
    {
        var result=new JObject();
        try {
            if (ModHelper.ModDataFileExists(Entry.Id,Profile)) {
                var text=ModHelper.ReadModDataFileText(Entry.Id,Profile);
                if (Encoding.UTF8.GetByteCount(text)>8*1024*1024) throw new FormatException();
                var settings=new JsonLoadSettings { DuplicatePropertyNameHandling=DuplicatePropertyNameHandling.Error };
                foreach (var p in JObject.Parse(text,settings).Properties())
                    if (Pref(p.Name) && p.Value.Type==JTokenType.String) result[p.Name]=(string)p.Value;
            }
        } catch {
            profileIssue=true;
            Entry.Log.Warning("Cannot read local preferences. Existing file retained.");
        }
        return result;
    }

    private void Save()
    {
        if (saveBy<=0 || profileIssue) return;
        saveBy=0;
        try {
            string text=prefs.ToString(Formatting.None);
            if (Encoding.UTF8.GetByteCount(text)>8*1024*1024) throw new FormatException();
            ModHelper.WriteModDataFileText(Entry.Id,Profile,text);
        } catch {
            profileIssue=true;
            host?.Push(new {type="profile-error"});
            Entry.Log.Warning("Cannot save local preferences.");
        }
    }

    private void FromBrowser(JObject action)
    {
        string type=(string)action["type"];
        switch (type) {
            case "boot": return;
            case "mounted":
                mounted=true;
                if (profileIssue) host.Push(new {type="profile-error"});
                return;
            case "failed": Fail(); return;
            case "save":
                if (action["prefs"] is JObject patch) {
                    foreach (var p in patch.Properties()) {
                        if (!Pref(p.Name)) continue;
                        if (p.Value.Type==JTokenType.Null) prefs.Remove(p.Name);
                        else if (p.Value.Type==JTokenType.String) prefs[p.Name]=(string)p.Value;
                    }
                    if (saveBy==0) saveBy=PartyLink.Now+450;
                }
                return;
            case "transfer": Transfer(action);return;
            case "art":
                if (!local && action["slots"] is JArray slots) LayoutImages(slots);
                return;
            case "return":
                if (leaving) return;
                Save();
                if (local) { finish?.Invoke(); return; }
                leaving=true;
                deadline=PartyLink.Now+12000;
                link?.Send(new {type="return"});
                return;
            case "game": case "stickers": case "react":
                if (!local && !leaving && Encoding.UTF8.GetByteCount(action.ToString(Formatting.None))<=65536)
                    link?.Send(action);
                return;
        }
    }

    private void FromServer(JObject packet)
    {
        switch ((string)packet["type"]) {
            case "connected": return;
            case "offline": Fail(); return;
            case "end":
                if ((bool?)packet["failed"]!=false) { Fail();return; }
                leaving=true;
                deadline=PartyLink.Now+10000;
                link.Dispose();
                link=null;
                host.Push(packet);
                ClearImages();
                view.enabled=false;
                notice.text=ui.T("stronghold.action.leave");
                return;
            case "welcome": case "reaction": case "stickers":
                RegisterImages(packet);
                host.Push(packet);
                return;
            case "game": host.Push(packet); return;
        }
    }

    private void Fail()
    {
        if (closed || failed) return;
        failed=true;
        CancelLoads();
        surface?.Dispose();
        link?.Dispose();
        host?.Dispose();
        ClearImages();
        view.enabled=false;
        notice.text=ui.T("stronghold.note.failed");
        deadline=PartyLink.Now+3800;
    }

    private void Update()
    {
        if (closed) return;
        try {
            double now=PartyLink.Now;
            if (failed) {
                if (now>=deadline || Input.GetKeyDown(KeyCode.Escape)) finish?.Invoke();
                return;
            }
            if (leaving && link==null) {
                if (now>=deadline) finish?.Invoke();
                return;
            }
            if (surface.Failed || host.Failed || (!mounted || leaving) && now>deadline ||
                mounted && now-Math.Max(opened,host.LastSync)>30000) {
                Entry.Log.Warning("View or connection timed out.");
                Fail();return;
            }
            LoadOne();
            while (host.Actions.TryDequeue(out var action)) {
                FromBrowser(action);
                if (closed || failed) return;
            }
            if (saveBy>0 && now>=saveBy) Save();
            while (link!=null && link.Inbox.TryDequeue(out var item)) {
                FromServer(item.Packet);
                if (closed || failed) return;
            }
            if (!leaving && Application.isFocused) Inputs();
        } catch (Exception e) {
            Entry.Log.Warning("Screen update failed: "+e.GetType().Name);
            Fail();
        }
    }

    internal void Close()
    {
        if (closed) return;
        closed=true;
        CancelLoads();
        finish=null;
        if (host!=null) while (host.Actions.TryDequeue(out var p)) if ((string)p["type"]=="save") FromBrowser(p);
        Save();
        link?.Dispose();
        host?.Dispose();
        surface?.Dispose();
        if (texture!=null) Destroy(texture);
    }
    private void OnDestroy()=>Close();
}
