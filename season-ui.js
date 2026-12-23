// Calendar events use the booking's persistent ID, even after a reschedule.
function calendarFile(slot, timestamp=new Date()) {
  const utc=d=>d.toISOString().replace(/[-:]/g,"").replace(/\.\d{3}/,"");
  const text=value=>String(value).replace(/\\/g,"\\\\").replace(/\r\n|\r|\n/g,"\\n")
    .replace(/[,;]/g,c=>"\\"+c).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g,"");
  const bytes=new TextEncoder();
  function fold(line) {
    let result="",length=0;
    for(const char of line){
      const size=bytes.encode(char).length;
      if(length+size>75){result+="\r\n ";length=1;}
      result+=char;length+=size;
    }
    return result;
  }
  return ["BEGIN:VCALENDAR","VERSION:2.0","PRODID:-//Placement Desk//Campus Interviews//EN","CALSCALE:GREGORIAN",
    "BEGIN:VEVENT","UID:"+slot.uid+"@placement-desk","DTSTAMP:"+utc(timestamp),"SEQUENCE:"+(slot.revision||0),
    "DTSTART:"+utc(new Date(slot.start+"+05:30")),"DTEND:"+utc(new Date(slot.end+"+05:30")),
    "SUMMARY:"+text(slot.company+" · "+slot.role+" interview"),"DESCRIPTION:"+text("Interviewer: "+panelDescription(slot.interviewer)),
    "STATUS:CONFIRMED","END:VEVENT","END:VCALENDAR"].map(fold).join("\r\n")+"\r\n";
}

function downloadInterview(slot) {
  const url=URL.createObjectURL(new Blob([calendarFile(slot)],{type:"text/calendar;charset=utf-8"}));
  const a=document.createElement("a");
  a.href=url;a.download="interview-"+slot.start.slice(0,10)+".ics";a.click();
  setTimeout(()=>URL.revokeObjectURL(url),30000);
}

async function seasonPage(host) {
  const data=await request("/season");
  if(!host.isConnected)return;
  const holding=new Set(), placed=new Set(), companyByDrive=new Map(), companies=new Map();
  for(const d of data.drives){
    const key=d.company.trim().toLowerCase();
    if(!companies.has(key))companies.set(key,{name:d.company,drives:0,apps:0,offers:0,accepted:new Set()});
    const company=companies.get(key);company.drives++;companyByDrive.set(d.id,company);
  }
  const waits=stages().map(()=>({open:0,known:0,total:0,longest:0}));
  for(const a of data.applications){
    const c=companyByDrive.get(a.drive);
    c.apps++;
    if(a.everOffered)c.offers++;
    if(a.stage===3&&!a.outcome)holding.add(a.student);
    if(a.outcome==="Offer accepted"){placed.add(a.student);c.accepted.add(a.student);}
    if(!a.outcome){
      const w=waits[a.stage];w.open++;
      const time=Date.parse(a.since);
      if(Number.isFinite(time)){
        const days=Math.max(0,Math.floor((Date.now()-time)/86400000));
        w.known++;w.total+=days;w.longest=Math.max(w.longest,days);
      }
    }
  }
  const without=data.students.filter(s=>!placed.has(s.id)&&!holding.has(s.id));
  const metrics=[["Students",data.students.length],["With an accepted offer",placed.size],
    ["Still seeking an offer",without.length],["Offers received",data.applications.filter(a=>a.everOffered).length]];
  host.innerHTML='<h2>Placement season</h2><p class="muted">All companies and drives in this workspace. Placement counts each student once when they accept an offer. Students with neither an accepted nor a pending offer are counted as still seeking.</p>'+
    '<div class="metrics">'+metrics.map(([label,value])=>'<div class="metric">'+label+'<strong>'+value+'</strong></div>').join("")+'</div>'+
    '<h3>Company comparison</h3>'+table(["Company","Drives","Applications","Offers received","Students who accepted"],
    [...companies.values()].sort((a,b)=>a.name.localeCompare(b.name)).map(c=>'<tr><td>'+esc(c.name)+'</td><td>'+c.drives+'</td><td>'+c.apps+'</td><td>'+c.offers+'</td><td>'+c.accepted.size+'</td></tr>'))+
    '<h3>Time in current stage</h3><p class="muted">Open applications only. Averages use known stage dates.</p>'+
    table(["Stage","Open","Average wait","Longest wait","Unknown date"],waits.map((w,i)=>'<tr><td>'+esc(stages()[i])+'</td><td>'+w.open+'</td><td>'+(w.known?(w.total/w.known).toFixed(1)+' days':'—')+'</td><td>'+(w.known?w.longest+' days':'—')+'</td><td>'+(w.open-w.known)+'</td></tr>'))+
    '<details class="queue"><summary>Students still seeking an offer ('+without.length+')</summary>'+
    (without.length?table(["Name","Registration"],without.map(s=>'<tr><td>'+esc(s.name)+'</td><td>'+esc(s.registration)+'</td></tr>')):'<p>Every registered student has an accepted or pending offer.</p>')+'</details>';
}

