const $ = id => document.getElementById(id);
const dialog = document.querySelector("dialog");
const esc = value => String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const option = (value, text, selected=false) => '<option value="'+esc(value)+'" '+(selected?'selected':'')+'>'+esc(text)+'</option>';
const active = () => model.drives.find(d => d.id === model.selected);
let pilotMode=false;
let role, model, tab = "Roster", mode, csvText, targetStudent;
const stages = () => model.stages;
function field(title,name,value="",attrs="required maxlength=100") {
  return '<label for="f-'+name+'">'+title+'</label><input id="f-'+name+'" name="'+name+'" value="'+esc(value)+'" '+attrs+'>';
}
async function request(path,data) {
  if (window.placementDemo) return window.placementDemo.request(path,data);
  const response = await fetch(path,data === undefined ? {} : {
    method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(data)
  });
  const result = await response.json();
  if (!response.ok) {
    if (response.status===401 && path!=="/login") {role=null;if(dialog.open)dialog.close();loginPage();}
    throw Error(result.error || "Could not complete request.");
  }
  return result;
}
function loginPage() {
  $("account").replaceChildren();
  $("page").innerHTML='<form class="login" id="login"><h1>Workspace sign in</h1><p id="hint"></p><label for="identity">Sign in as</label><select id="identity">'+option("coordinator","Workspace owner (terminal code)")+option("staff","Named staff account")+option("student","Student")+(pilotMode?"":option("recruiter","Company recruiter"))+'</select><div id="reg"></div>'+field("Access code","code","","type=password autocomplete=current-password required")+'<button>Sign in</button></form>';
  function change() {
    const student=$("identity").value==="student";
    $("reg").innerHTML=student?field("Registration number","registration"):$("identity").value==="staff"?field("Staff sign-in name","username"):"";
    $("hint").textContent=student?"Use the access code issued by your placement coordinator.":$("identity").value==="recruiter"?"Use the company code issued by the coordinator.":$("identity").value==="staff"?"Use the name and code issued by the workspace owner.":"Use the coordinator code printed in the terminal when the tracker starts.";
  }
  change();$("identity").onchange=change;
  if(window.placementDemo){
    const portals = [
      ["coordinator", "Placement coordinator", "Manage drives, eligibility and interview schedules."],
      ["recruiter", "Juniper Labs recruiter", "Review applicants, record feedback and make offers."],
      ["student", portalStudent.name + " · Student", portalStudent.registration]
    ];
    $("page").innerHTML = '<div class="demo-intro"><p class="eyebrow">Demo workspace</p><h1>Campus placements</h1><p>Choose your workspace. Grades, applications and interviews are sample records.</p></div>' +
      '<div class="cards">' + portals.map(([key, title, detail]) =>
        '<article class="panel"><h2>' + esc(title) + '</h2><p>' + esc(detail) + '</p><button data-demo="' + key + '">Enter workspace</button></article>'
      ).join("") + '</div><button id="reset-demo">Start a new workspace</button>';
  }
  if(window.placementDemo && location.hash){
    $("page").insertAdjacentHTML("beforeend",'<details class="queue"><summary>Staff sign-in</summary><form class="work-form" id="staff-login"><p>Use the name and access code issued for this workspace.</p>'+field("Staff name","username")+field("Access code","code","","type=password required")+'<button>Sign in</button></form></details>');
    $("staff-login").onsubmit=async e=>{e.preventDefault();try{role=(await request("/login",{...Object.fromEntries(new FormData(e.target)),role:"staff"})).role;await refresh();}catch(err){$("notice").textContent=err.message;}};
  }
  if ($("reset-demo")) $("reset-demo").onclick=()=>{if(confirm("Start a new workspace with the initial placement records?"))window.placementDemo.reset();};
  if (!$("login")) return;
  $("login").onsubmit=async e=>{
    e.preventDefault();
    try {
      const data=Object.fromEntries(new FormData(e.target));
      role=(await request("/login",{...data,role:$("identity").value})).role;
      await refresh();
    } catch(err){$("notice").textContent=err.message;}
  };
}
async function refresh(id) {
  if (!role) return loginPage();
  model=await request(role==="student"?"/dashboard":"/state?drive="+(id||""));
  $("notice").textContent="";
  $("account").innerHTML='<span class="muted">'+(role==="student"?"Student portal":role==="recruiter"?"Recruiter workspace":"Coordinator workspace")+'</span><button id="logout">Sign out</button>';
  if(window.placementDemo){
    const link=document.createElement("button");
    link.textContent="Share workspace";
    link.onclick=async()=>{try{await navigator.clipboard.writeText(location.href);$("notice").textContent="Workspace link copied. Open it in another browser and choose a role.";}catch(e){$("notice").textContent="Share this workspace link: "+location.href;}};
    $("account").prepend(link);
  }
  $("logout").onclick=async()=>{try{await request("/logout",{});role=null;model=null;tab="Roster";loginPage();}catch(err){$("notice").textContent=err.message;}};
  if(role==="student") studentPage();else {if(role==="recruiter" && !["Applications","Interviews","History"].includes(tab))tab="Applications";coordinatorPage();}
}
const badge = eligible => '<span class="pill '+(eligible?'yes':'')+'">'+(eligible?'Eligible':'Ineligible')+'</span>';
const rules = d => esc(d.branches.join(", "))+' · CGPA ≥ '+esc(d.cgpa)+' · Active backlogs ≤ '+esc(d.backlogs)+(d.salary?' · ₹'+Number(d.salary).toLocaleString('en-IN')+' / year':'');
function studentPage() {
  const s=model.student;
  const listings=model.drives.filter(d=>d.open || d.stage!=null).sort((a,b)=>(a.deadline||"9999").localeCompare(b.deadline||"9999"));
  $("page").innerHTML='<h1>'+esc(s.name)+'</h1><p class="muted">'+esc(s.registration)+' · '+esc(s.branch)+' · CGPA '+esc(s.cgpa)+' · Active backlogs '+s.backlogs+'</p><h2 style="margin-top:32px">Drives & applications</h2><div class="cards">'+listings.map(d=>'<article class="panel">'+badge(d.eligible)+'<h3>'+esc(d.role)+'</h3><strong>'+esc(d.company)+'</strong><p>'+rules(d)+'</p><p>'+esc(d.reasons.join(" ")||"Meets all requirements.")+'</p><p class="muted">'+(d.deadline?'Apply by '+esc(d.deadline):'Open deadline')+'</p>'+(d.stage!=null?'<p><b>'+esc(stages()[d.stage])+'</b></p>':d.eligible&&d.open?'<button data-apply="'+d.id+'">Apply to drive</button>':'')+'</article>').join("")+'</div>';
  $("page").insertAdjacentHTML("beforeend",studentExtras());
  if(!listings.length)$("page").insertAdjacentHTML("beforeend","<p>No open drives or applications yet.</p>");
}
function coordinatorPage() {
  const d=active();
  $("page").innerHTML='<div class="bar"><h1>Campus drives</h1>'+(role==="coordinator"?'<button class="primary" data-form="new">+ New drive</button>':'')+'</div><section class="drive"><label for="drive">Selected drive</label><select id="drive">'+model.drives.map(x=>option(x.id,x.company+" · "+x.role,x.id===d.id)).join("")+'</select><div class="bar"><div><h2>'+esc(d.role)+'</h2><p>'+rules(d)+'</p><p>'+(d.deadline?'Application deadline · '+esc(d.deadline):'Open deadline')+'</p></div>'+(role==="coordinator"?'<button data-form="edit">Edit criteria</button>':'')+'</div></section><nav aria-label="Drive workspace">'+(role==="coordinator"?["Roster","Applications","Interviews","Schedule builder","History","Analytics","Season dashboard","Campus pilot","Settings"]:["Applications","Interviews","History"]).map(t=>'<button data-tab="'+t+'" aria-pressed="'+(t===tab)+'">'+t+'</button>').join("")+'</nav><section id="content"></section>';
  $("drive").onchange=async e=>{e.target.disabled=true;try{await refresh(e.target.value);}catch(err){$("notice").textContent=err.message;e.target.disabled=false;}};
  renderTab();
  if(pilotMode && tab==="Settings")$("page").querySelector('[data-extra="recruiter"]')?.closest(".panel").remove();
  if(window.placementDemo){
    for(const el of $("page").querySelectorAll('[data-form="new"],[data-form="import"],[data-form="student"],[data-code]'))el.remove();
    if(tab==="Settings")$("page").querySelector('[data-extra="recruiter"]')?.closest(".panel").remove();
    if(tab==="Roster")for(const row of $("content").querySelectorAll("tr"))row.lastElementChild.remove();
  }
}
function table(head,rows) {
  return '<div class="scroll"><table><thead><tr>'+head.map(h=>'<th>'+h+'</th>').join("")+'</tr></thead><tbody>'+rows.join("")+'</tbody></table></div>';
}
function renderTab() {
  const students=model.students;
  const eligible=students.filter(s=>s.eligible).length;
  const person=s=>'<td>'+esc(s.name)+'<small>'+esc(s.registration)+' · '+esc(s.branch)+'</small></td>';
  if(tab==="Season dashboard")return loadWorkspaceFeature(seasonPage);
  if(tab==="Cancellation recovery")return loadWorkspaceFeature(recoveryPage);
  if(tab==="Campus pilot")return loadWorkspaceFeature(pilotPage);
  if(tab==="Schedule builder"){showPlanner().catch(e=>{$("notice").textContent=e.message;});return;}
  if(["Settings","Interviews","History"].includes(tab)){
    $("content").innerHTML=workspaceTab();return;
  }
  if(tab==="Analytics"){
    const counts=stages().map((_,i)=>students.filter(s=>s.stage!=null && s.stage>=i).length);
    const names=["Currently eligible","Applied","Assessment completed","Interview attended","Offer received"];
    $("content").innerHTML='<h2>Drive analytics</h2><p class="muted">Counts are per student for this drive. Each application counts toward its recorded stage and all earlier stages.</p><div class="metrics">'+[eligible,...counts].map((n,i)=>'<div class="metric">'+names[i]+'<strong>'+n+'</strong><div class="meter"><i style="width:'+100*n/Math.max(1,students.length)+'%"></i></div></div>').join("")+'</div>';
    renderBottlenecks();
  }else if(tab==="Applications"){
    $("content").innerHTML='<h2>Application tracking</h2><p class="muted">Record the furthest stage reached in this drive.</p>'+table(["Student","Eligibility","Recruitment stage","Decision"],students.map(s=>{
      const disabled=Boolean(s.outcome) || (s.stage==null && (!s.eligible || !model.open));
      return '<tr>'+person(s)+'<td>'+badge(s.eligible)+'</td><td><select aria-label="Stage for '+esc(s.name)+'" data-stage="'+s.id+'" '+(disabled?'disabled':'')+'>'+ '<option disabled '+(s.stage==null?'selected':'')+'>No application</option>'+stages().map((v,i)=>option(i,v,s.stage===i)).join("")+'</select></td><td>'+decisionActions(s)+'</td></tr>' ;
    }));
  }else{
    $("content").innerHTML='<div class="bar"><h2>Student roster</h2><div class="actions"><button data-form="import">Import CSV</button><button data-form="student">+ Add student</button></div></div><p class="muted">'+eligible+' of '+students.length+' students meet this drive’s criteria.</p>'+table(["Student","CGPA","Backlogs","Eligibility","Explanation","Portal access"],students.map(s=>'<tr>'+person(s)+'<td>'+s.cgpa.toFixed(2)+'</td><td>'+s.backlogs+'</td><td>'+badge(s.eligible)+'</td><td>'+esc(s.reasons.join(" ")||"Meets all requirements.")+'</td><td><button data-code="'+s.id+'">Issue code</button></td></tr>'));
  }
}
function openForm(action, studentId) {
  mode=action;csvText=null;targetStudent=studentId;
  const d=mode==="edit"?active():{};
  const names={student:"Add student",new:"New drive",edit:"Edit drive criteria",import:"Import student CSV",access:"Student access code"};
  $("title").textContent=names[mode];$("error").textContent="";$("result").textContent="";
  $("preview").hidden=mode!=="edit";$("save").hidden=false;$("save").disabled=false;
  $("save").textContent=mode==="import"?"Validate file":mode==="access"?"Issue code":"Save";
  if(extraForm(mode,studentId)){dialog.showModal();return;}
  if(mode==="import"){
    $("fields").innerHTML='<p>Upload a UTF-8 CSV with registration, name, branch, cgpa and backlogs. <a href="/sample.csv" download>Download sample CSV</a></p>'+field("CSV file","file","","type=file accept=.csv required");
    $("f-file").onchange=()=>{csvText=null;$("result").textContent="";$("save").textContent="Validate file";};
  }else if(mode==="access"){
    const s=model.students.find(s=>s.id===studentId);
    $("fields").textContent="Issue a sign-in code for "+s.name+" ("+s.registration+"). Issuing a new code replaces their previous code.";
  }else{
    const student=mode==="student";
    $("fields").innerHTML=(student?field("Student name","name")+field("Registration number","registration")+'<label for="branch">Branch</label><select id="branch" name="branch">'+model.branches.map(b=>option(b,b)).join("")+'</select>':
      field("Company","company",d.company)+field("Role","role",d.role)+field("Annual package in INR (0 if unknown)","salary",d.salary??0,"type=number min=0 max=1000000000 required")+field("Application deadline (optional)","deadline",d.deadline,"type=date")+'<fieldset><legend>Accepted branches</legend>'+model.branches.map(b=>'<label><input type="checkbox" name="branches" value="'+b+'" '+(d.branches?.includes(b)?'checked':'')+'> '+b+'</label>').join("")+'</fieldset>')+
      field(student?"CGPA":"Minimum CGPA","cgpa",d.cgpa,'type=number min=0 max=10 step=0.01 required')+field(student?"Active backlogs":"Maximum active backlogs","backlogs",d.backlogs??0,"type=number min=0 max=100 required");
  }
  dialog.showModal();
}
function formData(){
  const input=new FormData($("form"));
  return {...Object.fromEntries(input),branches:input.getAll("branches"),cgpa:Number(input.get("cgpa")),backlogs:Number(input.get("backlogs")),salary:Number(input.get("salary")),...(mode==="edit"?{id:model.selected}:{})};
}
$("cancel").onclick=()=>dialog.close();
$("fields").oninput=()=>{$("result").textContent="";$("error").textContent="";};
$("preview").onclick=async()=>{
  if(!$("form").reportValidity())return;
  try{
    const data=formData();
    const impact=await request("/preview",data);
    if(JSON.stringify(data)!==JSON.stringify(formData()))return;
    $("error").textContent="";
    $("result").textContent=["Gain eligibility ("+impact.gain.length+")",impact.gain.join("\n")||"None","Lose eligibility ("+impact.lose.length+")",impact.lose.join("\n")||"None"].join("\n");
  }catch(err){$("error").textContent=err.message;}
};
$("form").onsubmit=async e=>{
  e.preventDefault();$("save").disabled=true;$("error").textContent="";
  try{
    if(await submitExtra())return;
    if(mode==="access"){
      const res=await request("/access",{student:targetStudent});
      $("result").textContent="Student access code: "+res.code;$("save").hidden=true;return;
    }
    if(mode==="import"){
      const file=$("f-file").files[0];
      if(file.size>1000000)throw Error("Choose a CSV smaller than 1 MB.");
      const commit=csvText!==null;
      const source=commit?csvText:await file.text();
      const res=await request(commit?"/import/save":"/import/check",{csv:source});
      if(res.issues.length){csvText=null;$("save").textContent="Validate file";$("result").textContent=res.issues.join("\n");return;}
      if(!commit){csvText=source;$("save").textContent="Import "+res.count+" students";$("result").textContent=res.count+" valid rows. Ready to import.";return;}
      dialog.close();await refresh(model.selected);$("notice").textContent=res.count+" students imported.";return;
    }
    const res=await request(mode==="student"?"/students":"/drives",formData());
    dialog.close();await refresh(res.id||model.selected);
  }catch(err){(dialog.open?$("error"):$("notice")).textContent=err.message;}
  finally{$("save").disabled=false;}
};
$("page").addEventListener("click",async e=>{
  const btn=e.target.closest("button");if(!btn)return;
  if(btn.dataset.demo){
    try{role=(await request("/login",{role:btn.dataset.demo})).role;await refresh();}catch(err){$("notice").textContent=err.message;}return;
  }
  if(btn.dataset.calendar){const slot=model.slots.find(s=>s.id===Number(btn.dataset.calendar));if(slot)downloadInterview(slot);}
  if(btn.dataset.form)openForm(btn.dataset.form);
  if(btn.dataset.code)openForm("access",Number(btn.dataset.code));
  if(btn.dataset.tab){tab=btn.dataset.tab;coordinatorPage();}
  if(btn.dataset.apply){
    btn.disabled=true;
    try{await request("/apply",{drive:Number(btn.dataset.apply)});await refresh();}
    catch(err){$("notice").textContent=err.message;btn.disabled=false;}
  }
});
$("page").addEventListener("change",async e=>{
  const select=e.target;
  if(!select.dataset.stage)return;
  select.disabled=true;
  try{await request("/stage",{student:Number(select.dataset.stage),drive:model.selected,stage:Number(select.value)});await refresh(model.selected);}
  catch(err){renderTab();$("notice").textContent=err.message;}
});
request("/session").then(s=>{role=s.role;pilotMode=!!s.pilot;return refresh();}).catch(err=>{$("notice").textContent=err.message;});

