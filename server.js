const http = require('http'), fs = require('fs'), path = require('path');
const { WebSocketServer } = require('ws');

const TOTAL = 16; // всего выстрелов (по 8 на игрока)
const server = http.createServer((req, res) => {
  if (req.url === '/health') return res.end('ok');
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(fs.readFileSync(path.join(__dirname, 'index.html')));
});
const wss = new WebSocketServer({ server });
const rooms = new Map();
const send = (ws, o) => ws && ws.readyState === 1 && ws.send(JSON.stringify(o));
const both = (r, o) => r.players.forEach(p => send(p, o));

function nextTurn(r) {
  if (r.count >= TOTAL) return both(r, { t: 'end' });
  r.who = r.count % 2; r.busy = false; r.done = new Set();
  const wind = Math.round((Math.random() * 10 - 5) * 10) / 10;
  both(r, { t: 'turn', who: r.who, wind, n: r.count, total: TOTAL });
}

wss.on('connection', ws => {
  ws.alive = true;
  ws.on('pong', () => (ws.alive = true));
  ws.on('message', raw => {
    let m; try { m = JSON.parse(raw); } catch { return; }
    const r = rooms.get(ws.room);
    if (m.t === 'create') {
      let code; do { code = String(1000 + Math.floor(Math.random() * 9000)); } while (rooms.has(code));
      const room = { players: [ws], names: [String(m.name || 'Игрок 1').slice(0, 12)], count: 0, busy: false, done: new Set() };
      rooms.set(code, room); ws.room = code; ws.idx = 0;
      send(ws, { t: 'created', code });
    } else if (m.t === 'join') {
      const room = rooms.get(String(m.code));
      if (!room || room.players.length !== 1) return send(ws, { t: 'err', m: 'Игра не найдена или уже занята' });
      room.players.push(ws); room.names.push(String(m.name || 'Игрок 2').slice(0, 12));
      ws.room = String(m.code); ws.idx = 1;
      const seed = Math.floor(Math.random() * 1e9);
      room.players.forEach((p, i) => send(p, { t: 'start', seed, names: room.names, you: i }));
      nextTurn(room);
    } else if (m.t === 'aim' && r && ws.idx === r.who && !r.busy) {
      send(r.players[1 - ws.idx], { t: 'aim', a: +m.a || 0 });
    } else if (m.t === 'fire' && r && ws.idx === r.who && !r.busy) {
      r.busy = true; r.done = new Set();
      both(r, {
        t: 'fire', who: r.who,
        angle: Math.max(0, Math.min(180, +m.angle || 0)),
        power: Math.max(10, Math.min(100, +m.power || 10)),
        weapon: Math.max(0, Math.min(3, m.weapon | 0)),
        rs: Math.floor(Math.random() * 1e9)
      });
    } else if (m.t === 'done' && r && r.busy) {
      r.done.add(ws.idx);
      if (r.done.size === 2) { r.count++; nextTurn(r); }
    }
  });
  ws.on('close', () => {
    const r = rooms.get(ws.room); if (!r) return;
    r.players.forEach(p => p !== ws && send(p, { t: 'left' }));
    rooms.delete(ws.room);
  });
});
setInterval(() => wss.clients.forEach(ws => { if (!ws.alive) return ws.terminate(); ws.alive = false; ws.ping(); }), 25000);
server.listen(process.env.PORT || 3000, () => console.log('ok'));
