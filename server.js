'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer, WebSocket } = require('ws');

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';
const MAX_PLAYERS = 8;
const TICK_RATE = 60;
const SNAPSHOT_RATE = 20;
const FIELD_X = 45, FIELD_Z = 28, GOAL_Z = 7, GOAL_H = 3.2, BALL_R = 0.4;
const rooms = new Map();
const sockets = new Map();
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const randCode = () => { const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; let s=''; for(let i=0;i<5;i++) s += chars[Math.floor(Math.random()*chars.length)]; return s; };

const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  if (url.pathname === '/health') { res.writeHead(200, {'content-type':'application/json'}); return res.end(JSON.stringify({ok:true,rooms:rooms.size,players:[...rooms.values()].reduce((n,r)=>n+r.players.size,0)})); }
  let file = url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname.slice(1));
  const root = path.resolve(__dirname);
  const target = path.resolve(root, file);
  if (!target.startsWith(root + path.sep) && target !== path.join(root,'index.html')) { res.writeHead(403); return res.end('Forbidden'); }
  fs.readFile(target, (err, data) => {
    if (err) { res.writeHead(404); return res.end('Not found'); }
    const ext = path.extname(target);
    const types = {'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json'};
    res.writeHead(200, {'content-type':types[ext] || 'application/octet-stream','cache-control':'no-cache'}); res.end(data);
  });
});
const wss = new WebSocketServer({ noServer:true, maxPayload:16*1024 });
server.on('upgrade', (req, socket, head) => {
  if (new URL(req.url, 'http://localhost').pathname !== '/ws') { socket.destroy(); return; }
  wss.handleUpgrade(req, socket, head, ws => wss.emit('connection', ws, req));
});

