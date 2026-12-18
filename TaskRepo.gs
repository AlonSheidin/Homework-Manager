/**
 * TaskRepo.gs — The ONLY file that touches SpreadsheetApp.
 *
 * BULLETPROOF TIMEZONE DESIGN:
 * 1. Due dates are calendar dates (YYYY-MM-DD), not timestamps.
 * 2. When Google Sheets auto-converts a string to a Date object at midnight,
 *    any timezone shift (USA vs Israel vs UTC) causes midnight (00:00) to cross
 *    into the previous day.
 * 3. By adding 12 hours (+12h, noon normalization), the time is shifted to midday.
 *    No timezone on Earth (UTC-11 to UTC+12) crosses midnight from midday.
 *    Formatting at noon UTC produces the exact YYYY-MM-DD date everywhere.
 * 4. updateTaskFields_ modifies ONLY the specified columns rather than re-writing the row.
 */

const C_ = {
  TASK_ID: 0, COURSE: 1, TITLE: 2, STATUS: 3, DUE_DATE: 4,
  DUE_EVENT_ID: 5, WORK_START: 6, WORK_END: 7, WORK_EVENT_ID: 8, CREATED_AT: 9,
  DESCRIPTION: 10, REMINDER_MINS: 11, SUBTASKS: 12, OPEN_DATE: 13, OPEN_EVENT_ID: 14,
  COURSE_COLOR: 15
};
const NUM_COLS_ = 16;

/* ── Sheet Access ── */

function getTasksSheet_() {
  const id = getSheetId_();
  if (!id) throw new Error('Sheet not configured. Run setupEnvironment() first.');
  const ss = SpreadsheetApp.openById(id);
  const sheet = ss.getSheetByName(SHEET_NAME_);

  // Auto-upgrade header columns if new columns (description, reminder_mins, subtasks) aren't present yet
  try {
    if (sheet.getLastColumn() < NUM_COLS_) {
      sheet.getRange(1, 1, 1, HEADERS_.length).setValues([HEADERS_]);
      sheet.getRange(1, 1, 1, HEADERS_.length)
        .setFontWeight('bold')
        .setBackground('#f0f0f0');
      sheet.getRange(2, 10, sheet.getMaxRows() - 1, NUM_COLS_ - 9).setNumberFormat('@');
    }
  } catch (_) {}

  return sheet;
}

/* ── Date / Timestamp Formatting ── */

/**
 * Formats a due_date cell value to clean YYYY-MM-DD.
 * Handles strings, quoted strings, and native Date objects.
 * For Date objects: shifts by +12 hours (noon normalization) before formatting in UTC,
 * which eliminates any USA vs Israel timezone boundary crossing.
 */
function formatDueDate_(val) {
  if (!val) return '';

  // 1. String format (e.g. "2026-12-02" or "'2026-12-02")
  var s = String(val).trim();
  if (s.charAt(0) === "'") s = s.substring(1).trim();
  var m = s.match(/^(\d{4}-\d{2}-\d{2})/);
  if (m) return m[1];

  // 2. Native Date object from Google Sheets
  if (val instanceof Date) {
    // Add 12 hours to shift midnight to noon.
    // Midday is completely immune to any 7-hour USA <-> Israel timezone shift.
    var noon = new Date(val.getTime() + 12 * 60 * 60 * 1000);
    return Utilities.formatDate(noon, 'UTC', 'yyyy-MM-dd');
  }

  return s;
}

/** Convert timestamp cell values (work blocks) to ISO string. */
function toIso_(val) {
  if (!val) return '';
  if (val instanceof Date) return val.toISOString();
  var s = String(val).trim();
  if (s.charAt(0) === "'") s = s.substring(1).trim();
  return s;
}

/** Safe parser for subtasks JSON. */
function parseSubtasksJson_(raw) {
  if (!raw) return [];
  try {
    var parsed = JSON.parse(String(raw));
    return Array.isArray(parsed) ? parsed : [];
  } catch (_) {
    return [];
  }
}

/** Sheet row array → task object (used when reading from sheet). */
function rowToTask_(row) {
  return {
    task_id:       String(row[C_.TASK_ID] || ''),
    course:        String(row[C_.COURSE] || ''),
    title:         String(row[C_.TITLE] || ''),
    status:        String(row[C_.STATUS] || 'PENDING'),
    due_date:      formatDueDate_(row[C_.DUE_DATE]),
    due_event_id:  String(row[C_.DUE_EVENT_ID] || ''),
    work_start:    toIso_(row[C_.WORK_START]),
    work_end:      toIso_(row[C_.WORK_END]),
    work_event_id: String(row[C_.WORK_EVENT_ID] || ''),
    created_at:    toIso_(row[C_.CREATED_AT]),
    description:   String(row[C_.DESCRIPTION] || ''),
    reminder_mins: row[C_.REMINDER_MINS] !== undefined && row[C_.REMINDER_MINS] !== null && String(row[C_.REMINDER_MINS]).trim() !== '' ? String(row[C_.REMINDER_MINS]).trim() : '',
    subtasks:      parseSubtasksJson_(row[C_.SUBTASKS]),
    open_date:     formatDueDate_(row[C_.OPEN_DATE]),
    open_event_id: String(row[C_.OPEN_EVENT_ID] || ''),
    course_color:  String(row[C_.COURSE_COLOR] || '')
  };
}

