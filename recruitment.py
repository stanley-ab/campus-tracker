"""Placement workflow data and rules shared by the three portals."""
import hashlib
import secrets
from datetime import datetime, timedelta, timezone

IST = timezone(timedelta(hours=5, minutes=30))
OUTCOMES = ("Rejected", "Withdrawn", "Offer accepted", "Offer declined")
POLICIES = {"allow": "Allow further applications", "one": "One accepted offer",
            "higher": "Only higher-paying drives after acceptance"}


def now():
    return datetime.now(IST)


def migrate(db):
    for table, key, declaration in [
        ("drives", "salary", "INTEGER NOT NULL DEFAULT 0"),
        ("applications", "outcome", "TEXT NOT NULL DEFAULT ''"),
        ("applications", "accepted_salary", "INTEGER")]:
        if key not in {r[1] for r in db.execute("PRAGMA table_info("+table+")")}:
            db.execute(f"ALTER TABLE {table} ADD COLUMN {key} {declaration}")
    db.executescript("""
      CREATE TABLE IF NOT EXISTS policy (id INTEGER PRIMARY KEY, mode TEXT NOT NULL);
      INSERT OR IGNORE INTO policy VALUES(1,'allow');
      CREATE TABLE IF NOT EXISTS recruiters(company TEXT PRIMARY KEY COLLATE NOCASE, digest TEXT UNIQUE NOT NULL);
      CREATE TABLE IF NOT EXISTS history(id INTEGER PRIMARY KEY, student INTEGER, drive INTEGER,
          stamp TEXT, actor TEXT, detail TEXT, private INTEGER DEFAULT 0);
      CREATE TABLE IF NOT EXISTS slots(id INTEGER PRIMARY KEY, student INTEGER, drive INTEGER,
          interviewer TEXT, start TEXT, end TEXT);
      CREATE INDEX IF NOT EXISTS slot_times ON slots(start,end);
      CREATE TABLE IF NOT EXISTS read_alerts(student INTEGER, alert TEXT, PRIMARY KEY(student,alert));
    """)


def migrate_interviews(db):
    columns={r[1] for r in db.execute("PRAGMA table_info(slots)")}
    for key,kind in [("uid","TEXT"),("revision","INTEGER NOT NULL DEFAULT 0"),("pending_day","TEXT")]:
        if key not in columns:
            db.execute(f"ALTER TABLE slots ADD COLUMN {key} {kind}")
    db.execute("UPDATE slots SET uid=lower(hex(randomblob(16))) WHERE uid IS NULL")
    db.execute("CREATE UNIQUE INDEX IF NOT EXISTS interview_calendar_ids ON slots(uid)")
    db.execute("""CREATE TRIGGER IF NOT EXISTS interview_uid AFTER INSERT ON slots WHEN NEW.uid IS NULL
        BEGIN UPDATE slots SET uid=lower(hex(randomblob(16))) WHERE id=NEW.id; END""")
    db.execute("CREATE TABLE IF NOT EXISTS panel_outages(panel TEXT,day TEXT,PRIMARY KEY(panel,day))")


def history(db, sid, did, actor, detail, private=False):
    db.execute("INSERT INTO history(student,drive,stamp,actor,detail,private) VALUES(?,?,?,?,?,?)",
               (sid,did,now().isoformat(timespec="seconds"),actor,detail,int(private)))


def history_rows(db, did=None, sid=None, student_view=False):
    return [dict(r) for r in db.execute("""SELECT h.*,s.name,d.company,d.role FROM history h
        JOIN students s ON s.id=h.student JOIN drives d ON d.id=h.drive
        WHERE (? IS NULL OR h.drive=?) AND (? IS NULL OR h.student=?) AND (?=0 OR private=0)
        ORDER BY h.id DESC""",(did,did,sid,sid,int(student_view)))]


def slots(db, did=None, sid=None):
    return [dict(r) for r in db.execute("""SELECT t.*,s.name,s.registration,d.company,d.role FROM slots t
      JOIN students s ON s.id=t.student JOIN drives d ON d.id=t.drive
      WHERE t.pending_day IS NULL AND (? IS NULL OR t.drive=?) AND (? IS NULL OR t.student=?) ORDER BY t.start""",(did,did,sid,sid))]


def policy_reason(db, sid, drive):
    mode = db.execute("SELECT mode FROM policy WHERE id=1").fetchone()[0]
    if mode=="allow":
        return ""
    offer=db.execute("""SELECT d.company,a.accepted_salary FROM applications a JOIN drives d ON d.id=a.drive
         WHERE a.student=? AND a.drive!=? AND a.outcome='Offer accepted'
         ORDER BY a.accepted_salary DESC LIMIT 1""",(sid,drive["id"])).fetchone()
    if not offer:
        return ""
    if mode=="one":
        return f"One-offer policy: already accepted an offer from {offer[0]}."
    if not drive["salary"] or not offer[1]:
        return "Higher-pay policy: both drives need a recorded annual package to compare offers."
    if drive["salary"]<=offer[1]:
        return f"Higher-pay policy: annual package must exceed ₹{offer[1]:,} accepted at {offer[0]}."
    return ""


