using Newtonsoft.Json.Linq;

namespace Stronghold;

public sealed partial class Desk
{
    private MediaSession media;
    private MediaInstall.State shown;
    private double nextReport;
    private int shownRate;
    private bool preparing,gameStarted;

    private void MediaAction(JObject action) {
        if (leaving) return;
        switch ((string)action["op"]) {
            case "open": preparing=true; return;
            case "pause": media.Install.Pause(); return;
            case "start":
                if ((string)action["source"] is "direct" or "proxy") media.Install.Start((string)action["source"]=="proxy");
                return;
        }
    }
    private void ReportMedia(double now) {
        var s=media.Install.Current;
        int rate=s.Stage=="download"?media.Rate.BytesPerSecond:0;
        if (leaving || (s==shown && rate==shownRate) || (now<nextReport && s.Stage==shown?.Stage)) return;
        nextReport=now+350;
        host.Push(new { type="media",stage=s.Stage,error=s.Error,done=s.Done,total=s.Total,
            bytesPerSecond=rate,source=s.Proxy?"proxy":"direct" });
        if (shown?.Stage!=s.Stage || shown?.Percent!=s.Percent)
            link?.Send(new {type="media",stage=s.Stage,percent=s.Percent});
        shown=s;
        shownRate=rate;
        if (s.Stage=="ready" && local && !mounted) deadline=now+42000;
    }
}
