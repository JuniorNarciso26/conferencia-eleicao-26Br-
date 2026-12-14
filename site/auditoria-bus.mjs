// Audit of numerical correspondence only, not signature authentication.
const $=id=>document.getElementById(id);
const CM="https://totalizacaoparalela.com.br/api/public-bu";
const fields=["comparecimento","lula","flavio","brancos","nulos","validos"];
const fmt=x=>Number.isSafeInteger(x)?x.toLocaleString("pt-BR"):"—";
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const num=x=>{if(!/^\d+$/.test(String(x)))throw Error("Campo numérico ausente ou inválido");const n=Number(x);if(!Number.isSafeInteger(n))throw Error("Número inválido");return n;};
const pad=(x,n)=>String(num(x)).padStart(n,"0");
const key=(uf,m,z,s)=>[uf,pad(m,5),pad(z,4),pad(s,4)].join("/");
const hex=b=>Array.from(new Uint8Array(b),x=>x.toString(16).padStart(2,"0")).join("").toUpperCase();
const sha=async s=>hex(await crypto.subtle.digest("SHA-512",new TextEncoder().encode(s)));
function tokens(s){return s.split(" ").map(t=>{const i=t.indexOf(":");return i<0?[t,""]:[t.slice(0,i),t.slice(i+1)];});}
function obj(s){const out={};for(const [k,v] of tokens(s)){if(Object.hasOwn(out,k))throw Error("Campo duplicado: "+k);out[k]=v;}return out;}
export async function parseQR(raw,id){
  if(typeof raw!=="string"||raw.length>1000000)throw Error("QR bruto indisponível ou excede limite");
  const text=raw.includes("%")?decodeURIComponent(raw):raw;
  const parts=text.trim().split(/(?=\bQR(?:BU|CE):\d+:\d+\b)/).map(p=>p.trim().replace(/\s+/g," ")).filter(p=>p.startsWith("QRBU:"));
  if(!parts.length)throw Error("Nenhum QRBU");
  const blocks=new Map();let count;
  for(const p of parts){
    const m=p.match(/^QRBU:(\d+):(\d+)(?: (?:VRQR|VRCH):[^ ]+)* (.+?) HASH:([0-9a-fA-F]{128})(?: .*)?$/);
    if(!m)throw Error("QRBU incompleto");
    const i=num(m[1]),n=num(m[2]);if(n<1||n>100||i<1||i>n||(count!==undefined&&count!==n)||blocks.has(i))throw Error("Sequência QR inconsistente");
    count=n;blocks.set(i,{data:m[3],hash:m[4]});
  }
  if(blocks.size!==count)throw Error("QRBU incompleto");
  let accumulated="",data=[];
  for(let i=1;i<=count;i++){const b=blocks.get(i),msg=accumulated?accumulated+" "+b.data:b.data;
    if(!/^[\x20-\x7e]+$/.test(msg)||(await sha(msg))!==b.hash.toUpperCase())throw Error("Hash QR não confere");
    accumulated=msg+" HASH:"+b.hash;data.push(b.data);
  }
  const full=data.join(" "),pos=full.search(/(?:^| )IDEL:/);
  if(pos<0)throw Error("Eleição ausente");
  const h=obj(full.slice(0,pos).trim());
  if(h.TURN!=="2"||h.DTPL!=="20261025")return null;
  if(h.FASE!=="O"||h.ORIG!=="VOTA")throw Error("Não é BU de votação oficial");
  if(!/^[A-Z]{2}$/.test(h.UNFE))throw Error("UF inválida");
  const cargos=[...full.matchAll(/(?:^| )CARG:(\d+)(?= |$)/g)];
  const pres=cargos.filter(m=>num(m[1])===1);
  if(pres.length!==1)throw Error("Cargo presidencial ausente ou duplicado");
  const start=pres[0].index+pres[0][0].length,next=full.slice(start).search(/(?:^| )(?:CARG|IDEL):/);
  const p=obj(full.slice(start,next<0?undefined:start+next).trim());
  const candidates=Object.keys(p).filter(k=>/^\d+$/.test(k));if(candidates.some(k=>!["13","22"].includes(k)))throw Error("Candidato inesperado no segundo turno");
  // An explicitly absent candidate is not assumed to have zero votes.
  const v={comparecimento:num(h.COMP),lula:num(p["13"]),flavio:num(p["22"]),brancos:num(p.BRAN),nulos:num(p.NULO),validos:num(p.NOMI)};
  if(v.validos!==v.lula+v.flavio||num(p.TOTC)!==v.validos+v.brancos+v.nulos||num(p.TOTC)!==v.comparecimento||v.comparecimento>num(h.APTO))throw Error("Totais do QR não conciliados; revisão necessária");
  return {id:String(id),uf:h.UNFE,municipio:pad(h.MUNI,5),zona:pad(h.ZONA,4),secao:pad(h.SECA,4),hash:blocks.get(count).hash.toUpperCase(),v};
}
async function json(url){const r=await fetch(url,{cache:"no-store",credentials:"omit",signal:AbortSignal.timeout(25000)});if(!r.ok)throw Error("HTTP "+r.status);return r.json();}
async function cmJson(url){
  const base=(window.CONF_CONFIG?.apiBaseUrl||"").replace(/\/+$/,"");
  if(base){
    try{
      const u=new URL(url);
      return await json(base+u.pathname.replace("/api/public-bu","/api/cmind/public-bu")+u.search);
    }catch(proxyError){
      try{return await json(url);}catch(directError){
        throw Error("CMInd inacessível pelo Worker ("+proxyError.message+") e pelo navegador ("+directError.message+"). Verifique se o Worker atualizado foi publicado");
      }
    }
  }
  return json(url);
}
function unpack(d){const x=d?.data??d;return Array.isArray(x)?x:[x];}
async function cmind(){
  let records=[],partial=false;
  for(let page=1;page<=10;page++){
    let d;
    try{d=await cmJson(CM+"?page="+page+"&pageSize=100&_tp_mode=oficial");}catch(e){if(!records.length)throw e;partial=true;break;}
    if(!Array.isArray(d?.data))throw Error("Formato inesperado da lista CMInd");
    for(const item of d.data){
      if(records.length>=1000){partial=true;break;}
      if(!/^\d+$/.test(String(item?.id))){records.push({error:true});continue;}
      if(typeof item.qr_raw==="string"){records.push(item);continue;}
      try{await wait(250);const a=unpack(await cmJson(CM+"/"+encodeURIComponent(item.id)+"?_tp_mode=oficial"));if(a.length!==1||String(a[0]?.id)!==String(item.id))throw Error("Identificador incompatível");records.push(a[0]);}
      catch{records.push({id:item.id,error:true});}
      $("status").textContent="Registros consultados: "+fmt(records.length)+" (todos os turnos; filtragem a seguir).";
    }
    const pages=Number(d.pagination?.totalPages??d.pagination?.pages);
    if(Number.isSafeInteger(pages)&&pages>=0){if(page>=pages)break;}else if(d.data.length<100){break;}else if(page===10){partial=true;}
    if(records.length>=1000||page===10){partial=true;break;}
    await wait(250);
  }
  return {records,partial};
}
async function catalog(){
  const entries=new Map(),base=(window.CONF_CONFIG?.apiBaseUrl||"").replace(/\/+$/,"");
  let errors=0;
  const add=(list,live)=>{if(!Array.isArray(list))throw Error("Catálogo inválido");for(const x of list){
    if(!/^[A-Z]{2}$/.test(x.uf)||!/^\d{1,5}$/.test(String(x.municipio_codigo))||!/^\d{1,4}$/.test(String(x.zona)))continue;
    const k=key(x.uf,x.municipio_codigo,x.zona,0);
    if(live&&x.fonte==="d1")entries.set(k,{...x,url:base+"/api/published/zone?"+new URLSearchParams({uf:x.uf,municipio:x.municipio_codigo,zona:x.zona})});
    else if(!live&&/^dados\/[A-Za-z0-9_-]+\.json$/.test(x.arquivo))entries.set(k,{...x,url:"./"+x.arquivo});
  }};
  try{add((await json("./dados/catalogo.json")).zonas,false);}catch{errors++;}
  if(base)try{add((await json(base+"/api/published/zones")).zonas,true);}catch{errors++;}
  return {entries,errors};
}
function official(pack,b){
  if(pack?.meta?.uf!==b.uf||pad(pack.meta.municipio,5)!==b.municipio||pad(pack.meta.zona,4)!==b.zona||!Array.isArray(pack.secoes)||pack.meta.total_secoes!==pack.secoes.length)throw Error("Pacote incompatível");
  const sections=pack.secoes.filter(x=>pad(x.meta.secao,4)===b.secao);
  if(sections.length!==1)return null;
  const t=sections[0].turnos?.["2"];if(!t)return null;
  for(const f of ["comparecimento","lula","flavio","outros","brancos","nulos","nulos_tecnicos"])if(!Number.isSafeInteger(t[f])||t[f]<0)throw Error("Campo TSE inválido");
  const v={comparecimento:t.comparecimento,lula:t.lula,flavio:t.flavio,brancos:t.brancos,nulos:t.nulos+t.nulos_tecnicos,validos:t.lula+t.flavio+t.outros};
  if(t.outros!==0||v.comparecimento!==v.validos+v.brancos+v.nulos)throw Error("Totais TSE não conciliados");
  return v;
}
let rows=[];
function cell(tr,value){const td=document.createElement("td");td.textContent=value;tr.append(td);}
function render(){
  const uf=$("uf").value,z=$("zone").value.trim(),s=$("section").value.trim(),filter=$("filter").value;
  const filtered=rows.filter(r=>(!uf||r.uf===uf)&&(!z||String(Number(z))===String(Number(r.zona)))&&(!s||String(Number(s))===String(Number(r.secao)))&&(!filter||r.status===filter));
  $("count").textContent=fmt(filtered.length)+" seções exibidas de "+fmt(rows.length);
  const frag=document.createDocumentFragment();
  for(const r of filtered){const tr=document.createElement("tr");
    [r.uf,r.municipio,r.zona,r.secao,r.status,...fields.map(f=>fmt(r.v[f])+" / "+fmt(r.tse?.[f])),r.tse?fields.filter(f=>r.v[f]!==r.tse[f]).map(f=>f+": "+(r.v[f]-r.tse[f])).join("; ")||"0":"—"].forEach(x=>cell(tr,x));
    const td=document.createElement("td");if(/^\d+$/.test(r.id)){const a=document.createElement("a");a.href=CM+"/"+encodeURIComponent(r.id)+"?_tp_mode=oficial";a.textContent="CMInd #"+r.id;td.append(a);}else td.textContent="JSON importado";tr.append(td);frag.append(tr);
  }
  $("rows").replaceChildren(frag);
}
async function run(records,source,partial){
  rows=[];let excluded=0,invalid=0,duplicates=0;const unique=new Map(),conflicts=new Set();
  for(const rec of records){
    try{const b=await parseQR(rec?.qr_raw,rec?.id??"");if(!b){excluded++;continue;}
      const k=key(b.uf,b.municipio,b.zona,b.secao),prev=unique.get(k);
      if(prev){duplicates++;if(prev.hash!==b.hash)conflicts.add(k);}else unique.set(k,b);
    }catch{invalid++;}
  }
  const {entries,errors}=await catalog(),packs=new Map();
  for(const [k,b] of unique){
    $("status").textContent="Conferindo seção "+b.uf+" "+b.zona+"/"+b.secao+"…";
    let tse=null,status="Sem BU TSE no portal";
    if(conflicts.has(k))status="Conflito entre QR Codes";
    else{
      const zk=key(b.uf,b.municipio,b.zona,0),entry=entries.get(zk);
      if(entry)try{
        if(!packs.has(zk)){await wait(150);packs.set(zk,await json(entry.url));}
        tse=official(packs.get(zk),b);
        if(tse)status=fields.every(f=>b.v[f]===tse[f])?"Coincidente numericamente":"Diferença numérica";
      }catch{status="BU TSE indisponível ou inválido";}
    }
    rows.push({...b,tse,status});
  }
  rows.sort((a,b)=>key(a.uf,a.municipio,a.zona,a.secao).localeCompare(key(b.uf,b.municipio,b.zona,b.secao)));
  const n=s=>rows.filter(r=>r.status===s).length;
  const compared=n("Coincidente numericamente")+n("Diferença numérica");
  const summary=[["Origem",source],["Registros recebidos (todos os turnos)",records.length],["Fora do escopo (QR íntegro)",excluded],["Sem QR legível/íntegro ou escopo verificável",invalid],["Duplicatas por seção",duplicates],["Seções únicas do segundo turno com hash QR conferido",rows.length],["Conferidas numericamente",compared],["Coincidentes numericamente",n("Coincidente numericamente")],["Diferenças numéricas",n("Diferença numérica")],["Sem BU TSE no portal",n("Sem BU TSE no portal")],["BU TSE indisponível ou inválido",n("BU TSE indisponível ou inválido")],["Conflitos entre QR Codes",n("Conflito entre QR Codes")],["Cobertura nacional","Não calculada: denominador oficial não disponível nesta versão"],["Catálogos TSE com falha",errors]];
  $("summary").replaceChildren(...summary.map(([k,v])=>{const tr=document.createElement("tr");cell(tr,k);cell(tr,typeof v==="number"?fmt(v):v);return tr;}));
  $("uf").replaceChildren(new Option("Todos",""),...[...new Set(rows.map(r=>r.uf))].sort().map(u=>new Option(u,u)));
  render();$("status").textContent=(partial?"Consulta parcial. ":"Consulta concluída. ")+fmt(rows.length)+" seções do segundo turno com hash conferido. "+(rows.length?"Assinatura não verificada.":"Nenhum QR elegível encontrado nos registros recebidos.")+(errors?" Catálogo TSE parcialmente indisponível.":"");
}
async function execute(fn){$("load").disabled=true;$("files").disabled=true;rows=[];render();$("summary").replaceChildren();try{await fn();}catch(e){$("status").textContent="Não foi possível concluir: "+e.message+". Nenhuma conclusão sobre a existência de boletins ou divergências pode ser tirada."; }finally{$("load").disabled=false;$("files").disabled=false;}}
if(typeof document!=="undefined"){
  $("load").addEventListener("click",()=>execute(async()=>{const {records,partial}=await cmind();await run(records,"API pública CMInd",partial);}));
  $("files").addEventListener("change",()=>execute(async()=>{const files=[...$("files").files];let records=[];for(const f of files){if(f.size>20*1024*1024)throw Error("Arquivo acima de 20 MiB");records.push(...unpack(JSON.parse(await f.text())));if(records.length>1000)throw Error("Limite de 1.000 registros por execução");}await run(records,"JSON local, procedência não verificada",true);}));
  for(const id of ["uf","zone","section","filter"])$(id).addEventListener("input",render);
}
