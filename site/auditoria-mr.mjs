const MAX_ZIP = 256 * 1024 * 1024;
const MAX_TEXT = 64 * 1024 * 1024;
const MAX_REPORT = 8 * 1024 * 1024;
const norm = s => s.normalize("NFD").replace(/\p{M}/gu,"").toLowerCase();
const alvos = ["problema ao desmontar a mr", "falha ao desmontar midia de resultado"];
const utf8 = new TextDecoder("utf-8",{fatal:true});
function latin1(bytes) {
  let s = "";
  for(let i=0;i<bytes.length;i+=8192) s+=String.fromCharCode(...bytes.subarray(i,i+8192));
  return s;
}
function check(ok, msg) {if(!ok) throw new Error(msg);}
function crc32(bytes) {
  let c=0xffffffff;
  for(const b of bytes){c^=b;for(let i=0;i<8;i++)c=(c>>>1)^((c&1)?0xedb88320:0);}
  return (c^0xffffffff)>>>0;
}
function directory(bytes){
  check(bytes.length>=22 && bytes.length<=MAX_ZIP,"Tamanho ZIP inválido");
  const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.length);
  const u16=p=>v.getUint16(p,true),u32=p=>v.getUint32(p,true);
  let end=-1;
  for(let p=bytes.length-22;p>=Math.max(0,bytes.length-65557);p--){
    if(u32(p)===0x06054b50&&p+22+u16(p+20)===bytes.length){end=p;break;}
  }
  check(end>=0,"Arquivo ZIP inválido (diretório final ausente)");
  let count=u16(end+10),size=u32(end+12),off=u32(end+16);
  check(u16(end+4)===0&&u16(end+6)===0&&u16(end+8)===count&&count<65535&&off+size===end,"ZIP multipartes, ZIP64 ou estrutura não suportada");
  let items=[],names=new Set(),p=off;
  for(let i=0;i<count;i++){
    check(p+46<=end&&u32(p)===0x02014b50,"Diretório ZIP inválido");
    let flags=u16(p+8),method=u16(p+10),crc=u32(p+16),compressed=u32(p+20),length=u32(p+24),n=u16(p+28),x=u16(p+30),c=u16(p+32),local=u32(p+42);
    check(p+46+n+x+c<=end&&!(flags&1)&&[0,8].includes(method),"Entrada ZIP inválida ou criptografada");
    let nameBytes=bytes.subarray(p+46,p+46+n),name=(flags&2048)?utf8.decode(nameBytes):latin1(nameBytes);
    check(!names.has(name)&&local+30<=off&&u32(local)===0x04034b50,"Entrada duplicada ou cabeçalho inválido");
    names.add(name);
    let start=local+30+u16(local+26)+u16(local+28);
    check(start+compressed<=off&&u16(local+8)===method,"Conteúdo ZIP inválido");
    items.push({name,method,crc,compressed,length,start});
    p+=46+n+x+c;
  }
  check(p===end,"Diretório ZIP inconsistente");
  return items;
}
async function unzip(bytes,item,limit){
  check(item.length<=limit,"Arquivo descompactado acima do limite");
  let input=bytes.subarray(item.start,item.start+item.compressed),out;
  if(item.method===0){out=input;}
  else {
    check(typeof DecompressionStream==="function","Navegador sem suporte à descompressão. Utilize Chrome ou Edge atualizado.");
    let stream;
    try{stream=new Blob([input]).stream().pipeThrough(new DecompressionStream("deflate-raw"));}
    catch{throw new Error("Navegador sem suporte a ZIP deflate. Utilize Chrome ou Edge atualizado.");}
    const reader=stream.getReader(),parts=[];let total=0;
    try{while(true){let {done,value}=await reader.read();if(done)break;total+=value.byteLength;check(total<=item.length&&total<=limit,"Descompressão acima do limite");parts.push(value);}}
    catch(e){await reader.cancel().catch(()=>{});throw e;}
    out=new Uint8Array(total);let pos=0;for(const part of parts){out.set(part,pos);pos+=part.length;}
  }
  check(out.length===item.length&&crc32(out)===item.crc,"Integridade ZIP divergente (CRC ou tamanho)");
  return out;
}
export async function lerMembros(bytes){
  const entries=directory(bytes);
  check(entries.filter(x=>x.name==="logd.dat").length===1,"logd.dat não encontrado");
  const membros=[];let total=0;
  for(const item of entries){
    let name=item.name,value;
    if(name==="logd.dat")value=await unzip(bytes,item,MAX_TEXT);
    else if(/^[^/\\]+\.jez$/i.test(name)){
      const inner=await unzip(bytes,item,MAX_ZIP);
      const list=directory(inner);
      check(list.length===1&&list[0].name==="logd.dat","Estrutura de LOG histórico inesperada");
      value=await unzip(inner,list[0],MAX_TEXT);name+="/logd.dat";
    }else throw new Error("Membro inesperado: "+name);
    total+=value.length;check(total<=MAX_ZIP,"Total descompactado acima do limite");
    let lines=latin1(value).split(/\r\n|\n|\r/);if(lines.at(-1)==="")lines.pop();
    membros.push({name,lines});
  }
  return membros;
}
export function trechos(lines,context){
  const hits=new Set(),ranges=[];
  for(let i=0;i<lines.length;i++){
    if(!alvos.some(a=>norm(lines[i]).includes(a)))continue;
    hits.add(i);let a=Math.max(0,i-context),b=Math.min(lines.length,i+context+1),last=ranges.at(-1);
    if(last&&a<=last[1])last[1]=Math.max(last[1],b);else ranges.push([a,b]);
  }
  return {hits,ranges};
}
async function hash(bytes){return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),b=>b.toString(16).padStart(2,"0")).join("");}
export async function extrair(file,turno,context,manifesto){
  check(file.size<=MAX_ZIP,"Pacote acima de 256 MiB");
  const bytes=new Uint8Array(await file.arrayBuffer()),digest=await hash(bytes);
  let verificacao="SEM MANIFESTO: hash calculado, origem não conferida";
  if(manifesto){
    const itens=manifesto.turnos?.filter(t=>t.turno===turno)||[];
    const logs=itens.length===1?itens[0].arquivos?.filter(a=>a.tipo==="log")||[]:[];
    check(logs.length===1&&["ok","parcial"].includes(itens[0].status),"LOG ausente ou turno não coletado no manifesto");
    check(String(logs[0].arquivo).split(/[\/\\]/).at(-1)===file.name,"Nome do LOG diverge do manifesto");
    check(String(logs[0].sha256).toLowerCase()===digest,"SHA-256 divergente do manifesto");
    verificacao="SHA-256 conferido com o manifesto local";
  }
  const membros=await lerMembros(bytes);let total=0,parts=[`PACOTE ${turno}T — ${file.name}\n${verificacao}\nSHA-256: ${digest}`],size=0;
  for(const {name,lines} of membros){
    const {hits,ranges}=trechos(lines,context);total+=hits.size;
    parts.push(`\nMembro: ${name} | linhas: ${lines.length} | ocorrências: ${hits.size}`);
    for(const [a,b] of ranges){
      parts.push(`--- linhas ${a+1} a ${b} ---`);
      for(let i=a;i<b;i++){
        size+=lines[i].length+20;check(size<=MAX_REPORT,"Relatório acima do limite. Reduza a janela de contexto.");
        parts.push(`${hits.has(i)?">>> ":"    "}${String(i+1).padStart(6,"0")} | ${lines[i]}`);
      }
    }
  }
  parts.push(`Total neste pacote: ${total}`);
  return {total,report:parts.join("\n")};
}
if(typeof document!=="undefined" && document.getElementById("analisar")){
  const $=id=>document.getElementById(id);
  let result="";
  $("analisar").addEventListener("click",async()=>{
    result="";$("baixar").disabled=true;$("resultado").hidden=true;$("preview").textContent="";
    $("analisar").disabled=true;$("status").textContent="Lendo arquivos localmente…";
    try{
      const context=Number($("contexto").value);
      check(Number.isInteger(context)&&context>=1&&context<=200,"Contexto deve estar entre 1 e 200 linhas");
      const files=[$("log1").files[0],$("log2").files[0]];
      check(files.some(Boolean),"Selecione pelo menos um arquivo LOG");
      const mf=$("manifesto").files[0];
      let manifesto=null;
      if(mf){check(mf.size<=2*1024*1024,"Manifesto acima de 2 MiB");manifesto=JSON.parse(await mf.text());}
      const parts=["AUDITORIA LOCAL — DESMONTAGEM DA MR","As datas originais constam nas linhas. Pacotes históricos podem repetir eventos.","Não somar ocorrências entre pacotes sem deduplicação.",""];
      let status=[];
      for(let i=0;i<2;i++){
        if(!files[i]){parts.push(`PACOTE ${i+1}T: NÃO FORNECIDO\n`);status.push(`${i+1}T: não fornecido`);continue;}
        try{const r=await extrair(files[i],i+1,context,manifesto);parts.push(r.report,"");status.push(`${i+1}T: ${r.total} linhas com ocorrência`);}
        catch(e){parts.push(`PACOTE ${i+1}T: NÃO VERIFICADO — ${e.message}\n`);status.push(`${i+1}T: não verificado — ${e.message}`);}
      }
      result=parts.join("\n");$("preview").textContent=result;$("resultado").hidden=false;$("baixar").disabled=false;$("status").textContent=status.join("\n");
    }catch(e){$("status").textContent=e.message;}
    finally{$("analisar").disabled=false;}
  });
  $("baixar").addEventListener("click",()=>{
    if(!result)return;const url=URL.createObjectURL(new Blob([result],{type:"text/plain;charset=utf-8"}));
    const a=document.createElement("a");a.href=url;a.download="auditoria_mr.txt";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  });
}
