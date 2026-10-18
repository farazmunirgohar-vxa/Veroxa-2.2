// In-process regression adapter: execute only the installed native chokidar/readdirp
// section and Wrangler's actual no-bundle watch construction, never its CLI.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import fs from 'node:fs';
import fsPromises from 'node:fs/promises';
import path from 'node:path';
import events from 'node:events';
import Stream from 'node:stream';
import os from 'node:os';
import vm from 'node:vm';
import {fileURLToPath} from 'node:url';
export function installedWatcher(){
 const filename=fileURLToPath(new URL('../node_modules/wrangler/wrangler-dist/cli.js',import.meta.url)),source=fs.readFileSync(filename,'utf8');
 const start=source.indexOf('function defaultOptions2()'),end=source.indexOf('function dedent3(strings');assert.ok(start>0&&end>start);
 const watchStart=source.indexOf('const watching = [path3__namespace.default.resolve(entry.moduleRoot)];');assert.ok(watchStart>0);
 const watchEnd=source.indexOf('      stopWatching = ',watchStart);assert.ok(watchEnd>watchStart);
 const nativeSource=source.slice(start,end),construction=source.slice(watchStart,watchEnd);
 assert.ok(nativeSource.includes('chokidar@4.0.1'));assert.ok(nativeSource.includes('readdirp@4.0.1'));assert.ok(construction.includes('.on("change",'));
 const context={fs27:fs,fs9:fsPromises,path3:path,path3__namespace:{...path,default:path},events,Stream,os10:os,process,
  setTimeout,clearTimeout,setInterval,clearInterval,setImmediate,clearImmediate,Buffer,console};
 const factory=vm.runInNewContext(`const __name=(target,name)=>Object.defineProperty(target,'name',{value:name,configurable:true});
 const __esm=(fn,res)=>function(){return fn&&(res=(0,fn[Object.keys(fn)[0]])(fn=0)),res;};
 const init_import_meta_url=()=>{};
 ${nativeSource}
 init_esm6();
 (function(entry,updateBundle){${construction}\nreturn watcher;})`,context,{filename:'installed-chokidar-only.vm',timeout:1000});
 const hash=value=>createHash('sha256').update(value).digest('hex');
 return {create:(moduleRoot,onChange)=>factory({moduleRoot},onChange),receipt:{installed_file:filename,installed_sha256:hash(source),
  native_start_line:source.slice(0,start).split('\n').length,native_end_line:source.slice(0,end).split('\n').length,native_sha256:hash(nativeSource),
  construction_start_line:source.slice(0,watchStart).split('\n').length,construction_end_line:source.slice(0,watchEnd).split('\n').length,construction_sha256:hash(construction),
  scope:'Actual installed native filesystem watcher and no-bundle construction only; no Wrangler CLI, Worker, listener, schema execution or HTTP.'}};
}
