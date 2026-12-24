using System;
using System.Collections.Concurrent;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Security;
using System.Net.Sockets;
using System.Net.WebSockets;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;

namespace Stronghold;

// A fresh pair of queues belongs to each PM launch. The loader owns the worker.
internal sealed class PartyLink : IDisposable
{
    internal const int GameplayProtocol = 2;
    private static readonly Stopwatch Clock = Stopwatch.StartNew();
    internal static double Now => Clock.Elapsed.TotalMilliseconds;
    internal readonly ConcurrentQueue<(JObject Packet, double Received)> Inbox = new();
    private readonly BlockingCollection<string> outgoing = new(64);
    private readonly TcpClient client;
    private volatile bool closed;
    private int stopped;

    internal PartyLink(string endpoint, RemoteCertificateValidationCallback validate, string roundId, string ticket,
        Func<Action<CancellationToken>, bool> schedule)
    {
        if (!Uri.TryCreate(endpoint, UriKind.Absolute, out var uri) || string.IsNullOrEmpty(uri.Host) ||
            uri.UserInfo.Length != 0 || uri.Query.Length != 0 || uri.Fragment.Length != 0 || uri.Port < 1 ||
            !(uri.Scheme == "wss" && validate != null || uri.Scheme == "ws" && IsLocal(uri)))
            throw new FormatException("Invalid Party endpoint.");
        client = new TcpClient(uri.HostNameType == UriHostNameType.IPv6 ? AddressFamily.InterNetworkV6 : AddressFamily.InterNetwork);
        // Queue the one-use credential before any application ping. No identity goes on the wire.
        Send(new { type="join", protocol=GameplayProtocol, roundId, ticket });
        try {
            if (!schedule(token => Run(uri, validate, token))) throw new InvalidOperationException("Worker unavailable.");
        } catch { Dispose(); throw; }
    }

    private static bool IsLocal(Uri uri) => uri.DnsSafeHost == "localhost" ||
        (IPAddress.TryParse(uri.DnsSafeHost, out var ip) && IPAddress.IsLoopback(ip));

    internal void Send(object message)
    {
        if (outgoing.IsAddingCompleted) return;
        try {
            if (!outgoing.TryAdd(JsonConvert.SerializeObject(message, Formatting.None))) StopTransport();
        } catch (InvalidOperationException) { /* The reader detected a disconnect. */ }
    }

