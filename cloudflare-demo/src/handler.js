const json=(data,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"no-store"}});
const roomRoles=["coordinator","recruiter","student"];
async function serve(req,env){
  const url=new URL(req.url);
  if(!url.pathname.startsWith("/api/"))return new Response("Not found",{status:404});
  const path=url.pathname.slice(4),post=req.method==="POST";
  const reads=["/session","/state","/dashboard","/planning","/season","/recovery","/pilot"];
  if(reads.includes(path)?req.method!=="GET":!post)return json({error:"Invalid method."},405);
  const now=Date.now();
  let input={};
  if(post){
    if(req.headers.get("Origin") && req.headers.get("Origin")!==url.origin)return json({error:"Same-origin requests only."},403);
    if(!(req.headers.get("Content-Type")||"").includes("application/json"))return json({error:"JSON required."},400);
    const raw=await req.text();if(raw.length>128000)return json({error:"Request too large."},413);
    input=JSON.parse(raw);if(!input||Array.isArray(input)||typeof input!=="object")return json({error:"Expected a record."},400);
  }
  const sql=env.DB;
  if(path==="/rooms"){
    const id=crypto.randomUUID();
    await sql.batch([sql.prepare("DELETE FROM sessions WHERE expires<?").bind(now),
      sql.prepare("DELETE FROM rooms WHERE expires<?").bind(now),
      sql.prepare("INSERT INTO rooms(id,state,version,expires) VALUES(?,?,0,?)").bind(id,JSON.stringify(seed()),now+7*86400000)]);
    return json({room:id});
  }
  const room=req.headers.get("X-Workspace")||"",token=(req.headers.get("Authorization")||"").slice(7);
  const record=await sql.prepare("SELECT state,version FROM rooms WHERE id=? AND expires>?").bind(room,now).first();
  if(!record)return path==="/session"?json({role:null}):json({error:"Workspace expired. Start a fresh demo workspace."},404);
  const db=JSON.parse(record.state);
  upgradeRoster(db);
  upgradeRoster(db.checkpoint?.records);
  db.staff??=[];db.outages??=[];
  for(const s of db.slots)s.uid??=room+"-"+s.id;
  if(path==="/login"){
    let identity=input.role, role=input.role;
    if(input.role==="staff"){
      const digest=await codeDigest(String(input.code||""));
      const staff=db.staff.find(a=>a.username.toLowerCase()===String(input.username||"").trim().toLowerCase() && a.digest===digest);
      if(!staff)return json({error:"Check your staff name and access code."},401);
      identity="staff/"+staff.id+"/"+staff.generation;role=staff.role;
    }else if(!roomRoles.includes(role))return json({error:"Choose a demo role."},400);
    const key=crypto.randomUUID();
    await sql.prepare("INSERT INTO sessions VALUES(?,?,?,?)").bind(key,room,identity,now+8*3600000).run();
    return json({token:key,role});
  }
  const session=await sql.prepare("SELECT role FROM sessions WHERE token=? AND room=? AND expires>?").bind(token,room,now).first();
  const identity=session?.role||"";
  const member=db.staff.find(a=>a.digest && identity==="staff/"+a.id+"/"+a.generation);
  const role=roomRoles.includes(identity)?identity:member?.role;
  if(path==="/session")return json({role:role||null});
  if(!role)return json({error:"Session expired. Reload and choose a demo role."},401);
  if(path==="/logout"){await sql.prepare("DELETE FROM sessions WHERE token=?").bind(token).run();return json({});}
  const previousEvents=db.events.length;
  const result=path.startsWith("/pilot") && role==="coordinator"?
    await demoPilot(db,path,input,identity==="coordinator"):operation(db,role,path+url.search,input,member?.company);
  if(member)for(const event of db.events.slice(previousEvents))event.actor=member.username+" ("+role+")";
  if(post && !["/preview","/recovery/preview"].includes(path)){
    const state=JSON.stringify(db);if(state.length>500000)return json({error:"This demo workspace is full. Start a fresh one."},400);
    const update=await sql.prepare("UPDATE rooms SET state=?,version=version+1 WHERE id=? AND version=?").bind(state,room,record.version).run();
    if(!update.meta.changes)return json({error:"Another session changed this workspace. Refresh and retry."},409);
  }
  return json(result);
}
export default {async fetch(req,env){try{return await serve(req,env);}catch(err){
  if(/D1_|SQLITE/.test(String(err)))return json({error:"Workspace database unavailable."},503);
  return json({error:err.message||"Invalid request."},400);
}}};
