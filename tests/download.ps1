# Test HTTPS using the compiled client under desktop .NET. Unity supplies its
# own TLS provider at runtime. No Steam, game launch or profile is involved.
param([string]$Folder=(Join-Path $PSScriptRoot '../build/client/Stronghold'))
$ErrorActionPreference='Stop'
Add-Type -TypeDefinition @'
using System;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Threading;
public static class ReleaseCheck {
    const BindingFlags Flags=BindingFlags.NonPublic|BindingFlags.Static;
    public static bool Test(string file,bool proxy) {
        var dll=Assembly.Load(File.ReadAllBytes(file));
        var source=dll.GetType("Stronghold.MediaSource");
        var packs=((System.Collections.IEnumerable)dll.GetType("Stronghold.Library")
            .GetProperty("Packs",Flags).GetValue(null)).Cast<object>().ToArray();
        object Get(object p,string name)=>p.GetType().GetField(name,BindingFlags.NonPublic|BindingFlags.Instance).GetValue(p);
        int Number(object p,string name)=>(int)Get(p,name);
        var pack=packs.First(p=>((string)Get(p,"File")).StartsWith("local-scene-"));
        int part=Number(pack,"Part"),start=Number(pack,"Offset"),end=start+Number(pack,"Wire");
        int size=packs.Where(p=>Number(p,"Part")==part).Sum(p=>Number(p,"Wire"));
        var token=CancellationToken.None;
        bool verified=false;
        Action<Stream> read=stream=>{
            var bytes=(byte[])source.GetMethod("Read",Flags).Invoke(null,new object[]{stream,pack,token,(Action<int>)(n=>{})});
            verified=bytes.Length==Number(pack,"Length");
        };
        try {
            source.GetMethod("Fetch",Flags).Invoke(null,new object[]{part,proxy,start,end,size,token,read});
        } catch (Exception e) {
            Console.WriteLine("Request failed: "+e.GetBaseException().GetType().Name);
            return false;
        }
        return verified;
    }
}
'@
$dll=(Resolve-Path -LiteralPath "$Folder/Stronghold.dll").Path
$direct=[ReleaseCheck]::Test($dll,$false)
Write-Host "GitHub direct verified scene pack: $direct"
$proxy=[ReleaseCheck]::Test($dll,$true)
Write-Host "gh-proxy.com verified scene pack: $proxy"
if (!$direct -or !$proxy) {throw 'At least one release route failed.'}
