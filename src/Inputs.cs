using System;
using System.Collections.Generic;
using Newtonsoft.Json.Linq;
using Steamworks;
using UnityEngine;
using UnityEngine.UI;

namespace Stronghold;

public sealed partial class Desk
{
    private static readonly (KeyCode Code,uint Key)[] Keys=MakeKeys();
    private readonly HashSet<uint> down=new();

    private static (KeyCode,uint)[] MakeKeys()
    {
        var map=new List<(KeyCode,uint)> {
            (KeyCode.LeftControl,17),(KeyCode.RightControl,17),(KeyCode.LeftShift,16),(KeyCode.RightShift,16),
            (KeyCode.LeftAlt,18),(KeyCode.RightAlt,18),(KeyCode.UpArrow,38),(KeyCode.DownArrow,40),
            (KeyCode.LeftArrow,37),(KeyCode.RightArrow,39),(KeyCode.Escape,27),(KeyCode.Tab,9),
            (KeyCode.Backspace,8),(KeyCode.Delete,46),(KeyCode.Return,13),(KeyCode.KeypadEnter,13),
            (KeyCode.Space,32),(KeyCode.Home,36),(KeyCode.End,35),(KeyCode.PageUp,33),(KeyCode.PageDown,34),
            (KeyCode.Minus,189),(KeyCode.Equals,187),(KeyCode.Comma,188),(KeyCode.Period,190),
            (KeyCode.Slash,191),(KeyCode.BackQuote,192),(KeyCode.Semicolon,186),(KeyCode.Quote,222),
            (KeyCode.LeftBracket,219),(KeyCode.RightBracket,221),(KeyCode.Backslash,220)
        };
        for(int i=0;i<26;i++) map.Add((KeyCode.A+i,(uint)(65+i)));
        for(int i=0;i<10;i++) {
            map.Add((KeyCode.Alpha0+i,(uint)(48+i)));
            map.Add((KeyCode.Keypad0+i,(uint)(96+i)));
        }
        return map.ToArray();
    }

    private void Inputs()
    {
        var rect=view.rectTransform;
        var position=Input.mousePosition;
        Vector3 point=rect.InverseTransformPoint(new Vector3(position.x,position.y,rect.position.z));
        int x=Mathf.FloorToInt(point.x+Surface.Width*.5f);
        int y=Mathf.FloorToInt(Surface.Height*.5f-point.y);
        surface.Pointer(x,y,Input.GetMouseButtonDown(0),Input.GetMouseButton(0),
            Mathf.RoundToInt(120*Input.mouseScrollDelta.y),Input.GetMouseButtonDown(1),Input.GetMouseButton(1));
        bool ctrl=Input.GetKey(KeyCode.LeftControl) || Input.GetKey(KeyCode.RightControl);
        bool shift=Input.GetKey(KeyCode.LeftShift) || Input.GetKey(KeyCode.RightShift);
        bool alt=Input.GetKey(KeyCode.LeftAlt) || Input.GetKey(KeyCode.RightAlt);
        var mods=(EHTMLKeyModifiers)((alt?1:0)|(ctrl?2:0)|(shift?4:0));
        foreach(var (code,key) in Keys) {
            if (Input.GetKeyDown(code) && down.Add(key)) surface.Key(key,true,mods);
            if (Input.GetKeyUp(code) && down.Remove(key)) surface.Key(key,false,mods);
        }
        if (!ctrl && !alt) {
            string input=Input.inputString;
            for(int i=0;i<input.Length;i++) {
                char c=input[i];
                if (char.IsHighSurrogate(c) && i+1<input.Length && char.IsLowSurrogate(input[i+1])) {
                    surface.Type((uint)char.ConvertToUtf32(c,input[++i]),mods);
                } else if (!char.IsSurrogate(c) && (!char.IsControl(c) || c=='\r' || c=='\b'))
                    surface.Type(c,mods);
            }
        }
    }

    private void OnApplicationFocus(bool focused)
    {
        if (focused || closed || surface==null) return;
        surface.Pointer(-1,-1,false,false,0);
        foreach (uint key in down) surface.Key(key,false);
        down.Clear();
    }

