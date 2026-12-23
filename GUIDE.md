# Campus Placement Tracker

A local placement coordinator workspace with recruiter and student portals built with Python, SQLite, HTML, CSS and JavaScript. Requires Python 3.10 or newer and a modern browser. No package installation is needed.

## Upgrade an existing Windows installation

1. Stop the old server with Ctrl+C. Make a backup copy of placements.sqlite3.
2. Extract the downloaded ZIP. Copy the files **inside** its campus-tracker folder into your existing campus-tracker folder, next to placements.sqlite3. Replace the matching project files. The archive includes no database.
3. In that folder run `py app.py`. The first launch upgrades your existing database. The four original starter students receive the updated names and registration numbers when their original name and registration still match and the new registration is available. Their applications and interviews keep the same student IDs. The upgrade adds Ketan to the starter roster when his registration is available. Issue a new code for each renamed student. Imported students and their codes are kept.
4. Open http://127.0.0.1:8000 and refresh the tab if it was already open. Select **Workspace owner (terminal code)** and enter the coordinator code printed in the terminal. Each server launch generates a new coordinator code.

For a fresh installation, extract the ZIP and start app.py from the extracted folder. Juniper Labs and Indigo Systems appear in the drive selector. A fresh local install includes the five students below and three sample applications. Grades, backlogs, applications and interviews are sample records. An upgrade automatically adds Indigo Systems · Cloud Associate if that drive is missing, preserving the existing roster and applications. On macOS/Linux use `python3 app.py`.

| Student | Registration | Branch |
| --- | --- | --- |
| Stanley Abraham | 22BCE10307 | CS |
| Romil Desai | 22BCE11033 | CS |
| Karan Verma | 22BCG10113 | ECE |
| Shubham Barnwal | 22BCE10306 | IT |
| Ketan Goswami | 22BCE10768 | CS |

Every student uses **Student** on the main sign-in page. Enter your registration number and your current access code. If you need a first code, sign in as **Workspace owner (terminal code)**, open **Roster**, and choose **Issue code** beside the student's name.

## Run with Docker Desktop on Windows

Start Docker Desktop in Linux container mode. In VS Code open a terminal in the folder containing compose.yaml. If the Python server is using port 8000, stop it with Ctrl+C first.

    docker compose up --build

The first build downloads the Python image. When the tracker prints its coordinator code, open http://localhost:8000 and use that code to sign in. Leave the terminal open while using the app. Press Ctrl+C to stop it. To run it again, use the same command. Each start generates a new coordinator code.

Compose gives the tracker its own database in the named volume campus-placement-tracker_placements. The first Docker launch seeds Juniper Labs and Indigo Systems. Your existing Python-mode database stays in the project folder. To see records created in Docker after a stop, rebuild or ordinary `docker compose down`, start the tracker with Compose again. Use a normal shutdown to retain the volume.

To run in the background instead, use `docker compose up --build -d`, read the coordinator code with `docker compose logs --tail 20 tracker`, and stop with `docker compose down`.

## Core workflows

1. **Eligibility preview.** Choose a drive, open Edit criteria, adjust the thresholds or branches and click Preview impact. The lists identify each affected student by name and registration. Save applies the edit. Close discards it. Existing applications retain their stage after a rule change.
2. **Application tracking.** Open Applications and select the furthest stage reached by a student. Stages are Applied, Assessment completed, Interview attended and Offer received. Selection is specific to the drive. A new application requires eligibility and an open deadline. Existing applications can progress after the deadline.
3. **Student dashboard.** From Roster choose Issue code beside a student, then confirm. Give the student their registration and code. Open a private browser window on the same computer, select Student at sign-in and enter those details. Students see their own eligibility, explanations and applications. An eligible student can apply once per open drive. Issuing a new code revokes the previous code and active sessions for that student.
4. **Bulk import.** In Roster select Import CSV and download the sample. Upload a UTF-8 CSV up to 1 MB, validate it, then confirm the import. An invalid batch writes zero records. Duplicate registration checks ignore case and cover both the file and existing records. Accepted branches are CS, IT, ECE, EE, ME and CE. Existing CSE entries and CSV imports using CSE are treated as CS for eligibility. CGPA ranges from 0 to 10 and backlogs must be whole numbers from 0 to 100.
5. **Placement analytics.** For each drive, Analytics shows the current eligible count and the number reaching each stage. A student at Interview attended counts under Applied, Assessment completed and Interview attended. These are cumulative counts based on the furthest recorded stage. Changing criteria affects current eligibility independently of application history.

