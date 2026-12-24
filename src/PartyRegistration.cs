using System;
using PartyCommand = System.Tuple<string, Newtonsoft.Json.Linq.JObject,
    System.Net.Security.RemoteCertificateValidationCallback, System.Action<UnityEngine.GameObject>, System.Action>;

namespace Stronghold;

public sealed partial class Entry
{
    private const string Registry = "ProbablyMultiplayer.PartyRegistry";
    private const string PmId = "lemocuber_probablymultiplayer";
    private const string WakeChannel = PmId + ":party-wake";
    private object partyHandle;

    private void RegisterParty()
    {
        if (partyHandle!=null) return;
        object pending=null;
        try {
            ModHelper.OnMessage(Id,WakeChannel,PartyWake);
            var registration=(Tuple<object,string>)ModReflect.CallStatic(
                Registry,"Register",Id,Mode,PartyLink.GameplayProtocol,true,true);
            pending=registration?.Item1;
            if (pending==null || string.IsNullOrEmpty(registration.Item2))
                throw new InvalidOperationException();

            // Messages are public. Only the challenge leaves on our sender-verified channel.
            ModHelper.SendMessage(Id,"party-proof",registration.Item2);
            if (ModReflect.CallStatic(Registry,"IsRegistered",pending) is not true)
                throw new InvalidOperationException();
            partyHandle=pending;
        } catch (Exception e) {
            ReleaseRegistration(pending);
            Log.Warning("Party registration failed: "+e.GetType().Name);
            return;
        }
        Log.Log("Stronghold Party registration confirmed.");
        DrainCommands();
    }

    private void PartyWake(string sender,object provider)
    {
        if (sender==PmId && provider is string id && id==Id) DrainCommands();
    }

    private void DrainCommands()
    {
        var handle=partyHandle;
        if (handle==null) return;
        try {
            while (enabled && ReferenceEquals(partyHandle,handle)) {
                var command=(PartyCommand)ModReflect.CallStatic(Registry,"TakeCommand",handle);
                if (command==null) return;
                switch (command.Item1) {
                    case "launch": Launch(command.Item2,command.Item3,command.Item4,command.Item5); break;
                    case "stop": if (!local) Stop(); break;
                    default: throw new InvalidOperationException();
                }
            }
        } catch (Exception e) {
            // Never include the private command or its arguments in loader logs.
            Log.Warning("Party command failed: "+e.GetType().Name);
            UnregisterParty();
            if (!local) Stop();
        }
    }

    private void UnregisterParty()
    {
        var handle=partyHandle;
        partyHandle=null;
        if (handle!=null) ReleaseRegistration(handle);
    }

    private void ReleaseRegistration(object handle)
    {
        try { ModHelper.OffMessage(Id,WakeChannel,PartyWake); }
        catch (Exception e) { Log.Warning("Party unsubscribe failed: "+e.GetType().Name); }
        if (handle==null) return;
        try { ModReflect.CallStatic(Registry,"Unregister",handle); }
        catch (Exception e) { Log.Warning("Party unregister failed: "+e.GetType().Name); }
    }
}