    // PM owns remote image loading, animation and caching. All addresses come
    // from the authenticated room snapshot. The page only controls rectangles.
    private readonly Dictionary<string,string> urls=new(StringComparer.Ordinal);
    private readonly Dictionary<string,RectTransform> slots=new(StringComparer.Ordinal);

    private void RegisterImages(JObject p)
    {
        void Add(string key,string url) {
            if (string.IsNullOrWhiteSpace(url) || url.Length>2048 ||
                !Uri.TryCreate(url,UriKind.Absolute,out var uri) || uri.UserInfo.Length>0 ||
                !(uri.Scheme=="https" || uri.Scheme=="http" && uri.IsLoopback)) return;
            urls[key]=url;
        }
        if (p["appearance"] is JArray players) {
            for(int i=0;i<players.Count;i++) Add("seat:"+i,(string)players[i]["spriteUrl"]);
        }
        if (p["items"] is JArray inventory) {
            foreach(var item in inventory) Add("sticker:"+(string)item["id"],(string)item["url"]);
        }
        if ((string)p["type"]=="reaction") Add("sticker:"+(string)p["id"],(string)p["url"]);
        // Art addresses have no purpose in the browser.
        p.Remove("url");
        if (p["items"] is JArray items) foreach (JObject item in items) item.Remove("url");
        if (p["appearance"] is JArray styles) foreach(JObject style in styles) {
            style.Remove("spriteUrl");
            style.Remove("bannerUrl");
        }
    }

    private void ClearImages()
    {
        foreach(var rect in slots.Values) if (rect!=null) Destroy(rect.gameObject);
        slots.Clear();
    }

    private void LayoutImages(JArray layout)
    {
        var active=new HashSet<string>(StringComparer.Ordinal);
        if (layout.Count>32) return;
        foreach(var box in layout) {
            string id=(string)box["id"];
            if (id==null || !urls.TryGetValue(id,out var url)) continue;
            float x=(float)box["x"],y=(float)box["y"],w=(float)box["w"],h=(float)box["h"];
            if (!(x>=0 && y>=0 && w>0 && h>0 && w<=220 && h<=220 &&
                x+w<=Surface.Width+1 && y+h<=Surface.Height+1)) continue;
            string key=id;
            while (!active.Add(key)) key+="*";
            if (!slots.TryGetValue(key,out var rect)) {
                var item=new GameObject("PM art",typeof(RectTransform),typeof(Image));
                rect=(RectTransform)item.transform;
                rect.SetParent(view.transform,false);
                rect.anchorMin=rect.anchorMax=rect.pivot=new Vector2(0,1);
                var bg=item.GetComponent<Image>();
                bg.raycastTarget=false;
                bg.color=id.StartsWith("seat:",StringComparison.Ordinal)?new Color32(22,34,36,255):Color.white;
                bg.enabled=false;
                var image=new GameObject("Artwork",typeof(RectTransform),typeof(Image)).GetComponent<Image>();
                image.transform.SetParent(rect,false);
                image.rectTransform.anchorMin=Vector2.zero;
                image.rectTransform.anchorMax=Vector2.one;
                image.rectTransform.sizeDelta=Vector2.zero;
                image.raycastTarget=false;
                try {
                    ModReflect.CallStatic("ProbablyMultiplayer.SocialImages","Bind",image,url,false,false);
                    StartCoroutine(Reveal(image,bg));
                    slots.Add(key,rect);
                } catch { Destroy(item);continue; }
            }
            rect.anchoredPosition=new Vector2(x,-y);
            rect.sizeDelta=new Vector2(w,h);
        }
        foreach(string key in new List<string>(slots.Keys)) if (!active.Contains(key)) {
            Destroy(slots[key].gameObject);
            slots.Remove(key);
        }
    }

    private System.Collections.IEnumerator Reveal(Image art,Image bg)
    {
        while (!closed && art!=null && art.sprite==null) yield return null;
        if (art!=null && bg!=null) bg.enabled=true;
    }
}