## Local storage and access

Keep the terminal running while using the tracker. Data and student code hashes persist in placements.sqlite3. Restarting the server ends login sessions. The application listens on 127.0.0.1 for use on the same computer. A shared deployment for students on separate devices would require hosting and HTTPS.


## Interviews, decisions and college policy

- **Interviews** — Choose a drive with an active applicant and open Interviews. Schedule or reschedule using the interviewer’s email and campus time (IST). Juniper Labs and Indigo Systems have example panel addresses for the walkthrough. Enter your panel’s own email for a real interview. Overlapping slots for the student or interviewer are blocked across all drives. An interview may start at the exact time the previous one ends.
- **Application history** — Stage changes, decisions and interview changes are dated. Rejections, withdrawals, offer acceptances and declines close the application and cancel its remaining interviews. Old applications appear with their original stage and an unknown historical date. Hiring-team feedback stays visible to the coordinator and that company’s recruiter.
- **Placement policy** — In Settings choose unrestricted applications, one accepted offer, or higher-paying drives only. Set an annual package in INR under Edit criteria. Zero means unknown. The higher-pay rule compares the new drive with the highest package recorded when the student accepted an offer. Preview impact also accounts for a proposed package change. The selected policy applies to new applications and offer acceptance. Existing records remain available.
- **Recruiter portal** — Select a company’s drive, open Settings, then issue a company code. A recruiter signs in with that code and can manage applicants, interviews, feedback and decisions for drives with the same company name. Reissuing the code revokes the old code and recruiter sessions. Use the same company name across its drives.
- **Student notifications** — The student dashboard shows stage and outcome changes, bookings, rescheduling, eligible unapplied drives closing within three days, and interviews starting within 24 hours. Students can mark alerts as read. Alerts refresh while the dashboard is open and appear on the next sign-in.

## Multi-company schedule builder

As coordinator open Schedule builder, select the interview date, choose the drives, and enter interviewer emails, durations and availability for each panel and student. The planning inputs apply to this proposal. All times are IST. The builder considers open pre-offer applications across drives. If a drive has no active candidates, record an application in its Applications tab first.

Click Generate schedule. Review proposed slots and individual explanations for unplaced students. For example, a 30-minute interview cannot fit if the student and interviewer overlap for only 15 minutes. Edit a window and regenerate to see the change. Save proposed bookings commits the batch after the server rechecks applications, availability and conflicts. Existing appointments are kept. The algorithm considers the most time-constrained interviews first and chooses the earliest available gap. It proposes a feasible schedule without guaranteeing a global maximum.

## Placement bottlenecks

Open Analytics for a drive. Under Placement bottlenecks choose the minimum wait in days, then expand a stage count to see the names, registrations and days waiting. Only active applications are included. Waiting time starts at the latest recorded transition into the current stage. Feedback and rescheduling do not restart it. Migrated applications with unknown transition dates are listed separately.

## Shared recruiter demo

Open https://campus-tracker-demo.stanley-dev.workers.dev/ and enter the coordinator workspace. Click Share workspace and open the copied link in a second browser or private window. Choose the student role there. Save a proposed interview in the coordinator window. The student dashboard shows it on its next refresh, normally within five seconds while open.

The demo uses sample grades, applications and interviews. Each workspace runs on a hosted Worker and persists to D1 for seven days. Anyone holding a workspace link can explore its demonstration roles. The base URL starts an independent workspace on first entry. The hosted demo is separate from the local SQLite database. Local roster imports, real access codes and custom drives are available in the Python app.

## Cancellation recovery

As coordinator, open **Interviews → Cancellation recovery**. Select the unavailable panel and campus date. This cancels that panel's remaining interviews starting on that day. Enter the replacement interviewer and a single availability window already agreed with candidates. Preview the old and proposed times, then confirm. Unaffected interviews stay fixed across companies. Each affected interview keeps its original duration. The tool processes appointments in their original order and books the earliest available gap.

Appointments that do not fit leave the confirmed calendar and stay in the recovery list under their original panel and day. Return there with another window. The cancellation also prevents future bookings with that panel on the unavailable day. Students can see cancellations and new times in their history and notifications. A coordinator must review a changed proposal again if another session edits the appointments.

For the quickest walkthrough, start a fresh demo workspace. Stanley has a Juniper interview at 11:00 and an Indigo interview at 10:00 the following campus day. Select the Juniper panel and try a replacement window of 10:00–11:00. The preview fits Juniper at 10:30. A 10:00–10:30 window shows why Stanley would be waiting. Existing installations retain their schedule; use an upcoming interview of your own.

