using System;
using System.Collections.Generic;
using Steamworks;
using static Steamworks.SteamHTMLSurface;

namespace Stronghold;

internal sealed class Surface : IDisposable
{
    internal const int Width=1920, Height=1080;
    private readonly List<IDisposable> subscriptions = new();
    private HHTMLBrowser browser=HHTMLBrowser.Invalid;
    private bool initialized, disposed, holding, right;
    internal bool Failed { get; private set; }
    internal bool Loaded { get; private set; }
    private bool Owns(HHTMLBrowser h) => !disposed && h!=HHTMLBrowser.Invalid && h==browser;

    internal void Open(string url,Action<IntPtr> paint)
    {
        if (initialized || disposed || !Init()) throw new InvalidOperationException("Steam HTML Surface");
        initialized=true;
        subscriptions.Add(Callback<HTML_StartRequest_t>.Create(req => {
            if (Owns(req.unBrowserHandle)) AllowStartRequest(browser,req.pchURL==url || req.pchURL=="about:blank");
        }));
        subscriptions.Add(Callback<HTML_JSAlert_t>.Create(req => {
            if (Owns(req.unBrowserHandle)) JSDialogResponse(browser,false);
        }));
        subscriptions.Add(Callback<HTML_JSConfirm_t>.Create(req => {
            if (Owns(req.unBrowserHandle)) JSDialogResponse(browser,false);
        }));
        subscriptions.Add(Callback<HTML_FileOpenDialog_t>.Create(req => {
            if (Owns(req.unBrowserHandle)) FileLoadDialogResponse(browser,IntPtr.Zero);
        }));
        subscriptions.Add(Callback<HTML_ChangedTitle_t>.Create(req => {
            if (Owns(req.unBrowserHandle) && req.pchTitle=="PM_FAILED") Failed=true;
        }));
        subscriptions.Add(Callback<HTML_CloseBrowser_t>.Create(req => {
            if (Owns(req.unBrowserHandle)) Failed=true;
        }));
        subscriptions.Add(Callback<HTML_NeedsPaint_t>.Create(frame => {
            if (!Owns(frame.unBrowserHandle) || frame.unWide!=Width || frame.unTall!=Height || frame.pBGRA==IntPtr.Zero) return;
            // The memory belongs to Steam and is valid only during the callback.
            try { paint(frame.pBGRA); Loaded=true; } catch { Failed=true; }
        }));
        var created=CallResult<HTML_BrowserReady_t>.Create((msg,failure) => {
            if (disposed) return;
            if (failure || msg.unBrowserHandle==HHTMLBrowser.Invalid) { Failed=true; return; }
            browser=msg.unBrowserHandle;
            SetSize(browser,Width,Height);
            SetKeyFocus(browser,true);
            LoadURL(browser,url,null);
        });
        subscriptions.Add(created);
        created.Set(CreateBrowser(null,null));
    }

    internal void Pointer(int x,int y,bool down,bool held,int wheel,bool secondary=false,bool secondaryHeld=false)
    {
        if (!Owns(browser)) return;
        bool inside=x>=0 && x<Width && y>=0 && y<Height;
        if (inside || holding || right) MouseMove(browser,Math.Max(0,Math.Min(Width-1,x)),Math.Max(0,Math.Min(Height-1,y)));
        if (inside && down) { MouseDown(browser,EHTMLMouseButton.eHTMLMouseButton_Left); holding=true; }
        if (holding && !held) { MouseUp(browser,EHTMLMouseButton.eHTMLMouseButton_Left); holding=false; }
        if (inside && secondary) { MouseDown(browser,EHTMLMouseButton.eHTMLMouseButton_Right); right=true; }
        if (right && !secondaryHeld) { MouseUp(browser,EHTMLMouseButton.eHTMLMouseButton_Right); right=false; }
        if (inside && wheel!=0) MouseWheel(browser,wheel);
    }

    internal void Key(uint key,bool down,EHTMLKeyModifiers modifiers=0)
    {
        if (!Owns(browser)) return;
        if (down) KeyDown(browser,key,modifiers,false);
        else KeyUp(browser,key,modifiers);
    }

    internal void Type(uint code,EHTMLKeyModifiers modifiers)
    {
        if (Owns(browser)) KeyChar(browser,code,modifiers);
    }

    public void Dispose()
    {
        if (disposed) return;
        disposed=true;
        if (browser!=HHTMLBrowser.Invalid) RemoveBrowser(browser);
        browser=HHTMLBrowser.Invalid;
        foreach (var s in subscriptions) s.Dispose();
        subscriptions.Clear();
        if (initialized) Shutdown();
    }
}
