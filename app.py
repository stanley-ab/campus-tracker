"""Local campus placement tracker. Start with python app.py."""
import campus_sample
import pilot
import season
import planner
import recruitment as workflow
import csv
import hashlib
import hmac
import io
import json
import os
import re
import secrets
import time
from datetime import date
from http.cookies import SimpleCookie
from urllib.parse import urlsplit, parse_qs
import sqlite3
from contextlib import closing
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent
DATABASE = Path(os.environ.get("PLACEMENT_DATA_DIR", ROOT)) / "placements.sqlite3"
BRANCHES = ["CS", "IT", "ECE", "EE", "ME", "CE"]


STAGES = ["Applied", "Assessment completed", "Interview attended", "Offer received"]
ADMIN_CODE = secrets.token_urlsafe(12)
SESSIONS = {}
PILOT = os.environ.get("PLACEMENT_PILOT") == "1"


def initialize(db):
    db.executescript("""
        CREATE TABLE IF NOT EXISTS students (
            id INTEGER PRIMARY KEY, name TEXT, branch TEXT, cgpa REAL, backlogs INTEGER);
        CREATE TABLE IF NOT EXISTS drives (
            id INTEGER PRIMARY KEY, company TEXT, role TEXT, branches TEXT, cgpa REAL, backlogs INTEGER);
    """)
    columns = {r[1] for r in db.execute("PRAGMA table_info(students)")}
    if "registration" not in columns:
        db.execute("ALTER TABLE students ADD COLUMN registration TEXT")
        db.execute("UPDATE students SET registration='LEGACY-' || id")
    if "access_hash" not in columns:
        db.execute("ALTER TABLE students ADD COLUMN access_hash TEXT")
    if "deadline" not in {r[1] for r in db.execute("PRAGMA table_info(drives)")}:
        db.execute("ALTER TABLE drives ADD COLUMN deadline TEXT DEFAULT ''")
    db.execute("CREATE UNIQUE INDEX IF NOT EXISTS registrations ON students(registration COLLATE NOCASE)")
    db.execute("""CREATE TABLE IF NOT EXISTS applications (
        student INTEGER REFERENCES students(id), drive INTEGER REFERENCES drives(id),
        stage INTEGER NOT NULL CHECK(stage BETWEEN 0 AND 3), PRIMARY KEY(student,drive))""")
    workflow.migrate(db)
    workflow.migrate_interviews(db)
    pilot.migrate(db)
    db.execute("CREATE TABLE IF NOT EXISTS project_updates (name TEXT PRIMARY KEY)")
    db.commit()
    db.execute("BEGIN IMMEDIATE")
    fresh = not db.execute("SELECT 1 FROM drives LIMIT 1").fetchone()
    seed = fresh and not PILOT and not db.execute("SELECT 1 FROM students LIMIT 1").fetchone()
    if fresh:
        db.execute("""INSERT INTO drives(id,company,role,branches,cgpa,backlogs,salary)
                      VALUES(1,'Juniper Labs','Graduate Engineer','["CS","IT","ECE"]',7.5,0,650000)""")
    if not PILOT:
        campus_sample.upgrade_roster(db, seed)
        campus_sample.upgrade_panels(db)
    if db.execute("INSERT OR IGNORE INTO project_updates VALUES('indigo-cloud-associate')").rowcount:
        db.execute("""INSERT INTO drives(company,role,branches,cgpa,backlogs,deadline,salary)
                    SELECT 'Indigo Systems','Cloud Associate','["CS","IT"]',7,1,'',900000
                    WHERE NOT EXISTS(SELECT 1 FROM drives WHERE lower(trim(company))='indigo systems'
                    AND lower(trim(role))='cloud associate')""")
    if seed:
        indigo=db.execute("SELECT id FROM drives WHERE company='Indigo Systems'").fetchone()[0]
        for sid,did,stage in [(1,1,1),(1,indigo,0),(4,indigo,1)]:
            db.execute("INSERT INTO applications(student,drive,stage) VALUES(?,?,?)",(sid,did,stage))
            age=9 if sid==1 else 2
            db.execute("INSERT INTO history(student,drive,stamp,actor,detail) VALUES(?,?,?,?,?)",
               (sid,did,(workflow.now()-workflow.timedelta(days=age)).isoformat(timespec="seconds"),"Sample data",STAGES[stage]))
        day=(workflow.now()+workflow.timedelta(days=1)).date().isoformat()
        db.executemany("INSERT INTO slots(student,drive,interviewer,start,end) VALUES(?,?,?,?,?)",[
            (1,1,campus_sample.TEAMS[0]["email"],day+"T11:00",day+"T11:30"),
            (1,indigo,campus_sample.TEAMS[1]["email"],day+"T10:00",day+"T10:30")])
    db.execute("""INSERT INTO history(student,drive,stamp,actor,detail)
        SELECT a.student,a.drive,NULL,'Migration','Existing application · ' ||
          CASE a.stage WHEN 0 THEN 'Applied' WHEN 1 THEN 'Assessment completed'
             WHEN 2 THEN 'Interview attended' ELSE 'Offer received' END
        FROM applications a WHERE NOT EXISTS(SELECT 1 FROM history h
        WHERE h.student=a.student AND h.drive=a.drive)""")
    db.commit()


