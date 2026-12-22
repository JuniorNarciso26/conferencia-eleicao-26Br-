import {extrair} from "./auditoria-mr.mjs";
const $=id=>document.getElementById(id);
const api=(window.CONF_CONFIG?.apiBaseUrl||"").replace(/\/+$/,"");
const token=sessionStorage.getItem("conferencia_eleitoral_token");
let entries=[],result="",resultSection="",activeKey="",version=0;
const headers=()=>({Authorization:"Bearer "+token});
async function call(path,method="GET"){
  const response=await fetch(api+path,{method,headers:headers(),cache:"no-store",credentials:"omit"});
  const data=await response.json();
  if(!response.ok||!data.ok)throw new Error(data.code||"API_INDISPONIVEL");
  return data;
}
function option(label,value){return new Option(label,value);}
function clearResult(){version++;result="";resultSection="";activeKey="";$("resultado").hidden=true;$("originais").hidden=true;$("preview").textContent="";$("arquivos").replaceChildren();$("baixar").disabled=true;}
function showSections(){
  clearResult();const zone=$("zona").value;
  $("secao").replaceChildren(option("Selecione",""),...entries.filter(e=>e.section_key.split("-")[2]===zone).map(e=>option(e.section_key.split("-")[3],e.section_key)));
  $("secao").disabled=!zone;$("consultar").disabled=true;
}
async function load(){
  clearResult();$("zona").disabled=$("secao").disabled=$("consultar").disabled=true;
  if(!token){$("login").hidden=false;$("status").textContent="Entre com GitHub para consultar os LOGs privados.";return;}
  try{
    const data=await call("/api/mr/sections");entries=data.sections;
    $("consulta").hidden=false;$("login").hidden=true;
    const zones=[...new Set(entries.map(e=>e.section_key.split("-")[2]))];
    $("zona").replaceChildren(option("Selecione",""),...zones.map(z=>option(z,z)));
    $("zona").disabled=!zones.length;showSections();
    $("status").textContent=entries.length?entries.length+" seções catalogadas.":"Nenhuma seção sincronizada. Execute a sincronização inicial no computador da coleta.";
  }catch(e){$("consulta").hidden=true;$("login").hidden=false;
    $("status").textContent=e.message==="FORBIDDEN"?"Acesso restrito aos administradores do projeto.":"API de LOGs indisponível. Verifique se as migrations, o bucket R2 e o Worker foram implantados.";}
}
function download(data,name){
  const url=URL.createObjectURL(data);const a=document.createElement("a");a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
async function original(key,item){
  const params=new URLSearchParams({section:key,turno:String(item.turno),sha256:item.sha256});
  const r=await fetch(api+"/api/mr/raw-download?"+params,{headers:headers(),cache:"no-store",credentials:"omit"});
  if(!r.ok)throw new Error("Falha ao recuperar LOG "+item.turno+"T");
  const data=await r.arrayBuffer();
  if(data.byteLength!==item.size_bytes)throw new Error("Tamanho do LOG divergente");
  const digest=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",data)),b=>b.toString(16).padStart(2,"0")).join("");
  if(digest!==item.sha256)throw new Error("SHA-256 do LOG divergente");
  return new File([data],item.file_name,{type:"application/octet-stream"});
}
function showOriginals(key,items){
  $("arquivos").replaceChildren();
  for(const item of items){
    const b=document.createElement("button");b.type="button";b.className="cta";
    b.textContent="Baixar "+item.turno+"T — "+item.sha256.slice(0,8)+" ("+Math.round(item.size_bytes/1024)+" KB)";
    b.title=item.file_name+" • "+item.sha256;
    b.addEventListener("click",async()=>{b.disabled=true;
      try{const file=await original(key,item);download(file,file.name);$("status").textContent="LOG original conferido e disponível para download.";}
      catch(e){$("status").textContent=e.message;}finally{b.disabled=false;}
    });
    $("arquivos").appendChild(b);
  }
  $("originais").hidden=!items.length;
}
$("zona").addEventListener("change",showSections);
$("secao").addEventListener("change",()=>{clearResult();$("consultar").disabled=!$("secao").value;});
$("consultar").addEventListener("click",async()=>{
  clearResult();const key=$("secao").value;if(!key)return;
  const current=version;activeKey=key;$("consultar").disabled=true;$("status").textContent="Recuperando LOGs originais do armazenamento privado…";
  try{
    const listing=await call("/api/mr/raw-list?section="+encodeURIComponent(key));
    if(version!==current)return;
    const items=listing.logs||[];showOriginals(key,items);
    if(items.length){
      const context=Number($("contexto").value),parts=["AUDITORIA LOCAL DA COLETA — DESMONTAGEM DA MR","Seção: "+key,"Origem: pacotes originais arquivados no R2; versão mais recentemente sincronizada por turno.","Não somar ocorrências de pacotes históricos sem deduplicação.",""];
      let counts=[];
      for(const turno of [1,2]){
        const item=items.find(x=>x.turno===turno);
        if(!item){parts.push("PACOTE "+turno+"T — NÃO SINCRONIZADO\n");counts.push(turno+"T: não sincronizado");continue;}
        try{
          const file=await original(key,item);
          const mf={turnos:[{turno,status:"ok",arquivos:[{tipo:"log",arquivo:item.file_name,sha256:item.sha256}]}]};
          const r=await extrair(file,turno,context,mf);
          parts.push("Manifesto local (hash declarado na sincronização): "+item.manifest_sha256,r.report,"");
          counts.push(turno+"T: "+r.total+" ocorrências");
        }catch(e){parts.push("PACOTE "+turno+"T — NÃO VERIFICADO: "+e.message,"");counts.push(turno+"T: não verificado");}
        if(version!==current)return;
      }
      result=parts.join("\n");$("metadados").textContent="Seção "+key+" — original R2";$("status").textContent=counts.join(" | ");
    }else{
      const data=await call("/api/mr/report?section="+encodeURIComponent(key));if(version!==current)return;
      result=data.report;$("metadados").textContent="Relatório antigo: trechos sincronizados, sem pacote original no R2.";$("status").textContent="Somente o relatório anterior está disponível. Sincronize os LOGs originais.";
    }
    resultSection=key;$("preview").textContent=result;$("resultado").hidden=false;$("baixar").disabled=false;
  }catch(e){if(version===current)$("status").textContent="Não foi possível recuperar: "+e.message;}
  finally{if(version===current)$("consultar").disabled=!$("secao").value;}
});
$("baixar").addEventListener("click",()=>{if(result)download(new Blob([result],{type:"text/plain;charset=utf-8"}),"mr_"+resultSection+".txt");});
$("gerar").addEventListener("click",async()=>{
  $("gerar").disabled=true;
  try{const data=await call("/api/mr/sync-token","POST");$("token").value=data.token;$("instrucoes").hidden=false;$("syncStatus").textContent="Código gerado.";}
  catch(e){$("syncStatus").textContent="Não foi possível gerar o código: "+e.message;}
  finally{$("gerar").disabled=false;}
});
$("copiar").addEventListener("click",async()=>{
  try{await navigator.clipboard.writeText($("token").value);$("syncStatus").textContent="Código copiado.";}
  catch{$("token").select();$("syncStatus").textContent="Selecione e copie o código manualmente.";}
});
$("recarregar").addEventListener("click",load);load();
