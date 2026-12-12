'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');
const Game = require('./game');

const PORT = process.env.PORT || 3000;
const INDEX = path.join(__dirname, 'public', 'index.html');

const server = http.createServer((req, res) => {
  const url = (req.url || '/').split('?')[0];
  if (url === '/health') { res.writeHead(200, { 'Content-Type': 'text/plain' }); res.end('ok'); return; }
  if (url === '/' || url === '/index.html') {
    fs.readFile(INDEX, (err, data) => {
      if (err) { res.writeHead(500); res.end('index.html não encontrado'); return; }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' });
      res.end(data);
    });
    return;
  }
  res.writeHead(404, { 'Content-Type': 'text/plain' }); res.end('não encontrado');
});

const wss = new WebSocketServer({ server, maxPayload: 4096 });
const rooms = new Map();
const AL = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function newCode() {
  for (let i = 0; i < 50; i++) {
    const c = Array.from({ length: 4 }, () => AL[Math.random() * AL.length | 0]).join('');
    if (!rooms.has(c)) return c;
  }
  return null;
}
const sendJ = (ws, o) => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(o)); };

function leave(ws) {
  const r = ws.room; if (!r) return;
  ws.room = null;
  r.sock[ws.me] = null;
  const other = r.sock[1 - ws.me];
  if (other) { sendJ(other, { t: 'left' }); other.room = null; }
  r.game = null; rooms.delete(r.code);
}

wss.on('connection', ws => {
  ws.room = null; ws.me = 0; ws.isAlive = true;
  ws.on('message', raw => {
    let d; try { d = JSON.parse(raw); } catch (e) { return; }
    if (!d || typeof d.t !== 'string') return;
    if (d.t === 'create') {
      if (ws.room) return;
      const code = newCode(); if (!code) { sendJ(ws, { t: 'err', x: 'Servidor cheio, tente de novo.' }); return; }
      const r = { code, sock: [ws, null], game: null, acc: 0, snapAcc: 0, born: Date.now() };
      rooms.set(code, r); ws.room = r; ws.me = 0;
      sendJ(ws, { t: 'created', code });
    } else if (d.t === 'join') {
      if (ws.room) return;
      const code = String(d.code || '').trim().toUpperCase();
      const r = rooms.get(code);
      if (!r) { sendJ(ws, { t: 'err', x: 'Sala não encontrada. Confira o código.' }); return; }
      if (r.sock[1]) { sendJ(ws, { t: 'err', x: 'Essa sala já está cheia.' }); return; }
      r.sock[1] = ws; ws.room = r; ws.me = 1;
      sendJ(ws, { t: 'joined', me: 1 }); sendJ(r.sock[0], { t: 'joined', me: 0 });
      r.game = new Game({
        bcast: o => { for (const s of r.sock) sendJ(s, o); },
        to: (i, o) => sendJ(r.sock[i], o)
      });
      r.game.newGame();
    } else if (d.t === 'in') {
      const r = ws.room; if (!r || !r.game) return;
      const p = r.game.pl[ws.me];
      p.dx = Math.max(-1, Math.min(1, +d.dx || 0)); p.dz = Math.max(-1, Math.min(1, +d.dz || 0)); p.run = !!d.run; p.face = (typeof d.face === 'number' && isFinite(d.face)) ? d.face : null;
    } else if (d.t === 'a') {
      const r = ws.room; if (!r || !r.game) return;
      if (!['kick', 'chip', 'pass', 'bote', 'slide'].includes(d.k)) return;
      const c = Math.max(0, Math.min(1, +d.c || 0));
      r.game.act(r.game.pl[ws.me], d.k, c);
    } else if (d.t === 'rematch') {
      const r = ws.room; if (r && r.game && r.game.state === 'over') r.game.newGame();
    }
  });
  ws.on('close', () => leave(ws));
  ws.on('error', () => leave(ws));
});

// laço principal: simula a 60 Hz e envia estado a 30 Hz
let last = Date.now();
setInterval(() => {
  const now = Date.now(); const dt = Math.min((now - last) / 1000, .1); last = now;
  for (const r of rooms.values()) {
    if (!r.game) continue;
    r.acc += dt;
    while (r.acc >= 1 / 60) { r.game.update(1 / 60); r.acc -= 1 / 60; }
    r.snapAcc += dt;
    if (r.snapAcc >= 1 / 30) {
      r.snapAcc -= 1 / 30; if (r.snapAcc > 1 / 30) r.snapAcc = 0; const m = JSON.stringify(r.game.snap());
      for (const s of r.sock) if (s && s.readyState === 1) s.send(m);
    }
  }
}, 8);

// limpa salas esperando há muito tempo
setInterval(() => {
  const now = Date.now();
  for (const r of rooms.values()) if (!r.game && now - r.born > 15 * 60 * 1000) { for (const s of r.sock) if (s) { sendJ(s, { t: 'err', x: 'Sala expirou.' }); s.room = null; } rooms.delete(r.code); }
}, 60000);

server.listen(PORT, '0.0.0.0', () => console.log('Servidor ouvindo na porta ' + PORT));