## Calendar and season reporting

In **My interviews** or the staff **Interviews** tab, choose **Download calendar (.ics)** on a confirmed appointment. Open the file in your calendar. Exports include the UTC equivalent of the campus time and the same event ID after a reschedule. Download the latest file after a change. This is a file export; calendar clients decide how re-imports are handled. Remove a cancelled meeting from your calendar.

**Season dashboard** is for coordinators and covers every drive in the current database. Company totals count applications and offers per student-drive. The placement count uses distinct students with accepted offers. The expandable list shows students with neither an accepted nor a pending offer, including students whose only offers were declined. Each application counts once in offers received if it has reached the offer stage in the recorded history or is currently at that stage. Stage waits use open applications with a dated transition into their current stage. Unknown dates appear separately. Use a separate database for a new placement season when you need independent yearly totals.

## Campus pilot

Local Python and Docker startup still work as described above. The **Campus pilot** tab lets the workspace owner create individual coordinator and company-scoped recruiter accounts. Give each staff member their sign-in name and the generated code privately. They select **Named staff account** on the main sign-in page. The owner can reset a lost code, disable an account or restore access. These actions end that account’s active sessions. A named coordinator can manage placements; staff account administration stays with the owner. Students retain their individual registration and code. Named staff actions in application history include the sign-in name.

### Share the main app with a small campus team

Use a host approved for your pilot, with Docker Compose and a hostname you control. Point the hostname to the host and arrange connectivity for the HTTPS gateway, including certificate issuance on ports 80 and 443. The supplied gateway config uses Caddy for HTTPS. A private-only hostname needs campus IT's certificate/trust setup. The backend listens only inside the pilot Compose network. No external account is provisioned by extracting this ZIP.

On the pilot host, from the project directory, set your actual domain in PowerShell and start the separate pilot deployment:

    $env:PILOT_DOMAIN = "placements.your-campus.edu"
    docker compose -f compose.pilot.yaml up --build -d
    docker compose -f compose.pilot.yaml logs tracker

Visit your HTTPS hostname on both devices. The operator signs in using the owner code from the server logs and creates staff accounts. Keep operator logs private. Restarting the tracker creates a new owner code, preserves named account codes and ends old sessions. A fresh pilot uses its own volume, starts with the two example company drives and an empty roster, and uses named recruiter access. Edit those drive criteria before importing your pilot roster. The default local Compose project and pilot have separate volumes.

### Backup and recovery

For a Python installation, run in the project folder:

    py pilot.py backup backups/season-01.sqlite3
    py pilot.py restore backups/season-01.sqlite3 recovered-01

Each destination database must be new. To use the recovered data, stop the running app and run the following in PowerShell:

    $env:PLACEMENT_DATA_DIR = (Resolve-Path .\recovered-01).Path
    py app.py

In Compose, create a verified backup and copy it off the host to private storage:

    docker compose -f compose.pilot.yaml exec tracker python pilot.py backup /data/backups/season-01.sqlite3
    docker compose -f compose.pilot.yaml cp tracker:/data/backups/season-01.sqlite3 ./season-01.sqlite3

To restore from the off-host copy with the pilot container running, choose a fresh recovery directory:

    docker compose -f compose.pilot.yaml cp ./season-01.sqlite3 tracker:/tmp/season-01.sqlite3
    docker compose -f compose.pilot.yaml exec -u 0 tracker chown 10001:10001 /tmp/season-01.sqlite3
    docker compose -f compose.pilot.yaml exec tracker python pilot.py restore /tmp/season-01.sqlite3 /data/recovered-01
    $env:PILOT_DATA_SUBDIR = "recovered-01"
    docker compose -f compose.pilot.yaml up -d
    docker compose -f compose.pilot.yaml logs tracker

Set PILOT_DATA_SUBDIR in the pilot host's Compose .env file as well if you want future starts to use that directory. For local Compose, use the same backup/copy commands without the -f argument; to switch to a restored database set PLACEMENT_DATA_DIR in the tracker service to the restored directory and recreate it. The backup includes placement records and account-code digests. Store it privately, use a new filename for each snapshot and rotate any codes that were revoked after the restore point.

The public portfolio demo offers staff accounts scoped to the shared workspace, plus a save/restore checkpoint for placement data. After creating a staff account, share the workspace link and choose **Staff sign-in**. Anyone with that demo link can also try the owner role. The checkpoint and accounts expire with the demo workspace.
