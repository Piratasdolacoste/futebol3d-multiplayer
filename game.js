'use strict';
// Simulação da partida (autoridade fica no servidor). Mesmas regras do jogo local.
const HX = 45, HZ = 28, GOAL = 7, GH = 3.2, R = 0.4;
const cl = (v, m) => Math.max(-m, Math.min(m, v));
const angDiff = (a, b) => { let d = b - a; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d; };

class Game {
  constructor(io) {
    this.io = io; // { bcast(obj), to(i, obj) }
    this.pl = [0, 1].map(i => ({ id: i, side: i ? -1 : 1, x: 0, z: 0, a: 0, cd: 0, tcd: 0, sl: 0, rec: 0, sa: 0, hit: false, bt: 0, bhit: false, stam: 1, tired: false, dx: 0, dz: 0, run: false, face: null }));
    this.ball = { x: 0, y: R, z: 0, vx: 0, vy: 0, vz: 0 };
    this.owner = null; this.state = 'over'; this.timer = 120; this.goalT = 0;
    this.score = [0, 0]; this.kickTeam = this.pl[0]; this.waitKick = false; this.kickOpp = null;
  }
  say(t, s = 1.2) { this.io.bcast({ t: 'm', x: t, s }); }
  opp(p) { return this.pl[1 - p.id]; }
  km(i) { return this.kickTeam === this.pl[i] ? 'Sua saída! Toque na bola para começar' : 'Aguarde: o adversário dá a saída de bola'; }
  sayKick() { this.io.to(0, { t: 'm', x: this.km(0), s: 99 }); this.io.to(1, { t: 'm', x: this.km(1), s: 99 }); }

  kickoff() {
    const b = this.ball; b.x = 0; b.z = 0; b.y = R; b.vx = b.vy = b.vz = 0; this.owner = null;
    this.pl[0].x = -14; this.pl[1].x = 14; this.pl[0].a = Math.PI / 2; this.pl[1].a = -Math.PI / 2;
    for (const p of this.pl) { p.z = 0; p.cd = p.tcd = p.sl = p.rec = p.bt = 0; p.dx = p.dz = 0; p.face = null; }
    const o = this.opp(this.kickTeam); o.cd = 999; this.waitKick = true; this.waitT = 0; this.kickOpp = o;
  }
  newGame() {
    this.score = [0, 0]; this.timer = 120; this.kickTeam = this.pl[0];
    for (const p of this.pl) { p.stam = 1; p.tired = false; }
    this.kickoff(); this.state = 'play'; this.sayKick();
  }