async function recoveryPage(host) {
  const {panels}=await request("/recovery");
  if(!host.isConnected)return;
  host.innerHTML='<div class="bar"><h2>Cancellation recovery</h2><button data-tab="Interviews">Back to interviews</button></div><p class="muted">Cancel a panel’s remaining interviews for one day. Choose a replacement panel and a window confirmed with the affected students. All times are IST.</p>';
  if(!panels.length){host.insertAdjacentHTML("beforeend",'<p class="empty">No upcoming or pending interviews. Book an interview first.</p>');return;}
  host.insertAdjacentHTML("beforeend",'<form class="panel work-form" id="repair-form">'+selectField("Unavailable panel and day","panel",panels.map((p,i)=>option(i,p.day+" · "+panelDescription(p.interviewer)+" ("+p.count+")")).join(""))+
    field("Replacement interviewer email","replacement","","type=email required maxlength=100")+
    field("Available from (IST)","from","","type=datetime-local required")+field("Available until (IST)","until","","type=datetime-local required")+
    '<button class="primary">Preview cancellation</button></form><section aria-live="polite" id="repair-results"></section>');
  const form=$("repair-form"),output=$("repair-results");
  function defaults(){
    const p=panels[Number(form.elements.panel.value)];
    const today=new Date(Date.now()+330*60000).toISOString().slice(0,10);
    const day=p.day>today?p.day:new Date(Date.now()+86400000+330*60000).toISOString().slice(0,10);
    form.elements.from.value=day+"T10:00";form.elements.until.value=day+"T13:00";
    const team=interviewTeams.find(t=>t.email===p.interviewer || t.alternate===p.interviewer);
    form.elements.replacement.value=team ? (team.email===p.interviewer ? team.alternate : team.email) : "";
  }
  defaults();form.elements.panel.onchange=defaults;
  let serial=0;
  form.oninput=()=>{serial++;output.replaceChildren();};
  form.onsubmit=async event=>{
    event.preventDefault();const attempt=++serial;output.textContent="Checking existing interviews…";
    const panel=panels[Number(form.elements.panel.value)];
    const input={...Object.fromEntries(new FormData(form)),panel:panel.interviewer,day:panel.day};
    try{
      const {moves}=await request("/recovery/preview",input);
      if(attempt!==serial || !host.isConnected)return;
      const count=moves.filter(m=>m.next).length;
      output.innerHTML='<h3>Review cancellation</h3><p>'+count+' to rebook · '+(moves.length-count)+' awaiting a slot. Other bookings stay in place.</p>'+
        table(["Student / company","Original time (IST)","Replacement (IST)"],moves.map(m=>'<tr><td>'+esc(m.name)+'<small>'+esc(m.registration)+' · '+esc(m.company)+'</small></td><td>'+esc(m.start.replace("T"," "))+'</td><td>'+esc(m.next?m.next.replace("T"," ")+" – "+m.finish.slice(11):m.reason)+'</td></tr>'))+
        '<button class="primary" id="apply-recovery">Confirm cancellation and apply</button>';
      $("apply-recovery").onclick=async e=>{
        e.target.disabled=true;
        try{
          await request("/recovery/apply",{...input,reviewed:moves});
          if(!host.isConnected)return;
          await refresh(model.selected);
          $("notice").textContent=count+" interviews rebooked. "+(moves.length-count)+" awaiting a slot.";
        }catch(err){output.textContent=err.message+" Preview again before applying.";}
      };
    }catch(err){if(attempt===serial)output.textContent=err.message;}
  };
}

