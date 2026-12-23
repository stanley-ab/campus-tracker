# Campus Tracker

[**Open the live demo**](https://campus-tracker-demo.stanley-dev.workers.dev/) · [User guide](GUIDE.md) · [Cloudflare setup](cloudflare-demo/README.md)

Campus Tracker helps a placement team manage campus hiring from the first eligibility check to the final offer. Coordinators can plan interviews across companies, recruiters can review their applicants, and students can track decisions and schedule changes.

## Coordinator Dashboard

![Juniper Labs eligibility criteria and a student roster explaining who qualifies and why.](screenshots/coordinator-dashboard.webp)

---

## Try a scheduling conflict

1. Open the demo as **Placement coordinator**. Select Juniper Labs and open **Interviews → Cancellation recovery**.
2. Choose the Juniper panel and the date of Stanley's sample interview. Enter a replacement panel address such as `backup@example.com`.
3. Preview a **10:00–10:30 IST** replacement window. Stanley already has an Indigo Systems interview at that time, so his Juniper interview stays on the waiting list.
4. Extend the window to **11:00** and preview again. The scheduler can now fit the interview at **10:30**.

Use **Share workspace** to open the same records in a second browser as a student. Anyone with that link can try the demo roles. Workspaces expire after seven days.

## What each role can do

| Role | Workflows |
| --- | --- |
| Placement coordinator | Import a roster from CSV in the local app, set eligibility rules, compare placement policies, schedule interviews and review season-wide outcomes. |
| Recruiter | Review company applications, record feedback, schedule interviews and update hiring decisions. |
| Student | Check eligibility, follow application progress, read alerts and download calendar events. |

## Project screenshots

<details>
<summary>View student and recruiter portals, interview scheduling and placement reports</summary>

### Student Portal

![A student compares two drives, checks application stages and reviews upcoming interviews.](screenshots/student-portal.webp)

---

### Recruiter Portal

![A recruiter records an assessment outcome and adds feedback for a candidate.](screenshots/recruiter-portal.webp)

---

### Interview Schedule Builder

![Juniper Labs and Indigo Systems share a scheduling window with 30-minute interview slots.](screenshots/interview-schedule-builder.webp)

---

### Cancellation Recovery

![A coordinator selects an unavailable panel and sets a replacement interviewer and time window.](screenshots/cancellation-recovery.webp)

---

### Placement Analytics

![The Juniper Labs drive shows one application waiting at the assessment stage for at least seven days.](screenshots/placement-analytics.webp)

---

### Season Dashboard

![A comparison of applications, offers and waiting times across the placement season.](screenshots/season-dashboard.webp)

---

</details>

## Run locally

Use Python 3.10 or newer. The local app uses the Python standard library. Open a terminal in the folder containing `app.py`.

**Windows**
```powershell
py app.py
```

**macOS or Linux**
```sh
python3 app.py
```

Visit [localhost on port 8000](http://127.0.0.1:8000/), select **Workspace owner (terminal code)** and enter the coordinator code printed at startup. Keep the terminal open. From **Roster**, issue a student code to try the student portal. Press Ctrl+C to stop the server.

### Docker

With Docker Compose installed and port 8000 free, run

```sh
docker compose up --build
```

Use the coordinator code from the container logs at [localhost:8000](http://localhost:8000/). Compose stores records in a named volume. Running Python directly uses `placements.sqlite3` in the project folder.

## Architecture

```mermaid
flowchart LR
    subgraph Local["Local application"]
        UI["HTML, CSS and JavaScript"] --> API["Python HTTP server"]
        API --> Rules["Recruitment and scheduling"]
        API --> SQL[("SQLite")]
    end
    subgraph Demo["Hosted demo"]
        Browser["Demo web interface"] --> Worker["Cloudflare Worker"]
        Worker --> D1[("D1 workspaces and sessions")]
    end
```

The two deployments have independent data stores. The local app links students and drives through applications. Interview slots and history entries track each student and drive across scheduling changes. The demo stores a versioned record for each shared workspace and keeps sessions in a separate table.

## Source map

| Path | Responsibility |
| --- | --- |
| [app.py](app.py) | HTTP routes, sign-in and local database initialization |
| [recruitment.py](recruitment.py) | Interviews, placement policy and decisions |
| [planner.py](planner.py) | Scheduling and availability |
| [season.py](season.py) | Season reporting and calendar exports |
| [pilot.py](pilot.py) | Staff accounts and database backup tools |
| [cloudflare-demo/](cloudflare-demo/) | Browser assets, Worker source, D1 migration and deployment scripts |

## Checks

Run the Python regression tests from the repository root.

```powershell
py -m unittest discover -v
```

Build the demo Worker with Node.js 24 and check the generated JavaScript.

```sh
cd cloudflare-demo
node build.mjs
node --check build/worker.mjs
```

See the [user guide](GUIDE.md) for sample accounts, placement rules, shared hosting and backup procedures.
