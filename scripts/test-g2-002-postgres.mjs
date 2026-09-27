import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {SOURCE_ONLY_SERVER_IDENTITY_REQUIRED, requireIndependentServerIdentity, verifyRunningNodeIdentity} from '../product-os/tenant/postgres-resolvers.mjs';

const FORBIDDEN_ENV = ['PGHOST','PGPORT','PGDATABASE','PGUSER','PGPASSWORD','PGSERVICE','DATABASE_URL','SUPABASE_URL','NODE_OPTIONS','NODE_PATH','LD_PRELOAD','DYLD_INSERT_LIBRARIES'];
const u32 = (buffer,offset)=>buffer.readUInt32BE(offset);

export function parseBackendFrames(input) {
  if (!Buffer.isBuffer(input) || input.length > 1024 * 1024) throw Error('PG_PROTOCOL_BOUNDS');
  const frames=[]; let offset=0;
  while(offset<input.length){
    if(input.length-offset<5) throw Error('PG_PROTOCOL_EOF');
    const type=String.fromCharCode(input[offset++]); const length=u32(input,offset); offset+=4;
    if(length<4||length>262144||offset+length-4>input.length) throw Error('PG_PROTOCOL_LENGTH');
    const payload=input.subarray(offset,offset+length-4); offset+=length-4;
    if(type==='R'){
      if(payload.length<4) throw Error('PG_AUTH_LENGTH');
      const code=u32(payload,0);
      if(![0,3,5,10,11,12].includes(code)) throw Error('PG_AUTH_UNEXPECTED');
      if(code===5&&payload.length!==8) throw Error('PG_MD5_LENGTH');
      if(code===10&&!payload.subarray(4).includes(0)) throw Error('PG_SASL_LIST');
      frames.push({type,auth:code});
    } else if(['S','K','Z','T','D','C','E','N'].includes(type)) {
      if(type==='Z'&&(payload.length!==1||!Buffer.from('ITE').includes(payload[0]))) throw Error('PG_READY');
      if(type==='K'&&payload.length!==8) throw Error('PG_BACKEND_KEY');
      frames.push({type,bytes:payload.length});
    } else throw Error('PG_MESSAGE_UNEXPECTED');
  }
  return frames;
}

function frame(type,payload){const head=Buffer.alloc(5);head[0]=type.charCodeAt(0);head.writeUInt32BE(payload.length+4,1);return Buffer.concat([head,payload]);}
function auth(code,extra=Buffer.alloc(0)){const p=Buffer.alloc(4);p.writeUInt32BE(code);return frame('R',Buffer.concat([p,extra]));}

function selfTest(){
  const corpus=Buffer.concat([
    auth(0),auth(3),auth(5,Buffer.from([1,2,3,4])),auth(10,Buffer.from('SCRAM-SHA-256\0\0')),
    frame('S',Buffer.from('server_version\0'+'16\0')),frame('N',Buffer.from('SNOTICE\0\0')),
    frame('K',Buffer.alloc(8)),frame('T',Buffer.from([0,0])),frame('D',Buffer.from([0,0])),
    frame('C',Buffer.from('SELECT 1\0')),frame('Z',Buffer.from('I'))
  ]);
  const parsed=parseBackendFrames(corpus);assert.equal(parsed.length,11);
  for(const bad of [Buffer.from([82,0,0]),frame('R',Buffer.alloc(3)),auth(99),Buffer.concat([Buffer.from('R'),Buffer.from([0,0,0,3])])]) assert.throws(()=>parseBackendFrames(bad));
  const secret='g2-secret-'+crypto.randomBytes(8).toString('hex');
  const fake={host:'127.0.0.1',port:5432,nonce:crypto.randomBytes(16).toString('hex'),rows:[['postgres','16','1234','1']],password:secret};
  assert.throws(()=>requireIndependentServerIdentity(fake),error=>error.code===SOURCE_ONLY_SERVER_IDENTITY_REQUIRED);
  assert(!JSON.stringify(parsed).includes(secret));
  return {startup:1,auth:4,status:7,invalid:4,fake_servers_rejected:1,sockets_started:0,databases_started:0};
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if(process.argv.length!==2||FORBIDDEN_ENV.some(key=>Object.hasOwn(process.env,key))){
    process.stderr.write(`${SOURCE_ONLY_SERVER_IDENTITY_REQUIRED}\n`);process.exit(78);
  }
  verifyRunningNodeIdentity();
  const result=selfTest();
  process.stdout.write(`${JSON.stringify({source_only:true,...result})}\n`);
  process.stderr.write(`${SOURCE_ONLY_SERVER_IDENTITY_REQUIRED}\n`);
  process.exit(78);
}