function selectField(title,name,options) {
  return '<label for="f-'+name+'">'+title+'</label><select id="f-'+name+'" name="'+name+'" required>'+options+'</select>';
}
function decisionActions(s) {
  if(s.stage==null)return "—";
  const actions=s.outcome?esc(s.outcome):'<button data-extra="decision" data-id="'+s.id+'">Set outcome</button>';
  return actions+' <button data-extra="feedback" data-id="'+s.id+'">Add feedback</button>';
}
function timeline(events) {
  if(!events.length)return '<p class="empty">No recorded changes yet.</p>';
  return '<ol class="timeline">'+events.map(e=>'<li><small>'+esc(e.stamp?new Date(e.stamp).toLocaleString("en-IN",{timeZone:"Asia/Kolkata"})+" IST":"Before upgrade")+' · '+esc(e.actor)+(e.private?' · Internal feedback':'')+'</small><strong>'+esc(e.name)+' · '+esc(e.company)+'</strong>'+esc(e.detail)+'</li>').join("")+'</ol>';
}
function studentExtras(){
  const applications=model.drives.filter(d=>d.stage!=null);
  return '<section class="panel"><h2>My application decisions</h2>'+(!applications.length?'<p>No applications yet.</p>':applications.map(d=>'<p><strong>'+esc(d.company)+' · '+esc(d.role)+'</strong> '+(d.outcome?esc(d.outcome):'<button data-extra="studentDecision" data-id="'+d.id+'">Update decision</button>')+'</p>').join(""))+'</section><section class="cards"><article class="panel"><h2>My interviews</h2>'+slotList(model.slots,false)+'</article><article class="panel"><h2>Notifications</h2><p class="muted">Updated while your dashboard is open.</p>'+(model.alerts.map(a=>'<p>'+esc(a.detail)+' '+(a.read?'<small>Read</small>':'<button data-read="'+esc(a.key)+'">Mark read</button>')+'</p>').join("")||'<p>No notifications yet.</p>')+'</article></section><h2>Application history</h2>'+timeline(model.history);
}
function slotList(slots, editable){
  return slots.length?'<ol class="timeline">'+slots.map(s=>'<li><small>'+esc(s.company)+' · '+esc(s.role)+'</small><strong>'+esc(s.start.replace("T"," "))+' – '+esc(s.end.replace("T"," "))+' IST</strong>'+esc(s.name)+' · '+esc(s.registration)+'<small>'+esc(panelDescription(s.interviewer))+'</small><div><button data-calendar="'+s.id+'">Download calendar (.ics)</button></div>'+(editable?'<div><button data-extra="reschedule" data-id="'+s.id+'">Reschedule</button></div>':'')+'</li>').join("")+'</ol>':'<p class="empty">No interviews scheduled.</p>';
}
function workspaceTab(){
  if(tab==="History")return '<h2>Application history</h2>'+timeline(model.history);
  if(tab==="Interviews")return '<div class="bar"><h2>Interview schedule</h2><button data-extra="schedule" '+(model.students.some(s=>s.stage!=null&&!s.outcome)?'':'disabled')+'>Schedule interview</button></div><p class="muted">Schedule active applicants in campus time (IST).</p>'+(role==="coordinator"?'<button data-tab="Cancellation recovery">Cancellation recovery</button>':'')+slotList(model.slots,true);
  const d=active();
  const policies={allow:"Allow further applications",one:"One accepted offer",higher:"Only higher-paying drives after acceptance"};
  return '<div class="cards"><div class="panel"><h2>College placement policy</h2><p>Applies to all drives when a student holds an accepted offer.</p><p><b>'+esc(policies[model.policy])+'</b></p><button data-extra="policy">Change policy</button></div><div class="panel"><h2>Recruiter access</h2><p>Issue a sign-in code for '+esc(d.company)+' to manage its drives and applicants.</p><button data-extra="recruiter">Issue company code</button></div></div>';
}
function extraForm(kind,id){
  const names={schedule:"Schedule interview",reschedule:"Reschedule interview",decision:"Record outcome",studentDecision:"My decision",feedback:"Interview feedback",policy:"College placement policy",recruiter:"Company access code"};
  if(!names[kind])return false;
  $("title").textContent=names[kind];
  const opts=(values,sel)=>values.map(v=>option(v,v,v===sel)).join("");
  if(kind==="recruiter"){
    $("fields").textContent="Issuing a code replaces the previous code for "+active().company+".";
    $("save").textContent="Issue code";
  }else if(kind==="policy"){
    $("fields").innerHTML=selectField("Policy for students with an accepted offer","policy",[
      ["allow","Allow further applications"],["one","One accepted offer"],["higher","Only higher-paying drives after acceptance"]
    ].map(([v,t])=>option(v,t,v===model.policy)).join(""))+'<p>Higher-pay comparisons use annual packages in INR. A missing package prevents a comparison.</p>';
  }else if(kind==="feedback"){
    $("fields").innerHTML='<label for="notes">Internal feedback for the hiring team</label><textarea required maxlength="2000" id="notes" name="feedback"></textarea>';
  }else if(kind==="schedule" || kind==="reschedule"){
    const slot=kind==="reschedule"?model.slots.find(s=>s.id===id):{};
    const students=model.students.filter(s=>s.stage!=null && !s.outcome && (!slot.id || s.id===slot.student));
    $("fields").innerHTML=selectField("Applicant","student",students.map(s=>option(s.id,s.name+" · "+s.registration)).join(""))+field("Interviewer email","interviewer",slot.interviewer ?? interviewTeams.find(p=>p.company===active().company)?.email,"type=email required maxlength=100")+field("Starts (IST)","start",slot.start,"type=datetime-local required")+field("Ends (IST)","end",slot.end,"type=datetime-local required");
  }else{
    const student=kind==="studentDecision";
    const app=student?model.drives.find(d=>d.id===id):model.students.find(s=>s.id===id);
    const outcomes=student?["Withdrawn"]:role==="recruiter"?["Rejected"]:["Rejected","Withdrawn"];
    if(app.stage===3 && role!=="recruiter")outcomes.push("Offer accepted","Offer declined");
    $("fields").innerHTML='<p>Recording a final outcome closes this application.</p>'+selectField("Outcome","outcome",opts(outcomes));
  }
  return true;
}
async function submitExtra(){
  const paths={schedule:"/slot",reschedule:"/slot",decision:"/outcome",studentDecision:"/outcome",feedback:"/feedback",policy:"/policy",recruiter:"/recruiter-code"};
  if(!paths[mode])return false;
  const form=Object.fromEntries(new FormData($("form")));
  const payload={...form,drive:mode==="studentDecision"?targetStudent:model.selected,student:form.student?Number(form.student):targetStudent};
  if(mode==="reschedule")payload.id=targetStudent;
  if(mode==="policy")payload.mode=form.policy;
  const result=await request(paths[mode],payload);
  if(mode==="recruiter"){
    $("result").textContent=result.company+" recruiter code: "+result.code;
    $("save").hidden=true;
  }else{
    dialog.close();await refresh(model.selected);
  }
  return true;
}
$("page").addEventListener("click",async e=>{
  const btn=e.target.closest("button");if(!btn)return;
  if(btn.dataset.extra)openForm(btn.dataset.extra,Number(btn.dataset.id)||null);
  if(btn.dataset.read){
    try{await request("/read-alert",{key:btn.dataset.read});await refresh();}
    catch(err){$("notice").textContent=err.message;}
  }
});
setInterval(()=>{
  if(role==="student" && !dialog.open && !document.hidden)refresh().catch(e=>{$("notice").textContent=e.message;});
},window.placementDemo?5000:60000);
