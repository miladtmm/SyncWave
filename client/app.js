'use strict';
const $ = id => document.getElementById(id);
const state = { base:'', code:'', socket:null, clientId:null, peers:[], localTrack:null, selectionVersion:0, roomState:null, clockOffset:0, clockSamples:[], audioContext:null, activeSource:null, isPlaying:false, playbackPosition:0, playStartedAt:0, clockTimer:null };
const isDesktopHost = location.hostname === '127.0.0.1' || location.hostname === 'localhost';
const isHostedWeb = !isDesktopHost;
const queryParams = new URLSearchParams(location.search);\nconst accessFromUrl = queryParams.get('room') || queryParams.get('access');
const AudioContextClass = window.AudioContext || window.webkitAudioContext;
function status(text){ $('status').textContent = text; }
function normalizeBase(value){ let raw=String(value||'').trim(); if(!raw)throw new Error('نشانی میزبان را وارد کن.'); if(!/^https?:\/\//i.test(raw))raw='http://'+raw; const url=new URL(raw); if(url.protocol!=='http:'&&url.protocol!=='https:')throw new Error('نشانی باید با http یا https باشد.'); return url.origin; }
function send(message){ if(state.socket&&state.socket.readyState===WebSocket.OPEN)state.socket.send(JSON.stringify(message)); }
async function ensureAudioContext(){ if(!AudioContextClass)throw new Error('مرورگر این دستگاه از پخش صوت پشتیبانی نمی‌کند.'); if(!state.audioContext)state.audioContext=new AudioContextClass(); if(state.audioContext.state!=='running')await state.audioContext.resume(); return state.audioContext; }
function setConnected(connected){ $('connectionBadge').textContent=connected?'متصل به اتاق':'قطع از اتاق'; $('connectionBadge').classList.toggle('success',connected); $('connectButton').disabled=connected; $('disconnectButton').disabled=!connected; renderPlaybackButtons(); }
function renderHost(info){ if(!isDesktopHost||!state.code)return; $('hostPanel').classList.remove('hidden'); $('hostCode').textContent=state.code; const root=$('hostAddresses'); root.replaceChildren(); const addresses=(info.addresses||[]).map(ip=>'http://'+ip+':'+info.port); if(!addresses.length)addresses.push('نشانی شبکه پیدا نشد؛ اتصال Wi-Fi را بررسی کن.'); for(const address of addresses){const row=document.createElement('div');row.className='address-row';const code=document.createElement('code');code.textContent=address;const button=document.createElement('button');button.className='button secondary';button.textContent='کپی';button.addEventListener('click',()=>navigator.clipboard.writeText(address).then(()=>status('نشانی میزبان کپی شد.')).catch(()=>status('نشانی را دستی کپی کن: '+address)));row.append(code,button);root.append(row);} }
function renderPeers(){const root=$('peers');root.replaceChildren();$('deviceCount').textContent=state.peers.length+' دستگاه';if(!state.peers.length){root.className='empty';root.textContent='هنوز دستگاهی متصل نشده است.';return;}root.className='';for(const peer of state.peers){const row=document.createElement('div');row.className='peer';const name=document.createElement('span');name.className='peer-name';name.textContent=peer.name||'دستگاه';const tag=document.createElement('span');tag.className='peer-meta';tag.textContent=peer.id===state.clientId?'این دستگاه':'متصل';row.append(name,tag);root.append(row);}}
function renderTracks(){const root=$('tracks');root.replaceChildren();const track=state.localTrack;if(!track){root.className='track-list empty';root.textContent='هنوز فایلی روی این دستگاه انتخاب نشده است.';$('currentTrack').textContent='آهنگی انتخاب نشده است.';renderReadiness();return;}root.className='track-list';const row=document.createElement('div');row.className='track-item selected';const text=document.createElement('span');const name=document.createElement('span');name.className='track-name';name.textContent=track.name;const meta=document.createElement('span');meta.className='track-meta';meta.textContent=track.error?'خطا در آماده‌سازی':(track.loading?'در حال بررسی و آماده‌سازی…':(track.ready?'آماده روی این دستگاه':'در انتظار آماده‌سازی'));text.append(name,meta);row.append(text);root.append(row);$('currentTrack').textContent=track.name;renderReadiness();renderPlaybackButtons();}
function renderReadiness(){const track=state.localTrack;const room=state.roomState;if(!track){$('readiness').textContent='فایلی انتخاب نشده';$('playbackStatus').textContent='همین فایل صوتی را جداگانه روی هر دستگاه انتخاب کن.';renderPlaybackButtons();return;}if(track.error){$('readiness').textContent='خطای فایل';$('playbackStatus').textContent=track.error;renderPlaybackButtons();return;}if(!track.ready){$('readiness').textContent=track.loading?'در حال آماده‌سازی':'آماده نیست';$('playbackStatus').textContent='فایل در همین دستگاه در حال بررسی و بارگذاری در حافظه است.';renderPlaybackButtons();return;}if(!room){$('readiness').textContent='منتظر اتصال';$('playbackStatus').textContent='فایل آماده است؛ برای هماهنگی به اتاق ویندوز متصل شو.';renderPlaybackButtons();return;}const selected=room.devices.filter(d=>!!d.sha256).length;const matching=room.devices.filter(d=>d.sha256===track.sha256).length;const ready=room.devices.filter(d=>d.sha256===track.sha256&&d.ready).length;if(!room.sameFile){$('readiness').textContent=selected<room.total?'انتظار انتخاب فایل':'فایل‌ها متفاوت‌اند';$('playbackStatus').textContent=selected<room.total?'همه اعضا باید فایل صوتی را روی دستگاه خود انتخاب کنند.':'محتوای فایل‌ها یکسان نیست؛ دقیقاً همان فایل را در همه دستگاه‌ها انتخاب کن.';}else if(!room.allReady){$('readiness').textContent=ready+' از '+room.total+' آماده';$('playbackStatus').textContent='فایل در دستگاه‌های دیگر در حال آماده‌سازی است.';}else{$('readiness').textContent=room.total+' از '+room.total+' آماده';$('playbackStatus').textContent='فایل همه دستگاه‌ها یکسان و آماده است؛ پخش هم‌زمان فعال شد.';}renderPlaybackButtons();}
function renderPlaybackButtons(){const connected=!!(state.socket&&state.socket.readyState===WebSocket.OPEN);const ready=!!(state.localTrack&&state.localTrack.ready&&!state.localTrack.error&&state.roomState&&state.roomState.allReady&&state.roomState.track&&state.roomState.track.sha256===state.localTrack.sha256);$('playButton').disabled=!(connected&&ready);$('pauseButton').disabled=!(connected&&state.isPlaying);$('stopButton').disabled=!connected;}
function updateClockStatus(){if(state.clockSamples.length<2){$('clockStatus').textContent='در حال همگام‌سازی ساعت';return;}const rtts=state.clockSamples.map(x=>x.rtt).sort((a,b)=>a-b);$('clockStatus').textContent='ساعت هماهنگ · RTT '+Math.round(rtts[0])+' ms';}
function handleClockPong(message){const received=Date.now();const rtt=received-Number(message.clientSentAt);const offset=((Number(message.serverReceived)+Number(message.serverSent))/2)-((Number(message.clientSentAt)+received)/2);if(!Number.isFinite(offset)||!Number.isFinite(rtt)||rtt<0)return;state.clockSamples.push({rtt,offset});if(state.clockSamples.length>9)state.clockSamples.shift();const best=state.clockSamples.slice().sort((a,b)=>a.rtt-b.rtt).slice(0,5).map(x=>x.offset).sort((a,b)=>a-b);state.clockOffset=best[Math.floor(best.length/2)]||0;updateClockStatus();}
function pingClock(){send({type:'clock:ping',id:Math.random().toString(36).slice(2),clientSentAt:Date.now()});}
async function sha256Hex(buffer){
  const bytes=new Uint8Array(buffer);
  if(window.crypto&&window.crypto.subtle){
    try{
      const digest=await window.crypto.subtle.digest('SHA-256',bytes);
      return Array.from(new Uint8Array(digest)).map(x=>x.toString(16).padStart(2,'0')).join('');
    }catch(_){}
  }
  if(!window.sha256||!window.sha256.Hash)throw new Error('موتور بررسی فایل بارگذاری نشده است؛ برنامه را یک بار ببند و دوباره باز کن.');
  const hasher=new window.sha256.Hash();
  const chunkSize=1024*1024;
  for(let offset=0;offset<bytes.length;offset+=chunkSize){
    hasher.update(bytes.subarray(offset,Math.min(offset+chunkSize,bytes.length)));
    const percent=Math.round(Math.min(99,(offset+chunkSize)/Math.max(1,bytes.length)*100));
    $('uploadStatus').textContent='در حال بررسی یکسان بودن فایل… '+percent+'٪';
    await new Promise(resolve=>setTimeout(resolve,0));
  }
  return Array.from(hasher.digest()).map(x=>x.toString(16).padStart(2,'0')).join('');
}
function sendLocalSelection(){const track=state.localTrack;if(!track||!track.sha256)return;send({type:'track_select',sha256:track.sha256,name:track.name,size:track.size});if(track.ready)send({type:'track_ready',sha256:track.sha256,duration:track.buffer?track.buffer.duration:0});}
async function prepareLocalFile(){const file=$('musicFile').files&&$('musicFile').files[0];if(!file)return;const version=++state.selectionVersion;if(state.socket)send({type:'track_clear'});state.localTrack={name:file.name,size:file.size,sha256:null,buffer:null,ready:false,loading:true,error:null};renderTracks();$('uploadStatus').textContent='در حال بررسی فایل روی همین دستگاه…';try{const context=await ensureAudioContext();const bytes=await file.arrayBuffer();if(version!==state.selectionVersion)return;const hash=await sha256Hex(bytes);if(version!==state.selectionVersion)return;const track=state.localTrack;track.sha256=hash;sendLocalSelection();renderTracks();const buffer=await context.decodeAudioData(bytes.slice(0));if(version!==state.selectionVersion)return;track.buffer=buffer;track.ready=true;track.loading=false;track.error=null;send({type:'track_ready',sha256:hash,duration:buffer.duration});$('uploadStatus').textContent='آهنگ روی این دستگاه آماده شد. همین فایل را در دستگاه‌های دیگر هم انتخاب کن.';renderTracks();}catch(error){if(version!==state.selectionVersion)return;const track=state.localTrack;if(track){track.loading=false;track.ready=false;track.error=error.message||'این فایل صوتی قابل پخش نیست.';}$('uploadStatus').textContent=track&&track.error?track.error:'آماده‌سازی فایل ناموفق بود.';renderTracks();}}
function targetContextTime(serverAt){const context=state.audioContext;const localTarget=Number(serverAt)-state.clockOffset;const delay=(localTarget-Date.now())/1000;const latency=Math.max(0,Number(context.outputLatency||context.baseLatency||0));return context.currentTime+Math.max(0.03,delay-latency);}
function positionAt(contextTime){if(!state.isPlaying)return state.playbackPosition;return Math.max(0,state.playbackPosition+Math.max(0,contextTime-state.playStartedAt));}
async function applyControl(message){const context=await ensureAudioContext();if(context.state!=='running')throw new Error('صدای این دستگاه فعال نیست؛ روی صفحه لمس کن، فایل را دوباره انتخاب کن و سپس پخش را تکرار کن.');if(message.action==='play'){const entry=state.localTrack;if(!entry||!entry.ready||entry.sha256!==message.sha256)throw new Error('فایل یکسان روی این دستگاه آماده نیست.');if(state.activeSource){try{state.activeSource.stop();}catch(_){}state.activeSource=null;}const when=targetContextTime(message.serverAt);const position=Math.min(Math.max(0,Number(message.position)||0),Math.max(0,entry.buffer.duration-0.01));const source=context.createBufferSource();source.buffer=entry.buffer;source.connect(context.destination);source.onended=()=>{if(state.activeSource===source&&state.isPlaying){state.activeSource=null;state.isPlaying=false;state.playbackPosition=0;renderPlaybackButtons();$('playbackStatus').textContent='پخش آهنگ به پایان رسید.';}};source.start(when,position);state.activeSource=source;state.playbackPosition=position;state.playStartedAt=when;state.isPlaying=true;$('playbackStatus').textContent='پخش برای زمان مشترک برنامه‌ریزی شد.';renderPlaybackButtons();return;}if(message.action==='pause'||message.action==='stop'){if(state.activeSource){const when=targetContextTime(message.serverAt);try{state.activeSource.stop(when);}catch(_){}state.activeSource=null;}state.isPlaying=false;state.playbackPosition=message.action==='stop'?0:Math.max(0,Number(message.position)||0);renderPlaybackButtons();$('playbackStatus').textContent=message.action==='pause'?'پخش گروهی مکث شد.':'پخش گروهی متوقف شد.';}}
async function connectToRoom(baseValue,codeValue){const base=normalizeBase(baseValue||location.origin);const code=String(codeValue||'').trim().toUpperCase();if(code.length!==8)throw new Error('کد اتاق باید ۸ حرف یا عدد باشد.');if(state.socket)disconnect();state.base=base;state.code=code;state.clockSamples=[];state.clockOffset=0;state.roomState=null;updateClockStatus();localStorage.setItem('syncwave.server',base);localStorage.setItem('syncwave.code',code);await ensureAudioContext();const healthResponse=await fetch(base+'/api/health');if(!healthResponse.ok)throw new Error('میزبان در دسترس نیست.');const health=await healthResponse.json();renderHost(health);const wsBase=base.replace(/^http:/,'ws:').replace(/^https:/,'wss:');const ws=new WebSocket(wsBase+'/ws?code='+encodeURIComponent(code));state.socket=ws;ws.addEventListener('open',()=>{setConnected(true);const name=$('deviceName').value.trim()||'دستگاه';send({type:'hello',name});pingClock();if(state.clockTimer)clearInterval(state.clockTimer);state.clockTimer=setInterval(pingClock,5000);status('به اتاق متصل شدی. فایل صوتی را روی همین دستگاه انتخاب کن.');});ws.addEventListener('message',event=>{let message;try{message=JSON.parse(event.data);}catch(_){return;}handleMessage(message);});ws.addEventListener('close',()=>{if(state.socket===ws){state.socket=null;setConnected(false);state.roomState=null;state.peers=[];renderPeers();renderReadiness();if(state.clockTimer)clearInterval(state.clockTimer);status('ارتباط با میزبان قطع شد.');}});ws.addEventListener('error',()=>status('اتصال به میزبان برقرار نشد؛ IP و کد اتاق را بررسی کن.'));}
function disconnect(){if(state.socket){const old=state.socket;state.socket=null;old.close();}if(state.clockTimer)clearInterval(state.clockTimer);state.peers=[];state.roomState=null;renderPeers();renderReadiness();setConnected(false);}
function handleMessage(message){if(message.type==='welcome'){state.clientId=message.clientId;state.peers=message.peers||[];state.roomState=message.roomState||null;renderPeers();renderReadiness();sendLocalSelection();pingClock();return;}if(message.type==='peers'){state.peers=message.peers||[];renderPeers();return;}if(message.type==='clock:pong'){handleClockPong(message);return;}if(message.type==='room_state'){state.roomState=message;renderReadiness();return;}if(message.type==='control_rejected'){status(message.reason==='not_ready'?'هنوز همه دستگاه‌ها فایل یکسان را آماده نکرده‌اند.':(message.reason==='track_mismatch'?'فایل‌های انتخاب‌شده در دستگاه‌ها یکسان نیستند.':'فرمان پخش پذیرفته نشد.'));return;}if(message.type==='selection_rejected'){status('اطلاعات فایل انتخاب‌شده معتبر نیست؛ دوباره فایل را انتخاب کن.');return;}if(message.type==='control'){applyControl(message).catch(error=>status(error.message||'اجرای فرمان پخش ناموفق بود.'));}}
function requestPause(){if(!state.audioContext)return;const context=state.audioContext;const targetContext=context.currentTime+0.7-Math.max(0,Number(context.outputLatency||context.baseLatency||0));const position=positionAt(targetContext);send({type:'control',action:'pause',sha256:state.localTrack?state.localTrack.sha256:null,position});}
function requestStop(){send({type:'control',action:'stop',sha256:state.localTrack?state.localTrack.sha256:null,position:0});}
async function requestPlay(){await ensureAudioContext();const track=state.localTrack;if(!track||!track.ready)return status('ابتدا فایل صوتی را انتخاب و آماده کن.');if(!state.roomState||!state.roomState.allReady)return status('هنوز همه دستگاه‌ها فایل یکسان را آماده نکرده‌اند. وضعیت اعضا را بررسی کن.');send({type:'control',action:'play',sha256:track.sha256,position:state.playbackPosition});status('فرمان پخش هم‌زمان به سرور ارسال شد.');}
function init(){
 const savedBase=localStorage.getItem('syncwave.server')||'';
 const savedCode=localStorage.getItem('syncwave.code')||'';
 $('serverAddress').value=isHostedWeb?location.origin:(savedBase||location.origin);
 $('accessCode').value=accessFromUrl||savedCode;
 $('deviceName').value=localStorage.getItem('syncwave.deviceName')||((/Android/i.test(navigator.userAgent))?'گوشی اندرویدی':'دستگاه من');
 $('deviceName').addEventListener('change',()=>localStorage.setItem('syncwave.deviceName',$('deviceName').value.trim()));
 $('connectButton').addEventListener('click',()=>connectToRoom($('serverAddress').value||location.origin,$('accessCode').value).catch(error=>status(error.message||'اتصال ناموفق بود.')));
 $('disconnectButton').addEventListener('click',disconnect);
 $('copyCode').addEventListener('click',()=>navigator.clipboard.writeText(state.code).then(()=>status('کد کپی شد.')).catch(()=>status('کد را دستی کپی کن.')));
 $('musicFile').addEventListener('change',()=>prepareLocalFile());
 $('playButton').addEventListener('click',()=>requestPlay().catch(error=>status(error.message||'شروع پخش ناموفق بود.')));
 $('pauseButton').addEventListener('click',requestPause);
 $('stopButton').addEventListener('click',requestStop);
 if(isHostedWeb){
  $('webRoomPanel').classList.remove('hidden');
  $('hostPanel').classList.add('hidden');
  $('serverAddress').classList.add('hidden');
  $('serverAddress').previousElementSibling.classList.add('hidden');
  if(accessFromUrl){
   $('webRoomResult').classList.remove('hidden');
   $('webRoomCode').textContent=accessFromUrl.toUpperCase();
   $('createRoomButton').textContent='ساخت اتاق دیگر';
  }
  $('createRoomButton').addEventListener('click',async()=>{
   try{
    $('createRoomButton').disabled=true;
    const response=await fetch('/api/rooms',{method:'POST'});
    if(!response.ok)throw new Error('ساخت اتاق ناموفق بود؛ دوباره تلاش کن.');
    const room=await response.json();
    $('accessCode').value=room.code;
    $('webRoomCode').textContent=room.code;
    $('webRoomResult').classList.remove('hidden');
    history.replaceState(null,'','/?room='+room.code);
    status('اتاق ساخته شد؛ در حال اتصال…');
    await connectToRoom(location.origin,room.code);
   }catch(error){status(error.message||'ساخت اتاق ناموفق بود.');}
   finally{$('createRoomButton').disabled=false;}
  });
  $('shareRoomButton').addEventListener('click',()=>{
   const code=$('accessCode').value.trim().toUpperCase();
   if(!code)return status('ابتدا اتاق بساز یا به اتاق وارد شو.');
   const link=location.origin+'/?room='+code;
   navigator.clipboard.writeText(link).then(()=>status('پیوند دعوت کپی شد.')).catch(()=>status('پیوند دعوت: '+link));
  });
 }else if(accessFromUrl){
  state.base=location.origin;state.code=accessFromUrl.toUpperCase();
  $('hostPanel').classList.remove('hidden');$('hostCode').textContent=state.code;
  fetch(location.origin+'/api/health').then(response=>response.json()).then(renderHost).catch(()=>{});
 }
 setConnected(false);
 if('serviceWorker' in navigator&&location.protocol!=='file:')navigator.serviceWorker.register('./sw.js').catch(()=>{});
}
document.addEventListener('DOMContentLoaded',init);
