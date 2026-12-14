'use strict';
const http=require('node:http');
const os=require('node:os');
const path=require('node:path');
const fs=require('node:fs');
const crypto=require('node:crypto');
const MIME={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.json':'application/json; charset=utf-8','.webmanifest':'application/manifest+json; charset=utf-8','.svg':'image/svg+xml'};
function localAddresses(){const a=[];for(const list of Object.values(os.networkInterfaces()))for(const item of list||[])if(item&&item.family==='IPv4'&&!item.internal)a.push(item.address);return Array.from(new Set(a)).sort();}
function safeName(value){const n=path.basename(String(value||'music')).replace(/[^\p{L}\p{N} ._()\-]/gu,'_').trim();return(n||'music').slice(0,120);}
function sendJson(res,status,value){const body=Buffer.from(JSON.stringify(value));res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Content-Length':body.length,'Cache-Control':'no-store'});res.end(body);}
function newCode(){return crypto.randomBytes(4).toString('hex').toUpperCase();}
async function startServer(options={}){
 const serverId=crypto.randomUUID();
 const port=Number.isInteger(options.port)?options.port:Number(process.env.PORT)||47821;
 const clientDir=path.resolve(options.clientDir||path.join(__dirname,'..','client'));
 const rooms=new Map();
 function createRoom(code=newCode()){while(rooms.has(code))code=newCode();const room={code,clients:new Map(),createdAt:Date.now()};rooms.set(code,room);return room;}
 const defaultRoom=createRoom(options.accessCode||newCode());
 const {WebSocketServer,WebSocket}=require('ws');
 const send=(ws,payload)=>{if(ws.readyState===WebSocket.OPEN)ws.send(JSON.stringify(payload));};
 const peerSnapshot=room=>Array.from(room.clients.values()).map(c=>({id:c.id,name:c.name}));
 const roomSnapshot=room=>{
  const devices=Array.from(room.clients.values()).map(c=>({id:c.id,name:c.name,sha256:c.selection?c.selection.sha256:null,trackName:c.selection?c.selection.name:null,ready:!!(c.selection&&c.selection.ready)}));
  const selected=devices.filter(d=>d.sha256);
  const sameFile=devices.length>0&&selected.length===devices.length&&devices.every(d=>d.sha256===devices[0].sha256);
  const ready=devices.filter(d=>d.ready).length;
  return{type:'room_state',total:devices.length,ready,sameFile,allReady:sameFile&&ready===devices.length,track:sameFile?{sha256:devices[0].sha256,name:devices[0].trackName}:null,devices};
 };
 const broadcast=(room,payload)=>{for(const c of room.clients.values())send(c.ws,payload);};
 const broadcastPeers=room=>broadcast(room,{type:'peers',peers:peerSnapshot(room)});
 const broadcastRoomState=room=>broadcast(room,roomSnapshot(room));
 const server=http.createServer(async(req,res)=>{
  res.setHeader('Access-Control-Allow-Origin','*');res.setHeader('Access-Control-Allow-Methods','GET, POST, OPTIONS');res.setHeader('Access-Control-Allow-Headers','Content-Type');res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','no-referrer');
  if(req.method==='OPTIONS'){res.writeHead(204);return res.end();}
  let url;try{url=new URL(req.url,'http://syncwave.local');}catch(_){return sendJson(res,400,{error:'آدرس درخواست معتبر نیست.'});}
  if(req.method==='GET'&&url.pathname==='/api/health')return sendJson(res,200,{ok:true,name:'SyncWave',serverId,port:server.address()?server.address().port:port,addresses:localAddresses(),mode:'web'});
  if(req.method==='POST'&&url.pathname==='/api/rooms'){
   if(rooms.size>=500)return sendJson(res,429,{error:'در حال حاضر تعداد اتاق‌ها به حد مجاز رسیده است.'});
   const room=createRoom();return sendJson(res,201,{code:room.code,joinUrl:'/?room='+room.code});
  }
  if(url.pathname.startsWith('/api/'))return sendJson(res,404,{error:'مسیر API پیدا نشد.'});
  if(req.method!=='GET'&&req.method!=='HEAD')return sendJson(res,405,{error:'این روش درخواست پشتیبانی نمی‌شود.'});
  let requested;try{requested=decodeURIComponent(url.pathname);}catch(_){return sendJson(res,400,{error:'مسیر فایل معتبر نیست.'});}
  const relative=requested==='/'?'index.html':requested.replace(/^\/+/, '');
  const filePath=path.resolve(clientDir,relative);
  if(filePath!==clientDir&&!filePath.startsWith(clientDir+path.sep))return sendJson(res,403,{error:'دسترسی غیرمجاز.'});
  try{const stat=await fs.promises.stat(filePath);if(!stat.isFile())return sendJson(res,404,{error:'فایل پیدا نشد.'});res.writeHead(200,{'Content-Type':MIME[path.extname(filePath).toLowerCase()]||'application/octet-stream','Content-Length':stat.size,'Cache-Control':'no-cache'});if(req.method==='HEAD')return res.end();return fs.createReadStream(filePath).pipe(res);}catch(_){return sendJson(res,404,{error:'فایل پیدا نشد.'});}
 });
 const wss=new WebSocketServer({noServer:true,maxPayload:64*1024});
 server.on('upgrade',(req,socket,head)=>{
  let url;try{url=new URL(req.url,'http://syncwave.local');}catch(_){socket.destroy();return;}
  const code=String(url.searchParams.get('code')||'').toUpperCase();const room=rooms.get(code);
  if(url.pathname!=='/ws'||!room){socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');socket.destroy();return;}
  wss.handleUpgrade(req,socket,head,ws=>wss.emit('connection',ws,room));
 });
 wss.on('connection',(ws,room)=>{
  const client={id:crypto.randomUUID(),name:'دستگاه جدید',ws,selection:null};room.clients.set(client.id,client);
  send(ws,{type:'welcome',clientId:client.id,peers:peerSnapshot(room),roomState:roomSnapshot(room)});broadcastPeers(room);broadcastRoomState(room);
  ws.on('message',raw=>{
   let m;try{m=JSON.parse(raw.toString());}catch(_){return;}if(!m||typeof m.type!=='string')return;
   if(m.type==='hello'){client.name=String(m.name||'دستگاه').slice(0,40);broadcastPeers(room);broadcastRoomState(room);return;}
   if(m.type==='clock:ping'){const received=Date.now();send(ws,{type:'clock:pong',id:m.id,clientSentAt:m.clientSentAt,serverReceived:received,serverSent:Date.now()});return;}
   if(m.type==='track_clear'){client.selection=null;broadcastRoomState(room);return;}
   if(m.type==='track_select'){const hash=String(m.sha256||'').toLowerCase();if(!/^[a-f0-9]{64}$/.test(hash)){send(ws,{type:'selection_rejected',reason:'invalid_hash'});return;}const size=Number(m.size);client.selection={sha256:hash,name:safeName(m.name),size:Number.isSafeInteger(size)&&size>=0?size:0,ready:false,duration:0};broadcastRoomState(room);return;}
   if(m.type==='track_ready'){if(client.selection&&String(m.sha256||'').toLowerCase()===client.selection.sha256){const duration=Number(m.duration);client.selection.ready=true;client.selection.duration=Number.isFinite(duration)&&duration>0?duration:0;broadcastRoomState(room);}return;}
   if(m.type==='control'){
    if(m.action==='play'){const state=roomSnapshot(room);const mismatch=state.devices.length>0&&state.devices.every(d=>!!d.sha256)&&!state.sameFile;if(!state.allReady||!state.track||String(m.sha256||'').toLowerCase()!==state.track.sha256){send(ws,{type:'control_rejected',reason:mismatch?'track_mismatch':'not_ready',devices:state.devices.filter(d=>!d.ready||d.sha256!==state.track?.sha256).map(d=>d.name)});return;}broadcast(room,{type:'control',action:'play',sha256:state.track.sha256,position:Math.max(0,Number(m.position)||0),serverAt:Date.now()+4500});return;}
    if(m.action==='pause'||m.action==='stop')broadcast(room,{type:'control',action:m.action,sha256:m.sha256||null,position:Math.max(0,Number(m.position)||0),serverAt:Date.now()+700});
   }
  });
  ws.on('close',()=>{room.clients.delete(client.id);broadcastPeers(room);broadcastRoomState(room);if(room!==defaultRoom&&room.clients.size===0)room.emptyAt=Date.now();});ws.on('error',()=>{});
 });
 await new Promise((resolve,reject)=>{const onError=e=>{server.off('listening',onListening);reject(e);};const onListening=()=>{server.off('error',onError);resolve();};server.once('error',onError);server.once('listening',onListening);server.listen(port,'0.0.0.0');});
 const heartbeat=setInterval(()=>{for(const room of rooms.values())for(const c of room.clients.values())if(c.ws.readyState===WebSocket.OPEN)c.ws.ping();for(const [code,room] of rooms)if(room!==defaultRoom&&!room.clients.size&&Date.now()-(room.emptyAt||room.createdAt)>6*60*60*1000)rooms.delete(code);},25000);if(heartbeat.unref)heartbeat.unref();
 return{port:server.address().port,accessCode:defaultRoom.code,serverId,addresses:localAddresses(),close:async()=>{clearInterval(heartbeat);for(const room of rooms.values())for(const c of room.clients.values())c.ws.close(1001,'Server Closed');await new Promise(resolve=>wss.close(()=>resolve()));await new Promise(resolve=>server.close(()=>resolve()));}};
}
module.exports={startServer,localAddresses};
