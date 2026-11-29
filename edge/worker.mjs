// NOTE: Active routes are /api/health and /api/v2/* (see private-api.mjs). Everything below that
// serves /api/session, /api/rooms, ... belongs to the retired guest pilot: when RELEASE is
// 'private-learning-2' those paths answer 410. The Room class stays exported and bound (ROOMS) only
// because removing a Durable Object class needs a `deleted_classes` migration, which destroys
// its stored data. Do that deliberately, not as part of a cleanup. Gate (rate limits) is still live.
import { DurableObject } from 'cloudflare:workers';
import * as Y from 'yjs';
import { getMission } from '../shared/missions.mjs';
import {privateApi} from './private-api.mjs';
export {PasswordBox} from './accounts.mjs';
export {PrivateRoom} from './room.mjs';

const DAY = 86400000;
const enc = new TextEncoder();
const json = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type':'application/json', 'Cache-Control':'no-store', 'Strict-Transport-Security':'max-age=31536000; includeSubDomains', 'X-Content-Type-Options':'nosniff', 'Referrer-Policy':'no-referrer', ...headers } });
const token = () => Array.from(crypto.getRandomValues(new Uint8Array(32)), n => n.toString(16).padStart(2,'0')).join('');
const hash = async value => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(value))), n=>n.toString(16).padStart(2,'0')).join('');
const b64 = bytes => { let s=''; for (const b of bytes) s+=String.fromCharCode(b); return btoa(s); };
const bytes = str => Uint8Array.from(atob(str), c=>c.charCodeAt(0));
const fail = (message, status=400) => { const e=new Error(message); e.status=status; throw e; };
async function body(req, limit=120000) {
  if (!req.headers.get('Content-Type')?.startsWith('application/json')) fail('JSON required',415);
  if (Number(req.headers.get('Content-Length') || 0)>limit) fail('Request too large',413);
  const reader=req.body?.getReader(); if(!reader) fail('Missing request body');
  let size=0, chunks=[];
  while(true){const {done,value}=await reader.read(); if(done)break;size+=value.length;if(size>limit){await reader.cancel();fail('Request too large',413);}chunks.push(value);}
  const data=new Uint8Array(size); let offset=0; for(const c of chunks){data.set(c,offset);offset+=c.length;}
  try{return JSON.parse(new TextDecoder().decode(data));}catch{fail('Invalid JSON');}
}
function checkOrigin(req) {
  if(req.headers.get('Origin')!==new URL(req.url).origin) fail('Origin rejected',403);
}
async function identify(req, env) {
  const raw=(req.headers.get('Cookie')||'').match(/(?:^|;\s*)cn_session=([a-f0-9]{64})(?:;|$)/)?.[1];
  if(!raw) fail('Start with your name to continue.',401);
  const user=await env.DB.prepare('SELECT learners.id, learners.name, sessions.expires_at FROM sessions JOIN learners ON learners.id=sessions.learner_id WHERE sessions.hash=? AND sessions.expires_at>?').bind(await hash(raw),Date.now()).first();
  if(!user)fail('Your session expired. Start again with your name.',401);
  return user;
}
async function quota(env,key,limit,windowMs) {
  const res=await env.GATE.getByName('pilot').fetch('https://gate/consume',{method:'POST',body:JSON.stringify({key,limit,windowMs})});
  if(!res.ok)fail('The free pilot is busy. Please try again later.',429);
}
async function roomRequest(req, env, roomId, user, action, data) {
  const headers = new Headers({'x-learner-id':user.id,'x-learner-name':encodeURIComponent(user.name),'x-session-expires':String(user.expires_at)});
  if(action==='socket')headers.set('Upgrade','websocket');
  const res=await env.ROOMS.getByName(roomId).fetch(`https://room/${action}`, {method:action==='socket'?'GET':'POST',headers,body:action==='socket'?undefined:JSON.stringify(data??{})});
  return res;
}

