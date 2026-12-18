# Homework & Study Manager (Google Apps Script)

A mobile-first, Todoist-inspired homework and assignment manager built **100% on Google Apps Script**, backed by **Google Sheets** as a database and synced automatically with a dedicated **"Homework & Study"** **Google Calendar**.

- **Zero external servers, zero hosting costs, zero billing**
- **Privacy-first:** runs under your own Google account (`Execute as: Me`, `Access: Only myself`)
- **Never touches your primary calendar:** creates and syncs exclusively with a dedicated `"Homework & Study"` secondary calendar

---

## Features

- **Views:** `Inbox` (undated or opens-only tasks), `Today`, `Upcoming`, `Courses`, and `Done`
- **Quick-Add Natural Language Parser:**
  - `#Course` (with autocomplete for existing courses)
  - `opens <date>` / `open <date>` (keeps tasks in Inbox until a due date or work session is set, and creates an `[OPENS]` calendar event with an automatic opening-day reminder)
  - `due <date>` (also supports `for`, `by`, `on`, `today`, `tom`/`tomorrow`, `mon`–`sun`, `YYYY-MM-DD`, or `DD/MM` / `DD.MM`)
  - `work <date> <time> <duration>` (e.g., `work tom 2pm 1h30m` creates a timed work block)
- **Subtasks:** each subtask can have its own due date, work block, and reminders, synced to Google Calendar
- **Multiple Custom Notifications:** add multiple Google Calendar popup/push reminders per task (minutes, hours, days, or weeks before)
- **Course Customization:** rename courses, pick course colors (matched to Google Calendar's 11 native event colors or custom hex in-app), and customize separate Google Calendar event colors for **Opens**, **Due**, and **Work Sessions** in the **Courses** tab
- **Timezone-Safe Dates:** noon normalization prevents midnight UTC/local shifts from moving due dates by a day

---

## Project Files

| File | Purpose |
|---|---|
| `appsscript.json` | Apps Script manifest (timezone, OAuth scopes for Sheets & Calendar, web app config) |
| `Config.gs` | Script Properties accessors (`SHEET_ID`, `CALENDAR_ID`, `COURSE_SETTINGS`) & one-time `setupEnvironment()` |
| `TaskRepo.gs` | Google Sheets CRUD (the **only** file touching `SpreadsheetApp`) |
| `CalendarService.gs` | Calendar sync & color mapping (the **only** file touching `CalendarApp`) |
| `Code.gs` | Web app entry point (`doGet`) and RPC endpoints |
| `Index.html` | HTML shell and task / course edit sheets |
| `Styles.html` | Mobile-first responsive CSS |
| `App.js.html` | Client-side app logic, quick-add parser, optimistic UI |

---

## Download & Start Guide

### Step 1: Download the Project

Clone with Git:

```bash
git clone https://github.com/AlonSheidin/Homework-Manager.git
cd Homework-Manager
```

Or click **Code → Download ZIP** on GitHub and extract the folder.

---

### Step 2: Upload to Google Apps Script

Choose either **Option A (`clasp` CLI)** or **Option B (Manual copy/paste)**.

#### Option A: Using `clasp` (Recommended)

1. Install [Node.js](https://nodejs.org/), then install Google's `clasp` CLI:
   ```bash
   npm install -g @google/clasp
   ```
2. Log in to your Google account:
   ```bash
   clasp login
   ```
3. Inside the downloaded project folder, create a new Apps Script web app project (this generates your own `.clasp.json`):
   ```bash
   clasp create --title "Homework Manager" --type webapp
   ```
   > **Note:** `clasp create` may create a starter `appsscript.json` or prompt to overwrite. Keep the repository's `appsscript.json`, or update your `timeZone` if desired (default is `Asia/Jerusalem`).
4. Push all project files to Apps Script:
   ```bash
   clasp push
   ```
5. Open the project in the browser editor:
   ```bash
   clasp open
   ```

#### Option B: Manual Setup (Browser Only)

1. Go to [script.google.com](https://script.google.com) and click **New project**.
2. Rename the project to **Homework Manager**.
3. For each `.gs` file (`Config.gs`, `TaskRepo.gs`, `CalendarService.gs`, `Code.gs`):
   - Click **+** → **Script**, name it without the `.gs` extension (e.g., `Config`), and paste the file contents. (Replace the default `Code.gs` with the repository's `Code.gs`.)
4. For each `.html` file (`Index.html`, `Styles.html`, `App.js.html`):
   - Click **+** → **HTML**, name it without the `.html` extension (`Index`, `Styles`, `App.js`), and paste the file contents.
5. Update `appsscript.json`:
   - Click **Project Settings** (gear icon) → check **"Show `appsscript.json` manifest file in editor"**.
   - Open `appsscript.json` in the editor and paste the repository's `appsscript.json` (optionally update `"timeZone"` to your local IANA timezone, e.g., `"America/New_York"`, `"Europe/London"`).

---

### Step 3: Initialize the Backend (Run Once)

1. In the Apps Script editor, select **`setupEnvironment`** from the function dropdown at the top.
2. Click **▶ Run**.
3. Review and grant the requested permissions (Google Sheets & Google Calendar access for your account).
4. Check the **Execution log** — you should see:
   ```text
   ✅ Created Sheet: https://docs.google.com/spreadsheets/d/...
   ✅ Created Calendar: Homework & Study (...)
   🎉 Setup complete!
   ```
   > `setupEnvironment()` is **idempotent**: running it again later will verify/upgrade sheet headers without creating duplicate sheets or calendars.

---

### Step 4: Deploy as a Web App

1. In the Apps Script editor, click **Deploy → New deployment**.
2. Click the gear icon next to **Select type** → choose **Web app**.
3. Configure:
   - **Description:** `v1`
   - **Execute as:** `Me`
   - **Who has access:** `Only myself`
4. Click **Deploy** and copy the **Web app URL**.

*(Or via `clasp`: `clasp version "v1"` followed by `clasp deploy`.)*

---

### Step 5: Optional — Add to Phone Home Screen (PWA)

- **iOS (Safari):** Open the Web App URL → tap **Share** → **Add to Home Screen**.
- **Android (Chrome):** Open the Web App URL → tap **⋮ Menu** → **Add to Home screen** / **Install app**.

---

## Quick-Add Syntax Reference

| Input | Parsed As |
|---|---|
| `#Calc2` | Course → `Calc2` |
| `opens mon` / `opens 25/11` | Opens Date → next Monday / Nov 25 |
| `due today` | Due Date → today |
| `due tom` / `due tomorrow` | Due Date → tomorrow |
| `due fri` | Due Date → next Friday |
| `due 2026-12-01` / `due 1/12` | Due Date → Dec 1, 2026 |
| `work tom 2pm 1h30m` | Work Session → tomorrow 2:00 PM – 3:30 PM |

**Example:**
```text
Read Chapter 5 #Calc2 due fri work tom 2pm 1h30m
```
→ Title: `Read Chapter 5` · Course: `Calc2` · Due: Friday · Work: tomorrow 2:00–3:30 PM