/** Task object → sheet row array. */
function taskToRow_(t) {
  var subtasksJson = (t.subtasks && Array.isArray(t.subtasks)) ? JSON.stringify(t.subtasks) : '';
  return [
    t.task_id       || '',
    t.course        || '',
    t.title         || '',
    t.status        || 'PENDING',
    t.due_date      || '',
    t.due_event_id  || '',
    t.work_start    || '',
    t.work_end      || '',
    t.work_event_id || '',
    t.created_at    || '',
    t.description   || '',
    t.reminder_mins !== undefined && t.reminder_mins !== null ? String(t.reminder_mins) : '',
    subtasksJson,
    t.open_date     || '',
    t.open_event_id || '',
    t.course_color  || ''
  ];
}

/** Clean in-memory task copy. */
function cleanTask_(t) {
  return {
    task_id:       String(t.task_id || ''),
    course:        String(t.course || ''),
    title:         String(t.title || ''),
    status:        String(t.status || 'PENDING'),
    due_date:      String(t.due_date || ''),
    due_event_id:  String(t.due_event_id || ''),
    work_start:    String(t.work_start || ''),
    work_end:      String(t.work_end || ''),
    work_event_id: String(t.work_event_id || ''),
    created_at:    String(t.created_at || ''),
    description:   String(t.description || ''),
    reminder_mins: t.reminder_mins !== undefined && t.reminder_mins !== null && String(t.reminder_mins).trim() !== '' ? String(t.reminder_mins).trim() : '',
    subtasks:      Array.isArray(t.subtasks) ? t.subtasks : [],
    open_date:     String(t.open_date || ''),
    open_event_id: String(t.open_event_id || ''),
    course_color:  String(t.course_color || '')
  };
}

/** Writes a row to the sheet, setting text format on the cells. */
function writeRow_(sheet, rowNum, row) {
  var range = sheet.getRange(rowNum, 1, 1, NUM_COLS_);
  range.setNumberFormat('@');
  range.setValues([row]);
}

/* ══════════════════════════════════════════════
   READ Operations
   ══════════════════════════════════════════════ */

function getAllTasks_() {
  var sheet = getTasksSheet_();
  var lastRow = sheet.getLastRow();
  if (lastRow < 2) return [];
  var data = sheet.getRange(2, 1, lastRow - 1, NUM_COLS_).getValues();
  var tasks = [];
  for (var i = 0; i < data.length; i++) {
    if (!data[i][C_.TASK_ID]) continue;
    tasks.push(rowToTask_(data[i]));
  }
  return tasks;
}

function getTaskById_(taskId) {
  var rowNum = findTaskRow_(taskId);
  if (rowNum < 0) return null;
  var row = getTasksSheet_().getRange(rowNum, 1, 1, NUM_COLS_).getValues()[0];
  return rowToTask_(row);
}

function findTaskRow_(taskId) {
  var sheet = getTasksSheet_();
  var lastRow = sheet.getLastRow();
  if (lastRow < 2) return -1;
  var ids = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
  for (var i = 0; i < ids.length; i++) {
    if (String(ids[i][0]) === String(taskId)) return i + 2;
  }
  return -1;
}

/* ══════════════════════════════════════════════
   WRITE Operations
   ══════════════════════════════════════════════ */

function upsertTaskRow_(task) {
  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    var sheet = getTasksSheet_();
    var targetRow = findTaskRow_(task.task_id);
    if (targetRow < 0) targetRow = sheet.getLastRow() + 1;

    writeRow_(sheet, targetRow, taskToRow_(task));
    return cleanTask_(task);
  } finally {
    lock.releaseLock();
  }
}

/**
 * Updates ONLY the specified columns for a task.
 * Never touches or re-writes due_date when only updating event IDs or status!
 */
function updateTaskFields_(taskId, fields) {
  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    var sheet = getTasksSheet_();
    var rowNum = findTaskRow_(taskId);
    if (rowNum < 0) throw new Error('Task not found: ' + taskId);

    for (var key in fields) {
      if (fields.hasOwnProperty(key)) {
        var col = -1;
        var val = fields[key];

        if (key === 'status') col = C_.STATUS + 1;
        else if (key === 'due_event_id') col = C_.DUE_EVENT_ID + 1;
        else if (key === 'work_event_id') col = C_.WORK_EVENT_ID + 1;
        else if (key === 'due_date') col = C_.DUE_DATE + 1;
        else if (key === 'title') col = C_.TITLE + 1;
        else if (key === 'course') col = C_.COURSE + 1;
        else if (key === 'work_start') col = C_.WORK_START + 1;
        else if (key === 'work_end') col = C_.WORK_END + 1;
        else if (key === 'description') col = C_.DESCRIPTION + 1;
        else if (key === 'reminder_mins') col = C_.REMINDER_MINS + 1;
        else if (key === 'open_date') col = C_.OPEN_DATE + 1;
        else if (key === 'open_event_id') col = C_.OPEN_EVENT_ID + 1;
        else if (key === 'course_color') col = C_.COURSE_COLOR + 1;
        else if (key === 'subtasks') {
          col = C_.SUBTASKS + 1;
          val = (val && Array.isArray(val)) ? JSON.stringify(val) : '';
        }

        if (col > 0) {
          var cell = sheet.getRange(rowNum, col);
          cell.setNumberFormat('@');
          cell.setValue(val !== undefined && val !== null ? String(val) : '');
        }
      }
    }

    return getTaskById_(taskId);
  } finally {
    lock.releaseLock();
  }
}

function deleteTaskRow_(taskId) {
  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    var sheet = getTasksSheet_();
    var rowNum = findTaskRow_(taskId);
    if (rowNum < 0) return null;
    var row = sheet.getRange(rowNum, 1, 1, NUM_COLS_).getValues()[0];
    var task = rowToTask_(row);
    sheet.deleteRow(rowNum);
    return cleanTask_(task);
  } finally {
    lock.releaseLock();
  }
}
