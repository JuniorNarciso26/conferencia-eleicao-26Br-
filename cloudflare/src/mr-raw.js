// Armazenamento privado de LOGs originais. O bucket não deve ter acesso público.
const SECTION=/^sp-71072-[0-9]{4}-[0-9]{4}$/;
const TOKEN=/^Bearer ([A-Za-z0-9_-]{43})$/;
const SHA=/^[0-9a-f]{64}$/;
const FILE=/^[A-Za-z0-9][A-Za-z0-9_.-]{0,150}-log\.jez$/i;
const MAX_BYTES=90000000;
const hexBytes=s=>Uint8Array.from(s.match(/../g),x=>parseInt(x,16)).buffer;

export async function mrRawRequest(request,env,path,h) {
  const fail=(code,status)=>h.error(code,status,request,env);
  const reply=data=>h.json({ok:true,...data},200,h.corsHeaders(request,env));
  const q=new URL(request.url).searchParams;
  const section=q.get("section")||"",turno=Number(q.get("turno")),digest=q.get("sha256")||"";
  if(path==="/api/mr/raw-upload"){
    if(request.method!=="POST")return fail("METHOD_NOT_ALLOWED",405);
    const match=TOKEN.exec(request.headers.get("Authorization")||"");
    if(!match)return fail("UNAUTHORIZED",401);
    const row=await env.DB.prepare("SELECT user_id FROM mr_sync_tokens WHERE token_hash=? AND expires_at>?")
      .bind(await h.sha256(match[1]),h.epoch()).first();
    if(!row||!h.isAdmin(env,{id:row.user_id}))return fail("UNAUTHORIZED",401);
    if(!env.MR_LOGS)return fail("R2_NOT_CONFIGURED",503);
    const filename=q.get("filename")||"",manifest=q.get("manifest_sha256")||"";
    const contentLength=request.headers.get("Content-Length")||"";
    const size=Number(contentLength);
    if(!SECTION.test(section)||![1,2].includes(turno)||!SHA.test(digest)||!SHA.test(manifest)||!FILE.test(filename))
      return fail("INVALID_LOG_METADATA",400);
    if(!/^[0-9]+$/.test(contentLength)||!Number.isSafeInteger(size)||size<=0||size>MAX_BYTES||!request.body)
      return fail("INVALID_LOG_SIZE",413);
    if(request.headers.get("Content-Type")!=="application/octet-stream")return fail("INVALID_CONTENT_TYPE",400);
    const key=`logs/v1/${section}/${turno}T/${digest}/${filename}`;
    let object;
    try {
      // O R2 confere o SHA-256 durante o recebimento, sem carregar o ZIP na memória do Worker.
      object=await env.MR_LOGS.put(key,request.body,{sha256:hexBytes(digest),storageClass:"Standard",
        httpMetadata:{contentType:"application/octet-stream"},customMetadata:{section,turno:String(turno),sha256:digest,manifest_sha256:manifest}});
    }catch{return fail("R2_UPLOAD_OR_CHECKSUM_FAILED",422);}
    if(!object||object.size!==size)return fail("R2_SIZE_MISMATCH",422);
    await env.DB.prepare("INSERT INTO mr_raw_logs(section_key,turno,sha256,file_name,size_bytes,object_key,manifest_sha256,uploaded_by,updated_at) VALUES(?,?,?,?,?,?,?,?,?) "+
      "ON CONFLICT(section_key,turno,sha256) DO UPDATE SET file_name=excluded.file_name,size_bytes=excluded.size_bytes,object_key=excluded.object_key,manifest_sha256=excluded.manifest_sha256,uploaded_by=excluded.uploaded_by,updated_at=excluded.updated_at")
      .bind(section,turno,digest,filename,size,key,manifest,String(row.user_id),h.epoch()).run();
    return reply({section,turno,sha256:digest,size_bytes:size});
  }
  if(!h.authorizedOrigin(request,env))return fail("ORIGIN_FORBIDDEN",403);
  const user=await h.identity(request,env);
  if(!h.isAdmin(env,user))return fail("FORBIDDEN",403);
  if(!env.MR_LOGS)return fail("R2_NOT_CONFIGURED",503);
  if(path==="/api/mr/raw-list"&&request.method==="GET"){
    if(!SECTION.test(section))return fail("INVALID_SECTION",400);
    const rows=await env.DB.prepare("SELECT turno,sha256,file_name,size_bytes,manifest_sha256,updated_at FROM mr_raw_logs WHERE section_key=? ORDER BY turno,updated_at DESC")
      .bind(section).all();
    return reply({section,logs:rows.results||[]});
  }
  if(path==="/api/mr/raw-download"&&request.method==="GET"){
    if(!SECTION.test(section)||![1,2].includes(turno)||!SHA.test(digest))return fail("INVALID_LOG_METADATA",400);
    const row=await env.DB.prepare("SELECT object_key,file_name,size_bytes FROM mr_raw_logs WHERE section_key=? AND turno=? AND sha256=?")
      .bind(section,turno,digest).first();
    if(!row||!FILE.test(row.file_name))return fail("NOT_SYNCED",404);
    const obj=await env.MR_LOGS.get(row.object_key);
    if(!obj||obj.size!==row.size_bytes)return fail("R2_OBJECT_UNAVAILABLE",503);
    // Sempre retorna apenas quando um administrador autenticado solicitou.
    return new Response(obj.body,{status:200,headers:{...h.corsHeaders(request,env),
      "Content-Type":"application/octet-stream","Content-Disposition":`attachment; filename="${row.file_name}"`,
      "Content-Length":String(obj.size),"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"}});
  }
  return fail("NOT_FOUND",404);
}
