using System;
using System.Collections;
using TMPro;
using UnityEngine;
using UnityEngine.Localization.Settings;
using UnityEngine.UI;

namespace Stronghold;

public sealed partial class Entry
{
    private GameObject menu;
    private TextMeshProUGUI menuLabel;
    private int menuPercent;
    private bool local, chinese;
    private int menuEpoch;

    private static bool Chinese()
    {
        var locale=LocalizationSettings.HasSettings ? LocalizationSettings.SelectedLocale : null;
        return locale!=null && locale.Identifier.Code.StartsWith("zh",StringComparison.OrdinalIgnoreCase);
    }

    private void ClearMenu()
    {
        if (menu!=null) UnityEngine.Object.Destroy(menu);
        menu=null;
    }

    private IEnumerator MenuLoop()
    {
        int generation=++menuEpoch;
        while (enabled && generation==menuEpoch) {
            yield return null;
            if (!enabled || generation!=menuEpoch) yield break;
            media.Tick(PartyLink.Now);
            if (MainMenuUIController.Instance==null) {
                if (local) Stop();
                ClearMenu();
                continue;
            }
            if (root!=null) {
                if (menu!=null) menu.SetActive(false);
                if (local && Input.GetKeyDown(KeyCode.F6)) Stop();
                continue;
            }
            if (menu==null || chinese!=Chinese()) {
                ClearMenu();
                chinese=Chinese();
                menu=new GameObject("Stronghold menu",typeof(RectTransform),typeof(Canvas),typeof(GraphicRaycaster));
                var canvas=menu.GetComponent<Canvas>();
                canvas.renderMode=RenderMode.ScreenSpaceOverlay;
                canvas.sortingOrder=80;
                var scale=menu.AddComponent<CanvasScaler>();
                scale.uiScaleMode=CanvasScaler.ScaleMode.ScaleWithScreenSize;
                scale.referenceResolution=new Vector2(1920,1080);
                scale.screenMatchMode=CanvasScaler.ScreenMatchMode.Expand;
                var key=new GameObject("Stronghold",typeof(RectTransform),typeof(Image),typeof(Button));
                var rect=(RectTransform)key.transform;
                rect.SetParent(menu.transform,false);
                rect.pivot=rect.anchorMin=rect.anchorMax=Vector2.zero;
                rect.anchoredPosition=new Vector2(32,104);
                rect.sizeDelta=new Vector2(296,62);
                var image=key.GetComponent<Image>();
                image.color=new Color32(23,30,39,244);
                var border=key.AddComponent<Outline>();
                border.effectColor=new Color32(155,211,209,220);
                var button=key.GetComponent<Button>();
                button.targetGraphic=image;
                button.onClick.AddListener(OpenMenu);
                menuLabel=Desk.Label(rect,chinese,"",28);
                menuPercent=-2;
            }
            var state=media.Install.Current;
            int percent=state.Stage=="download"?state.Percent:-1;
            if (menuPercent!=percent) {
                menuPercent=percent;
                menuLabel.fontSize=percent<0?28:24;
                menuLabel.text=ModText.For(chinese).T("stronghold.name.menu")+
                    (percent<0?"":"  "+percent+"%")+"  ·  F6";
            }
            menu.SetActive(true);
            if (Input.GetKeyDown(KeyCode.F6)) OpenMenu();
        }
    }

    private void OpenMenu()
    {
        if (root!=null || !enabled || MainMenuUIController.Instance==null) return;
        local=true;
        var owner=root=new GameObject("Stronghold command center",typeof(RectTransform));
        try {
            desk=owner.AddComponent<Desk>();
            desk.Open(media,chinese,"","",()=>{ if(ReferenceEquals(owner,root)) Stop(); },true);
        } catch (Exception e) { Log.Warning("Command center failed: "+e.GetType().Name); Stop(); }
    }
}
