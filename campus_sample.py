"""Sample placement records for the local workspace and its one-time upgrade."""

STUDENTS = [
    ("22BCE10307", "Stanley Abraham", "CS", 8.6, 0),
    ("22BCE11033", "Romil Desai", "CS", 7.5, 1),
    ("22BCG10113", "Karan Verma", "ECE", 8.1, 0),
    ("22BCE10306", "Shubham Barnwal", "IT", 7.2, 0),
    ("22BCE10768", "Ketan Goswami", "CS", 8.3, 0),
]
TEAMS = [
    dict(company="Juniper Labs", team="Campus Hiring", email="campus.hiring@juniperlabs.example",
         alternateTeam="Engineering Panel", alternate="engineering.panel@juniperlabs.example"),
    dict(company="Indigo Systems", team="Technical Interviews", email="tech.interviews@indigosystems.example",
         alternateTeam="Cloud Hiring", alternate="cloud.hiring@indigosystems.example"),
]

INSERT_STUDENT = "INSERT INTO students(registration,name,branch,cgpa,backlogs) VALUES(?,?,?,?,?)"


def upgrade_roster(db, seed):
    if not db.execute("INSERT OR IGNORE INTO project_updates VALUES('sample-roster-2026')").rowcount:
        return
    if seed:
        db.executemany(INSERT_STUDENT, STUDENTS)
    else:
        former_names = ("Aditi Rao", "Dev Shah", "Meera Nair", "Rohan Das")
        matched = False
        for sid, former in enumerate(former_names, 1):
            registration, name, branch, *_ = STUDENTS[sid - 1]
            changed = db.execute("""
                UPDATE students SET name=?,registration=?,branch=?,access_hash=NULL
                WHERE id=? AND name=? AND registration=?
                AND NOT EXISTS(SELECT 1 FROM students WHERE registration=? COLLATE NOCASE)
                """, (name, registration, branch, sid, former, f"LEGACY-{sid}", registration)).rowcount
            if changed:
                matched = True
        if matched and not db.execute("SELECT 1 FROM students WHERE registration=? COLLATE NOCASE",
                                      (STUDENTS[-1][0],)).fetchone():
            db.execute(INSERT_STUDENT, STUDENTS[-1])


def upgrade_panels(db):
    if not db.execute("INSERT OR IGNORE INTO project_updates VALUES('sample-interview-panels')").rowcount:
        return
    aliases = {
        "panel@juniper.example": TEAMS[0]["email"],
        "team@indigo.example": TEAMS[1]["email"],
        "panel1@campus.example": TEAMS[0]["alternate"],
        "panel2@campus.example": TEAMS[1]["alternate"],
        "relief@campus.example": "scheduling@placementdesk.example",
    }
    for old, new in aliases.items():
        # A previously assigned destination is an independent calendar. Keep it separate.
        if db.execute("""SELECT 1 FROM slots WHERE interviewer=?
                         UNION ALL SELECT 1 FROM panel_outages WHERE panel=? LIMIT 1""", (new, new)).fetchone():
            continue
        db.execute("UPDATE slots SET interviewer=?,revision=revision+1 WHERE interviewer=?", (new, old))
        db.execute("UPDATE panel_outages SET panel=? WHERE panel=?", (new, old))
        db.execute("""UPDATE history SET detail=substr(detail,1,length(detail)-length(?)) || ?
                      WHERE private=0 AND (detail LIKE 'Interview scheduled · %' OR
                      detail LIKE 'Interview rescheduled · %') AND detail LIKE ?""", (old, new, "% · " + old))