    // Mono can ignore ClientWebSocket's callback. Authenticate this stream with
    // PM's exact delegate, then let Mono handle framing, masking, ping and pong.
    private static WebSocket Upgrade(Stream stream, Uri uri)
    {
        var nonce = new byte[16];
        using (var rng = RandomNumberGenerator.Create()) rng.GetBytes(nonce);
        string key = Convert.ToBase64String(nonce);
        string accept;
        using (var sha = SHA1.Create())
            accept = Convert.ToBase64String(sha.ComputeHash(Encoding.ASCII.GetBytes(key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11")));
        var request = Encoding.ASCII.GetBytes($"GET {uri.PathAndQuery} HTTP/1.1\r\nHost: {uri.Authority}\r\n" +
            $"Connection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Key: {key}\r\nSec-WebSocket-Version: 13\r\n\r\n");
        stream.Write(request, 0, request.Length);
        // Stop at CRLFCRLF, leaving any coalesced first frame in the stream.
        var header = new byte[8192];
        int n = 0;
        do {
            if (n == header.Length) throw new InvalidDataException();
            int b = stream.ReadByte();
            if (b < 0) throw new EndOfStreamException();
            header[n++] = (byte)b;
        } while (n < 4 || header[n-4] != 13 || header[n-3] != 10 || header[n-2] != 13 || header[n-1] != 10);
        var lines = Encoding.ASCII.GetString(header, 0, n).Split(new[]{"\r\n"},StringSplitOptions.RemoveEmptyEntries);
        bool Has(string field, string value) => lines.Skip(1).Where(l => l.StartsWith(field + ":",StringComparison.OrdinalIgnoreCase))
            .Any(l => l.Substring(field.Length + 1).Split(',').Any(v => v.Trim().Equals(value,StringComparison.OrdinalIgnoreCase)));
        if (!lines[0].StartsWith("HTTP/1.1 101 ",StringComparison.Ordinal) || !Has("Connection","upgrade") ||
            !Has("Upgrade","websocket") || lines.Single(l => l.StartsWith("Sec-WebSocket-Accept:",StringComparison.OrdinalIgnoreCase))
                .Substring("Sec-WebSocket-Accept:".Length).Trim() != accept)
            throw new InvalidDataException("WebSocket upgrade rejected.");
        return WebSocket.CreateFromStream(stream, false, null, Timeout.InfiniteTimeSpan);
    }

    private void Run(Uri uri, RemoteCertificateValidationCallback validate, CancellationToken token)
    {
        using var cancelled = token.Register(StopTransport);
        try {
            if (Volatile.Read(ref stopped) != 0) return;
            if (!client.ConnectAsync(uri.DnsSafeHost, uri.Port).Wait(6000, token)) throw new TimeoutException();
            if (uri.Scheme == "ws" && !IPAddress.IsLoopback(((IPEndPoint)client.Client.RemoteEndPoint).Address))
                throw new InvalidOperationException("WS requires loopback.");
            client.NoDelay = true;
            using var network = client.GetStream();
            using var tls = uri.Scheme == "wss" ? new SslStream(network, false, validate) : null;
            if (tls != null && !tls.AuthenticateAsClientAsync(uri.DnsSafeHost).Wait(6000, token)) throw new TimeoutException();
            Stream stream = tls ?? (Stream)network;
            stream.ReadTimeout = stream.WriteTimeout = 6000;
            using var socket = Upgrade(stream, uri);
            stream.ReadTimeout = Timeout.Infinite;
            Inbox.Enqueue((new JObject { ["type"] = "connected" }, Now));
            var reading = ReadPackets(socket, token);
            try {
                foreach (var line in outgoing.GetConsumingEnumerable(token)) {
                    if (Volatile.Read(ref stopped) != 0) break;
                    var bytes = new ArraySegment<byte>(Encoding.UTF8.GetBytes(line));
                    if (!socket.SendAsync(bytes,WebSocketMessageType.Text,true,token).Wait(6000,token))
                        throw new TimeoutException();
                }
            } finally {
                StopTransport();
                reading.GetAwaiter().GetResult();
            }
        } catch (Exception) {
            // Do not expose headers, payloads or remote exception details.
        } finally {
            StopTransport();
            if (!closed && !token.IsCancellationRequested)
                Inbox.Enqueue((new JObject { ["type"]="offline" }, Now));
        }
    }

    private async Task ReadPackets(WebSocket socket, CancellationToken token)
    {
        // Limit application frames independently of PM control.
        var bytes = new byte[2*1024*1024];
        try {
            while (Volatile.Read(ref stopped) == 0) {
                int n = 0;
                WebSocketReceiveResult msg;
                do {
                    if (n == bytes.Length) throw new InvalidDataException();
                    msg = await socket.ReceiveAsync(new ArraySegment<byte>(bytes,n,bytes.Length-n),token).ConfigureAwait(false);
                    if (msg.MessageType != WebSocketMessageType.Text) return;
                    n += msg.Count;
                } while (!msg.EndOfMessage);
                if (Inbox.Count >= 512) throw new InvalidDataException();
                using var reader = new JsonTextReader(new StringReader(Encoding.UTF8.GetString(bytes,0,n))) {
                    DateParseHandling = DateParseHandling.None, MaxDepth = 48
                };
                Inbox.Enqueue((JObject.Load(reader), Now));
            }
        } finally { StopTransport(); }
    }

    private void StopTransport()
    {
        if (Interlocked.Exchange(ref stopped, 1) != 0) return;
        outgoing.CompleteAdding();
        client.Close();
    }

    public void Dispose()
    {
        closed = true;
        StopTransport();
    }
}
