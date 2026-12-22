import {mrRawRequest} from "./mr-raw.js";
// Área administrativa privada. Nenhum acesso público ao conteúdo dos LOGs.
const SECTION = /^sp-71072-[0-9]{4}-[0-9]{4}$/;
const TOKEN = /^Bearer ([A-Za-z0-9_-]{43})$/;
export async function mrRequest(request, env, path, h) {
  const fail=(code,status)=>h.error(code,status,request,env);
  const reply=(data)=>h.json({ok:true,...data},200,h.corsHeaders(request,env));
  const now=h.epoch();
  if(path.startsWith("/api/mr/raw-"))return mrRawRequest(request,env,path,h);
  if(path==="/api/mr/sync"||path==="/api/mr/sync-finish"){
    if(request.method!=="POST")return fail("METHOD_NOT_ALLOWED",405);
    const match=TOKEN.exec(request.headers.get("Authorization")||"");
    if(!match)return fail("UNAUTHORIZED",401);
    const digest=await h.sha256(match[1]);
    const row=await env.DB.prepare("SELECT user_id FROM mr_sync_tokens WHERE token_hash=? AND expires_at>?").bind(digest,now).first();
    if(!row||!h.isAdmin(env,{id:row.user_id}))return fail("UNAUTHORIZED",401);
    if(path==="/api/mr/sync-finish"){
      await env.DB.prepare("DELETE FROM mr_sync_tokens WHERE token_hash=?").bind(digest).run();
      return reply({});
    }
    let body;
    try{body=await h.readBody(request,180000);}catch(e){return fail(e.message,400);}
    if(!SECTION.test(body?.section||"")||typeof body?.report!=="string"||
      !body.report.startsWith("AUDITORIA LOCAL — DESMONTAGEM DA MR\nSeção: "+body.section+"\n")||
      (body.report.match(/SHA-256 conferido com manifesto: [0-9a-f]{64}/g)||[]).length!==2||
      body.report.includes("NÃO VERIFICADO:"))return fail("INVALID_REPORT",400);
    await env.DB.prepare("INSERT INTO mr_private_reports(section_key,report,uploaded_by,updated_at) VALUES(?,?,?,?) "+
      "ON CONFLICT(section_key) DO UPDATE SET report=excluded.report,uploaded_by=excluded.uploaded_by,updated_at=excluded.updated_at")
      .bind(body.section,body.report,String(row.user_id),now).run();
    return reply({section:body.section});
  }
  if(!h.authorizedOrigin(request,env))return fail("ORIGIN_FORBIDDEN",403);
  const user=await h.identity(request,env);
  if(!h.isAdmin(env,user))return fail("FORBIDDEN",403);
  if(path==="/api/mr/sync-token"&&request.method==="POST"){
    const token=h.randomToken(),digest=await h.sha256(token);
    await env.DB.batch([
      env.DB.prepare("DELETE FROM mr_sync_tokens WHERE expires_at<=? OR user_id=?").bind(now,String(user.id)),
      env.DB.prepare("INSERT INTO mr_sync_tokens(token_hash,user_id,expires_at) VALUES(?,?,?)").bind(digest,String(user.id),now+3600)
    ]);
    return reply({token,expires_in:3600});
  }
  if(path==="/api/mr/sections"&&request.method==="GET"){
    const rows=await env.DB.prepare("SELECT section_key,MAX(updated_at) AS updated_at FROM (SELECT section_key,updated_at FROM mr_private_reports UNION ALL SELECT section_key,updated_at FROM mr_raw_logs) GROUP BY section_key ORDER BY section_key LIMIT 10000").all();
    return reply({sections:rows.results||[]});
  }
  if(path==="/api/mr/report"&&request.method==="GET"){
    const section=new URL(request.url).searchParams.get("section")||"";
    if(!SECTION.test(section))return fail("INVALID_SECTION",400);
    const row=await env.DB.prepare("SELECT section_key,report,updated_at FROM mr_private_reports WHERE section_key=?").bind(section).first();
    if(!row)return fail("NOT_SYNCED",404);
    return reply({section:row.section_key,report:row.report,updated_at:row.updated_at});
  }
  return fail("NOT_FOUND",404);
}
