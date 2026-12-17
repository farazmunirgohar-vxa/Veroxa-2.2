import {spawn} from 'node:child_process';
import {createWriteStream} from 'node:fs';
const log=createWriteStream('evidence/local-runtime-r3-same-process.log');
const child=spawn('npm',['run','start:worker','--','--port','8791'],{cwd:process.cwd(),env:{...process.env,XDG_CONFIG_HOME:process.cwd()+'/.sites-runtime/config'},stdio:['ignore','pipe','pipe'],detached:true});
try{
 await new Promise((resolve,reject)=>{let seen='';const timer=setTimeout(()=>reject(Error('Local runtime readiness timeout')),30000);const output=chunk=>{log.write(chunk);seen+=chunk;if(seen.includes('Ready on http://127.0.0.1:8791')){clearTimeout(timer);resolve()}};child.stdout.on('data',output);child.stderr.on('data',output);child.once('exit',code=>{clearTimeout(timer);reject(Error('Local runtime exited '+code))})});
 await import('./local-runtime-smoke.mjs');
}finally{try{process.kill(-child.pid,'SIGTERM')}catch{}log.end()}
