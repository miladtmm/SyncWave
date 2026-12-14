'use strict';
const {startServer}=require('./server.cjs');
const port=Number(process.env.PORT)||10000;
const accessCode=String(process.env.SYNCWAVE_ROOM_CODE||'').trim().toUpperCase();
if(!/^[A-Z0-9]{8}$/.test(accessCode)){
  process.stderr.write('SYNCWAVE_ROOM_CODE must be an 8-character uppercase alphanumeric code.\\n');
  process.exit(1);
}
startServer({port,accessCode})
  .then(service=>process.stdout.write('SyncWave web service listening on port '+service.port+'\\n'))
  .catch(error=>{process.stderr.write((error&&error.stack)||String(error));process.exit(1);});
