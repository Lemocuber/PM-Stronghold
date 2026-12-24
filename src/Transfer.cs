using System;
using System.Globalization;
using System.Text;
using Newtonsoft.Json.Linq;

namespace Stronghold;

public sealed partial class Desk
{
    // The browser supplies data, never paths. Only these four JSON exchanges
    // are supported. Exports are new files, never the input or the profile.
    private void Transfer(JObject request)
    {
        if (request["seq"]?.Type!=JTokenType.Integer) return;
        long seq=(long)request["seq"];
        string kind=(string)request["kind"];
        if (kind is not ("records" or "loadout" or "ownership" or "diy")) return;
        string file="import/"+kind+".json";
        try {
            if (request["text"]?.Type==JTokenType.String) {
                string text=(string)request["text"];
                if (Encoding.UTF8.GetByteCount(text)>6*1024*1024) throw new FormatException();
                JToken.Parse(text);
                string stamp=DateTime.UtcNow.ToString("yyyyMMdd-HHmmss-fffffff",CultureInfo.InvariantCulture);
                file="export/"+kind+"-"+stamp+".json";
                ModHelper.WriteModDataFileText(Entry.Id,file,text);
                host.Push(new {type="transfer",seq,status="saved",file=ModHelper.GetModDataFolder(Entry.Id)+"/"+file});
            } else if (ModHelper.ModDataFileExists(Entry.Id,file)) {
                string text=ModHelper.ReadModDataFileText(Entry.Id,file);
                if (Encoding.UTF8.GetByteCount(text)>6*1024*1024) throw new FormatException();
                host.Push(new {type="transfer",seq,status="loaded",text});
            } else {
                host.Push(new {type="transfer",seq,status="missing",file=ModHelper.GetModDataFolder(Entry.Id)+"/"+file});
            }
        } catch { host.Push(new {type="transfer",seq,status="error"}); }
    }
}