def change_outcome(db, data, actor, stages):
    sid, did, outcome = data["student"], data["drive"], data.get("outcome")
    if outcome not in OUTCOMES:
        raise ValueError("Choose an application outcome.")
    allowed = {"student": ("Withdrawn","Offer accepted","Offer declined"), "recruiter": ("Rejected",)}
    if actor in allowed and outcome not in allowed[actor]:
        raise ValueError("This outcome must be recorded by the other party.")
    app = db.execute("SELECT stage,outcome FROM applications WHERE student=? AND drive=?",(sid,did)).fetchone()
    if not app:
        raise ValueError("An application is required.")
    if app["outcome"]==outcome:
        return
    if app["outcome"]:
        raise ValueError("This application is closed.")
    if outcome.startswith("Offer") and app["stage"]!=len(stages)-1:
        raise ValueError("Record the offer stage first.")
    drive = db.execute("SELECT * FROM drives WHERE id=?",(did,)).fetchone()
    if outcome=="Offer accepted":
        reason=policy_reason(db,sid,drive)
        if reason:
            raise ValueError(reason)
    db.execute("UPDATE applications SET outcome=?,accepted_salary=? WHERE student=? AND drive=?",
               (outcome,drive["salary"] if outcome=="Offer accepted" else None,sid,did))
    history(db,sid,did,actor,outcome)
    future=now().strftime("%Y-%m-%dT%H:%M")
    for slot in db.execute("SELECT start FROM slots WHERE student=? AND drive=? AND (end>? OR pending_day IS NOT NULL)",(sid,did,future)):
        history(db,sid,did,actor,"Interview cancelled · "+slot[0])
    db.execute("DELETE FROM slots WHERE student=? AND drive=? AND (end>? OR pending_day IS NOT NULL)",(sid,did,future))


def text_field(data, key, limit):
    value=data.get(key)
    if not isinstance(value,str) or not 1<=len(value.strip())<=limit:
        raise ValueError(f"Enter {key} (1–{limit} characters).")
    return value.strip()


def schedule(db, data, actor):
    sid, did=data["student"],data["drive"]
    active=db.execute("SELECT 1 FROM applications WHERE student=? AND drive=? AND outcome=''",(sid,did)).fetchone()
    if not active:
        raise ValueError("Select an active application.")
    interviewer=" ".join(text_field(data,"interviewer",100).split()).casefold()
    start,end=(datetime.strptime(text_field(data,key,16),"%Y-%m-%dT%H:%M") for key in ("start","end"))
    if start.replace(tzinfo=IST)<now() or end<=start:
        raise ValueError("Choose a future start and a later end in campus time (IST).")
    start,end=(t.isoformat(timespec="minutes") for t in (start,end))
    if db.execute("""SELECT 1 FROM panel_outages WHERE panel=? AND day||'T00:00'<?
            AND date(day,'+1 day')||'T00:00'>?""",(interviewer,end,start)).fetchone():
        raise ValueError("This panel is unavailable on the selected day.")
    slot_id=data.get("id")
    if slot_id is None and db.execute("SELECT 1 FROM slots WHERE student=? AND drive=? AND pending_day IS NOT NULL",(sid,did)).fetchone():
        raise ValueError("Use Cancellation recovery for this interview.")
    if slot_id is not None and not db.execute("SELECT 1 FROM slots WHERE pending_day IS NULL AND id=? AND drive=? AND student=?",(slot_id,did,sid)).fetchone():
        raise ValueError("Interview not found for this candidate and drive.")
    conflict=db.execute("""SELECT t.start,t.end,t.student,t.drive,d.company FROM slots t JOIN drives d ON d.id=t.drive
        WHERE t.pending_day IS NULL AND (t.student=? OR t.interviewer=?) AND t.start<? AND t.end>? AND t.id!=?
        ORDER BY t.start LIMIT 1""",(sid,interviewer,end,start,slot_id or -1)).fetchone()
    if conflict:
        who="Student" if sid==conflict["student"] else "Interviewer"
        company=" at "+conflict["company"] if actor=="coordinator" else ""
        raise ValueError(f"{who} already booked{company}: {conflict['start']} to {conflict['end']} IST.")
    if slot_id is None:
        db.execute("INSERT INTO slots(student,drive,interviewer,start,end) VALUES(?,?,?,?,?)",(sid,did,interviewer,start,end))
    else:
        db.execute("UPDATE slots SET interviewer=?,start=?,end=?,revision=revision+1 WHERE id=?",(interviewer,start,end,slot_id))
    action="scheduled" if slot_id is None else "rescheduled"
    history(db,sid,did,actor,f"Interview {action} · {start} to {end} IST · {interviewer}")


def notify(db, sid, listings, appointments, events):
    seen={r[0] for r in db.execute("SELECT alert FROM read_alerts WHERE student=?",(sid,))}
    alerts=[]
    def add(key,detail):
        alerts.append(dict(key=key,detail=detail,read=key in seen))
    today=now().date()
    for d in listings:
        if d["deadline"] and d["eligible"] and d["stage"] is None and today.isoformat()<=d["deadline"]<=(today+timedelta(days=3)).isoformat():
            add(f"deadline-{d['id']}-{d['deadline']}",f"{d['company']} · {d['role']} closes {d['deadline']}.")
    for s in appointments:
        if now().strftime("%Y-%m-%dT%H:%M")<=s["start"]<=(now()+timedelta(days=1)).strftime("%Y-%m-%dT%H:%M"):
            add(f"slot-{s['id']}-{s['start']}",f"Upcoming interview · {s['company']} · {s['start']} IST")
    for event in events:
        add("event-"+str(event["id"]),event["company"]+" · "+event["detail"])
    return alerts


def recruiter_code(db, company):
    code=secrets.token_urlsafe(18)
    digest=hashlib.sha256(code.encode()).hexdigest()
    db.execute("INSERT INTO recruiters VALUES(?,?) ON CONFLICT(company) DO UPDATE SET digest=excluded.digest",
               (company.strip(),digest))
    return code
