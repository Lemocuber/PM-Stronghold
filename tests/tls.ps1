# Exercise the packaged DLL's TLS callback on Windows with an in-memory
# loopback proxy. Neither Steam nor the game's certificate store is involved.
using namespace System.Security.Cryptography
using namespace System.Security.Cryptography.X509Certificates
param([string]$Node='node.exe',[string]$Folder=(Join-Path $PSScriptRoot '../build/client/Stronghold'))
$ErrorActionPreference='Stop'
. "$PSScriptRoot/peer.ps1"
$refs=@((Get-ChildItem "$PSHOME/ref/*.dll").FullName)+@([Newtonsoft.Json.Linq.JObject].Assembly.Location)
Add-Type -Path "$PSScriptRoot/TransportCheck.cs" -ReferencedAssemblies $refs -CompilerOptions '/nowarn:1701'
$dll=(Resolve-Path -LiteralPath "$Folder/Stronghold.dll").Path
$rsa=[RSA]::Create(2048)
$cert=$null
$peer=$null
try {
    $request=[CertificateRequest]::new('CN=127.0.0.1',$rsa,[HashAlgorithmName]::SHA256,[RSASignaturePadding]::Pkcs1)
    $names=[SubjectAlternativeNameBuilder]::new()
    $names.AddIpAddress([Net.IPAddress]::Loopback)
    $request.CertificateExtensions.Add($names.Build())
    $now=[DateTimeOffset]::UtcNow
    $cert=$request.CreateSelfSigned($now.AddMinutes(-1),$now.AddMinutes(10))
    $config=@{cert=$cert.ExportCertificatePem();key=$rsa.ExportPkcs8PrivateKeyPem()}|ConvertTo-Json -Compress
    $peer=Start-StrongholdTestPeer $Node $config
    [TransportCheck]::Run($dll,$peer.Seed,$cert.RawData,$true)
    [TransportCheck]::Run($dll,$peer.Seed,$cert.RawData,$false)
    Write-Host 'PASS certificate rejection, same-ticket WSS join, briefing and voluntary return'
} finally {
    Stop-StrongholdTestPeer $peer.Process
    if ($cert) { $cert.Dispose() }
    $rsa.Dispose()
}
