'use strict';
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const crypto = require('node:crypto');
const { Transform } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const { WebSocketServer, WebSocket } = require('ws');

const MAX_FILE_BYTES = 200 * 1024 * 1024;
const MIME = { '.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.json':'application/json; charset=utf-8','.webmanifest':'application/manifest+json; charset=utf-8','.svg':'image/svg+xml' };
function localAddresses(){const a=[];for(const list of Object.values(os.networkInterfaces()))for(const item of list||[])if(item&&item.family==='IPv4'&&!item.internal)a.push(item.address);return Array.from(new Set(a)).sort();}
function safeName(value){const n=path.basename(String(value||'music')).replace(/[^\p{L}\p{N} ._()\-]/gu,'_').trim();return (n||'music').slice(0,120);}
function sendJson(res,status,value){const body=Buffer.from(JSON.stringify(value));res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Content-Length':body.length,'Cache-Control':'no-store'});res.end(body);}

async function startServer(options={}){
  const port=Number.isInteger(options.port)?options.port:47821;
  const clientDir=path.resolve(options.clientDir||path.join(__dirname,'..','client'));
  const dataDir=path.resolve(options.dataDir||path.join(os.homedir(),'.syncwave','tracks'));
  const metadataPath=path.join(dataDir,'tracks.json');
  const accessCode=options.accessCode||crypto.randomBytes(4).toString('hex').toUpperCase();
  const serverId=crypto.randomUUID();
  await fsp.mkdir(dataDir,{recursive:true});
  const tracks=new Map();
  try{const saved=JSON.parse(await fsp.readFile(metadataPath,'utf8'));for(const item of saved){if(!item||!/^[0-9a-f-]{36}$/i.test(item.id||''))continue;const filePath=path.join(dataDir,item.id+'.bin');try{await fsp.access(filePath);tracks.set(item.id,{...item,filePath});}catch(_){}}}catch(_){}
  const clients=new Map();
  const wss=new WebSocketServer({noServer:true,maxPayload:64*1024});
  const publicTrack=t=>({id:t.id,name:t.name,mime:t.mime,size:t.size,sha256:t.sha256,createdAt:t.createdAt});
  const trackList=()=>Array.from(tracks.values()).sort((a,b)=>a.createdAt.localeCompare(b.createdAt)).map(publicTrack);
  const send=(ws,payload)=>{if(ws.readyState===WebSocket.OPEN)ws.send(JSON.stringify(payload));};
  const broadcast=payload=>{for(const c of clients.values())send(c.ws,payload);};
  const peerSnapshot=()=>Array.from(clients.values()).map(c=>({id:c.id,name:c.name}));
  const broadcastPeers=()=>broadcast({type:'peers',peers:peerSnapshot()});
  const sendReadiness=trackId=>{const total=clients.size;const ready=Array.from(clients.values()).filter(c=>c.readyTracks.has(trackId)).length;broadcast({type:'readiness',trackId,ready,total,allReady:total>0&&ready===total});};
  const saveMetadata=async()=>{const rows=Array.from(tracks.values()).map(({filePath,...item})=>item);const tmp=metadataPath+'.tmp';await fsp.writeFile(tmp,JSON.stringify(rows,null,2),'utf8');await fsp.rename(tmp,metadataPath);};
  const server=http.createServer(async(req,res)=>{
    res.setHeader('Access-Control-Allow-Origin','*');res.setHeader('Access-Control-Allow-Methods','GET, POST, OPTIONS');res.setHeader('Access-Control-Allow-Headers','Content-Type, X-SyncWave-Code');res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','no-referrer');
    if(req.method==='OPTIONS'){res.writeHead(204);return res.end();}
    let url;try{url=new URL(req.url,'http://syncwave.local');}catch(_){return sendJson(res,400,{error:'آدرس درخواست معتبر نیست.'});}
    if(req.method==='GET'&&url.pathname==='/api/health')return sendJson(res,200,{ok:true,name:'SyncWave',serverId,port:server.address()?server.address().port:port,addresses:localAddresses()});
    if(url.pathname.startsWith('/api/')){
      const provided=Buffer.from(String(req.headers['x-syncwave-code']||''));const expected=Buffer.from(accessCode);const authorized=provided.length===expected.length&&crypto.timingSafeEqual(provided,expected);
      if(!authorized)return sendJson(res,401,{error:'کد اتاق نادرست است.'});
      if(req.method==='GET'&&url.pathname==='/api/tracks')return sendJson(res,200,{tracks:trackList()});
      if(req.method==='GET'&&url.pathname.startsWith('/api/tracks/')){const t=tracks.get(url.pathname.slice('/api/tracks/'.length));if(!t)return sendJson(res,404,{error:'فایل پیدا نشد.'});res.writeHead(200,{'Content-Type':t.mime,'Content-Length':t.size,'Content-Disposition':"inline; filename*=UTF-8''"+encodeURIComponent(t.name),'Cache-Control':'no-store'});const stream=fs.createReadStream(t.filePath);stream.on('error',()=>{if(!res.headersSent)sendJson(res,500,{error:'خواندن فایل ناموفق بود.'});else res.destroy();});return stream.pipe(res);}
      if(req.method==='POST'&&url.pathname==='/api/tracks'){
        const name=safeName(url.searchParams.get('name'));const mime=String(url.searchParams.get('mime')||'audio/mpeg').slice(0,100);const expectedSize=Number(url.searchParams.get('size'));
        if(!Number.isSafeInteger(expectedSize)||expectedSize<1||expectedSize>MAX_FILE_BYTES)return sendJson(res,413,{error:'حجم فایل باید کمتر از ۲۰۰ مگابایت باشد.'});
        if(!mime.startsWith('audio/'))return sendJson(res,415,{error:'فقط فایل صوتی پذیرفته می‌شود.'});
        const id=crypto.randomUUID();const filePath=path.join(dataDir,id+'.bin');const hash=crypto.createHash('sha256');let received=0;
        const meter=new Transform({transform(chunk,encoding,callback){received+=chunk.length;if(received>expectedSize||received>MAX_FILE_BYTES)return callback(new Error('حجم دریافت‌شده بیشتر از مقدار اعلام‌شده است.'));hash.update(chunk);callback(null,chunk);}});
        try{await pipeline(req,meter,fs.createWriteStream(filePath,{flags:'wx'}));if(received!==expectedSize)throw new Error('اندازه فایل دریافتی با اندازه اعلام‌شده برابر نیست.');const track={id,name,mime,size:received,sha256:hash.digest('hex'),createdAt:new Date().toISOString(),filePath};tracks.set(id,track);await saveMetadata();const item=publicTrack(track);broadcast({type:'track_added',track:item});return sendJson(res,201,{track:item});}
        catch(error){tracks.delete(id);await fsp.unlink(filePath).catch(()=>{});if(!res.destroyed)return sendJson(res,400,{error:error.message||'انتقال فایل ناموفق بود.'});return;}
      }
      return sendJson(res,404,{error:'مسیر API پیدا نشد.'});
    }
    if(req.method!=='GET'&&req.method!=='HEAD')return sendJson(res,405,{error:'این روش درخواست پشتیبانی نمی‌شود.'});
    let requested;try{requested=decodeURIComponent(url.pathname);}catch(_){return sendJson(res,400,{error:'مسیر فایل معتبر نیست.'});}
    const relative=requested==='/'?'index.html':requested.replace(/^\/+/, '');const filePath=path.resolve(clientDir,relative);
    if(filePath!==clientDir&&!filePath.startsWith(clientDir+path.sep))return sendJson(res,403,{error:'دسترسی غیرمجاز.'});
    try{const stat=await fsp.stat(filePath);if(!stat.isFile())return sendJson(res,404,{error:'فایل پیدا نشد.'});res.writeHead(200,{'Content-Type':MIME[path.extname(filePath).toLowerCase()]||'application/octet-stream','Content-Length':stat.size,'Cache-Control':'no-cache'});if(req.method==='HEAD')return res.end();return fs.createReadStream(filePath).pipe(res);}catch(_){return sendJson(res,404,{error:'فایل پیدا نشد.'});}
  });
  server.on('upgrade',(req,socket,head)=>{let url;try{url=new URL(req.url,'http://syncwave.local');}catch(_){socket.destroy();return;}if(url.pathname!=='/ws'||url.searchParams.get('code')!==accessCode){socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');socket.destroy();return;}wss.handleUpgrade(req,socket,head,ws=>wss.emit('connection',ws,req));});
  wss.on('connection',ws=>{
    const client={id:crypto.randomUUID(),name:'دستگاه جدید',ws,readyTracks:new Set()};clients.set(client.id,client);
    send(ws,{type:'welcome',clientId:client.id,serverNow:Date.now(),tracks:trackList(),peers:peerSnapshot()});broadcastPeers();for(const t of tracks.values())sendReadiness(t.id);
    ws.on('message',raw=>{let m;try{m=JSON.parse(raw.toString());}catch(_){return;}if(!m||typeof m.type!=='string')return;
      if(m.type==='hello'){client.name=String(m.name||'دستگاه').slice(0,40);broadcastPeers();return;}
      if(m.type==='clock:ping'){const received=Date.now();send(ws,{type:'clock:pong',id:m.id,clientSentAt:m.clientSentAt,serverReceived:received,serverSent:Date.now()});return;}
      if(m.type==='ready'){if(tracks.has(m.trackId))client.readyTracks.add(m.trackId);sendReadiness(m.trackId);return;}
      if(m.type==='control'){
        if(m.action==='play'){if(!tracks.has(m.trackId)){send(ws,{type:'control_rejected',reason:'track_missing'});return;}const pending=Array.from(clients.values()).filter(c=>!c.readyTracks.has(m.trackId)).map(c=>c.name);if(pending.length){send(ws,{type:'control_rejected',reason:'not_ready',devices:pending});return;}broadcast({type:'control',action:'play',trackId:m.trackId,position:Math.max(0,Number(m.position)||0),serverAt:Date.now()+5500});return;}
        if(m.action==='pause'||m.action==='stop')broadcast({type:'control',action:m.action,trackId:m.trackId||null,position:Math.max(0,Number(m.position)||0),serverAt:Date.now()+700});
      }
    });
    ws.on('close',()=>{clients.delete(client.id);broadcastPeers();for(const t of tracks.values())sendReadiness(t.id);});ws.on('error',()=>{});
  });
  await new Promise((resolve,reject)=>{const onError=e=>{server.off('listening',onListening);reject(e);};const onListening=()=>{server.off('error',onError);resolve();};server.once('error',onError);server.once('listening',onListening);server.listen(port,'0.0.0.0');});
  const heartbeat=setInterval(()=>{for(const c of clients.values())if(c.ws.readyState===WebSocket.OPEN)c.ws.ping();},25000);if(heartbeat.unref)heartbeat.unref();
  return {port:server.address().port,accessCode,serverId,addresses:localAddresses(),close:async()=>{clearInterval(heartbeat);for(const c of clients.values())c.ws.close(1001,'Server closed');await new Promise(resolve=>wss.close(()=>resolve()));await new Promise(resolve=>server.close(()=>resolve()));}};
}
module.exports={startServer,localAddresses,MAX_FILE_BYTES};