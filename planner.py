"""Coordinator-only batch booking and the data required for planning."""
from datetime import date, datetime, timedelta
import recruitment


def load(db):
    jobs=[dict(r) for r in db.execute("""SELECT a.student,a.drive,s.name,d.company,d.role
        FROM applications a JOIN students s ON a.student=s.id JOIN drives d ON d.id=a.drive
        WHERE a.outcome='' AND a.stage<3 AND NOT EXISTS(SELECT 1 FROM slots t WHERE t.pending_day IS NOT NULL AND t.student=a.student AND t.drive=a.drive) ORDER BY d.id,s.name,s.id""")]
    slots=[dict(r) for r in db.execute("SELECT student,drive,start,end,interviewer FROM slots WHERE pending_day IS NULL AND end>=?",
                                        (recruitment.now().isoformat(timespec="minutes")[:16],))]
    return dict(jobs=jobs,slots=slots,outages=[dict(r) for r in db.execute("SELECT panel,day FROM panel_outages")])


def save(db, data):
    inputs=data["inputs"]
    day=date.fromisoformat(inputs["date"]).isoformat()
    rows=data["bookings"]
    if not isinstance(rows,list) or not 1<=len(rows)<=500:
        raise ValueError("Choose a batch of 1–500 bookings.")
    allowed={(j["student"],j["drive"]) for j in load(db)["jobs"]}
    for row in rows:
        pair=(row["student"],row["drive"])
        if pair not in allowed:
            raise ValueError("An application changed. Generate a new proposal.")
        allowed.remove(pair)
        panel=inputs["panels"][str(pair[1])]
        student=inputs["students"][str(pair[0])]
        duration=panel["duration"]
        if type(duration) is not int or not 5<=duration<=240:
            raise ValueError("Choose a duration of 5–240 minutes.")
        start,end=[datetime.strptime(row[k],"%Y-%m-%dT%H:%M") for k in ("start","end")]
        if end-start!=timedelta(minutes=duration) or any(t.date().isoformat()!=day for t in (start,end)):
            raise ValueError("Booking length or date changed. Regenerate the proposal.")
        for window in [panel,student]:
            low,high=[datetime.strptime(window[k],"%H:%M").time() for k in ("start","end")]
            if start.time()<low or end.time()>high:
                raise ValueError("The proposed slot falls outside availability.")
        if db.execute("SELECT 1 FROM slots WHERE student=? AND drive=? AND end>?",(*pair,recruitment.now().strftime("%Y-%m-%dT%H:%M"))).fetchone():
            raise ValueError("An interview was already booked. Regenerate the proposal.")
        recruitment.schedule(db,dict(student=pair[0],drive=pair[1],interviewer=panel["email"],
                                    start=row["start"],end=row["end"]),"coordinator")
    return {"count":len(rows)}
