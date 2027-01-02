// Cloud storage test with an in-memory Firestore. No network.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const src=fs.readFileSync(__dirname+'/sync.js','utf8');
const body=src.slice(src.indexOf('const through'),src.indexOf('function setStatus'));
const docs=new Map();let failCommit=false,beforeRead;
const ctx=vm.createContext({Blob,Response,CompressionStream,DecompressionStream,crypto,btoa,atob,Uint8Array,window:{CompressionStream},db:{},
  doc:(db,...p)=>p.join('/'),
  getDocFromServer:async ref=>{beforeRead?.(ref);const v=docs.get(ref);return {data:()=>v&&{...v}};},
  setDoc:async(ref,v)=>{docs.set(ref,{...docs.get(ref),...v});},
  writeBatch:()=>{const ops=[];return {set:(ref,v)=>ops.push([ref,v]),commit:async()=>{
    if(failCommit)throw {code:'permission-denied'};for(const [r,v] of ops)docs.set(r,{...docs.get(r),...v});}};}});
vm.runInContext(body+';globalThis.api={pack,store,load,stateRef}',ctx);
const {pack,store,load,stateRef}=ctx.api;
const read=async()=>JSON.parse(await load('u',docs.get(stateRef('u'))));
const noise=n=>require('node:crypto').randomBytes(n).toString('base64');
(async()=>{
  const small={note:'bench 💪'};
  await store('u',await pack(JSON.stringify(small)));
  assert.deepEqual(await read(),small);assert.equal(docs.size,1);
  const big={note:noise(2_000_000),emoji:'é💪'.repeat(1000)};
  await store('u',await pack(JSON.stringify(big)));
  assert.match(docs.get(stateRef('u')).data,/^parts:\d+$/);assert.ok(docs.size>2);
  for(const v of docs.values())assert.ok(Buffer.byteLength(v.data)<=900000);
  assert.deepEqual(await read(),big);
  // Without compression, non-ASCII text still survives splitting.
  await store('u',JSON.stringify(big));assert.deepEqual(await read(),big);
  // A rejected write leaves the previous copy untouched.
  failCommit=true;await assert.rejects(store('u',JSON.stringify({note:noise(2_000_000)})));failCommit=false;
  assert.deepEqual(await read(),big);
  // Another device saves between reading the index and the parts.
  const stale=docs.get(stateRef('u')),newer={note:noise(1_500_000)};
  await store('u',JSON.stringify(newer));
  assert.deepEqual(JSON.parse(await load('u',stale)),newer);
  await store('u',await pack(JSON.stringify(small)));assert.deepEqual(await read(),small);
  console.log('PASS cloud log splits, reloads, survives a failed or concurrent write');
})().catch(e=>{console.error(e);process.exit(1);});
