"""Named staff access and operator-managed SQLite backup and recovery."""
import argparse
import hashlib
import os
from pathlib import Path
import secrets
import sqlite3
import tempfile
from contextlib import closing


def migrate(db):
    db.execute("""CREATE TABLE IF NOT EXISTS staff(
      id INTEGER PRIMARY KEY, username TEXT NOT NULL UNIQUE COLLATE NOCASE, role TEXT NOT NULL,
      company TEXT NOT NULL, digest TEXT, generation INTEGER NOT NULL DEFAULT 1)""")


def directory(db):
    return [dict(r) for r in db.execute(
        "SELECT id,username,role,company,digest IS NOT NULL AS enabled FROM staff ORDER BY username")]


def manage(db, data):
    action=data.get("action")
    code=secrets.token_urlsafe(24)
    digest=hashlib.sha256(code.encode()).hexdigest()
    if action=="create":
        name=str(data.get("username","")).strip()
        role=data.get("role")
        if not 2<=len(name)<=80 or role not in ("coordinator","recruiter"):
            raise ValueError("Enter a staff name (2–80 characters) and choose a role.")
        company=""
        if role=="recruiter":
            drive=db.execute("SELECT company FROM drives WHERE id=?",(data.get("drive"),)).fetchone()
            if not drive: raise ValueError("Select the recruiter's company.")
            company=drive[0]
        if db.execute("SELECT 1 FROM staff WHERE username=?",(name,)).fetchone():
            raise ValueError("That staff name is already in use.")
        db.execute("INSERT INTO staff(username,role,company,digest) VALUES(?,?,?,?)",(name,role,company,digest))
    elif action in ("reset","disable"):
        if not db.execute("UPDATE staff SET digest=?,generation=generation+1 WHERE id=?",
                          (digest if action=="reset" else None,data.get("id"))).rowcount:
            raise ValueError("Staff account not found.")
    else: raise ValueError("Choose an account action.")
    return {"code":code} if action!="disable" else {"ok":True}


def snapshot(source, target):
    source,target=Path(source).resolve(),Path(target).resolve()
    if source==target or not source.is_file():
        raise ValueError("Choose an existing tracker database and a different, new destination.")
    target.parent.mkdir(parents=True, exist_ok=True)
    with closing(sqlite3.connect(source.as_uri()+"?mode=ro",uri=True)) as db:
        tables={r[0] for r in db.execute("SELECT name FROM sqlite_master WHERE type='table'")}
        if not {"students","drives","applications","slots","history"}.issubset(tables):
            raise ValueError("This is not a campus tracker database.")
        # Publish only a completely verified snapshot. Exclusive creation protects existing files.
        fd,temp=tempfile.mkstemp(dir=target.parent,prefix=".placement-backup-")
        os.close(fd)
        try:
            with closing(sqlite3.connect(temp)) as out:
                db.backup(out)
                if out.execute("PRAGMA integrity_check").fetchall()!=[("ok",)] or out.execute("PRAGMA foreign_key_check").fetchone():
                    raise ValueError("Snapshot failed its integrity checks.")
            os.link(temp,target)
        finally:
            os.unlink(temp)


if __name__=="__main__":
    parser=argparse.ArgumentParser(description="Create a verified backup or restore into a new directory.")
    sub=parser.add_subparsers(dest="action",required=True)
    sub.add_parser("backup").add_argument("file")
    restore=sub.add_parser("restore")
    restore.add_argument("file")
    restore.add_argument("new_directory")
    args=parser.parse_args()
    root=Path(os.environ.get("PLACEMENT_DATA_DIR",Path(__file__).parent))
    target=Path(args.file) if args.action=="backup" else Path(args.new_directory)/"placements.sqlite3"
    try: snapshot(root/"placements.sqlite3" if args.action=="backup" else args.file,target)
    except (OSError,sqlite3.Error,ValueError) as exc: parser.exit(1,f"{exc}\n")
    print("Verified database written to",target)