def canonical_branch(branch):
    return "CS" if branch == "CSE" else branch


def evaluate(db, student, drive):
    reasons = []
    student = dict(student, branch=canonical_branch(student["branch"]))
    if student["branch"] not in drive["branches"]:
        reasons.append(f'{student["branch"]} is outside the accepted branches.')
    if student["cgpa"] < drive["cgpa"]:
        reasons.append(f'CGPA {student["cgpa"]:g} is below {drive["cgpa"]:g}.')
    if student["backlogs"] > drive["backlogs"]:
        reasons.append(f'Active backlogs ({student["backlogs"]}) exceed the limit of {drive["backlogs"]}.')
    restriction=workflow.policy_reason(db,student["id"],drive)
    if restriction:
        reasons.append(restriction)
    return dict(student, eligible=not reasons, reasons=reasons)


def label(data, key):
    value = data.get(key)
    if not isinstance(value, str) or not 1 <= len(value.strip()) <= 100:
        raise ValueError(f"Enter a {key} of 1 to 100 characters.")
    return value.strip()


def academics(data):
    cgpa, backlogs = data.get("cgpa"), data.get("backlogs")
    if type(cgpa) not in (float, int) or not 0 <= cgpa <= 10:
        raise ValueError("CGPA must be between 0 and 10.")
    if type(backlogs) is not int or not 0 <= backlogs <= 100:
        raise ValueError("Active backlogs must be a whole number from 0 to 100.")
    return cgpa, backlogs


def student_values(data):
    reg = label(data, "registration").upper()
    if not re.fullmatch(r"[A-Z0-9][A-Z0-9._-]{0,63}", reg):
        raise ValueError("Use letters, numbers, dots, hyphens or underscores for registration.")
    branch = canonical_branch(label(data, "branch").upper())
    if branch not in BRANCHES:
        raise ValueError("Choose a supported branch.")
    return (reg, label(data, "name"), branch, *academics(data))


INSERT = campus_sample.INSERT_STUDENT


def import_csv(db, data, commit):
    source = data.get("csv")
    if not isinstance(source, str):
        raise ValueError("Select a CSV file.")
    reader = csv.DictReader(io.StringIO(source.lstrip("\ufeff"), newline=""), strict=True)
    required = ["registration", "name", "branch", "cgpa", "backlogs"]
    if sorted(reader.fieldnames or []) != sorted(required):
        raise ValueError("Use these five column headers: " + ", ".join(required))
    used = {r[0].upper() for r in db.execute("SELECT registration FROM students")}
    rows, issues = [], []
    for record in reader:
        try:
            if None in record:
                raise ValueError("Too many columns.")
            try:
                record["cgpa"] = float(record["cgpa"])
                record["backlogs"] = int(record["backlogs"])
            except (ValueError, TypeError):
                raise ValueError("Enter a numeric CGPA and a whole backlog count.")
            values = student_values(record)
            if values[0] in used:
                raise ValueError(f"Duplicate registration {values[0]}.")
            used.add(values[0])
            rows.append(values)
        except ValueError as exc:
            issues.append(f"Line {reader.line_num}: {exc}")
    if not rows and not issues:
        raise ValueError("The file has no student rows.")
    if commit and not issues:
        db.executemany(INSERT, rows)
    return dict(count=len(rows), issues=issues, imported=bool(commit and not issues))