  kick(p, power, lift) {
    const b = this.ball; p.cd = .4; this.owner = null;
    b.x = p.x + Math.sin(p.a) * 1.1; b.z = p.z + Math.cos(p.a) * 1.1;
    b.vx = Math.sin(p.a) * power; b.vz = Math.cos(p.a) * power; b.vy = lift;
  }
  reach(p) { return this.owner === p || (this.owner === null && Math.hypot(this.ball.x - p.x, this.ball.z - p.z) < 1.9); }
  act(p, k, c) {
    if (this.state !== 'play' || (this.waitKick && p === this.kickOpp)) return;
    if (k === 'kick') { if (this.reach(p)) this.kick(p, 12 + 30 * c, 1.5 + 6 * c); }
    else if (k === 'chip') { if (this.reach(p)) { this.kick(p, 9 + 6 * c, 19 + 5 * c); this.say('Cavada!', .6); } }
    else if (k === 'pass') { if (this.reach(p)) { this.kick(p, 12 + 10 * c, 19 + 4 * c); this.say('Lançamento!', .6); } }
    else if (k === 'bote') { if (p.tcd <= 0 && p.sl <= 0 && p.rec <= 0 && p.bt <= 0) { p.tcd = 1; p.bt = .22; p.sa = p.a; p.bhit = false; } }
    else if (k === 'slide') { if (p.tcd <= 0 && p.sl <= 0 && p.rec <= 0 && p.bt <= 0) { p.tcd = 2; p.sl = .65; p.sa = p.a; p.hit = false; } }
  }
  movePlayer(p, dx, dz, sp, dt, nt) {
    const l = Math.hypot(dx, dz);
    if (l > 0) { dx /= l; dz /= l; if (!nt) p.a += angDiff(p.a, Math.atan2(dx, dz)) * Math.min(1, 14 * dt); p.x += dx * sp * dt; p.z += dz * sp * dt; }
    p.x = cl(p.x, HX + 1); p.z = cl(p.z, HZ + 1);
  }
  stepPlayer(p, dt) {
    p.cd -= dt; p.tcd -= dt; const o = this.opp(p), b = this.ball;
    if (p.sl > 0) {
      p.sl -= dt; const ss = 18 * (.35 + .65 * Math.max(0, p.sl) / .65), sx = Math.sin(p.sa), sz = Math.cos(p.sa);
      p.x = cl(p.x + sx * ss * dt, HX + 1); p.z = cl(p.z + sz * ss * dt, HZ + 1); p.a = p.sa;
      if (!p.hit && (this.owner === o || this.owner === null) && Math.hypot(b.x - p.x, b.z - p.z) < 1.5) {
        p.hit = true; if (this.owner === o) { o.cd = 1.2; this.say('Carrinho! Bola longe!', .8); }
        this.owner = null; b.vx = sx * 23; b.vz = sz * 23; b.vy = 5; p.cd = .5;
      }
      if (p.sl <= 0) p.rec = p.hit ? .15 : .5;
    } else if (p.bt > 0) {
      p.bt -= dt; const bx = Math.sin(p.sa), bz = Math.cos(p.sa);
      p.x = cl(p.x + bx * 11 * dt, HX + 1); p.z = cl(p.z + bz * 11 * dt, HZ + 1); p.a = p.sa;
      if (!p.bhit && this.owner === o && Math.hypot(b.x - p.x, b.z - p.z) < 1.4) {
        p.bhit = true;
        if (Math.random() < .65) { this.owner = p; o.cd = 1.2; this.say('Bote! Roubou!', .7); } else this.say('Quase!', .5);
      }
      if (p.bt <= 0) p.rec = (p.bhit && this.owner === p) ? 0 : .3;
    } else if (p.rec > 0) p.rec -= dt;
    else {
      const mv = p.dx !== 0 || p.dz !== 0, run = mv && p.run && p.stam > 0 && !p.tired;
      if (run) { p.stam = Math.max(0, p.stam - dt * .35); if (p.stam <= 0) p.tired = true; }
      else { p.stam = Math.min(1, p.stam + dt * .2); if (p.tired && p.stam > .3) p.tired = false; }
      this.movePlayer(p, p.dx, p.dz, (run ? 12.5 : 8.5) * (this.owner === p ? .88 : 1), dt, p.face != null);
      if (p.face != null) p.a += angDiff(p.a, p.face) * Math.min(1, 14 * dt);
    }
  }
  updateBall(dt) {
    const b = this.ball;
    if (this.owner) {
      const o = this.owner, tx = o.x + Math.sin(o.a), tz = o.z + Math.cos(o.a), k = 1 - Math.exp(-16 * dt);
      b.x += (tx - b.x) * k; b.z += (tz - b.z) * k; b.y = R; b.vx = b.vz = b.vy = 0;
    } else {
      b.x += b.vx * dt; b.z += b.vz * dt;
      b.vy -= 25 * dt; b.y += b.vy * dt;
      if (b.y < R) { b.y = R; b.vy = b.vy < -3 ? -b.vy * .5 : 0; }
      if (b.y <= R + .01) { const f = Math.pow(.45, dt); b.vx *= f; b.vz *= f; }
      if (Math.abs(b.z) > HZ) { b.z = Math.sign(b.z) * HZ; b.vz *= -.6; }
      if (this.state === 'play' && Math.abs(b.x) > HX && Math.abs(b.z) < GOAL && b.y < GH) {
        if (b.x > 0) { this.score[0]++; this.kickTeam = this.pl[1]; } else { this.score[1]++; this.kickTeam = this.pl[0]; }
        this.state = 'goal'; this.goalT = 2.2; this.say('GOOOL!', 2.2);
      }
      const inMouth = Math.abs(b.z) < GOAL && b.y < GH;
      const lim = (this.state === 'goal' && inMouth) ? HX + 3 : HX;
      if (Math.abs(b.x) > lim) { b.x = Math.sign(b.x) * lim; b.vx *= -.5; }
      if (this.state === 'goal' && Math.abs(b.x) > HX && Math.abs(b.z) > GOAL - .3 && Math.abs(b.x) < HX + 3.1) { b.z = Math.sign(b.z) * (GOAL - .3); b.vz *= -.4; }
      if (this.state === 'play' && b.y < 1.3 && Math.hypot(b.vx, b.vz) < 20) {
        let best = null, bd = 1.3;
        for (const p of this.pl) { const d = Math.hypot(p.x - b.x, p.z - b.z); if (p.cd <= 0 && d < bd) { bd = d; best = p; } }
        if (best) this.owner = best;
      }
    }
  }
  update(dt) {
    if (this.state === 'over') return;
    const b = this.ball;
    if (this.state === 'play') {
      for (const p of this.pl) this.stepPlayer(p, dt);
      if (this.waitKick) { const k = this.kickOpp; k.x = k.side > 0 ? Math.min(k.x, -9) : Math.max(k.x, 9); }
      const a = this.pl[0], c = this.pl[1], d = Math.hypot(c.x - a.x, c.z - a.z);
      if (d < 1.2 && d > 0) { const pu = (1.2 - d) / 2, nx = (a.x - c.x) / d, nz = (a.z - c.z) / d; a.x += nx * pu; a.z += nz * pu; c.x -= nx * pu; c.z -= nz * pu; }
      if (!this.waitKick) this.timer -= dt;
      if (this.timer <= 0) { this.timer = 0; this.state = 'over'; }
    } else if (this.state === 'goal') {
      this.goalT -= dt;
      if (this.goalT <= 0) { this.kickoff(); this.state = 'play'; this.sayKick(); }
    }
    this.updateBall(dt);
    if (this.waitKick && this.state === 'play') { this.waitT += dt; if (this.waitT > 6) { this.waitKick = false; this.kickOpp.cd = 0; } }
    if (this.waitKick && this.state === 'play' && (this.owner || Math.hypot(b.vx, b.vz) > .5)) { this.waitKick = false; this.kickOpp.cd = 0; }
  }
  snap() {
    const f = n => +n.toFixed(2), b = this.ball;
    return {
      t: 's',
      p: this.pl.map(p => [f(p.x), f(p.z), f(p.a), p.sl > 0 ? 1 : p.bt > 0 ? 2 : p.rec > 0 ? 3 : 0, f(p.stam), p.tired ? 1 : 0]),
      b: [f(b.x), f(b.y), f(b.z)], sc: this.score, tm: Math.ceil(this.timer), st: this.state,
      o: this.owner ? this.owner.id : -1, w: this.waitKick ? 1 : 0, ko: this.kickOpp ? this.kickOpp.id : -1
    };
  }
}
module.exports = Game;
