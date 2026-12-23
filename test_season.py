"""Run with py -m unittest test_season in the project directory."""
from contextlib import closing
from pathlib import Path
import sqlite3
import tempfile
import unittest
from unittest.mock import patch

import app
import pilot
import season


class SeasonTests(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.path = Path(directory.name) / "placements.sqlite3"
        self.db = sqlite3.connect(self.path)
        self.addCleanup(self.db.close)
        self.db.row_factory = sqlite3.Row
        with patch.object(app, "PILOT", False):
            app.initialize(self.db)
        panel = next(p for p in season.panels(self.db) if "juniper" in p["interviewer"])
        self.day = panel["day"]
        self.input = {"panel": panel["interviewer"], "day": self.day, "replacement": "relief@campus.example",
                      "from": self.day+"T10:00", "until": self.day+"T11:00"}

    def test_cancellation_keeps_other_drive_and_retries_waiting_student(self):
        preview = season.recovery(self.db, self.input)["moves"]
        self.assertEqual(preview[0]["next"], self.day+"T10:30")
        fixed = app.workflow.slots(self.db, did=2)
        short = dict(self.input, until=self.day+"T10:30")
        with self.assertRaisesRegex(ValueError, "schedule changed"):
            season.recovery(self.db, dict(short, reviewed=preview), commit=True)
        waiting = season.recovery(self.db, short)["moves"]
        self.assertIsNone(waiting[0]["next"])
        season.recovery(self.db, dict(short, reviewed=waiting), commit=True)
        self.assertEqual(app.workflow.slots(self.db, did=1), [])
        retried = season.recovery(self.db, self.input)["moves"]
        season.recovery(self.db, dict(self.input, reviewed=retried), commit=True)
        booked = app.workflow.slots(self.db, did=1)[0]
        self.assertEqual((booked["uid"], booked["revision"]), (preview[0]["uid"], 2))
        self.assertEqual(app.workflow.slots(self.db, did=2), fixed)

    def test_recovery_snapshot_never_overwrites_existing_database(self):
        code = pilot.manage(self.db, {"action":"create","username":"Indigo staff","role":"recruiter","drive":2})["code"]
        self.assertTrue(code)
        self.db.commit()
        backup = self.path.parent / "backup.sqlite3"
        restored = self.path.parent / "recovered" / "placements.sqlite3"
        pilot.snapshot(self.path, backup)
        pilot.snapshot(backup, restored)
        with closing(sqlite3.connect(restored)) as db:
            self.assertEqual(db.execute("SELECT company FROM staff").fetchone()[0], "Indigo Systems")
        with self.assertRaises(FileExistsError):
            pilot.snapshot(backup, restored)

    def test_season_records_two_offers_for_one_placed_student(self):
        for drive in (1, 2):
            app.admin_action(self.db, "/stage", {"student":1,"drive":drive,"stage":3})
            app.admin_action(self.db, "/outcome", {"student":1,"drive":drive,"outcome":"Offer accepted"})
        applications = season.report(self.db, app.STAGES)["applications"]
        self.assertEqual(sum(a["everOffered"] for a in applications), 2)
        self.assertEqual({a["student"] for a in applications if a["outcome"]=="Offer accepted"}, {1})


if __name__ == "__main__":
    unittest.main()