def criteria(data):
    branches = data.get("branches")
    if not isinstance(branches, list) or not branches or any(canonical_branch(b) not in BRANCHES for b in branches):
        raise ValueError("Select one or more accepted branches.")
    cgpa, backlogs = academics(data)
    return dict(branches=list(dict.fromkeys(map(canonical_branch, branches))), cgpa=cgpa, backlogs=backlogs)


def drives(db):
    results = [dict(r) for r in db.execute("SELECT * FROM drives ORDER BY id")]
    for d in results:
        d["branches"] = list(dict.fromkeys(map(canonical_branch, json.loads(d["branches"]))))
    return results


def roster(db, drive):
    records = db.execute("""SELECT s.id,s.registration,s.name,s.branch,s.cgpa,s.backlogs,a.stage,a.outcome
        FROM students s LEFT JOIN applications a ON a.student=s.id AND a.drive=?
        ORDER BY s.name,s.id""", (drive["id"],))
    return [evaluate(db,r,drive) for r in records]


def find_drive(db, drive_id):
    return next((d for d in drives(db) if d["id"] == drive_id), None)


def open_drive(d):
    return not d["deadline"] or d["deadline"] >= workflow.now().date().isoformat()


def student_view(db, ident):
    student = dict(db.execute("SELECT id,name,registration,branch,cgpa,backlogs FROM students WHERE id=?", (ident,)).fetchone())
    student["branch"] = canonical_branch(student["branch"])
    apps = {r["drive"]:r for r in db.execute("SELECT drive,stage,outcome FROM applications WHERE student=?", (ident,))}
    listings = []
    for d in drives(db):
        review = evaluate(db,student,d)
        app = apps.get(d["id"])
        listings.append(dict(d, eligible=review["eligible"], reasons=review["reasons"],
                             stage=app["stage"] if app else None, outcome=app["outcome"] if app else "", open=open_drive(d)))
    slots=workflow.slots(db,sid=ident)
    events=workflow.history_rows(db,sid=ident,student_view=True)
    return dict(student=student, drives=listings, stages=STAGES, slots=slots, history=events,
                alerts=workflow.notify(db,ident,listings,slots,events))


