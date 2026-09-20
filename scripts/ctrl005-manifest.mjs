import {createHash} from 'node:crypto';
import {readdirSync,readFileSync} from 'node:fs';
import {join,relative,sep} from 'node:path';

const root=process.cwd();
function walk(dir){return readdirSync(dir,{withFileTypes:true}).flatMap(entry=>entry.isDirectory()?walk(join(dir,entry.name)):entry.isFile()?[join(dir,entry.name)]:[]);}
const codePointOrder=(a,b)=>a.path<b.path?-1:a.path>b.path?1:0;
const rows=walk(root).map(absolute=>{const bytes=readFileSync(absolute);return {path:relative(root,absolute).split(sep).join('/'),bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')};}).sort(codePointOrder);
const encoded=Buffer.from(JSON.stringify(rows),'utf8');
console.log(JSON.stringify({schema:'LOCAL_FILE_MANIFEST/v1',algorithm:'recursive regular files; POSIX relative paths; Unicode code-point path order; row key order path,bytes,sha256; UTF-8 JSON.stringify(rows)',files:rows.length,bytes:rows.reduce((n,row)=>n+row.bytes,0),manifest_bytes:encoded.length,manifest_sha256:createHash('sha256').update(encoded).digest('hex')}));
