// Local Node process only. The wrapper strips client identity headers before dispatch.
import {createHash, randomBytes} from 'node:crypto';
import {mkdirSync} from 'node:fs';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import sharp from 'sharp';
import {prepareDraft} from './prepare.mjs';

const assets = new Map([
  ['/pilot', ['index.html','text/html']], ['/pilot/', ['index.html','text/html']],
  ['/pilot/style.css', ['style.css','text/css']], ['/pilot/app.js', ['app.js','text/javascript']],
]);
const types = new Map([['image/jpeg','jpeg'],['image/png','png'],['image/webp','webp']]);
const maxBytes = 5 * 1024 * 1024;
const digest = data => createHash('sha256').update(data).digest('hex');
const secret = () => randomBytes(32).toString('base64url');
class Problem extends Error {
  constructor(status,message) { super(message); this.status = status; }
}
function requireThat(ok,message,status = 400) {
  if (!ok) throw new Problem(status,message);
}
function json(response,data,status = 200) {
  response.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});
  response.end(JSON.stringify(data));
}
function object(value,allowed) {
  requireThat(value && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).every(key => allowed.includes(key)), 'Unexpected request fields.');
}
function text(value,field,max,optional = false) {
  requireThat(typeof value === 'string' && (optional || value.trim()) &&
    value.length <= max && !/[\p{Cc}]/u.test(value.replace(/[\r\n\t]/g,'')), 'Check ' + field + '.');
  return value.trim();
}
function validateProfile(input) {
  // The local draft adapter takes identity and voice as separate 1,000-character facts.
  const fields = {name:160,website:500,contact:160,email:320,identity:1000,voice:1000};
  const channels = ['google','instagram','facebook','doordash','ubereats','grubhub','ordering'];
  object(input,[...Object.keys(fields),...channels,'confirmed']);
  requireThat(input.confirmed === true, 'Confirm the fictional restaurant information first.');
  const profile = {confirmed:true};
  for (const [key,max] of Object.entries(fields)) profile[key] = text(input[key],key,max);
  for (const key of channels) profile[key] = text(input[key] === undefined ? '' : input[key],key,500,true);
  let website;
  try { website = new URL(profile.website); } catch { /* Invalid URL. */ }
  requireThat(website && ['https:','http:'].includes(website.protocol) && !website.username &&
    !website.password && !/\s/.test(profile.website), 'Enter a valid restaurant website.');
  requireThat(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(profile.email), 'Enter a valid email.');
  return profile;
}

async function body(request,limit) {
  requireThat(!(Number(request.headers['content-length']) > limit), 'Upload too large.',413);
  const chunks = [];
  let size = 0;
  for await (const chunk of request.iterator({destroyOnReturn:false})) {
    size += chunk.length;
    requireThat(size <= limit, 'Upload too large.',413);
    chunks.push(chunk);
  }
  return Buffer.concat(chunks,size);
}
async function readJSON(request) {
  requireThat(/^application\/json(?:;\s*charset=utf-8)?$/i.test(request.headers['content-type'] ?? ''),
    'Send a JSON request.',415);
  const raw = await body(request,64 * 1024);
  try { return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(raw)); }
  catch { throw new Problem(400,'Invalid JSON.'); }
}
async function decodePhoto(request) {
  const type = request.headers['content-type'];
  requireThat(types.has(type), 'Choose a JPEG, PNG or WebP photo.',415);
  const original = await body(request,maxBytes);
  try {
    const image = sharp(original,{limitInputPixels:24_000_000,failOn:'warning'});
    const {format,width,height,pages} = await image.metadata();
    requireThat(format === types.get(type) && (!pages || pages === 1), 'Invalid image.');
    // Decode pixels, correct orientation, and re-encode without the source metadata.
    const preview = await image.rotate().resize({width:1600,height:1600,fit:'inside',withoutEnlargement:true})
      .flatten({background:'#ffffff'}).jpeg({quality:88}).toBuffer();
    return {original,preview,photo:{sha256:digest(original),type,width,height}};
  } catch {
    throw new Problem(422,'Choose a valid, single-frame JPEG, PNG or WebP up to 24 megapixels.');
  }
}

