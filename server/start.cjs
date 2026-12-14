'use strict';
const {startServer}=require('./server.cjs');
startServer({port:Number(process.env.PORT)||47821}).then(service=>{console.log('SyncWave web server listening on '+service.port);}).catch(error=>{console.error(error);process.exit(1);});