async function pilotPage(host) {
  const state=await request("/pilot");
  if(!host.isConnected)return;
  const demo=!!window.placementDemo;
  host.innerHTML='<h2>Campus pilot</h2><p class="muted">Manage staff sign-in and access to company drives.</p>';
  if(!state.owner){host.insertAdjacentHTML("beforeend","<p>Contact the workspace owner to recover your staff access or request a backup.</p>");return;}
  host.insertAdjacentHTML("beforeend",'<form class="panel work-form" id="staff-form"><h3>Add a staff account</h3>'+
    field("Staff name","username","","required minlength=2 maxlength=80 autocomplete=off")+
    selectField("Account role","role",option("coordinator","Placement coordinator")+option("recruiter","Company recruiter"))+
    '<label id="pilot-company">Company<select name="drive">'+model.drives.map(d=>option(d.id,d.company)).join("")+'</select></label>'+
    '<button class="primary">Create staff account</button></form><div role="status" class="panel" id="pilot-result" hidden></div>'+
    '<h3>Staff access</h3><div id="staff-list"></div>'+
    '<section class="panel"><h3>Backups and recovery</h3><div id="backup-info"></div></section>');
  const form=$("staff-form"),result=$("pilot-result");
  function status(message){result.hidden=false;result.textContent=message;}
  function drawStaff(accounts){
    $("staff-list").innerHTML=accounts.length?table(["Staff name","Role / company","Access","Actions"],accounts.map(a=>'<tr><td>'+esc(a.username)+'</td><td>'+esc(a.company||"Placement coordinator")+'</td><td>'+(a.enabled?"Active":"Disabled")+'</td><td><button data-staff="reset" data-id="'+esc(a.id)+'">'+(a.enabled?"Reset code":"Restore access")+'</button> '+(a.enabled?'<button data-staff="disable" data-id="'+esc(a.id)+'">Disable</button>':'')+'</td></tr>')):'<p>No named staff accounts yet.</p>';
  }
  const changeRole=()=>{$("pilot-company").hidden=form.elements.role.value!=="recruiter";};
  form.elements.role.onchange=changeRole;changeRole();drawStaff(state.accounts);
  async function manage(data){
    const reply=await request("/pilot/account",data);
    status(reply.code?"One-time display. Copy the sign-in code for "+data.username+": "+reply.code:"Access disabled.");
    const current=await request("/pilot");if(host.isConnected)drawStaff(current.accounts);
  }
  form.onsubmit=async e=>{
    e.preventDefault();const button=form.querySelector("button");button.disabled=true;
    try{await manage({...Object.fromEntries(new FormData(form)),drive:Number(form.elements.drive.value),action:"create"});form.reset();changeRole();}
    catch(err){status(err.message);}finally{button.disabled=false;}
  };
  $("staff-list").onclick=async e=>{
    const b=e.target.closest("[data-staff]");if(!b)return;
    const username=b.closest("tr").cells[0].textContent;
    if(!confirm((b.dataset.staff==="disable"?"Disable access":"Replace the access code")+" for "+username+" and end their sessions?"))return;
    b.disabled=true;
    try{await manage({action:b.dataset.staff,id:demo?b.dataset.id:Number(b.dataset.id),username});}
    catch(err){status(err.message);b.disabled=false;}
  };
  const info=$("backup-info");
  if(demo){
    const render=stamp=>{info.innerHTML='<p>Save placements and interviews at their current state. You can return to that checkpoint for the rest of this seven-day workspace.</p><p>Last checkpoint: '+(stamp?esc(new Date(stamp).toLocaleString()):'None')+'</p><button data-backup="snapshot">Save checkpoint</button> <button data-backup="restore" '+(stamp?'':'disabled')+'>Restore checkpoint</button>';};
    render(state.backup);
    info.onclick=async e=>{
      const b=e.target.closest("[data-backup]");if(!b)return;
      if(b.dataset.backup==="restore"&&!confirm("Restore this demo workspace to its saved checkpoint?"))return;
      if(b.dataset.backup==="snapshot" && !info.querySelector('[data-backup="restore"]').disabled && !confirm("Replace the saved demo checkpoint?"))return;
      b.disabled=true;
      try{await request("/pilot/"+b.dataset.backup,{});await refresh(model.selected);$("notice").textContent=b.dataset.backup==="restore"?"Demo checkpoint restored.":"Demo checkpoint saved.";}
      catch(err){status(err.message);b.disabled=false;}
    };
  }else{
    info.innerHTML='<p>On the server, run <code>py pilot.py backup backups/season.sqlite3</code> to save a verified copy. To recover into a new directory, run <code>py pilot.py restore backups/season.sqlite3 recovered</code>.</p><p>See the Campus pilot section in README.md for Docker commands, HTTPS setup and switching to the recovered database.</p>';
  }
}

function loadWorkspaceFeature(view){
  const host=$("content");
  host.textContent="Loading…";
  view(host).catch(err=>{if(host.isConnected)host.textContent=err.message;});
}
