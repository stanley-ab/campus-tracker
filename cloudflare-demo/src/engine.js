  const stages=["Applied","Assessment completed","Interview attended","Offer received"];
  const branches=["CS","IT","ECE","EE","ME","CE"];
  const campusTime=(offset=0)=>new Date(Date.now()+330*60000+offset).toISOString().slice(0,16);

  const rosterVersion = 2;

  function rosterWithAcademics(existingStudents = []) {
    const academicRecords = [
      {cgpa:8.6, backlogs:0}, {cgpa:7.5, backlogs:1}, {cgpa:8.1, backlogs:0},
      {cgpa:7.2, backlogs:0}, {cgpa:8.3, backlogs:0}
    ];
    const existing = new Map(existingStudents.map(student => [student.id, student]));
    return campusRoster.map((student, index) => ({...academicRecords[index], ...existing.get(student.id), ...student}));
  }

  function upgradeRoster(records) {
    if (!records || records.rosterVersion === rosterVersion) return;
    records.students = rosterWithAcademics(records.students);
    for (const drive of records.drives) {
      drive.branches = [...new Set(drive.branches.map(branch => branch === "CSE" ? "CS" : branch))];
    }
    // Keep formerly distinct interviewers distinct so prior conflict checks still hold.
    const aliases = new Map([
      ["panel@juniper.example", interviewTeams[0].email],
      ["team@indigo.example", interviewTeams[1].email],
      ["panel1@campus.example", interviewTeams[0].alternate],
      ["panel2@campus.example", interviewTeams[1].alternate],
      ["relief@campus.example", "scheduling@placementdesk.example"]
    ]);
    for (const slot of records.slots) slot.interviewer = aliases.get(slot.interviewer) || slot.interviewer;
    for (const outage of records.outages || []) outage.panel = aliases.get(outage.panel) || outage.panel;
    for (const event of records.events) {
      if (!event.private && event.detail.startsWith("Interview rescheduled · ")) {
        const parts = event.detail.split(" · ");
        const last = parts.length - 1;
        if (aliases.has(parts[last])) {
          parts[last] = aliases.get(parts[last]);
          event.detail = parts.join(" · ");
        }
      }
    }
    records.rosterVersion = rosterVersion;
  }

  function seed(){
    const day=campusTime(86400000).slice(0,10);
    const drives=[
      {id:1,company:"Juniper Labs",role:"Graduate Engineer",salary:650000,branches:["CS","ECE","IT"],cgpa:7.5,backlogs:0,deadline:day},
      {id:2,company:"Indigo Systems",role:"Cloud Associate",salary:900000,branches:["CS","IT"],cgpa:7,backlogs:1,deadline:""}
    ];
    const students = rosterWithAcademics();
    const apps=[{student:1,drive:1,stage:1,outcome:""},{student:1,drive:2,stage:0,outcome:""},{student:3,drive:1,stage:3,outcome:""},{student:4,drive:2,stage:1,outcome:""}];
    const slots=[{id:1,student:1,drive:2,interviewer:interviewTeams[1].email,start:day+"T10:00",end:day+"T10:30"}];
    slots.push({id:2,student:1,drive:1,interviewer:interviewTeams[0].email,start:day+"T11:00",end:day+"T11:30"});
    for(const slot of slots)slot.uid=crypto.randomUUID();
    return {rosterVersion,drives,students,apps,slots,policy:"allow",read:[],events:apps.map((a,i)=>({...a,id:i+1,detail:stages[a.stage],stamp:new Date(Date.now()-(i===0?9:2)*86400000).toISOString(),actor:"Coordinator",private:false}))};
  };
  function fail(message){throw Error(message);}
  function review(db,s,d){
    const reasons=[];
    if(!d.branches.includes(s.branch))reasons.push(s.branch+" is outside the accepted branches.");
    if(s.cgpa<d.cgpa)reasons.push("CGPA is below "+d.cgpa+".");
    if(s.backlogs>d.backlogs)reasons.push("Active backlogs exceed "+d.backlogs+".");
    const offers=db.apps.filter(a=>a.student===s.id && a.drive!==d.id && a.outcome==="Offer accepted");
    if(offers.length && db.policy==="one")reasons.push("One-offer policy: already accepted an offer.");
    if(db.policy==="higher" && offers.some(a=>!a.salary || !d.salary || a.salary>=d.salary))reasons.push("Higher-pay policy: a higher recorded annual package is required.");
    return {eligible:!reasons.length,reasons};
  }
  const isOpen=d=>!d.deadline || d.deadline>=campusTime().slice(0,10);
  function operation(db,role,path,input,staffCompany="Juniper Labs"){
    const url=new URL(path,"https://demo.example"), action=url.pathname;
    const routes={
      coordinator:["/season","/recovery","/recovery/preview","/recovery/apply","/state","/planning","/batch","/feedback","/policy","/stage","/outcome","/slot","/preview","/drives"],
      recruiter:["/state","/feedback","/stage","/outcome","/slot"],
      student:["/dashboard","/apply","/outcome","/read-alert"]
    };
    if(!routes[role]?.includes(action))fail("This action is unavailable to this role.");
    const visible=db.drives.filter(d=>role!=="recruiter" || d.company===staffCompany);
    const did=input.drive??input.id??Number(url.searchParams.get("drive"));
    const found=visible.find(x=>x.id===did);
    const d=found||visible[0];
    if(!found && ["/feedback","/stage","/outcome","/slot","/apply","/preview","/drives"].includes(action))fail("Select an accessible drive.");
    const sid=role==="student"?portalStudent.id:input.student;
    const person=db.students.find(s=>s.id===sid);
    let app=db.apps.find(a=>a.student===sid && a.drive===d.id);
    if(role==="recruiter" && action!=="/state" && !app)fail("An applicant is required.");
    if(action==="/season")return seasonData(db);
    if(action==="/recovery")return {panels:cancelledPanels(db)};
    if(action.startsWith("/recovery/"))return recoverPanel(db,input,action==="/recovery/apply");
    if(action==="/planning")return planningContext(db);
    if(action==="/batch"){
      const result=proposeSchedule(input.inputs,planningContext(db));
      if(!result.proposed.length || JSON.stringify(result.proposed)!==JSON.stringify(input.bookings))fail("The proposal changed. Generate it again.");
      for(const s of result.proposed)operation(db,role,"/slot",s);
      return {count:result.proposed.length};
    }
    const enrich=r=>{
      const drive=db.drives.find(x=>x.id===r.drive);
      const student=db.students.find(s=>s.id===r.student);
      return {...r,company:drive.company,role:drive.role,name:student.name,registration:student.registration};
    };
    const event=(detail,priv=false)=>db.events.push({student:sid,drive:d.id,id:db.events.length+1,stamp:new Date().toISOString(),actor:role,detail,private:priv});
    const history=db.events.slice().reverse().map(enrich);
    const slots=db.slots.filter(s=>!s.pending_day).map(enrich).sort((a,b)=>a.start.localeCompare(b.start));
    if(action==="/state"){
      const students=db.students.map(s=>{
        const a=db.apps.find(x=>x.student===s.id && x.drive===d.id);
        return {...s,...review(db,s,d),stage:a?.stage??null,outcome:a?.outcome||""};
      }).filter(s=>role!=="recruiter" || s.stage!=null);
      return {drives:visible,students,selected:d.id,stages,branches,open:isOpen(d),policy:db.policy,history:history.filter(h=>h.drive===d.id),slots:slots.filter(s=>s.drive===d.id)};
    }
    if(action==="/dashboard"){
      const drives=db.drives.map(v=>{
        const a=db.apps.find(x=>x.student===sid && x.drive===v.id);
        return {...v,...review(db,person,v),open:isOpen(v),stage:a?.stage??null,outcome:a?.outcome||""};
      });
      const events=history.filter(h=>h.student===sid&&!h.private), ownSlots=slots.filter(t=>t.student===sid);
      const alerts=events.map(e=>({key:"event-"+e.id,detail:e.company+" · "+e.detail}));
      for(const s of ownSlots)if(s.start>=campusTime() && s.start<=campusTime(86400000))alerts.unshift({key:"slot-"+s.id+s.start,detail:"Interview soon · "+s.start+" IST"});
      for(const v of drives)if(v.open&&v.eligible&&v.stage==null&&v.deadline&&v.deadline<=campusTime(3*86400000).slice(0,10))alerts.unshift({key:"deadline-"+v.id+v.deadline,detail:v.company+" closes "+v.deadline});
      return {drives,student:person,history:events,slots:ownSlots,stages,alerts:alerts.map(a=>({...a,read:db.read.includes(a.key)}))};
    }
    if(action==="/read-alert"){
      if(typeof input.key!=="string" || input.key.length>100)fail("Invalid notification.");
      if(!db.read.includes(input.key))db.read.push(input.key);
    }
    else if(action==="/feedback"){if(!app||typeof input.feedback!=="string"||!input.feedback.trim()||input.feedback.length>2000)fail("Enter applicant feedback.");event(input.feedback,true);}
    else if(action==="/policy"){if(!["allow","one","higher"].includes(input.mode))fail("Invalid policy.");db.policy=input.mode;}
    else if(action==="/stage" || action==="/apply"){
      if(!person || (action==="/stage" && (!Number.isInteger(input.stage)||!stages[input.stage])))fail("Select an applicant and a valid stage.");
      if(action==="/apply" && app)return {ok:true};
      if(!app){
        if(!review(db,person,d).eligible || !isOpen(d))fail("New applications require eligibility and an open drive.");
        app={student:sid,drive:d.id,outcome:"",stage:null};db.apps.push(app);
      }
      if(app.outcome)fail("This application is closed.");
      const stage=action==="/apply"?0:input.stage;
      if(app.stage!==stage){app.stage=stage;event(stages[stage]);}
    }else if(action==="/outcome"){
      if(!app || app.outcome)fail("Choose an active application.");
      if(!["Rejected","Withdrawn","Offer accepted","Offer declined"].includes(input.outcome) ||
         (role==="recruiter" && input.outcome!=="Rejected") || (role==="student" && input.outcome==="Rejected"))fail("Choose a permitted outcome.");
      if(input.outcome.startsWith("Offer") && app.stage!==3)fail("Record the offer stage first.");
      if(input.outcome==="Offer accepted"){
        const reasons=review(db,person,d).reasons.filter(r=>r.includes("policy"));
        if(reasons.length)fail(reasons.join(" "));
        app.salary=d.salary;
      }
      app.outcome=input.outcome;event(input.outcome);
      db.slots=db.slots.filter(s=>{
        const cancel=s.student===sid && s.drive===d.id && (s.pending_day || s.end>campusTime());
        if(cancel)event("Interview cancelled · "+s.start);return !cancel;
      });
    }else if(action==="/slot"){
      if(!app || app.outcome)fail("Choose an active application.");
      const {start,end}=input, interviewer=input.interviewer.trim().toLowerCase();
      if(input.id!=null&&!db.slots.some(s=>s.id===input.id&&s.drive===d.id&&s.student===sid))fail("Interview not found.");
      if(![start,end].every(t=>typeof t==="string" && /^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(t) && Number.isFinite(Date.parse(t+"+05:30"))) || !interviewer || interviewer.length>100)fail("Invalid interview details.");
      if(start<=campusTime() || end<=start)fail("Choose a future start and a later end in IST.");
      if(db.outages.some(o=>o.panel===interviewer && start.slice(0,10)<=o.day && end>o.day+"T00:00"))fail("Panel is unavailable on the selected day.");
      const existing=db.slots.find(s=>s.id===input.id);
      if(existing?.pending_day || (!existing && db.slots.some(s=>s.pending_day&&s.student===sid&&s.drive===d.id)))fail("Use Cancellation recovery for this interview.");
      const conflict=db.slots.find(s=>!s.pending_day&&s.id!==input.id && (s.student===sid||s.interviewer===interviewer) && s.start<end && s.end>start);
      if(conflict)fail((conflict.student===sid?"Student":"Interviewer")+" already booked: "+conflict.start+" to "+conflict.end+" IST.");
      const slot={uid:existing?.uid||crypto.randomUUID(),revision:existing?(existing.revision||0)+1:0,student:sid,drive:d.id,start,end,interviewer,id:input.id??Math.max(0,...db.slots.map(s=>s.id))+1};
      db.slots=db.slots.filter(s=>s.id!==slot.id).concat([slot]);
      event("Interview "+(input.id?"rescheduled":"scheduled")+" · "+start+" to "+end+" IST");
    }else if(action==="/preview" || action==="/drives"){
      if(!input.branches?.length)fail("Select at least one accepted branch.");
      if(input.branches.some(x=>!branches.includes(x))||typeof input.cgpa!=="number"||input.cgpa<0||input.cgpa>10||!Number.isInteger(input.backlogs)||input.backlogs<0||!Number.isInteger(input.salary)||input.salary<0)fail("Invalid drive criteria.");
      const proposed={...d,branches:input.branches,cgpa:input.cgpa,backlogs:input.backlogs,salary:input.salary,deadline:input.deadline||"",role:input.role||d.role};
      if(action==="/drives" && (input.company!==d.company || typeof proposed.role!=="string" || proposed.role.length>100))fail("The company name is fixed for this drive.");
      if(action==="/preview"){
        const changes={gain:[],lose:[]};
        for(const s of db.students){
          const has=review(db,s,d).eligible,will=review(db,s,proposed).eligible;
          if(has!==will)changes[will?"gain":"lose"].push(s.name+" · "+s.registration);
        }
        return changes;
      }
      Object.assign(d,proposed);
    }else fail("This action is available in the downloadable project.");
    return {ok:true};
  }

function planningContext(db){
  const jobs=db.apps.filter(a=>!a.outcome && a.stage<3 && !db.slots.some(s=>s.pending_day && s.student===a.student && s.drive===a.drive)).map(a=>{
    const d=db.drives.find(x=>x.id===a.drive);
    return {drive:d.id,company:d.company,role:d.role,student:a.student,name:db.students.find(s=>s.id===a.student).name};
  });
  return {jobs,slots:db.slots.filter(s=>!s.pending_day),outages:db.outages};
}
