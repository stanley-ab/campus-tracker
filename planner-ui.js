function renderBottlenecks(){
  const host=document.createElement("section");
  host.className="panel";$("content").append(host);
  host.innerHTML='<div class="bar"><h2>Placement bottlenecks</h2><label>Waiting at least <select id="waitDays">'+[1,3,7,14,30].map(n=>option(n,n+" days",n===7)).join("")+'</select></label></div><p class="muted">Time in the current stage for open applications.</p><div id="queue"></div>';
  function draw(){
    const days=Number($("waitDays").value);
    const waiting=model.students.filter(s=>s.stage!=null&&!s.outcome).map(s=>{
      const event=model.history.find(h=>h.student===s.id&&!h.private&&h.detail===stages()[s.stage]&&h.stamp);
      return {...s,age:event?Math.max(0,Math.floor((Date.now()-Date.parse(event.stamp))/86400000)):null};
    });
    const groups=stages().map((stage,i)=>{
      const rows=waiting.filter(s=>s.stage===i && s.age!==null && s.age>=days).sort((a,b)=>b.age-a.age);
      return '<details class="queue"><summary>'+esc(stage)+' <strong>'+rows.length+' waiting</strong></summary>'+(rows.length?table(["Applicant","Registration","Time in stage"],rows.map(s=>'<tr><td>'+esc(s.name)+'</td><td>'+esc(s.registration)+'</td><td>'+s.age+' days</td></tr>')):'<p>No applications exceed this threshold.</p>')+'</details>';
    });
    const unknown=waiting.filter(s=>s.age===null);
    if(unknown.length)groups.push('<details class="queue"><summary>Stage date unavailable · '+unknown.length+'</summary><p>'+unknown.map(s=>esc(s.name)).join(", ")+'</p></details>');
    $("queue").innerHTML=groups.join("");
  }
  draw();$("waitDays").onchange=draw;
}
async function showPlanner(){
  const host=$("content");host.innerHTML='<p>Loading active applications…</p>';
  const context=await request("/planning");
  if(host!==$("content") || tab!=="Schedule builder")return;
  const drives=[...new Map(context.jobs.map(j=>[j.drive,j])).values()];
  const students=[...new Map(context.jobs.map(j=>[j.student,j])).values()];
  host.innerHTML='<h2>Multi-company schedule builder</h2><p class="muted">Plan one campus day in IST across all drives. Edit availability, generate a proposal, then review the bookings before saving.</p>';
  if(!context.jobs.length){host.insertAdjacentHTML("beforeend","<p>No active pre-offer applications. Record an application first.</p>");return;}
  const time=(k,v)=>'<input aria-label="'+k+'" name="'+k+'" type="time" value="'+v+'" required>';
  const day=new Date(Date.now()+86400000+330*60000).toISOString().slice(0,10);
  host.insertAdjacentHTML("beforeend",'<form id="planner"><label>Interview date (IST) <input type="date" name="day" required value="'+day+'"></label><h3>Interviewer availability</h3>'+table(["Include","Company / role","Interviewer email","From","Until","Minutes"],drives.map(j=>'<tr data-panel="'+j.drive+'"><td><input aria-label="Include '+esc(j.company)+'" type="checkbox" name="enabled" checked></td><td>'+esc(j.company)+'<small>'+esc(j.role)+'</small></td><td><input aria-label="Interviewer email" name="email" type="email" value="'+esc(interviewTeams.find(p=>p.company===j.company)?.email || "")+'" required></td><td>'+time("start","10:00")+'</td><td>'+time("end","13:00")+'</td><td><input aria-label="Duration" name="duration" type="number" min="5" max="240" value="30" required></td></tr>'))+'<h3>Student availability</h3>'+table(["Student","From","Until"],students.map(j=>'<tr data-person="'+j.student+'"><td>'+esc(j.name)+'</td><td>'+time("start","10:00")+'</td><td>'+time("end","13:00")+'</td></tr>'))+'<button class="primary">Generate schedule</button></form><section id="proposal" aria-live="polite"></section>');
  const form=$("planner"),result=$("proposal");
  form.oninput=()=>{result.replaceChildren();};
  form.onsubmit=e=>{
    e.preventDefault();result.replaceChildren();
    try{
      const inputs={date:form.elements.day.value,panels:{},students:{}};
      for(const row of form.querySelectorAll("tr[data-panel],tr[data-person]")){
        const vals=Object.fromEntries([...row.querySelectorAll("input")].map(x=>[x.name,x.value]));
        if(row.dataset.panel && !row.querySelector("[name=enabled]").checked)continue;
        if(vals.end<=vals.start)throw Error("Each availability window needs an end after its start.");
        if(row.dataset.panel)inputs.panels[row.dataset.panel]={email:vals.email,start:vals.start,end:vals.end,duration:Number(vals.duration)};
        else inputs.students[row.dataset.person]={start:vals.start,end:vals.end};
      }
      if(!Object.keys(inputs.panels).length)throw Error("Select at least one company.");
      const {proposed,skipped}=proposeSchedule(inputs,context);
      result.innerHTML='<h3>Proposal · '+proposed.length+' interviews</h3>'+(proposed.length?table(["Student","Company","Interviewer","Time (IST)"],proposed.map(s=>'<tr><td>'+esc(s.name)+'</td><td>'+esc(s.company)+'</td><td>'+esc(panelDescription(s.interviewer))+'</td><td>'+esc(s.start.slice(11))+'–'+esc(s.end.slice(11))+'</td></tr>')):'')+(skipped.length?'<h3>Unscheduled · '+skipped.length+'</h3><ul>'+skipped.map(s=>'<li>'+esc(s.name)+' · '+esc(s.company)+': '+esc(s.reason)+'</li>').join("")+'</ul>':'')+(proposed.length?'<button class="primary" id="commitPlan">Save proposed bookings</button>':'');
      if(proposed.length)$("commitPlan").onclick=async e=>{
        e.target.disabled=true;
        try{const saved=await request("/batch",{inputs,bookings:proposed});await refresh(model.selected);$("notice").textContent=saved.count+" interviews saved. Open Interviews to see this drive’s schedule.";}
        catch(err){$("notice").textContent=err.message;await showPlanner();}
      };
    }catch(err){result.textContent=err.message;}
  };
}