// Immutable revisions make edits reversible. Image bytes never enter the public Worker.
function storage(state) {
  const directory = resolve(state,'pilot');
  mkdirSync(directory,{recursive:true,mode:0o700});
  const db = new DatabaseSync(resolve(directory,'local.sqlite'));
  db.exec('PRAGMA busy_timeout = 3000; ' +
    'CREATE TABLE IF NOT EXISTS revisions (owner TEXT, revision INTEGER, payload TEXT NOT NULL, PRIMARY KEY(owner,revision));' +
    'CREATE TABLE IF NOT EXISTS photos (owner TEXT, digest TEXT, original BLOB NOT NULL, preview BLOB NOT NULL, PRIMARY KEY(owner,digest));');
  const latest = db.prepare('SELECT payload FROM revisions WHERE owner=? ORDER BY revision DESC LIMIT 1');
  const read = owner => {
    const row = latest.get(owner);
    return row ? JSON.parse(row.payload) :
      {stage:'empty',profile:null,photo:null,draft:null,feedback:'',revision:0};
  };
  function commit(owner,current,image) {
    // Recheck after asynchronous decoding or preparation, including across two local processes.
    db.exec('BEGIN IMMEDIATE');
    try {
      requireThat(read(owner).revision === current.revision, 'The draft changed. Refresh and retry.',409);
      if (image) db.prepare('INSERT OR IGNORE INTO photos VALUES(?,?,?,?)')
        .run(owner,image.photo.sha256,image.original,image.preview);
      current.revision++;
      db.prepare('INSERT INTO revisions VALUES(?,?,?)').run(owner,current.revision,JSON.stringify(current));
      db.exec('COMMIT');
    } catch (error) { db.exec('ROLLBACK'); throw error; }
  }
  function preview(owner,photo) {
    requireThat(photo, 'No photo yet.',404);
    return Buffer.from(db.prepare('SELECT preview FROM photos WHERE owner=? AND digest=?').get(owner,photo.sha256).preview);
  }
  return {read,commit,preview,close:() => db.close()};
}

