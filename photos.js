// Progress photo access uses the device's platform authenticator.
window.progressVault = (() => {
  const enc = new TextEncoder(), dec = new TextDecoder();
  const bytes = x => new Uint8Array(x);
  const b64 = x => {
    const a=bytes(x); let s=''; for(const b of a)s+=String.fromCharCode(b);
    return btoa(s).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
  };
  const unb64 = s => Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));
  const hash = x => crypto.subtle.digest('SHA-256',x);
  const equal = (a,b) => a.length===b.length && a.every((v,i)=>v===b[i]);
  const challenge = () => crypto.getRandomValues(new Uint8Array(32));
  async function checkClient(response, type, nonce, authData) {
    const client=JSON.parse(dec.decode(response.clientDataJSON));
    if(client.type!==type || client.challenge!==b64(nonce) || client.origin!==location.origin || client.crossOrigin)
      throw new Error('Device verification could not be validated.');
    const data=bytes(authData), rp=bytes(await hash(enc.encode(location.hostname)));
    if(data.length<37 || !equal(data.slice(0,32),rp) || (data[32]&5)!==5)
      throw new Error('Device user verification is required.');
  }
  // WebAuthn returns an ASN.1 DER ECDSA signature. Web Crypto expects r || s.
  function signatureRaw(sig) {
    const a=bytes(sig); let p=0;
    if(a[p++]!==48 || a[p++]!==a.length-2 || a[p++]!==2)throw new Error('Invalid signature.');
    const n=a[p++], r=a.slice(p,p+n);p+=n;
    if(a[p++]!==2)throw new Error('Invalid signature.');
    const m=a[p++], s=a.slice(p,p+m);p+=m;
    if(p!==a.length || !n || !m || n>33 || m>33)throw new Error('Invalid signature.');
    const out=new Uint8Array(64);
    for(const [v,offset] of [[r,0],[s,32]]) {
      const t=v.length===33&&v[0]===0?v.slice(1):v;
      if(t.length>32)throw new Error('Invalid signature.');
      out.set(t,offset+32-t.length);
    }
    return out;
  }
  async function verify(user) {
    if(!window.isSecureContext || !window.PublicKeyCredential || !navigator.credentials)
      throw new Error('Device verification is unavailable in this browser. Use a supported secure browser.');
    if(!user?.uid)throw new Error('Sign in to Lifting Tracker first.');
    const slot='lifting-photo-passkey:'+user.uid;
    let saved;
    try { saved=JSON.parse(localStorage.getItem(slot)||'null'); } catch {}
    if(!saved) {
      const nonce=challenge(), id=bytes(await hash(enc.encode(user.uid)));
      const credential=await navigator.credentials.create({publicKey:{
        challenge:nonce, rp:{name:'Lifting Tracker',id:location.hostname},
        user:{id,name:user.email||user.uid,displayName:user.displayName||user.email||'Tracker account'},
        pubKeyCredParams:[{type:'public-key',alg:-7},{type:'public-key',alg:-257}],
        authenticatorSelection:{authenticatorAttachment:'platform',residentKey:'preferred',userVerification:'required'},
        attestation:'none',timeout:60000
      }});
      if(!credential?.response?.getPublicKey || !credential.response.getAuthenticatorData)
        throw new Error('This browser cannot set up device verification.');
      const response=credential.response, key=response.getPublicKey();
      const alg=response.getPublicKeyAlgorithm();
      if(!key || ![-7,-257].includes(alg))throw new Error('This device cannot use the required passkey type.');
      await checkClient(response,'webauthn.create',nonce,response.getAuthenticatorData());
      saved={id:b64(credential.rawId),key:b64(key),alg};
      localStorage.setItem(slot,JSON.stringify(saved));
    }
    const nonce=challenge();
    const assertion=await navigator.credentials.get({publicKey:{
      challenge:nonce,rpId:location.hostname,
      allowCredentials:[{type:'public-key',id:unb64(saved.id),transports:['internal']}],
      userVerification:'required',timeout:60000
    }});
    if(!assertion || b64(assertion.rawId)!==saved.id)throw new Error('Device verification was cancelled.');
    const r=assertion.response;
    await checkClient(r,'webauthn.get',nonce,r.authenticatorData);
    const signed=await hash(r.clientDataJSON), data=new Uint8Array(r.authenticatorData.byteLength+signed.byteLength);
    data.set(bytes(r.authenticatorData));data.set(bytes(signed),r.authenticatorData.byteLength);
    const alg=saved.alg??-7;
    if(![-7,-257].includes(alg))throw new Error('Unsupported passkey type.');
    const keyAlgorithm=alg===-7?{name:'ECDSA',namedCurve:'P-256'}:{name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'};
    const verifyAlgorithm=alg===-7?{name:'ECDSA',hash:'SHA-256'}:{name:'RSASSA-PKCS1-v1_5'};
    const key=await crypto.subtle.importKey('spki',unb64(saved.key),keyAlgorithm,false,['verify']);
    if(!await crypto.subtle.verify(verifyAlgorithm,key,alg===-7?signatureRaw(r.signature):r.signature,data))
      throw new Error('Device verification failed.');
  }
  async function request(token,url,options={}) {
    const response=await fetch(url,{...options,headers:{...options.headers,Authorization:'Bearer '+token}});
    if(response.ok)return response;
    let error={};
    try{error=(await response.json()).error||{};}catch{}
    const reasons=[...(error.errors||[]),...(error.details||[])].map(x=>String(x.reason||'').toLowerCase());
    const has=(...names)=>names.some(n=>reasons.includes(n.toLowerCase()));
    if(response.status===401 || has('insufficientPermissions','ACCESS_TOKEN_SCOPE_INSUFFICIENT')) {
      window.dispatchEvent(new Event('drive-authorization-expired'));
      throw new Error('Reconnect Google Drive and grant the requested Drive permission.');
    }
    if(has('accessNotConfigured','SERVICE_DISABLED','serviceDisabled'))
      throw new Error('Google Drive API is disabled for this project. Enable it in Google Cloud.');
    if(has('insufficientFilePermissions','appNotAuthorizedToFile'))
      throw new Error('Google Drive denied access to this file or folder. Check its permissions.');
    if(has('rateLimitExceeded','userRateLimitExceeded','dailyLimitExceeded'))
      throw new Error('Google Drive rate limit reached. Try again later.');
    if(has('storageQuotaExceeded'))
      throw new Error('Google Drive storage is full.');
    throw new Error('Google Drive could not complete the request ('+response.status+'). '+(error.message||'Check Drive access and try again.'));
  }
  const api='https://www.googleapis.com/drive/v3/files';
  async function list(token,q,fields) {
    let files=[],pageToken='';
    do {
      const params=new URLSearchParams({q,fields:'nextPageToken,files('+fields+')',pageSize:'100'});
      if(pageToken)params.set('pageToken',pageToken);
      const result=await (await request(token,api+'?'+params)).json();
      files.push(...(result.files||[]));pageToken=result.nextPageToken||'';
    } while(pageToken);
    return files;
  }
  const views=['front','back','side'];
  const folderType='application/vnd.google-apps.folder';
  const quote=s=>"'"+s.replace(/\\/g,'\\\\').replace(/'/g,"\\'")+"'";
  async function makeFolder(token,name,parent) {
    const metadata={name,mimeType:folderType,...(parent?{parents:[parent]}:{})};
    return (await (await request(token,api+'?fields=id',{method:'POST',
      headers:{'Content-Type':'application/json'},body:JSON.stringify(metadata)})).json()).id;
  }
  async function folder(token,create=true) {
    const found=await list(token,"trashed = false and mimeType = '"+folderType+"' and name = 'Progress Photos'",'id,name,createdTime');
    if(found.length)return found.sort((a,b)=>(a.createdTime||'').localeCompare(b.createdTime||'')||a.id.localeCompare(b.id))[0].id;
    return create?makeFolder(token,'Progress Photos'):null;
  }
  async function subfolders(token,parent) {
    const children=await list(token,'trashed = false and mimeType = '+quote(folderType)+' and '+quote(parent)+' in parents','id,name,createdTime');
    const result={};
    for(const view of views) {
      const found=children.filter(f=>f.name===view).sort((a,b)=>(a.createdTime||'').localeCompare(b.createdTime||'')||a.id.localeCompare(b.id));
      result[view]=found[0]?.id||await makeFolder(token,view,parent);
    }
    return result;
  }
  const validPhoto=f=>views.includes(String(f.appProperties?.pose||'').toLowerCase()) &&
    /^\d{4}-\d{2}-\d{2}$/.test(f.appProperties?.date||'');
  function dateTitle(date) {
    const [y,m,d]=date.split('-');return m+'/'+d+'/'+y;
  }
  async function organize(token,parent,folders) {
    const fields='id,name,parents,createdTime,appProperties';
    const all=[];
    for(const id of [parent,...Object.values(folders)]) {
      const files=await list(token,'trashed = false and '+quote(id)+" in parents and appProperties has { key='liftingTrackerProgressPhoto' and value='1' }",fields);
      for(const f of files)if(validPhoto(f))all.push({...f,source:id});
    }
    const groups=new Map();
    for(const f of all) {
      const key=f.appProperties.pose.toLowerCase()+'|'+f.appProperties.date;
      if(!groups.has(key))groups.set(key,[]);
      groups.get(key).push(f);
    }
    for(const files of groups.values()) {
      files.sort((a,b)=>(a.createdTime||'').localeCompare(b.createdTime||'')||a.id.localeCompare(b.id));
      for(let i=0;i<files.length;i++) {
        const f=files[i],view=f.appProperties.pose.toLowerCase(),target=folders[view];
        const name=dateTitle(f.appProperties.date)+(files.length>1?'('+(i+1)+')':'');
        if(f.name!==name || f.source!==target) {
          const params=new URLSearchParams({fields:'id,name'});
          if(f.source!==target){params.set('addParents',target);params.set('removeParents',f.source);}
          await request(token,api+'/'+encodeURIComponent(f.id)+'?'+params,{method:'PATCH',
            headers:{'Content-Type':'application/json'},body:JSON.stringify({name})});
        }
        f.name=name;
      }
    }
    return all.map(f=>({id:f.id,driveId:f.id,name:f.name,pose:f.appProperties.pose,date:f.appProperties.date}));
  }
  async function findLegacy(token,legacyId) {
    const files=await list(token,"trashed = false and appProperties has { key='liftingTrackerLegacyId' and value="+quote(legacyId)+" }",'id,name,appProperties');
    const f=files.find(x=>x.appProperties?.liftingTrackerProgressPhoto==='1');
    return f?{id:f.id,driveId:f.id,name:f.name,pose:f.appProperties.pose,date:f.appProperties.date}:null;
  }
  async function upload(token,blob,pose,date,legacyId) {
    const view=String(pose).toLowerCase();
    if(!views.includes(view)||!/^\d{4}-\d{2}-\d{2}$/.test(date))throw new Error('Invalid photo view or date.');
    const parent=await folder(token),folders=await subfolders(token,parent),boundary='tracker_'+b64(challenge());
    const name=dateTitle(date);
    const metadata={name,mimeType:'image/jpeg',parents:[folders[view]],appProperties:{liftingTrackerProgressPhoto:'1',pose,date,...(legacyId?{liftingTrackerLegacyId:legacyId}:{})}};
    const body=new Blob(['--'+boundary+'\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n',
      JSON.stringify(metadata),'\r\n--'+boundary+'\r\nContent-Type: image/jpeg\r\n\r\n',
      blob,'\r\n--'+boundary+'--\r\n']);
    const res=await request(token,'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name',
      {method:'POST',headers:{'Content-Type':'multipart/related; boundary='+boundary},body});
    const file=await res.json();
    try {
      const photos=await organize(token,parent,folders);
      return photos.find(p=>p.driveId===file.id)||{id:file.id,driveId:file.id,pose,date,name};
    } catch {
      // The upload succeeded. A later inventory refresh retries organization.
      return {id:file.id,driveId:file.id,pose,date,name,organizationPending:true};
    }
  }
  async function download(token,id) {
    return (await request(token,api+'/'+encodeURIComponent(id)+'?alt=media')).blob();
  }
  async function inventory(token) {
    const parent=await folder(token,false);
    if(!parent)return [];
    return organize(token,parent,await subfolders(token,parent));
  }
  return {verify,upload,download,inventory,findLegacy};
})();