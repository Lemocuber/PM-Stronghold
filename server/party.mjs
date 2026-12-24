import { createServer, STATUS_CODES } from 'node:http';
import { isIP } from 'node:net';
import { pathToFileURL } from 'node:url';
import { WebSocket, WebSocketServer } from 'ws';
import { authorized, protocol, readToken, record, snapshot } from './control.mjs';
import { defaults, Session, matchHosts } from './game.mjs';

function send(ws, packet) {
  if (ws?.readyState !== WebSocket.OPEN) return;
  if (ws.bufferedAmount > 1024*1024) { ws.terminate(); return; }
  ws.send(JSON.stringify(packet));
}

function reject(socket, code) {
  socket.end('HTTP/1.1 '+code+' '+STATUS_CODES[code]+'\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
}

function packet(bytes,binary) {
  if (binary) return null;
  try {
    const p = JSON.parse(bytes.toString());
    return record(p) ? p : null;
  } catch { return null; }
}

export function createPartyService(secret, overrides = {}) {
  if (typeof secret !== 'string' || !/^[a-f0-9]{64}$/.test(secret)) throw Error('Invalid token');
  const expected = Buffer.from('Bearer '+secret);
  const times = {identify:8000,admission:30000,preparation:90*60_000,...defaults,...overrides};
  const rooms = new Map(), used = new Set();
  const hosts = matchHosts(overrides.hosts);
  const options = {noServer:true, perMessageDeflate:false, closeTimeout:1500};
  const controls = new WebSocketServer({...options,maxPayload:4000000});
  const players = new WebSocketServer({...options,maxPayload:65536});
  const server = createServer((req,res) => {
    res.writeHead(404); res.end();
  });
  let stopping = false;
  server.on('upgrade', (req,socket,head) => {
    if (stopping) return reject(socket,503);
    const channel = req.url === '/operate' ? controls : req.url === '/play' ? players : null;
    if (!channel) return reject(socket,404);
    if (channel === controls && !authorized(req,expected)) return reject(socket,401);
    channel.handleUpgrade(req,socket,head,ws => {
      ws.on('error',() => ws.terminate());
      ws.alive = true;
      ws.on('pong',() => { ws.alive = true; });
      channel.emit('connection',ws);
    });
  });

  function startRoom(control, info) {
    const {id,seats,tickets} = info;
    const tell = (type, fields) => send(control,{type,roundId:id,...fields});
    let ended = false, session;
    let preparing = true;
    const progress = seats.map(()=>({stage:'checking',percent:0}));
    function update() {
      if (!session || !preparing || ended) return;
      const ready = progress.every(p=>!p || p.stage==='ready');
      for (const s of seats) if (s.ws) send(s.ws,{type:'progress',seats:progress});
      if (!ready) return;
      clearTimeout(timeout);
      preparing = false;
      try { session.start(); } catch { finish(true); }
    }
    function report(i,p) {
      if (!preparing || progress[i].stage==='ready' ||
          !['checking','choose','download','error','ready'].includes(p.stage) ||
          !Number.isInteger(p.percent) || p.percent<0 || p.percent>100) return;
      const percent = p.stage==='ready' ? 100 : Math.min(p.percent,99);
      const old = progress[i];
      if (old.stage===p.stage && old.percent===percent) return;
      const now = performance.now();
      if (p.stage!=='ready' && now-seats[i].lastReport<200) return;
      seats[i].lastReport = now;
      progress[i] = {stage:p.stage,percent};
      update();
    }
    let timeout = setTimeout(() => finish(true), times.admission);
    function finish(failed, lost = false) {
      if (ended) return;
      ended = true;
      clearTimeout(timeout);
      session?.stop();
      rooms.delete(id);
      tickets.clear();
      if (!lost) tell('finished',{failed});
      for (const seat of seats) {
        if (!seat.ws) continue;
        send(seat.ws,{type:'end',failed:failed || lost});
        seat.ws.close(1000);
        seat.ws = null;
      }
      control.close(1000);
    }
    function retire(seat, departed = false) {
      if (ended || !seat || seat.retired) return;
      if (!session) { finish(true); return; }
      seat.retired = true;
      const ws = seat.ws;
      seat.ws = null;
      if (!departed) tell('returned',{userId:seat.userId});
      send(ws,{type:'end',failed:false});
      ws.close(1000);
      const index = seats.indexOf(seat);
      session.depart(index);
      progress[index] = null;
      if (!session.active.size) finish(false);
      else update();
    }
    function claim(ws, ticket) {
      const i = tickets.get(ticket);
      if (ended || i === undefined) return null;
      tickets.delete(ticket);
      const seat = seats[i];
      seat.ws = ws;
      ws.once('close',() => retire(seat));
      send(ws,{type:'welcome', you:i, names:seats.map(s=>s.name),
        appearance:seats.map(s=>s.appearance), stickers:seat.owned.size});
      if (!tickets.size) {
        clearTimeout(timeout);
        session = new Session(info,{send:(index,p) => send(seats[index].ws,p), finish},times,hosts);
        tell('admitted');
        timeout = setTimeout(() => finish(false), times.preparation);
        update();
      }
      return p => {
        if (ended || seat.retired) return;
        if (p.type === 'return') return retire(seat);
        if (p.type === 'media') return report(i,p);
        if (session && !preparing) session.receive(i,p);
      };
    }

    const room = {claim,finish,controlMessage(p) {
      if (p?.type !== 'departed' || p.roundId !== id) return finish(true);
      retire(seats.find(s => s.userId === p.userId),true);
    }};
    used.add(id);
    rooms.set(id,room);
    tell('started');
    return room;
  }

  controls.on('connection',ws => {
    const timer = setTimeout(() => ws.close(1008),times.identify);
    let room;
    ws.on('message',(bytes,binary) => {
      if (ws.readyState !== WebSocket.OPEN) return;
      const p = packet(bytes,binary);
      if (room) return room.controlMessage(p);
      const info = snapshot(p);
      if (!info || used.has(info.id)) { ws.close(1008); return; }
      clearTimeout(timer);
      room = startRoom(ws,info);
    });
    ws.once('close',() => { clearTimeout(timer); room?.finish(true,true); });
  });

  players.on('connection',ws => {
    let receive;
    const timer = setTimeout(() => ws.close(1008),times.identify);
    ws.once('close',() => clearTimeout(timer));
    // Allow short bursts of clicks but bound repeated message decoding.
    let allowance = 100, last = performance.now();
    ws.on('message',(bytes,binary) => {
      if (ws.readyState !== WebSocket.OPEN) return;
      const now = performance.now();
      allowance = Math.min(100,allowance+(now-last)/16)-Math.max(1,bytes.length/4096);
      last = now;
      if (allowance < 0) return ws.close(1008);
      const p = packet(bytes,binary);
      if (!p) return ws.close(1008);
      if (!receive) {
        clearTimeout(timer);
        if (p.type === 'join' && p.protocol === protocol && typeof p.ticket === 'string')
          receive = rooms.get(p.roundId)?.claim(ws,p.ticket);
        if (!receive) ws.close(1008);
        return;
      }
      receive(p);
    });
  });

  const heartbeat = setInterval(() => {
    for (const channel of [controls,players]) for (const ws of channel.clients) {
      if (ws.readyState !== WebSocket.OPEN) continue;
      if (!ws.alive) ws.terminate();
      else { ws.alive = false; ws.ping(); }
    }
  },25000);
  heartbeat.unref();
  function shutdown() {
    if (stopping) return;
    stopping = true;
    clearInterval(heartbeat);
    for (const room of rooms.values()) room.finish(true);
    for (const channel of [controls,players]) {
      for (const ws of channel.clients) ws.close(1001);
      channel.close();
    }
    hosts.close();
    server.close();
  }
  return {server,shutdown};
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  try {
    const host = process.env.PARTY_BIND ?? '127.0.0.1', port = Number(process.env.PARTY_PORT ?? 19347);
    if (!isIP(host) || !Number.isInteger(port) || port < 1 || port > 65535) throw Error();
    const service = createPartyService(readToken(process.env.PARTY_TOKEN_FILE));
    service.server.on('error',() => {
      console.error('Stronghold listener failed.');
      service.shutdown();
      process.exitCode = 1;
    });
    service.server.listen(port,host,() => console.log('Stronghold listening on %s:%d',host,port));
    process.once('SIGTERM',service.shutdown);
    process.once('SIGINT',service.shutdown);
  } catch {
    console.error('Stronghold startup failed. Check PARTY_BIND, PARTY_PORT and PARTY_TOKEN_FILE.');
    process.exitCode = 1;
  }
}
