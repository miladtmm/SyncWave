'use strict';
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');

const MIME = { '.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.json':'application/json; charset=utf-8','.webmanifest':'application/manifest+json; charset=utf-8','.svg':'image/svg+xml' };
function localAddresses(){const a=[];for(const list of Object.values(os.networkInterfaces()))for(const item of list||[])if(item&&item.family==='IPv4'&&!item.internal)a.push(item.address);return Array.from(new Set(a)).sort();}
function safeName(value){const n=path.basename(String(value||'music')).replace(/[^\p{L}\p{N} ._()\-]/gu,'_').trim();return (n||'music').slice(0,120);}
function sendJson(res,status,value){const body=Buffer.from(JSON.stringify(value));res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Content-Length':body.length,'Cache-Control':'no-store'});res.end(body);}

async function startServer(options={}){
  const port=Number.isInteger(options.port)?options.port:47821;
  const clientDir=path.resolve(options.clientDir||path.join(__dirname,'..','client'));
  const accessCode=options.accessCode||crypto.randomBytes(4).toString('hex').toUpperCase();
  const serverId=crypto.randomUUID();
  const clients=new Map();
  let wss;
  const send=(ws,payload)=>{if(ws.readyState===1)ws.send(JSON.stringify(payload));};
  const peerSnapshot=()=>Array.from(clients.values()).map(c=>({id:c.id,name:c.name}));
  const roomSnapshot=()=>{
    const devices=Array.from(clients.values()).map(c=>({id:c.id,name:c.name,sha256:c.selection?c.selection.sha256:null,trackName:c.selection?c.selection.name:null,ready:!!(c.selection&&c.selection.ready)}));
    const selected=devices.filter(d=>d.sha256);
    const sameFile=devices.length>0&&selected.length===devices.length&&devices.every(d=>d.sha256===devices[0].sha256);
    const ready=devices.filter(d=>d.ready).length;
    return {type:'room_state',total:devices.length,ready,sameFile,allReady:sameFile&&ready===devices.length,track:sameFile?{sha256:devices[0].sha256,name:devices[0].trackName}:null,devices};
  };
  const broadcast=payload=>{for(const c of clients.values())send(c.ws,payload);};
  const broadcastPeers=()=>broadcast({type:'peers',peers:peerSnapshot()});
  const broadcastRoomState=()=>broadcast(roomSnapshot());
  const server=http.createServer(async(req,res)=>{
    res.setHeader('Access-Control-Allow-Origin','*');res.setHeader('Access-Control-Allow-Methods','GET, OPTIONS');res.setHeader('Access-Control-Allow-Headers','Content-Type, X-SyncWave-Code');res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','no-referrer');
    if(req.method==='OPTIONS'){res.writeHead(204);return res.end();}
    let url;try{url=new URL(req.url,'http://syncwave.local');}catch(_){return sendJson(res,400,{error:'آدرس درخواست معتبر نیست.'});}
    if(req.method==='GET'&&url.pathname==='/api/health')return sendJson(res,200,{ok:true,name:'SyncWave',serverId,port:server.address()?server.address().port:port,addresses:localAddresses()});
    if(url.pathname.startsWith('/api/'))return sendJson(res,404,{error:'این API در نسخه پخش محلی وجود ندارد.'});
    if(req.method!=='GET'&&req.method!=='HEAD')return sendJson(res,405,{error:'این روش درخواست پشتیبانی نمی‌شود.'});
    let requested;try{requested=decodeURIComponent(url.pathname);}catch(_){return sendJson(res,400,{error:'مسیر فایل معتبر نیست.'});}
    const relative=requested==='/'?'index.html':requested.replace(/^\/+/, '');
    const filePath=path.resolve(clientDir,relative);
    if(filePath!==clientDir&&!filePath.startsWith(clientDir+path.sep))return sendJson(res,403,{error:'دسترسی غیرمجاز.'});
    try{const stat=await fs.promises.stat(filePath);if(!stat.isFile())return sendJson(res,404,{error:'فایل پیدا نشد.'});res.writeHead(200,{'Content-Type':MIME[path.extname(filePath).toLowerCase()]||'application/octet-stream','Content-Length':stat.size,'Cache-Control':'no-cache'});if(req.method==='HEAD')return res.end();return fs.createReadStream(filePath).pipe(res);}catch(_){return sendJson(res,404,{error:'فایل پیدا نشد.'});}
  });
  const {WebSocketServer,WebSocket}=require('ws');
  wss=new WebSocketServer({noServer:true,maxPayload:64*1024});
  server.on('upgrade',(req,socket,head)=>{let url;try{url=new URL(req.url,'http://syncwave.local');}catch(_){socket.destroy();return;}if(url.pathname!=='/ws'||url.searchParams.get('code')!==accessCode){socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');socket.destroy();return;}wss.handleUpgrade(req,socket,head,ws=>wss.emit('connection',ws,req));});
  wss.on('connection',ws=>{
    const client={id:crypto.randomUUID(),name:'دستگاه جدید',ws,selection:null};clients.set(client.id,client);
    send(ws,{type:'welcome',clientId:client.id,peers:peerSnapshot(),roomState:roomSnapshot()});broadcastPeers();broadcastRoomState();
    ws.on('message',raw=>{
      let m;try{m=JSON.parse(raw.toString());}catch(_){return;}if(!m||typeof m.type!=='string')return;
      if(m.type==='hello'){client.name=String(m.name||'دستگاه').slice(0,40);broadcastPeers();broadcastRoomState();return;}
      if(m.type==='clock:ping'){const received=Date.now();send(ws,{type:'clock:pong',id:m.id,clientSentAt:m.clientSentAt,serverReceived:received,serverSent:Date.now()});return;}
      if(m.type==='track_clear'){client.selection=null;broadcastRoomState();return;}
      if(m.type==='track_select'){
        const hash=String(m.sha256||'').toLowerCase();
        if(!/^[a-f0-9]{64}$/.test(hash)){send(ws,{type:'selection_rejected',reason:'invalid_hash'});return;}
        const size=Number(m.size);
        client.selection={sha256:hash,name:safeName(m.name),size:Number.isSafeInteger(size)&&size>=0?size:0,ready:false,duration:0};
        broadcastRoomState();return;
      }
      if(m.type==='track_ready'){
        if(client.selection&&String(m.sha256||'').toLowerCase()===client.selection.sha256){
          const duration=Number(m.duration);
          client.selection.ready=true;client.selection.duration=Number.isFinite(duration)&&duration>0?duration:0;
          broadcastRoomState();
        }
        return;
      }
      if(m.type==='control'){
        if(m.action==='play'){
          const room=roomSnapshot();
          const mismatch=room.devices.every(d=>!!d.sha256)&&!room.sameFile;
          if(!room.allReady||!room.track||String(m.sha256||'').toLowerCase()!==room.track.sha256){
            send(ws,{type:'control_rejected',reason:mismatch?'track_mismatch':'not_ready',devices:room.devices.filter(d=>!d.ready||d.sha256!==room.track?.sha256).map(d=>d.name)});return;
          }
          broadcast({type:'control',action:'play',sha256:room.track.sha256,position:Math.max(0,Number(m.position)||0),serverAt:Date.now()+5500});return;
        }
        if(m.action==='pause'||m.action==='stop')broadcast({type:'control',action:m.action,sha256:m.sha256||null,position:Math.max(0,Number(m.position)||0),serverAt:Date.now()+700});
      }
    });
    ws.on('close',()=>{clients.delete(client.id);broadcastPeers();broadcastRoomState();});ws.on('error',()=>{});
  });
  await new Promise((resolve,reject)=>{const onError=e=>{server.off('listening',onListening);reject(e);};const onListening=()=>{server.off('error',onError);resolve();};server.once('error',onError);server.once('listening',onListening);server.listen(port,'0.0.0.0');});
  const heartbeat=setInterval(()=>{for(const c of clients.values())if(c.ws.readyState===WebSocket.OPEN)c.ws.ping();},25000);if(heartbeat.unref)heartbeat.unref();
  return {port:server.address().port,accessCode,serverId,addresses:localAddresses(),close:async()=>{clearInterval(heartbeat);for(const c of clients.values())c.ws.close(1001,'Server Closed');await new Promise(resolve=>wss.close(()=>resolve()));await new Promise(resolve=>server.close(()=>resolve()));}};
}
module.exports={startServer,localAddresses};