export function createPilot({state,port}) {
  const store = storage(state);
  const cookieName = 'local_pilot_team_' + port;
  const reentryName = 'local_pilot_reentry_' + port;
  const scope = '; Path=/pilot; HttpOnly; SameSite=Strict';
  const expire = name => name + '=; Max-Age=0' + scope;
  let invitation = secret(), reviewer;
  if (!process.env.CI) console.log('One-time Team invitation (open in a separate browser context) http://127.0.0.1:' + port + '/pilot#team=' + invitation);

  async function handle(request,response) {
    const {headers,method} = request;
    const host = headers.host;
    requireThat(['127.0.0.1','localhost','[::1]'].some(name => host === name + ':' + port) &&
      ['127.0.0.1','::1','::ffff:127.0.0.1'].includes(request.socket.remoteAddress), 'Local access only.',403);
    const origin = 'http://' + host;
    const url = new URL(request.url,origin);
    const route = url.pathname;
    requireThat(url.origin === origin && (!url.search || route === '/pilot/photo'), 'Invalid address.');
    const identity = headers['oai-authenticated-user-id'];
    if (!identity && method === 'GET' && ['/pilot','/pilot/'].includes(route)) {
      // A fragment stays in the browser through these redirects, never in a return URL.
      response.writeHead(302,{Location:'/signin-with-chatgpt?return_to=%2Fpilot'});
      return response.end();
    }
    requireThat(identity, 'Sign in to continue.',401);
    const owner = digest(identity);
    const cookies = (headers.cookie ?? '').split(';').map(entry => entry.trim());
    const named = name => cookies.filter(entry => entry.split(/[\s=]/,1)[0] === name);
    const team = named(cookieName);
    const role = team.length ? 'team' : 'owner';
    const reentry = named(reentryName).length > 0;
    const entrance = method === 'GET' && ['/pilot','/pilot/'].includes(route) &&
      (!headers['sec-fetch-mode'] || headers['sec-fetch-mode'] === 'navigate');
    const exchange = method === 'POST' && route === '/pilot/team';
    const expiredMessage = 'Team session ended. Reopen /pilot as Owner or use a fresh Team invitation.';
    if (team.length && (team.length !== 1 || reviewer?.owner !== owner || team[0] !== cookieName + '=' + reviewer.key)) {
      // Removing a bad cookie alone would let an automatic API retry act as Owner.
      response.setHeader('Set-Cookie',[expire(cookieName),reentryName + '=1' + scope]);
      throw new Problem(403,expiredMessage);
    }
    if (reentry && !exchange) {
      requireThat(entrance,expiredMessage,403);
      response.setHeader('Set-Cookie',expire(reentryName));
    }
    if (method === 'GET' && assets.has(route)) {
      const [name,type] = assets.get(route);
      const source = await readFile(new URL(name,import.meta.url));
      response.writeHead(200,{'Content-Type':type + '; charset=utf-8'});
      return response.end(source);
    }
    if (method === 'GET') {
      const current = store.read(owner);
      if (route === '/pilot/state') return json(response,{role,...current});
      if (route === '/pilot/photo') {
        const bytes = store.preview(owner,current.photo);
        response.writeHead(200,{'Content-Type':'image/jpeg'});
        return response.end(bytes);
      }
      if (route === '/pilot/package') {
        requireThat(role === 'owner','Only the Owner can download the private package.',403);
        const {profile,photo,draft,feedback,revision,stage} = current;
        requireThat(stage === 'ready', 'Team approval is required.',409);
        const slug = profile.name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g,'-')
          .slice(0,70).replace(/^-|-$/g,'') || 'restaurant';
        const filename = slug + '-food-photo-' + photo.sha256.slice(0,10) + '.jpg';
        const asset = {filename,contentType:'image/jpeg',base64:store.preview(owner,photo).toString('base64')};
        response.setHeader('Content-Disposition','attachment; filename="' + slug + '-private-package.json"');
        return json(response,{title:profile.name + ' private review package',profile,photo,draft,asset,
          review:{decision:'approve',feedback,revision},revision,publication:false});
      }
      throw new Problem(404,'Unknown route.');
    }
    requireThat(method === 'POST', 'Method not allowed.',405);
    requireThat(headers.origin === origin && headers['x-pilot-intent'] === 'synthetic' &&
      (!headers['sec-fetch-site'] || headers['sec-fetch-site'] === 'same-origin'), 'Same-origin request required.',403);
    if (route === '/pilot/team') {
      const input = await readJSON(request);
      object(input,['token']);
      requireThat(invitation && input.token === invitation, 'Invitation invalid or already used.',403);
      invitation = null;
      reviewer = {owner,key:secret()};
      response.setHeader('Set-Cookie',cookieName + '=' + reviewer.key + scope);
      if (reentry) response.appendHeader('Set-Cookie',expire(reentryName));
      return json(response,{role:'team',...store.read(owner)});
    }
    requireThat(['/pilot/profile','/pilot/photo','/pilot/prepare','/pilot/review'].includes(route),'Unknown route.',404);
    requireThat(role === (route === '/pilot/review' ? 'team' : 'owner'), 'This action belongs to the other role.',403);
    const current = store.read(owner);
    const imageUpload = route === '/pilot/photo';
    const rawRevision = headers['x-pilot-revision'];
    const input = imageUpload ? {revision:/^(0|[1-9]\d*)$/.test(rawRevision) ? Number(rawRevision) : null} : await readJSON(request);
    requireThat(Number.isSafeInteger(input?.revision) && input.revision >= 0, 'A revision is required.');
    requireThat(input.revision === current.revision, 'The draft changed. Refresh and retry.',409);
    let image;
    if (route === '/pilot/review') {
      object(input,['revision','decision','feedback']);
      requireThat(current.stage === 'review', 'Submit a draft before review.',409);
      requireThat(['approve','changes'].includes(input.decision), 'Choose a review decision.');
      current.feedback = text(input.feedback ?? '','feedback',2000,input.decision === 'approve');
      current.stage = input.decision === 'approve' ? 'ready' : 'changes';
    } else if (route === '/pilot/prepare') {
      object(input,['revision']);
      requireThat(['photo','changes'].includes(current.stage), 'Save the profile and photo before submitting.',409);
      const {profile,photo,revision} = current;
      const {caption,altText,mode} = await prepareDraft(structuredClone({profile,photo,revision}));
      requireThat([caption,altText,mode].every(value => typeof value === 'string' && value.trim()),
        'The local draft could not be verified.',503);
      current.draft = {caption,altText,mode};
      current.feedback = '';
      current.stage = 'review';
    } else {
      requireThat(current.stage !== 'review', 'Wait for Team review before editing.',409);
      if (imageUpload) {
        requireThat(current.profile, 'Save a profile first.',409);
        image = await decodePhoto(request);
        current.photo = image.photo;
      } else {
        object(input,['revision','profile']);
        current.profile = validateProfile(input.profile);
      }
      current.stage = current.photo ? 'photo' : 'profile';
      current.draft = null;
      current.feedback = '';
    }
    store.commit(owner,current,image);
    json(response,{role,...current});
  }
  const serve = async (request,response) => {
    response.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' blob:; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
    response.setHeader('Cache-Control','private, no-store');
    response.setHeader('Referrer-Policy','no-referrer');
    response.setHeader('X-Content-Type-Options','nosniff');
    response.setHeader('Cross-Origin-Resource-Policy','same-origin');
    try { await handle(request,response); }
    catch (error) {
      if (!response.headersSent) {
        if (error instanceof Problem) json(response,{error:error.message},error.status);
        else json(response,{error:'The local workspace could not complete this action.'},503);
      }
    } finally { if (!request.complete) request.resume(); }
  };
  serve.close = store.close;
  return serve;
}