export default {
  async fetch(req,env) {
    const url=new URL(req.url), p=url.pathname;
    if(!p.startsWith('/api/'))return env.ASSETS.fetch(req);
    if(p.startsWith('/api/v2/'))return privateApi(req,env);
    if(env.RELEASE==='private-learning-2'&&p!=='/api/health')return json({error:'This guest endpoint has retired. Sign in to the private workspace.'},410);
    try {
      if(req.method==='GET'&&p==='/api/health')return json({ok:true,service:'codenest',release:env.RELEASE,ai:'local-only'});
      if(req.method!=='GET'||req.headers.get('Upgrade')==='websocket')checkOrigin(req);
      if(req.method==='POST'&&p==='/api/session') {
        const data=await body(req,2000), name=String(data.name??'').trim();
        if(name.length<1||name.length>32)fail('Use a name between 1 and 32 characters.');
        const ip=await hash(req.headers.get('CF-Connecting-IP')||'local');
        await quota(env,`session-ip:${ip}`,75,3600000);
        await quota(env,'session-day',Number(env.PILOT_SESSION_DAILY_LIMIT)||300,DAY);
        await quota(env,'session-pilot-cap',1000,10*365*DAY);
        const id=crypto.randomUUID(), raw=token(), expiry=Date.now()+30*DAY;
        await env.DB.batch([
          env.DB.prepare('INSERT INTO learners VALUES(?,?,?)').bind(id,name,Date.now()),
          env.DB.prepare('INSERT INTO sessions VALUES(?,?,?)').bind(await hash(raw),id,expiry),
        ]);
        return json({user:{id,name}},201,{'Set-Cookie':`cn_session=${raw}; Path=/; HttpOnly; SameSite=Strict; Max-Age=2592000${url.protocol==='https:'?'; Secure':''}`});
      }
      const user=await identify(req,env);
      if(req.method==='GET'&&p==='/api/me') {
        const [progress,rooms,work]=await env.DB.batch([
          env.DB.prepare('SELECT * FROM progress WHERE learner_id=?').bind(user.id),
          env.DB.prepare('SELECT room_id,mission_id,created_at FROM memberships WHERE learner_id=? ORDER BY created_at DESC LIMIT 50').bind(user.id),
          env.DB.prepare('SELECT mission_id,code,updated_at FROM personal_work WHERE learner_id=?').bind(user.id),
        ]);
        return json({user:{id:user.id,name:user.name},progress:progress.results,rooms:rooms.results,work:work.results});
      }
      if(req.method==='POST'&&p==='/api/rooms') {
        const data=await body(req,2000), mission=getMission(data.missionId);
        if(!mission)fail('Unknown mission');
        await quota(env,`rooms-user:${user.id}`,10,DAY);
        await quota(env,'rooms-day',Number(env.PILOT_ROOM_DAILY_LIMIT)||50,DAY);
        await quota(env,'room-pilot-cap',5000,10*365*DAY);
        const roomId=crypto.randomUUID(), invite=token();
        const res=await roomRequest(req,env,roomId,user,'init',{missionId:mission.id,inviteHash:await hash(invite)});
        if(!res.ok)return res;
        await env.DB.prepare('INSERT INTO memberships VALUES(?,?,?,?)').bind(user.id,roomId,mission.id,Date.now()).run();
        return json({roomId,invite},201);
      }
      const route=p.match(/^\/api\/rooms\/([a-f0-9-]{36})\/(join|state|socket|invite|kick)$/);
      if(route) {
        const [,roomId,action]=route;
        if((action==='socket'||action==='state')?req.method!=='GET':req.method!=='POST')fail('Method not allowed',405);
        const data=req.method==='POST'?await body(req,3000):{};
        if(action==='join') {
          if(typeof data.invite==='string' && /^[a-f0-9]{64}$/.test(data.invite))data.inviteHash=await hash(data.invite);
          delete data.invite;
        }
        const res=await roomRequest(req,env,roomId,user,action,data);
        if(action==='join'&&res.ok){
          const value=await res.json();
          await env.DB.prepare('INSERT OR IGNORE INTO memberships VALUES(?,?,?,?)').bind(user.id,roomId,value.missionId,Date.now()).run();
          return json(value);
        }
        if(action==='invite'&&res.ok)return res;
        return res;
      }
      if(req.method==='POST'&&p==='/api/progress') {
        await quota(env,`progress:${user.id}`,100,3600000);
        await quota(env,'progress-day',5000,DAY);
        const data=await body(req,24000), mission=getMission(data.missionId);
        if(!mission)fail('Unknown mission');
        if(typeof data.code==='string') {
          if(data.code.length>16000)fail('Personal solution is too large');
          await env.DB.prepare('INSERT INTO personal_work VALUES(?,?,?,?) ON CONFLICT(learner_id,mission_id) DO UPDATE SET code=excluded.code,updated_at=excluded.updated_at').bind(user.id,mission.id,data.code,Date.now()).run();
        }
        const team=data.teamPassed===true?1:0, individual=data.checkPassed===true?1:0;
        const prediction=Number.isInteger(data.prediction)&&data.prediction>=0&&data.prediction<mission.prediction.choices.length?data.prediction:null;
        await env.DB.prepare('INSERT INTO progress VALUES(?,?,?,?,?,?,?) ON CONFLICT(learner_id,mission_id) DO UPDATE SET team_passed=MAX(progress.team_passed,excluded.team_passed),check_passed=MAX(progress.check_passed,excluded.check_passed),prediction=COALESCE(excluded.prediction,progress.prediction),attempts=progress.attempts+excluded.attempts,updated_at=excluded.updated_at').bind(user.id,mission.id,team,individual,prediction,data.attempt===true?1:0,Date.now()).run();
        return json({saved:true,assessment:'browser-practice'});
      }
      fail('Not found',404);
    } catch(e) {
      if(!e.status) console.error('request-failed', p, String(e.message).slice(0,200));
      return json({error:e.status?e.message:'Saving is temporarily unavailable. Keep this page open and retry.'},e.status||503);
    }
  }
};

