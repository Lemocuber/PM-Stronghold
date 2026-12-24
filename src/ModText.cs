using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using Newtonsoft.Json;

namespace Stronghold;

internal sealed class ModText
{
    private static readonly Lazy<ModText> English = new(() => new ModText("en"));
    private static readonly Lazy<ModText> Chinese = new(() => new ModText("zh"));
    private readonly Dictionary<string, string> entries;

    internal static ModText For(bool chinese) => (chinese ? Chinese : English).Value;

    private ModText(string language)
    {
        using var stream = typeof(ModText).Assembly.GetManifestResourceStream("Stronghold.Localization." + language)
            ?? throw new InvalidOperationException("Missing Stronghold localization table: " + language);
        using var reader = new StreamReader(stream);
        entries = JsonConvert.DeserializeObject<Dictionary<string, string>>(reader.ReadToEnd());
    }


    internal string T(string id) => entries.TryGetValue(id, out var text)
        ? text.Replace("{{", "{").Replace("}}", "}") : id;

    internal string Format(string id, params object[] args) => entries.TryGetValue(id, out var template)
        ? string.Format(CultureInfo.InvariantCulture, template, args) : id;
}