def admin_action(db, path, data, actor="coordinator"):
    if path in ("/recovery/preview","/recovery/apply"):
        return season.recovery(db,data,commit=path.endswith("/apply"))
    if path == "/batch":
        return planner.save(db,data)
    if path == "/slot":
        workflow.schedule(db,data,actor)
    elif path == "/feedback":
        sid,did=data["student"],data["drive"]
        if not db.execute("SELECT 1 FROM applications WHERE student=? AND drive=?",(sid,did)).fetchone():
            raise ValueError("Choose an applicant.")
        workflow.history(db,sid,did,actor,workflow.text_field(data,"feedback",2000),private=True)
    elif path == "/outcome":
        workflow.change_outcome(db,data,actor,STAGES)
    elif path == "/policy":
        if data.get("mode") not in workflow.POLICIES:
            raise ValueError("Choose a placement policy.")
        db.execute("UPDATE policy SET mode=? WHERE id=1",(data["mode"],))
    elif path == "/recruiter-code":
        if PILOT: raise ValueError("Use a named recruiter account in Campus pilot.")
        drive=find_drive(db,data.get("drive"))
        if not drive:
            raise ValueError("Choose a drive.")
        company=drive["company"]
        code=workflow.recruiter_code(db,company)
        for token,session in list(SESSIONS.items()):
            if session[0]=="recruiter" and session[1].casefold()==company.casefold():
                SESSIONS.pop(token,None)
        return {"code":code,"company":company}
    elif path == "/students":
        db.execute(INSERT, student_values(data))
    elif path in ("/import/check", "/import/save"):
        return import_csv(db, data, path.endswith("/save"))
    elif path == "/access":
        code = secrets.token_urlsafe(15)
        digest = hashlib.sha256(code.encode()).hexdigest()
        if not db.execute("UPDATE students SET access_hash=? WHERE id=?", (digest, data.get("student"))).rowcount:
            raise ValueError("Student not found.")
        for key, session in list(SESSIONS.items()):
            if session[:2] == ("student", data["student"]):
                del SESSIONS[key]
        return {"code": code}
    elif path in ("/preview", "/drives"):
        proposed = criteria(data)
        salary=data.get("salary")
        if salary is None:
            old=find_drive(db,data.get("id"))
            salary=old["salary"] if old else 0
        if type(salary) is not int or not 0<=salary<=1_000_000_000:
            raise ValueError("Enter an annual INR package from 0 to 1 billion.")
        if path == "/preview":
            current = find_drive(db, data.get("id"))
            if not current:
                raise ValueError("Choose an existing drive.")
            changes = {"gain": [], "lose": []}
            for s in roster(db, current):
                future = evaluate(db,s,{**current,**proposed,"salary":salary})
                if s["eligible"] != future["eligible"]:
                    changes["gain" if future["eligible"] else "lose"].append(s["name"] + " · " + s["registration"])
            return changes
        deadline = data.get("deadline", "")
        if deadline:
            deadline = date.fromisoformat(deadline).isoformat()
        values = (label(data,"company"), label(data,"role"), json.dumps(proposed["branches"]),
                  proposed["cgpa"], proposed["backlogs"], deadline,salary)
        if "id" in data:
            if not db.execute("UPDATE drives SET company=?,role=?,branches=?,cgpa=?,backlogs=?,deadline=?,salary=? WHERE id=?",
                              (*values,data["id"])).rowcount:
                raise ValueError("Drive not found.")
            return {"id": data["id"]}
        return {"id": db.execute("INSERT INTO drives(company,role,branches,cgpa,backlogs,deadline,salary) VALUES(?,?,?,?,?,?,?)", values).lastrowid}
    elif path == "/stage":
        drive = find_drive(db, data.get("drive"))
        if not drive or type(data.get("stage")) is not int or data["stage"] not in range(len(STAGES)):
            raise ValueError("Choose a valid stage and drive.")
        student = db.execute("SELECT * FROM students WHERE id=?", (data.get("student"),)).fetchone()
        if not student:
            raise ValueError("Student not found.")
        exists = db.execute("SELECT stage,outcome FROM applications WHERE student=? AND drive=?", (student["id"],drive["id"])).fetchone()
        if not exists and (not open_drive(drive) or not evaluate(db,student,drive)["eligible"]):
            raise ValueError("New applications require an open drive and an eligible student.")
        if exists and exists["outcome"]:
            raise ValueError("This application is closed.")
        if not exists or exists["stage"]!=data["stage"]:
            workflow.history(db,student["id"],drive["id"],actor,STAGES[data["stage"]])
        db.execute("""INSERT INTO applications(student,drive,stage) VALUES(?,?,?) ON CONFLICT(student,drive)
                      DO UPDATE SET stage=excluded.stage""",(student["id"], drive["id"],data["stage"]))
    else:
        raise ValueError("Unknown action.")
    return {"ok": True}


