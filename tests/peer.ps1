# Start a single throwaway loopback round. Keep synthetic credentials in memory.
function Stop-StrongholdTestPeer([Diagnostics.Process]$Peer) {
    if (!$Peer) { return }
    try {
        if (!$Peer.HasExited) {
            $Peer.StandardInput.Close()
            if (!$Peer.WaitForExit(3500)) { $Peer.Kill($true) }
        }
    } finally { $Peer.Dispose() }
}

function Start-StrongholdTestPeer([string]$Node,[string]$TlsConfig) {
    $info=[Diagnostics.ProcessStartInfo]::new((Get-Command $Node).Source)
    $info.ArgumentList.Add('tests/native-peer.mjs')
    $info.WorkingDirectory=Split-Path -Parent $PSScriptRoot
    $info.UseShellExecute=$false
    $info.RedirectStandardInput=$true
    $info.RedirectStandardOutput=$true
    $info.Environment['PM_NATIVE_FIXTURE']='1'
    if ($TlsConfig) { $info.Environment['PM_NATIVE_TLS']='1' }
    $proc=[Diagnostics.Process]::Start($info)
    try {
        if ($TlsConfig) { $proc.StandardInput.WriteLine($TlsConfig) }
        $line=$proc.StandardOutput.ReadLineAsync()
        if (!$line.Wait(60000)) { throw 'Temporary PM peer did not start within 60 seconds.' }
        if (!$line.Result) { throw 'Temporary PM peer exited before starting the match.' }
        return @{Process=$proc; Seed=$line.Result}
    } catch {
        Stop-StrongholdTestPeer $proc
        throw
    }
}
