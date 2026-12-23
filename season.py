"""Campus-season reporting and panel cancellation recovery."""
from datetime import date, datetime, timedelta
import recruitment as workflow


def report(db, stages):
    students = [dict(row) for row in db.execute("SELECT id,name,registration FROM students ORDER BY name,id")]
    drives = [dict(row) for row in db.execute("SELECT id,company FROM drives ORDER BY id")]
    apps = [dict(row) for row in db.execute("SELECT student,drive,stage,outcome FROM applications")]
    transitions = {(row["student"], row["drive"], row["detail"]):row["stamp"] for row in db.execute(
        "SELECT student,drive,detail,stamp FROM history WHERE private=0 AND stamp IS NOT NULL ORDER BY id"
    ) if row["detail"] in stages}
    for a in apps:
        a["everOffered"] = a["stage"]==3 or (a["student"],a["drive"],stages[3]) in transitions
        a["since"] = transitions.get((a["student"], a["drive"], stages[a["stage"]]))
    return dict(students=students, drives=drives, applications=apps)


def panels(db):
    now = workflow.now().strftime("%Y-%m-%dT%H:%M")
    rows = db.execute("""SELECT interviewer,COALESCE(pending_day,substr(start,1,10)) AS day,count(*) AS count
        FROM slots WHERE pending_day IS NOT NULL OR start>? GROUP BY interviewer,day ORDER BY day,interviewer""", (now,))
    return [dict(row) for row in rows]


def recovery(db, data, commit=False):
    panel = workflow.text_field(data,"panel",100).lower()
    day = date.fromisoformat(data["day"]).isoformat()
    replacement = workflow.text_field(data,"replacement",100).lower()
    parse = lambda value: datetime.strptime(value,"%Y-%m-%dT%H:%M")
    low, high = (parse(data[k]) for k in ("from","until"))
    now = workflow.now().replace(tzinfo=None)
    if low <= now or high <= low or high-low > timedelta(days=1) or low.date()!=high.date():
        raise ValueError("Choose a future replacement window on one campus day.")
    affected = [dict(r) for r in db.execute("""SELECT t.*,s.name,s.registration,d.company FROM slots t JOIN students s ON s.id=t.student
        JOIN drives d ON d.id=t.drive WHERE t.interviewer=? AND (pending_day=? OR
        (pending_day IS NULL AND substr(t.start,1,10)=? AND t.start>?)) ORDER BY t.start,t.id""",
        (panel,day,day,now.strftime("%Y-%m-%dT%H:%M")))]
    if not affected:
        raise ValueError("No affected interviews remain. Reload the panel list.")
    affected_ids = {row["id"] for row in affected}
    reserved = [(r["student"],r["interviewer"],parse(r["start"]),parse(r["end"])) for r in db.execute(
        "SELECT * FROM slots WHERE pending_day IS NULL AND start<? AND end>?",
        (high.isoformat(timespec="minutes"),low.isoformat(timespec="minutes"))) if r["id"] not in affected_ids]
    blocked = (replacement==panel and low.date().isoformat()==day) or db.execute(
        "SELECT 1 FROM panel_outages WHERE panel=? AND day=?", (replacement,low.date().isoformat())).fetchone()
    moves=[]
    for row in affected:
        duration = parse(row["end"]) - parse(row["start"])
        candidate = low
        for sid,email,start,end in sorted(reserved,key=lambda item:item[2]):
            if (sid==row["student"] or email==replacement) and candidate<end and candidate+duration>start:
                candidate=end
        fits = not blocked and candidate+duration<=high
        move = {k:row[k] for k in ("id","uid","revision","student","drive","name","registration","company","start","end")}
        move["next"] = candidate.isoformat(timespec="minutes") if fits else None
        move["finish"] = (candidate+duration).isoformat(timespec="minutes") if fits else None
        move["reason"] = "" if fits else ("Panel is unavailable that day." if blocked else "No conflict-free slot fits the window.")
        if fits: reserved.append((row["student"],replacement,candidate,candidate+duration))
        moves.append(move)
    if commit:
        if moves!=data.get("reviewed"):
            raise ValueError("The schedule changed. Preview the cancellation again.")
        db.execute("INSERT OR IGNORE INTO panel_outages VALUES(?,?)",(panel,day))
        for move in moves:
            if move["next"]:
                db.execute("UPDATE slots SET interviewer=?,start=?,end=?,pending_day=NULL,revision=revision+1 WHERE id=?",
                           (replacement,move["next"],move["finish"],move["id"]))
                detail=f"Interview rescheduled · {move['start']} → {move['next']} IST · {replacement}"
            else:
                if not db.execute("UPDATE slots SET pending_day=?,revision=revision+1 WHERE id=? AND pending_day IS NULL",
                                  (day,move["id"])).rowcount: continue
                detail="Interview cancelled · "+move["start"]+" IST · awaiting a new slot"
            workflow.history(db,move["student"],move["drive"],"coordinator",detail)
    return {"moves":moves}
