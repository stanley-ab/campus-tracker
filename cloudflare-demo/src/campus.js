function seasonData(db) {
  const transitions = new Map();
  for (const event of db.events) {
    if (!event.private && event.stamp && stages.includes(event.detail))
      transitions.set([event.student,event.drive,event.detail].join("/"),event.stamp);
  }
  return {
    students:db.students.map(({id,name,registration})=>({id,name,registration})),
    drives:db.drives.map(({id,company})=>({id,company})),
    applications:db.apps.map(({student,drive,stage,outcome})=>({
      student,drive,stage,outcome,everOffered:stage===3||transitions.has([student,drive,stages[3]].join("/")),since:transitions.get([student,drive,stages[stage]].join("/"))||null
    }))
  };
}

function cancelledPanels(db) {
  const groups=new Map();
  for(const s of db.slots){
    if(!s.pending_day && s.start<=campusTime())continue;
    const day=s.pending_day || s.start.slice(0,10), key=s.interviewer+"|"+day;
    const group=groups.get(key)||{day,interviewer:s.interviewer,count:0};
    group.count++;groups.set(key,group);
  }
  return [...groups.values()].sort((a,b)=>a.day.localeCompare(b.day)||a.interviewer.localeCompare(b.interviewer));
}

function recoverPanel(db,input,commit) {
  const panel=String(input.panel||"").trim().toLowerCase(), replacement=String(input.replacement||"").trim().toLowerCase();
  const stamp=s=>new Date(s+"Z").getTime(), display=n=>new Date(n).toISOString().slice(0,16);
  const low=stamp(input.from),high=stamp(input.until);
  if(!panel || !replacement || replacement.length>100 || !Number.isFinite(low) || !Number.isFinite(high) ||
     display(low)!==input.from || display(high)!==input.until || input.from<=campusTime() ||
     low>=high || input.from.slice(0,10)!==input.until.slice(0,10))fail("Choose a future replacement window on one campus day.");
  const affected=db.slots.filter(s=>s.interviewer===panel && (s.pending_day===input.day ||
      (!s.pending_day && s.start.slice(0,10)===input.day && s.start>campusTime())))
      .sort((a,b)=>a.start.localeCompare(b.start)||a.id-b.id);
  if(!affected.length)fail("No affected interviews remain. Reload the panel list.");
  const ids=new Set(affected.map(s=>s.id));
  const frozen=db.slots.filter(s=>!s.pending_day&&!ids.has(s.id)&&s.start<input.until&&s.end>input.from)
    .map(s=>({student:s.student,interviewer:s.interviewer,start:stamp(s.start),end:stamp(s.end)}));
  const day=input.from.slice(0,10);
  const blocked=(replacement===panel&&day===input.day)||db.outages.some(o=>o.panel===replacement&&o.day===day);
  const moves=affected.map(s=>{
    const duration=stamp(s.end)-stamp(s.start);
    let candidate=low;
    for(const other of frozen.sort((a,b)=>a.start-b.start)){
      if((other.student===s.student||other.interviewer===replacement)&&candidate<other.end&&candidate+duration>other.start)
        candidate=other.end;
    }
    const fits=!blocked && candidate+duration<=high;
    if(fits)frozen.push({student:s.student,interviewer:replacement,start:candidate,end:candidate+duration});
    const student=db.students.find(p=>p.id===s.student);
    return {id:s.id,uid:s.uid,revision:s.revision||0,student:s.student,drive:s.drive,
      name:student.name,registration:student.registration,company:db.drives.find(d=>d.id===s.drive).company,
      start:s.start,end:s.end,next:fits?display(candidate):null,finish:fits?display(candidate+duration):null,
      reason:fits?"":blocked?"Panel is unavailable that day.":"No conflict-free slot fits the window."};
  });
  if(commit){
    if(JSON.stringify(input.reviewed)!==JSON.stringify(moves))fail("The schedule changed. Preview the cancellation again.");
    if(!db.outages.some(o=>o.panel===panel&&o.day===input.day))db.outages.push({panel,day:input.day});
    for(const m of moves){
      const s=affected.find(a=>a.id===m.id);
      if(!m.next && s.pending_day)continue;
      s.revision=(s.revision||0)+1;s.pending_day=m.next?null:input.day;
      if(m.next)Object.assign(s,{interviewer:replacement,start:m.next,end:m.finish});
      db.events.push({id:db.events.length+1,student:s.student,drive:s.drive,actor:"coordinator",private:false,
        stamp:new Date().toISOString(),detail:m.next?"Interview rescheduled · "+m.start+" → "+m.next+" IST · "+replacement:
        "Interview cancelled · "+m.start+" IST · awaiting a new slot"});
    }
  }
  return {moves};
}

async function codeDigest(code){
  const buffer=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(code));
  return Array.from(new Uint8Array(buffer),v=>v.toString(16).padStart(2,"0")).join("");
}

async function demoPilot(db,path,input,owner){
  if(path==="/pilot")return {owner,accounts:owner?db.staff.map(({id,username,role,company,digest})=>({id,username,role,company,enabled:!!digest})):[],
    backup:owner?db.checkpoint?.stamp:null};
  if(!owner)fail("Workspace owner access required.");
  if(path==="/pilot/snapshot"){
    const {staff,checkpoint,...records}=db;
    db.checkpoint={stamp:new Date().toISOString(),records:structuredClone(records)};
    return {ok:true};
  }
  if(path==="/pilot/restore"){
    if(!db.checkpoint)fail("Create a demo snapshot first.");
    Object.assign(db,structuredClone(db.checkpoint.records));
    return {ok:true};
  }
  if(path!=="/pilot/account")fail("Unknown pilot action.");
  const code=crypto.randomUUID();
  let account=db.staff.find(a=>a.id===input.id);
  if(input.action==="create"){
    const username=String(input.username||"").trim();
    if(username.length<2||username.length>80||db.staff.length>=30||db.staff.some(a=>a.username.toLowerCase()===username.toLowerCase()))
      fail("Use a unique staff name (2–80 characters). Each demo supports 30 staff accounts.");
    if(!["coordinator","recruiter"].includes(input.role))fail("Choose a staff role.");
    const company=input.role==="recruiter"?db.drives.find(d=>d.id===input.drive)?.company:"";
    if(company==null)fail("Choose a company.");
    account={id:crypto.randomUUID(),username,role:input.role,company,generation:0};db.staff.push(account);
  }else if(!account||!["reset","disable"].includes(input.action))fail("Choose an existing staff account.");
  account.digest=input.action==="disable"?null:await codeDigest(code);account.generation++;
  return account.digest?{code}:{ok:true};
}
