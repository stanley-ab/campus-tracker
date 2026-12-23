// Single-day campus scheduling. Times are minute offsets within a date in IST.
function minutes(value) {
  if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(value))throw Error("Enter a valid start and end time.");
  return Number(value.slice(0,2))*60+Number(value.slice(3));
}
function clock(n){return String(Math.floor(n/60)).padStart(2,"0")+":"+String(n%60).padStart(2,"0");}
function proposeSchedule(input,context){
  const {date,panels,students}=input;
  const iso=n=>date+"T"+clock(n);
  const today=new Date(Date.now()+330*60000).toISOString().slice(0,16);
  if(!/^\d{4}-\d\d-\d\d$/.test(date)||date<today.slice(0,10))throw Error("Choose today or a future date.");
  const reserved=context.slots.slice(), proposed=[], skipped=[];
  const jobs=context.jobs.map(job=>{
    const panel=panels[job.drive], student=students[job.student];
    if(!panel || !student)return null;
    const start=Math.max(minutes(panel.start),minutes(student.start),date===today.slice(0,10)?minutes(today.slice(11))+1:0);
    const end=Math.min(minutes(panel.end),minutes(student.end));
    return {...job,start,end,panel};
  }).filter(Boolean).sort((a,b)=>(a.end-a.start-a.panel.duration)-(b.end-b.start-b.panel.duration)||a.end-b.end||a.student-b.student||a.drive-b.drive);
  for(const j of jobs){
    const {panel}=j, interviewer=panel.email.trim().toLowerCase(),len=panel.duration;
    if(!Number.isInteger(len)||len<5||len>240||!interviewer)throw Error("Enter an interviewer and a duration of 5–240 minutes for each panel.");
    if(context.outages?.some(o=>o.panel===interviewer && o.day===date)){
      skipped.push({...j,reason:"This panel is unavailable on the selected day."});continue;
    }
    if(context.slots.some(s=>s.student===j.student&&s.drive===j.drive&&s.end>today)){
      skipped.push({...j,reason:"Already has an upcoming interview for this drive."});continue;
    }
    if(j.end-j.start<len){
      skipped.push({...j,reason:"Needs "+len+" minutes. "+(j.end>j.start?"Shared availability is "+clock(j.start)+"–"+clock(j.end)+" ("+(j.end-j.start)+" minutes).":"The two availability windows do not overlap in the remaining day.")});continue;
    }
    const busy=reserved.filter(s=>s.student===j.student||s.interviewer.toLowerCase()===interviewer);
    let pos=j.start;
    while(pos+len<=j.end){
      const hit=busy.find(s=>s.start<iso(pos+len)&&s.end>iso(pos));
      if(!hit)break;
      pos=hit.end.slice(0,10)>date?1440:minutes(hit.end.slice(11,16));
    }
    if(pos+len>j.end){skipped.push({...j,reason:"Student or interviewer bookings leave no continuous "+len+"-minute slot within "+clock(j.start)+"–"+clock(j.end)+"."});continue;}
    const s={student:j.student,drive:j.drive,interviewer,start:iso(pos),end:iso(pos+len)};
    proposed.push({...s,name:j.name,company:j.company});reserved.push(s);
  }
  return {proposed,skipped};
}
