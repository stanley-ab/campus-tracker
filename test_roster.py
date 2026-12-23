"""Regression tests for upgrades from the original four-student local roster."""
import sqlite3
import unittest
from unittest.mock import patch

import app
import campus_sample


class RosterUpgradeTests(unittest.TestCase):
    def setUp(self):
        db = self.db = sqlite3.connect(":memory:")
        db.row_factory = sqlite3.Row
        self.addCleanup(db.close)
        db.executescript("""
            CREATE TABLE students(id INTEGER PRIMARY KEY,name TEXT,branch TEXT,cgpa REAL,
                                  backlogs INTEGER, registration TEXT,access_hash TEXT);
            CREATE TABLE drives(id INTEGER PRIMARY KEY,company TEXT,role TEXT,branches TEXT,
                                cgpa REAL,backlogs INTEGER);
            INSERT INTO drives VALUES(1,'Juniper Labs','Graduate Engineer','["CSE","ECE","IT"]',7.5,0);
            INSERT INTO students VALUES(1,'Aditi Rao','CSE',8.6,0,'LEGACY-1','former-code');
            INSERT INTO students VALUES(2,'Dev Shah','ECE',7.5,1,'LEGACY-2',NULL);
            INSERT INTO students VALUES(3,'Meera Nair','ME',8.1,0,'LEGACY-3',NULL);
            INSERT INTO students VALUES(4,'Rohan Das','IT',7.2,0,'LEGACY-4',NULL);
            INSERT INTO students VALUES(5,'Imported student','CSE',9.1,0,'USER-5','existing-code');
        """)

    def test_upgrade_preserves_the_existing_ids_and_adds_ketan_once(self):
        with patch.object(app, "PILOT", False):
            app.initialize(self.db)
            app.initialize(self.db)
        rows = self.db.execute("SELECT name,registration,branch FROM students ORDER BY id").fetchall()
        self.assertEqual([tuple(r) for r in rows[:4]], [(n,r,b) for r,n,b,*_ in campus_sample.STUDENTS[:4]])
        self.assertEqual([r["name"] for r in rows[4:]], ["Imported student", "Ketan Goswami"])
        codes = dict(self.db.execute("SELECT id,access_hash FROM students"))
        self.assertIsNone(codes[1])
        self.assertEqual(codes[5], "existing-code")
        eligible = {s["id"]:s["eligible"] for s in app.roster(self.db, app.find_drive(self.db, 1))}
        self.assertTrue(eligible[1] and eligible[5])

    def test_existing_registrations_and_customized_students_are_preserved(self):
        self.db.execute("UPDATE students SET registration='22bce10307' WHERE id=5")
        self.db.execute("UPDATE students SET name='Edited student' WHERE id=2")
        with patch.object(app, "PILOT", False):
            app.initialize(self.db)
        rows = dict(self.db.execute("SELECT id,name FROM students"))
        self.assertEqual((rows[1], rows[2], rows[5]), ("Aditi Rao", "Edited student", "Imported student"))
        self.assertEqual(self.db.execute("SELECT registration,access_hash FROM students WHERE id=5").fetchone()[:],
                         ("22bce10307", "existing-code"))
