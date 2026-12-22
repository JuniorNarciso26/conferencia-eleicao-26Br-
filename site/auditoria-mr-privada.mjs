const $=id=>document.getElementById(id);
const api=(window.CONF_CONFIG?.apiBaseUrl||"").replace(/\/+$/,"");
const token=sessionStorage.getItem("conferencia_eleitoral_token");
let entries=[],result="",resultSection="";
async function call(path,method="GET"){
  const response=await fetch(api+path,{method,headers:{Authorization:"Bearer "+token},cache:"no-store",credentials:"omit"});
  const data=await response.json();
  if(!response.ok||!data.ok)throw new Error(data.code||"API_INDISPONIVEL");
  return data;
}
function option(label,value){return new Option(label,value);}
function clearResult(){result="";resultSection="";$("resultado").hidden=true;$("preview").textContent="";$("baixar").disabled=true;}
function showSections(){
  clearResult();
  const zone=$("zona").value;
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
    $("status").textContent=entries.length?entries.length+" seções sincronizadas da nossa coleta.":"Nenhuma seção sincronizada. Faça a sincronização inicial no computador da coleta.";
  }catch(e){$("consulta").hidden=true;$("login").hidden=false;
    $("status").textContent=e.message==="FORBIDDEN"?"Acesso restrito aos administradores do projeto.":"API de LOGs indisponível. Verifique se a nova migration e o Worker foram publicados.";}
}
$("zona").addEventListener("change",showSections);
$("secao").addEventListener("change",()=>{clearResult();$("consultar").disabled=!$("secao").value;});
$("consultar").addEventListener("click",async()=>{
  clearResult();const key=$("secao").value;if(!key)return;
  $("consultar").disabled=true;$("status").textContent="Consultando relatório privado…";
  try{const data=await call("/api/mr/report?section="+encodeURIComponent(key));
    if($("secao").value!==key)return;
    result=data.report;resultSection=key;$("preview").textContent=result;
    $("metadados").textContent="Seção "+key+" • Sincronizada em "+new Date(data.updated_at*1000).toLocaleString("pt-BR");
    $("resultado").hidden=false;$("baixar").disabled=false;$("status").textContent="Relatório recuperado da nossa coleta.";
  }catch(e){$("status").textContent="Não foi possível recuperar: "+e.message;}
  finally{$("consultar").disabled=!$("secao").value;}
});
$("baixar").addEventListener("click",()=>{
  if(!result)return;const url=URL.createObjectURL(new Blob([result],{type:"text/plain;charset=utf-8"}));
  const a=document.createElement("a");a.href=url;a.download="mr_"+resultSection+".txt";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
});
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