class TrackerRoutes:
    timeout = 20

    def reply(self, status, payload, cookie=None):
        body = json.dumps(payload).encode()
        self.send_response(status)
        self.send_header("Content-Type","application/json")
        self.send_header("Cache-Control","no-store")
        if cookie is not None:
            self.send_header("Set-Cookie","placement_session="+cookie+"; HttpOnly; SameSite=Strict; Path=/" + ("; Secure" if PILOT else ""))
        self.end_headers()
        self.wfile.write(body)

    def session(self):
        cookie = SimpleCookie(self.headers.get("Cookie",""))
        token = cookie["placement_session"].value if "placement_session" in cookie else ""
        role, ident, expires, staff_id = SESSIONS.get(token,(None,None,0,None))
        if expires <= time.time():
            SESSIONS.pop(token,None)
            return None,None,token
        return role,ident,token

    def do_GET(self):
        url = urlsplit(self.path)
        files = {"/":("index.html","text/html"),"/app.js":("app.js","text/javascript"), "/theme.js":("theme.js","text/javascript"),
                 "/season-ui.js":("season-ui.js","text/javascript"), "/planning.js":("planning.js","text/javascript"),"/planner-ui.js":("planner-ui.js","text/javascript"),"/style.css":("style.css","text/css"),"/sample.csv":("sample.csv","text/csv")}
        if url.path in files:
            name,mime = files[url.path]
            self.send_response(200)
            self.send_header("Content-Type",mime+"; charset=utf-8")
            self.send_header("Cache-Control","no-cache")
            self.end_headers()
            self.wfile.write((ROOT/name).read_bytes())
            return
        role,ident,token = self.session()
        if url.path == "/session":
            return self.reply(200, {"role": role, "pilot": PILOT, "interviewTeams": campus_sample.TEAMS})
        if not role:
            return self.reply(401,{"error":"Sign in to continue."})
        with closing(sqlite3.connect(DATABASE)) as db:
            db.row_factory = sqlite3.Row
            if role=="coordinator":
                if url.path=="/season": return self.reply(200,season.report(db,STAGES))
                if url.path=="/recovery": return self.reply(200,{"panels":season.panels(db)})
                if url.path=="/pilot":
                    owner=SESSIONS[token][3] is None
                    return self.reply(200,{"owner":owner,"accounts":pilot.directory(db) if owner else []})
            if url.path == "/planning" and role=="coordinator":
                return self.reply(200,planner.load(db))
            if url.path == "/dashboard" and role == "student":
                return self.reply(200,student_view(db,ident))
            if url.path == "/state" and role in ("coordinator","recruiter"):
                options = drives(db)
                if role=="recruiter":
                    options=[d for d in options if d["company"].casefold()==ident.casefold()]
                    if not options:
                        return self.reply(403,{"error":"No drives assigned to this recruiter."})
                chosen = parse_qs(url.query).get("drive",[""])[0]
                current = next((d for d in options if str(d["id"])==chosen),options[0])
                students=roster(db,current)
                if role=="recruiter":
                    students=[r for r in students if r["stage"] is not None]
                    for r in students:
                        r["reasons"]=[]
                return self.reply(200,dict(drives=options,selected=current["id"],students=students,
                                           policy=db.execute("SELECT mode FROM policy WHERE id=1").fetchone()[0],
                                           slots=workflow.slots(db,did=current["id"]),history=workflow.history_rows(db,did=current["id"]),
                                           branches=BRANCHES,stages=STAGES,open=open_drive(current)))
        self.reply(403,{"error":"This page is unavailable for your account."})

    def do_POST(self):
        try:
            size = int(self.headers.get("Content-Length",0))
            if self.headers.get_content_type() != "application/json" or not 0 < size <= 2_000_000:
                raise ValueError("Send JSON smaller than 2 MB.")
            data = json.loads(self.rfile.read(size))
            if not isinstance(data,dict):
                raise ValueError("Expected a record.")
            role,ident,token = self.session()
            with closing(sqlite3.connect(DATABASE)) as db, db:
                db.row_factory = sqlite3.Row
                db.execute("PRAGMA foreign_keys=ON")
                if self.path == "/login":
                    code = label(data,"code").encode()
                    requested = data.get("role")
                    staff_id=None
                    if requested=="staff":
                        row=db.execute("SELECT * FROM staff WHERE username=? COLLATE NOCASE AND digest=?",
                                       (label(data,"username"),hashlib.sha256(code).hexdigest())).fetchone()
                        if not row: return self.reply(401,{"error":"Check your staff name and access code."})
                        staff_id=row["id"]
                        requested=row["role"]
                        ident=row["company"] if requested=="recruiter" else staff_id
                    elif requested == "coordinator" and hmac.compare_digest(code,ADMIN_CODE.encode()):
                        ident = 0
                    elif requested == "recruiter" and not PILOT:
                        row=db.execute("SELECT company FROM recruiters WHERE digest=?",(hashlib.sha256(code).hexdigest(),)).fetchone()
                        if not row:
                            return self.reply(401,{"error":"Check the company access code."})
                        ident=row["company"]
                    elif requested == "student":
                        row = db.execute("SELECT id FROM students WHERE registration=? COLLATE NOCASE AND access_hash=?",
                                         (label(data,"registration"), hashlib.sha256(code).hexdigest())).fetchone()
                        if not row:
                            return self.reply(401,{"error":"Check your registration and access code."})
                        ident = row["id"]
                    else:
                        return self.reply(401,{"error":"Check your coordinator code."})
                    SESSIONS.pop(token,None)
                    token = secrets.token_urlsafe(32)
                    SESSIONS[token] = (requested,ident,time.time()+8*3600,staff_id)
                    return self.reply(200,{"role":requested},token)
                if self.path == "/logout":
                    SESSIONS.pop(token,None)
                    return self.reply(200,{}, "")
                if not role:
                    return self.reply(401,{"error":"Sign in to continue."})
                db.execute("BEGIN IMMEDIATE")
                staff_id=SESSIONS[token][3]
                last_event=db.execute("SELECT coalesce(max(id),0) FROM history").fetchone()[0] if staff_id else None
                if self.path=="/pilot/account":
                    if role!="coordinator" or staff_id is not None:
                        return self.reply(403,{"error":"Workspace owner access required."})
                    result=pilot.manage(db,data)
                    if data.get("action") in ("reset","disable"):
                        for key,session in list(SESSIONS.items()):
                            if session[3]==data["id"]: SESSIONS.pop(key,None)
                elif role=="student" and self.path=="/read-alert":
                    key=label(data,"key")
                    db.execute("INSERT OR IGNORE INTO read_alerts VALUES(?,?)",(ident,key))
                    result={"ok":True}
                elif role=="student" and self.path=="/outcome":
                    workflow.change_outcome(db,{**data,"student":ident},role,STAGES)
                    result={"ok":True}
                elif role == "student":
                    if self.path != "/apply":
                        return self.reply(403,{"error":"Coordinator access required."})
                    entry = next((d for d in student_view(db,ident)["drives"] if d["id"]==data.get("drive")),None)
                    if not entry or not entry["open"] or not entry["eligible"]:
                        raise ValueError("This drive is closed or you do not meet its criteria.")
                    if db.execute("INSERT OR IGNORE INTO applications(student,drive,stage) VALUES(?,?,0)",(ident,entry["id"])).rowcount:
                        workflow.history(db,ident,entry["id"],role,STAGES[0])
                    result = {"ok":True}
                else:
                    if role=="recruiter":
                        drive=find_drive(db,data.get("drive"))
                        if self.path not in ("/stage","/outcome","/slot","/feedback") or not drive or drive["company"].casefold()!=ident.casefold():
                            return self.reply(403,{"error":"Company drive access required."})
                        if not db.execute("SELECT 1 FROM applications WHERE student=? AND drive=?",(data.get("student"),drive["id"])).fetchone():
                            return self.reply(403,{"error":"Candidate has no application to this drive."})
                    result = admin_action(db,self.path,data,role)
                if staff_id:
                    name=db.execute("SELECT username FROM staff WHERE id=?",(staff_id,)).fetchone()[0]
                    db.execute("UPDATE history SET actor=? WHERE id>? AND actor=?",(name+" ("+role+")",last_event,role))
            self.reply(200,result)
        except sqlite3.IntegrityError:
            self.reply(400,{"error":"This registration already exists or refers to an invalid record."})
        except (KeyError, ValueError, TypeError, OverflowError, csv.Error) as exc:
            self.reply(400,{"error":str(exc)})


class Handler(TrackerRoutes, BaseHTTPRequestHandler):
    pass


if __name__ == "__main__":
    with closing(sqlite3.connect(DATABASE)) as db:
        initialize(db)
    server = HTTPServer((os.environ.get("PLACEMENT_BIND_HOST", "127.0.0.1"), 8000), Handler)
    print("Open http://127.0.0.1:8000\nCoordinator code:",ADMIN_CODE,flush=True)
    server.serve_forever()
