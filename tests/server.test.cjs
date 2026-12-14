'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const WebSocket=require('ws');
const {startServer}=require('../server/server.cjs');
test('local server stores, verifies and serves an audio file',async()=>{
  const dataDir=await fs.mkdtemp(path.join(os.tmpdir(),'syncwave-test-'));
  const service=await startServer({port:0,dataDir});
  const base='http://127.0.0.1:'+service.port;
  const headers={'X-SyncWave-Code':service.accessCode};
  try{
    const health=await fetch(base+'/api/health');
    assert.equal(health.status,200);
    assert.equal((await health.json()).ok,true);
    const bytes=Buffer.from('fake-audio-data-for-test');
    const query=new URLSearchParams({name:'test.mp3',mime:'audio/mpeg',size:String(bytes.length)});
    const upload=await fetch(base+'/api/tracks?'+query.toString(),{method:'POST',headers,body:bytes});
    assert.equal(upload.status,201);
    const result=await upload.json();
    assert.equal(result.track.size,bytes.length);
    assert.equal(result.track.sha256.length,64);
    const download=await fetch(base+'/api/tracks/'+result.track.id,{headers});
    assert.equal(download.status,200);
    assert.deepEqual(Buffer.from(await download.arrayBuffer()),bytes);
    const denied=await fetch(base+'/api/tracks');
    assert.equal(denied.status,401);
    const ws=new WebSocket('ws://127.0.0.1:'+service.port+'/ws?code='+service.accessCode);
    const welcome=await new Promise((resolve,reject)=>{ws.once('message',data=>resolve(JSON.parse(data.toString())));ws.once('error',reject);});
    assert.equal(welcome.type,'welcome');
    assert.equal(welcome.tracks.length,1);
    ws.close();
  }finally{await service.close();await fs.rm(dataDir,{recursive:true,force:true});}
});