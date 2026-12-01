// MediçãoCERTA · liga o sistema da obra ao banco (Supabase) no lugar do armazenamento do Claude.
// Precisa de window.MC = {sb, obra, user, urls} montado por obra.html antes de carregar este arquivo.
(()=>{
const MC=window.MC,sb=MC.sb,O=MC.obra.id,BK='obras';
window.mcRes=p=>MC.urls[p]||p;
const store={},subs=[];let pronto=false;
const rid=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,8);
const urlDe=a=>a&&MC.urls[a];
// troca o endereço guardado da foto por um endereço válido agora (os do banco expiram)
const deco=(col,d)=>{if(!d||typeof d!=='object')return d;
  if(col==='fotos'&&urlDe(d.asset))return {...d,url:urlDe(d.asset)};
  if(col==='extras'&&urlDe(d.fotoAsset))return {...d,fotoUrl:urlDe(d.fotoAsset)};
  if(col==='diario'&&Array.isArray(d.fotos))return {...d,fotos:d.fotos.map(f=>f&&urlDe(f.asset)?{...f,url:urlDe(f.asset)}:f)};
  return d};
const snapC=col=>{const docs=Object.keys(store).filter(p=>p.startsWith(col+'/')).map(p=>({id:p.slice(col.length+1),exists:true,data:()=>deco(col,store[p]),metadata:{}}));return {docs,size:docs.length,empty:!docs.length,metadata:{fromCache:false},docChanges:()=>[]}};
const snapD=p=>({exists:!!store[p],id:p.split('/')[1],data:()=>deco(p.split('/')[0],store[p]),metadata:{}});
const fire=()=>subs.forEach(s=>{try{s.cb(s.doc?snapD(s.doc):snapC(s.col))}catch(e){console.error(e)}});
let tFire=null;const fireSoon=()=>{clearTimeout(tFire);tFire=setTimeout(fire,30)};
const assina=async paths=>{paths=paths.filter(p=>p&&!MC.urls[p]);for(let i=0;i<paths.length;i+=100){const {data}=await sb.storage.from(BK).createSignedUrls(paths.slice(i,i+100),7*86400);(data||[]).forEach(x=>{if(x.signedUrl)MC.urls[x.path]=x.signedUrl})}};
const assetsDe=(col,d)=>col==='fotos'?[d.asset]:col==='extras'?[d.fotoAsset]:col==='diario'?(d.fotos||[]).map(f=>f&&f.asset):[];
// carga inicial
const ready=(async()=>{
  for(let de=0;;de+=1000){const {data,error}=await sb.from('docs').select('col,id,data').eq('obra_id',O).range(de,de+999);if(error)throw error;
    data.forEach(r=>store[r.col+'/'+r.id]=r.data);if(data.length<1000)break}
  const ps=[];Object.entries(store).forEach(([p,d])=>assetsDe(p.split('/')[0],d).forEach(a=>{if(typeof a==='string'&&a.startsWith(O+'/'))ps.push(a)}));
  await assina(ps);pronto=true;
  sb.channel('docs-'+O).on('postgres_changes',{event:'*',schema:'public',table:'docs',filter:'obra_id=eq.'+O},async ev=>{
    const r=ev.new&&ev.new.col?ev.new:ev.old;if(!r||!r.col)return;const p=r.col+'/'+r.id;
    if(ev.eventType==='DELETE')delete store[p];else{store[p]=ev.new.data;await assina(assetsDe(r.col,ev.new.data).filter(a=>typeof a==='string'&&a.startsWith(O+'/')))}
    fireSoon()}).subscribe();
})();
const grava=async(p,v)=>{await ready;const [col,id]=[p.slice(0,p.indexOf('/')),p.slice(p.indexOf('/')+1)];store[p]=v;fireSoon();
  const {error}=await sb.from('docs').upsert({obra_id:O,col,id,data:v,updated_at:new Date().toISOString()});if(error)throw {code:'unavailable',message:error.message}};
const docRef=p=>({id:p.split('/')[1],path:p,
  get:async()=>{await ready;return snapD(p)},
  set:async(d,o)=>grava(p,o&&o.merge?{...(store[p]||{}),...d}:d),
  update:async d=>grava(p,{...(store[p]||{}),...d}),
  delete:async()=>{await ready;const i=p.indexOf('/');delete store[p];fireSoon();const {error}=await sb.from('docs').delete().match({obra_id:O,col:p.slice(0,i),id:p.slice(i+1)});if(error)throw {code:'unavailable',message:error.message}},
  onSnapshot:(cb,err)=>{const s={doc:p,cb};subs.push(s);ready.then(()=>cb(snapD(p))).catch(e=>err&&err(e));return()=>{const i=subs.indexOf(s);if(i>=0)subs.splice(i,1)}}});
const coll=col=>{const q={path:col,doc:id=>docRef(col+'/'+(id||rid())),add:async d=>{const r=docRef(col+'/'+rid());await r.set(d);return r},
  onSnapshot:(cb,err)=>{const s={col,cb};subs.push(s);ready.then(()=>cb(snapC(col))).catch(e=>err&&err(e));return()=>{const i=subs.indexOf(s);if(i>=0)subs.splice(i,1)}}};q.orderBy=()=>q;q.limit=()=>q;q.where=()=>q;return q};
const db={doc:docRef,collection:coll};
const assets={upload:async b=>{const ext=(b.type||'').includes('png')?'png':'jpg',path=`${O}/fotos/${rid()}.${ext}`;
  const {error}=await sb.storage.from(BK).upload(path,b,{contentType:b.type||'image/jpeg',upsert:false});if(error)throw {code:'unavailable',message:error.message};
  await assina([path]);return {id:path,url:MC.urls[path]}}};
const downloads={save:async({filename,data})=>{const f=new File([data],filename,{type:data.type||'application/octet-stream'});
  if(/iPhone|iPad|Android/.test(navigator.userAgent)&&navigator.canShare&&navigator.canShare({files:[f]})){try{await navigator.share({files:[f],title:filename});return {status:'saved'}}catch(e){if(e&&e.name==='AbortError')throw {code:'declined'}}}
  const a=document.createElement('a');a.href=URL.createObjectURL(f);a.download=filename;document.body.appendChild(a);a.click();setTimeout(()=>{URL.revokeObjectURL(a.href);a.remove()},2000);return {status:'saved'}}};
const nomes={};
const user={can:async()=>true,id:async()=>MC.user.id,
  profiles:async ids=>{ids=(Array.isArray(ids)?ids:[ids]).filter(Boolean);const falta=ids.filter(i=>!(i in nomes));
    if(falta.length){const {data}=await sb.from('perfis').select('user_id,nome,email').in('user_id',falta);(data||[]).forEach(r=>nomes[r.user_id]=r.nome||(r.email||'').split('@')[0]);falta.forEach(i=>{if(!(i in nomes))nomes[i]=''})}
    return Object.fromEntries(ids.map(i=>[i,{id:i,name:nomes[i]||''}]))}};
window.claude={use:async n=>({db,assets,downloads,user})[n]||null};
})();
