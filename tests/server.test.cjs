'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const WebSocket=require('ws');
const {startServer}=require('../server/server.cjs');

function waitForMessage(ws,predicate,timeout=3000){return new Promise((resolve,reject)=>{const timer=setTimeout(()=>{ws.off('message',onMessage);reject(new Error('Timed out waiting for WebSocket message'));},timeout);const onMessage=(raw)=>{let value;try{value=JSON.parse(raw.toString());}catch(_){return;}if(predicate(value)){clearTimeout(timer);ws.off('message',onMessage);resolve(value);}};ws.on('message',onMessage);});}
async function openClient(base,code){const ws=new WebSocket(base.replace(/^http/,'ws')+'/ws?code='+code);const welcome=await waitForMessage(ws,m=>m.type==='welcome');return {ws,welcome};}

test('server advertises health and no longer accepts audio uploads',async()=>{
  const service=await startServer({port:0});
  const base='http://127.0.0.1:'+service.port;
  try{
    const health=await fetch(base+'/api/health');
    assert.equal(health.status,200);
    assert.equal((await health.json()).ok,true);
    const removedUpload=await fetch(base+'/api/tracks',{method:'POST',headers:{'X-SyncWave-Code':service.accessCode}});
    assert.equal(removedUpload.status,404);
  }finally{await service.close();}
});

test('room blocks playback until every device has the same local audio file ready',async()=>{
  const service=await startServer({port:0});
  const base='http://127.0.0.1:'+service.port;
  const a=await openClient(base,service.accessCode);
  let b;
  try{
    assert.equal(a.welcome.roomState.total,1);
    a.ws.send(JSON.stringify({type:'hello',name:'Laptop'}));
    const aReady=waitForMessage(a.ws,m=>m.type==='room_state'&&m.allReady);
    a.ws.send(JSON.stringify({type:'track_select',sha256:'a'.repeat(64),name:'song.mp3',size:1234}));
    a.ws.send(JSON.stringify({type:'track_ready',sha256:'a'.repeat(64),duration:180}));
    await aReady;
    const waitTwo=waitForMessage(a.ws,m=>m.type==='room_state'&&m.total===2);
    b=await openClient(base,service.accessCode);
    await waitTwo;
    const blockedPromise=waitForMessage(a.ws,m=>m.type==='control_rejected');
    a.ws.send(JSON.stringify({type:'control',action:'play',sha256:'a'.repeat(64),position:0}));
    assert.equal((await blockedPromise).reason,'not_ready');
    const mismatch=waitForMessage(a.ws,m=>m.type==='room_state'&&m.total===2&&!m.sameFile);
    b.ws.send(JSON.stringify({type:'track_select',sha256:'b'.repeat(64),name:'song-other.mp3',size:1234}));
    await mismatch;
    b.ws.send(JSON.stringify({type:'track_ready',sha256:'b'.repeat(64),duration:180}));
    const mismatchRejected=waitForMessage(a.ws,m=>m.type==='control_rejected');
    a.ws.send(JSON.stringify({type:'control',action:'play',sha256:'a'.repeat(64),position:0}));
    assert.equal((await mismatchRejected).reason,'track_mismatch');
    const allReady=waitForMessage(a.ws,m=>m.type==='room_state'&&m.allReady);
    b.ws.send(JSON.stringify({type:'track_select',sha256:'a'.repeat(64),name:'song.mp3',size:1234}));
    b.ws.send(JSON.stringify({type:'track_ready',sha256:'a'.repeat(64),duration:180}));
    await allReady;
    const scheduled=waitForMessage(b.ws,m=>m.type==='control'&&m.action==='play');
    a.ws.send(JSON.stringify({type:'control',action:'play',sha256:'a'.repeat(64),position:0}));
    const command=await scheduled;
    assert.equal(command.sha256,'a'.repeat(64));
    assert.ok(command.serverAt>Date.now());
  }finally{
    a.ws.close();
    if(b)b.ws.close();
    await service.close();
  }
});

test('play command is broadcast to every ready participant, including its sender',async()=>{
  const service=await startServer({port:0});
  const base='http://127.0.0.1:'+service.port;
  const a=await openClient(base,service.accessCode);
  let b;
  try{
    b=await openClient(base,service.accessCode);
    for(const ws of [a.ws,b.ws]){
      ws.send(JSON.stringify({type:'track_select',sha256:'c'.repeat(64),name:'same.mp3',size:9876}));
      ws.send(JSON.stringify({type:'track_ready',sha256:'c'.repeat(64),duration:120}));
    }
    await Promise.all([
      waitForMessage(a.ws,m=>m.type==='room_state'&&m.allReady),
      waitForMessage(b.ws,m=>m.type==='room_state'&&m.allReady)
    ]);
    const receivedA=waitForMessage(a.ws,m=>m.type==='control'&&m.action==='play');
    const receivedB=waitForMessage(b.ws,m=>m.type==='control'&&m.action==='play');
    a.ws.send(JSON.stringify({type:'control',action:'play',sha256:'c'.repeat(64),position:0}));
    const [commandA,commandB]=await Promise.all([receivedA,receivedB]);
    assert.equal(commandA.serverAt,commandB.serverAt);
    assert.equal(commandA.sha256,commandB.sha256);
  }finally{
    a.ws.close();
    if(b)b.ws.close();
    await service.close();
  }
});