function send(ws, data) { if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(data)); }
function broadcast(room, data) { const raw=JSON.stringify(data); for(const p of room.players.values()) if(p.ws.readyState===WebSocket.OPEN) p.ws.send(raw); }
function playerCount(room, team) { let n=0; for(const p of room.players.values()) if(team===undefined || p.team===team)n++; return n; }
function spawnPlayer(p) {
  const lane = (p.slot % 4) - 1.5;
  p.x = p.team===0 ? -14 : 14; p.z = lane*4.5; p.a = p.team===0 ? Math.PI/2 : -Math.PI/2;
  p.dx=0;p.dz=0;p.run=false;p.stamina=1;p.tired=false;p.cooldown=0;p.action='';p.actionTime=0;p.hit=false;p.charge=0;
}
function resetKickoff(room) {
  room.ball={x:0,y:BALL_R,z:0,vx:0,vy:0,vz:0};room.owner=null;
  for(const p of room.players.values()) spawnPlayer(p);
  room.state='play';room.goalTimer=0;room.waiting=false;
}
function createRoom(ws) {
  let code; do { code=randCode(); } while(rooms.has(code));
  const room={code,players:new Map(),score:[0,0],time:120,state:'waiting',goalTimer:0,ball:{x:0,y:BALL_R,z:0,vx:0,vy:0,vz:0},owner:null,lastSnapshot:0,createdAt:Date.now()};
  rooms.set(code,room); joinRoom(ws,room); send(ws,{type:'room_created',code,playerId:sockets.get(ws).id,slot:sockets.get(ws).slot,team:sockets.get(ws).team});
}
function joinRoom(ws, room) {
  if(room.players.size>=MAX_PLAYERS){send(ws,{type:'error',message:'Sala cheia (máximo de 8 jogadores).'});return;}
  let slot=0;while([...room.players.values()].some(p=>p.slot===slot))slot++;
  const counts=[playerCount(room,0),playerCount(room,1)];
  const team=counts[0]<=counts[1]?0:1;
  const id=`${room.code}-${slot}-${Math.random().toString(36).slice(2,8)}`;
  const p={id,slot,team,ws,dx:0,dz:0,run:false,x:0,z:0,a:0,stamina:1,tired:false,cooldown:0,action:'',actionTime:0,hit:false,charge:0};
  room.players.set(id,p);sockets.set(ws,{room,id,slot,team});spawnPlayer(p);
  send(ws,{type:'room_joined',code:room.code,playerId:id,slot,team,maxPlayers:MAX_PLAYERS});
  broadcast(room,{type:'lobby',code:room.code,count:room.players.size,maxPlayers:MAX_PLAYERS,players:[...room.players.values()].map(q=>({slot:q.slot,team:q.team}))});
  if(room.players.size>=2 && room.state==='waiting'){room.score=[0,0];room.time=120;resetKickoff(room);}
  if(room.state!=='waiting') snapshot(room);
}
function leave(ws) {
  const info=sockets.get(ws);if(!info)return;sockets.delete(ws);
  const room=info.room;const p=room.players.get(info.id);if(p&&room.owner===p.id)room.owner=null;room.players.delete(info.id);
  if(!room.players.size){rooms.delete(room.code);return;}
  if(room.players.size<2)room.state='waiting';
  broadcast(room,{type:'player_left',slot:info.slot,count:room.players.size});if(room.state!=='waiting')snapshot(room);else broadcast(room,{type:'lobby',code:room.code,count:room.players.size,maxPlayers:MAX_PLAYERS});
}
function move(p,dt) {
  let dx=p.dx,dz=p.dz;const len=Math.hypot(dx,dz);if(len>1){dx/=len;dz/=len;}
  if(len>.001){const target=Math.atan2(dx,dz);let d=target-p.a;while(d>Math.PI)d-=Math.PI*2;while(d<-Math.PI)d+=Math.PI*2;p.a+=d*Math.min(1,14*dt);}
  const running=len>.01&&p.run&&p.stamina>0&&!p.tired;
  if(running){p.stamina=Math.max(0,p.stamina-dt*.32);if(p.stamina<=0)p.tired=true;}else{p.stamina=Math.min(1,p.stamina+dt*.2);if(p.tired&&p.stamina>.3)p.tired=false;}
  const speed=(running?12.5:8.5)*(roomOwner(p)?0.88:1);
  p.x=cl(p.x+dx*speed*dt,-FIELD_X+1,FIELD_X-1);p.z=cl(p.z+dz*speed*dt,-FIELD_Z+1,FIELD_Z-1);
}
function roomOwner(p){const info=sockets.get(p.ws);return info&&info.room.owner===p.id;}
function kick(p,power,lift,room){room.owner=null;const b=room.ball;b.x=p.x+Math.sin(p.a)*1.1;b.z=p.z+Math.cos(p.a)*1.1;b.y=BALL_R;b.vx=Math.sin(p.a)*power;b.vz=Math.cos(p.a)*power;b.vy=lift;p.cooldown=.4;}
function action(p,msg,room){
  if(room.state!=='play')return;const b=room.ball,owner=room.owner;
  const near=owner===p.id || (owner===null&&Math.hypot(b.x-p.x,b.z-p.z)<2.0);
  const charge=cl(Number(msg.charge)||0,0,1);
  if(msg.action==='kick'&&near)kick(p,12+30*charge,1.5+6*charge,room);
  else if(msg.action==='chip'&&near)kick(p,9+6*charge,19+5*charge,room);
  else if(msg.action==='pass'&&near)kick(p,12+10*charge,19+4*charge,room);
  else if(msg.action==='tackle'&&p.cooldown<=0){p.action='tackle';p.actionTime=.22;p.hit=false;p.cooldown=1;}
  else if(msg.action==='slide'&&p.cooldown<=0){p.action='slide';p.actionTime=.65;p.hit=false;p.cooldown=2;}
}
function stepRoom(room,dt){
  if(room.state==='waiting')return;
  if(room.state==='over')return;
  if(room.state==='goal') {room.goalTimer-=dt;if(room.goalTimer<=0)resetKickoff(room);return;}
  const b=room.ball;
  for(const p of room.players.values()){
    p.cooldown-=dt;
    if(p.actionTime>0){
      p.actionTime-=dt;const slide=p.action==='slide',speed=slide?18:11;
      p.x=cl(p.x+Math.sin(p.a)*speed*dt,-FIELD_X+1,FIELD_X-1);p.z=cl(p.z+Math.cos(p.a)*speed*dt,-FIELD_Z+1,FIELD_Z-1);
      if(!p.hit&&Math.hypot(b.x-p.x,b.z-p.z)<(slide?1.55:1.4)&&(room.owner!==p.id)){
        p.hit=true;
        if(slide){room.owner=null;b.vx=Math.sin(p.a)*23;b.vz=Math.cos(p.a)*23;b.vy=5;}
        else if(room.owner){const victim=room.players.get(room.owner);if(victim&&victim.team!==p.team&&Math.random()<.65){room.owner=p.id;victim.cooldown=1.2;}}
        else if(Math.random()<.4)room.owner=p.id;
      }
      if(p.actionTime<=0)p.action='';
    } else move(p,dt);
  }
  // Contato entre jogadores: evita sobreposição excessiva.
  const arr=[...room.players.values()];
  for(let i=0;i<arr.length;i++)for(let j=i+1;j<arr.length;j++){
    const a=arr[i],c=arr[j],dx=a.x-c.x,dz=a.z-c.z,d=Math.hypot(dx,dz);
    if(d>0&&d<1.05){const push=(1.05-d)*.5,nx=dx/d,nz=dz/d;a.x+=nx*push;a.z+=nz*push;c.x-=nx*push;c.z-=nz*push;}
  }
  if(room.owner){const p=room.players.get(room.owner);if(p){const tx=p.x+Math.sin(p.a),tz=p.z+Math.cos(p.a),k=1-Math.exp(-16*dt);b.x+=(tx-b.x)*k;b.z+=(tz-b.z)*k;b.y=BALL_R;b.vx=b.vy=b.vz=0;}else room.owner=null;}
  else{
    b.x+=b.vx*dt;b.z+=b.vz*dt;b.vy-=25*dt;b.y+=b.vy*dt;
    if(b.y<BALL_R){b.y=BALL_R;b.vy=b.vy<-3?-b.vy*.5:0;}
    if(b.y<=BALL_R+.01){const f=Math.pow(.45,dt);b.vx*=f;b.vz*=f;}
    if(Math.abs(b.z)>FIELD_Z){b.z=Math.sign(b.z)*FIELD_Z;b.vz*=-.6;}
    if(Math.abs(b.x)>FIELD_X&&Math.abs(b.z)<GOAL_Z&&b.y<GOAL_H){if(b.x>0)room.score[0]++;else room.score[1]++;room.state='goal';room.goalTimer=2.2;}
    const limit=room.state==='goal'?FIELD_X+3:FIELD_X;
    if(Math.abs(b.x)>limit){b.x=Math.sign(b.x)*limit;b.vx*=-.5;}
    if(room.state==='play'&&b.y<1.3&&Math.hypot(b.vx,b.vz)<20){let best=null,dist=1.35;for(const p of arr){const d=Math.hypot(p.x-b.x,p.z-b.z);if(p.cooldown<=0&&d<dist){dist=d;best=p;}}if(best)room.owner=best.id;}
  }
  if(room.state==='play'){room.time-=dt;if(room.time<=0){room.time=0;room.state='over';}}
}
function snapshot(room){
  broadcast(room,{type:'state',code:room.code,players:[...room.players.values()].map(p=>({id:p.id,slot:p.slot,team:p.team,x:+p.x.toFixed(3),z:+p.z.toFixed(3),a:+p.a.toFixed(3),action:p.action,stamina:+p.stamina.toFixed(3),tired:p.tired})),ball:{x:+room.ball.x.toFixed(3),y:+room.ball.y.toFixed(3),z:+room.ball.z.toFixed(3)},score:room.score,time:Math.ceil(room.time),state:room.state,owner:room.owner,count:room.players.size});
}
wss.on('connection',ws=>{
  ws.on('message',raw=>{
    let msg;try{msg=JSON.parse(raw.toString());}catch{return;}
    if(!msg||typeof msg.type!=='string')return;
    if(msg.type==='create_room'){if(sockets.has(ws))return;createRoom(ws);return;}
    if(msg.type==='join_room'){if(sockets.has(ws))return;const code=String(msg.code||'').toUpperCase().replace(/[^A-Z0-9]/g,'');const room=rooms.get(code);if(!room){send(ws,{type:'error',message:'Sala não encontrada.'});return;}joinRoom(ws,room);return;}
    const info=sockets.get(ws);if(!info)return;const p=info.room.players.get(info.id);if(!p)return;
    if(msg.type==='input') {p.dx=cl(Number(msg.dx)||0,-1,1);p.dz=cl(Number(msg.dz)||0,-1,1);p.run=!!msg.run;}
    else if(msg.type==='action') action(p,msg,info.room);
  });
  ws.on('close',()=>leave(ws));ws.on('error',()=>leave(ws));
});
let last=process.hrtime.bigint(),acc=0,snapAcc=0;const step=1/TICK_RATE;
setInterval(()=>{const now=process.hrtime.bigint();let elapsed=Number(now-last)/1e9;last=now;elapsed=Math.min(elapsed,.1);acc+=elapsed;snapAcc+=elapsed;while(acc>=step){for(const room of rooms.values())stepRoom(room,step);acc-=step;}if(snapAcc>=1/SNAPSHOT_RATE){for(const room of rooms.values())if(room.state!=='waiting')snapshot(room);else broadcast(room,{type:'lobby',code:room.code,count:room.players.size,maxPlayers:MAX_PLAYERS});snapAcc=0;}},1000/60);
server.listen(PORT,HOST,()=>console.log(`Futebol 3D multiplayer em http://${HOST}:${PORT}`));