// A SQLite-backed counter prevents anonymous account/room creation from growing
// without bound. Window counters expire together; no persistent background timer.
export class Gate extends DurableObject {
  constructor(ctx,env){super(ctx,env);this.sql=ctx.storage.sql;this.sql.exec('CREATE TABLE IF NOT EXISTS counters(key TEXT PRIMARY KEY, count INTEGER, expires INTEGER)');this.sql.exec('CREATE INDEX IF NOT EXISTS counters_expiry ON counters(expires)');}
  async fetch(req) {
    const {key,limit,windowMs}=await req.json(), now=Date.now();
    this.sql.exec('DELETE FROM counters WHERE expires<=?',now);
    const row=this.sql.exec('SELECT count FROM counters WHERE key=?',key).toArray()[0];
    if((row?.count||0)>=limit)return json({error:'quota'},429);
    this.sql.exec('INSERT INTO counters VALUES(?,1,?) ON CONFLICT(key) DO UPDATE SET count=count+1',key,now+windowMs);
    return json({ok:true});
  }
}

export class Room extends DurableObject {
  constructor(ctx,env) {
    super(ctx,env);this.ctx=ctx;this.env=env;this.doc=new Y.Doc();this.meta=null;this.pending=Promise.resolve();
    ctx.blockConcurrencyWhile(async()=>{
      this.meta=await ctx.storage.get('meta');
      const snapshot=await ctx.storage.get('document');if(snapshot)Y.applyUpdate(this.doc,snapshot);
    });
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping','pong'));
  }
  members(){return this.meta?.members||[];}
  enqueue(work){const result=this.pending.then(work);this.pending=result.catch(()=>{});return result;}
  member(id){return this.members().find(m=>m.id===id&&!m.removed);}
  async saveMeta(){await this.ctx.storage.put('meta',this.meta);}
  send(ws,data){try{const auth=ws.deserializeAttachment();if(!this.member(auth?.id)||auth.expiry<=Date.now()){ws.close(4001,'Session expired or removed');return;}ws.send(JSON.stringify(data));}catch{}}
  broadcast(data,except){for(const ws of this.ctx.getWebSockets())if(ws!==except)this.send(ws,data);}
  presence(){
    const ids=new Set(this.ctx.getWebSockets().map(ws=>ws.deserializeAttachment()).filter(auth=>auth?.expiry>Date.now()).map(auth=>auth.id));
    return this.members().filter(m=>!m.removed).map(m=>({id:m.id,name:m.name,role:m.role,online:ids.has(m.id)}));
  }
  async fetch(req) {
    return this.enqueue(()=>this.handleFetch(req));
  }
  async handleFetch(req) {
    try {
      const action=new URL(req.url).pathname.slice(1), id=req.headers.get('x-learner-id'), name=decodeURIComponent(req.headers.get('x-learner-name')||'');
      if(!id)fail('Unauthorized',401);
      const data=req.method==='POST'?await req.json():{};
      if(action==='init') {
        if(this.meta)fail('Room already exists',409);
        const mission=getMission(data.missionId);if(!mission)fail('Unknown mission');
        this.meta={missionId:mission.id,inviteHash:data.inviteHash,createdAt:Date.now(),members:[{id,name,role:'owner'}],chat:[]};
        this.doc.getText('code').insert(0,mission.starter);
        await this.ctx.storage.put({meta:this.meta,document:Y.encodeStateAsUpdate(this.doc)});
        return json({ok:true});
      }
      if(!this.meta)fail('Room not found',404);
      if(action==='join') {
        const existing=this.members().find(m=>m.id===id);
        if(existing?.removed)fail('You were removed from this room.',403);
        if(!existing) {
          if(data.inviteHash!==this.meta.inviteHash)fail('A valid invitation is required.',403);
          if(this.members().filter(m=>!m.removed).length>=3)fail('This nest already has three learners.',409);
          if(this.members().length>=20)fail('This nest has reached its invitation history limit. Start a new nest.',409);
          this.meta.members.push({id,name,role:'member'});await this.saveMeta();
        }
        return json({missionId:this.meta.missionId});
      }
      const me=this.member(id);if(!me)fail('Room membership required',403);
      if(action==='state')return json({missionId:this.meta.missionId,participants:this.presence(),chat:this.meta.chat});
      if(action==='invite') {
        if(me.role!=='owner')fail('Only the owner can create invitations.',403);
        const invite=token();this.meta.inviteHash=await hash(invite);await this.saveMeta();return json({invite});
      }
      if(action==='kick') {
        if(me.role!=='owner'||data.id===id)fail('Only the owner can remove another learner.',403);
        const member=this.member(data.id);if(!member)fail('Learner not found',404);
        member.removed=true;await this.saveMeta();
        for(const ws of this.ctx.getWebSockets())if(ws.deserializeAttachment()?.id===data.id){this.send(ws,{type:'removed'});ws.close(4003,'Removed');}
        this.broadcast({type:'presence',participants:this.presence()});return json({ok:true});
      }
      if(action==='socket') {
        if(req.headers.get('Upgrade')!=='websocket')fail('WebSocket required',426);
        const expiry=Number(req.headers.get('x-session-expires'));if(expiry<=Date.now())fail('Session expired',401);
        const own=this.ctx.getWebSockets().filter(ws=>ws.deserializeAttachment()?.id===id);
        if(own.length>=3)fail('Close another tab for this room before reconnecting.',429);
        const pair=new WebSocketPair(),[client,server]=Object.values(pair);
        this.ctx.acceptWebSocket(server);server.serializeAttachment({id,expiry,count:0,window:Date.now()});
        await this.scheduleExpiry();
        this.send(server,{type:'sync',update:b64(Y.encodeStateAsUpdate(this.doc)),missionId:this.meta.missionId,chat:this.meta.chat,participants:this.presence()});
        this.broadcast({type:'presence',participants:this.presence()});
        return new Response(null,{status:101,webSocket:client});
      }
      fail('Not found',404);
    }catch(e){return json({error:e.status?e.message:'Room unavailable; retry shortly.'},e.status||503);}
  }
  async webSocketMessage(ws,raw) {
    return this.enqueue(()=>this.handleMessage(ws,raw));
  }
  async scheduleExpiry(){
    const expiries=this.ctx.getWebSockets().map(ws=>ws.deserializeAttachment()?.expiry).filter(expiry=>expiry>Date.now());
    const current=await this.ctx.storage.getAlarm();
    if(expiries.length){const next=Math.min(...expiries);if(current===null||next<current)await this.ctx.storage.setAlarm(next);}
    else if(current!==null)await this.ctx.storage.deleteAlarm();
  }
  async alarm(){
    return this.enqueue(async()=>{
      for(const ws of this.ctx.getWebSockets())if(ws.deserializeAttachment()?.expiry<=Date.now())try{ws.close(4001,'Session expired');}catch{}
      this.broadcast({type:'presence',participants:this.presence()});await this.scheduleExpiry();
    });
  }
  async handleMessage(ws,raw) {
    const auth=ws.deserializeAttachment(), me=this.member(auth?.id);
    if(!me||auth.expiry<=Date.now()){ws.close(4001,'Session expired or removed');return;}
    if(typeof raw!=='string'||raw.length>180000){ws.close(1009,'Message too large');return;}
    if(Date.now()-auth.window>10000){auth.count=0;auth.window=Date.now();}
    if(++auth.count>100){this.send(ws,{type:'error',error:'Slow down. Your pending edits are kept locally.'});ws.close(4008,'Rate limit');return;}
    ws.serializeAttachment(auth);
    try {
      const msg=JSON.parse(raw);
      if(msg.type==='update') {
        if(typeof msg.update!=='string'||msg.update.length>150000||!Number.isSafeInteger(msg.sequence)||msg.sequence<0)fail('Invalid update');
        // Validate a candidate document before mutating the canonical room.
        const before=Y.encodeStateAsUpdate(this.doc),candidate=new Y.Doc();Y.applyUpdate(candidate,before);
        try{Y.applyUpdate(candidate,bytes(msg.update));}catch(e){candidate.destroy();fail('Invalid document update');}
        const snapshot=Y.encodeStateAsUpdate(candidate);
        if(candidate.getText('code').length>30000||snapshot.length>100000){candidate.destroy();fail('This pilot supports 30,000 characters and 100 KB of edit history per room. Export your work and start a fresh room.');}
        if(before.length===snapshot.length&&before.every((b,i)=>b===snapshot[i])){candidate.destroy();this.send(ws,{type:'saved',sequence:msg.sequence});return;}
        try{await quota(this.env,'room-writes-day',10000,DAY);}catch(e){candidate.destroy();throw e;}
        const old=this.doc;
        await this.ctx.storage.put('document',snapshot);
        this.doc=candidate;old.destroy();
        this.broadcast({type:'update',update:msg.update,by:me.id},ws);
        this.send(ws,{type:'saved',sequence:msg.sequence});
      } else if(msg.type==='chat') {
        const text=String(msg.text||'').trim();if(!text||text.length>500)fail('Use 1–500 characters.');
        await quota(this.env,'room-writes-day',10000,DAY);
        const chat={id:crypto.randomUUID(),name:me.name,userId:me.id,text,at:Date.now()};
        this.meta.chat=[...this.meta.chat.slice(-59),chat];await this.saveMeta();this.broadcast({type:'chat',message:chat});
      } else if(msg.type==='cursor') {
        if(!Number.isInteger(msg.line)||msg.line<1||msg.line>30000)fail('Invalid cursor');
        this.broadcast({type:'cursor',id:me.id,name:me.name,line:msg.line},ws);
      } else fail('Unsupported room action');
    }catch(e){this.send(ws,{type:'error',error:e.status?e.message:'Could not save. Your pending edits are kept locally.'});}
  }
  async webSocketClose(ws,code,reason,clean){try{ws.close(code,reason);}catch{}this.broadcast({type:'presence',participants:this.presence()});}
  async webSocketError(ws){try{ws.close(1011,'Connection error');}catch{}this.broadcast({type:'presence',participants:this.presence()});}
}
