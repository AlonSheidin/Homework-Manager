/**
 * Config.gs — Script Properties accessor and one-time environment bootstrap.
 * Stores SHEET_ID and CALENDAR_ID in PropertiesService (never hardcoded).
 */

const PROPS_ = PropertiesService.getScriptProperties();
const SHEET_NAME_ = 'Tasks';
const CALENDAR_NAME_ = 'Homework & Study';

const HEADERS_ = [
  'task_id', 'course', 'title', 'status', 'due_date',
  'due_event_id', 'work_start', 'work_end', 'work_event_id', 'created_at',
  'description', 'reminder_mins', 'subtasks', 'open_date', 'open_event_id',
  'course_color'
];

function getSheetId_() {
  return PROPS_.getProperty('SHEET_ID');
}

function getCalendarId_() {
  return PROPS_.getProperty('CALENDAR_ID');
}

/** Retrieve course configuration (colors, calendar event color overrides). */
function getCourseSettings_() {
  const raw = PROPS_.getProperty('COURSE_SETTINGS');
  if (!raw) return {};
  try { return JSON.parse(raw); } catch (_) { return {}; }
}

/** Save course configuration to ScriptProperties. */
function saveCourseSettings_(settings) {
  PROPS_.setProperty('COURSE_SETTINGS', JSON.stringify(settings || {}));
}

/**
 * Run ONCE from the Apps Script editor: Run ▶ setupEnvironment
 * Idempotent — skips resources that already exist, and automatically upgrades
 * existing sheets to add new columns (description, reminder_mins, subtasks).
 */
function setupEnvironment() {
  let sheetId = getSheetId_();
  let calendarId = getCalendarId_();

  /* ── Google Sheet ── */
  if (!sheetId) {
    const ss = SpreadsheetApp.create('Homework Tasks DB');
    sheetId = ss.getId();
    PROPS_.setProperty('SHEET_ID', sheetId);

    const sheet = ss.getActiveSheet();
    sheet.setName(SHEET_NAME_);
    sheet.getRange(1, 1, 1, HEADERS_.length).setValues([HEADERS_]);
    sheet.getRange(1, 1, 1, HEADERS_.length)
      .setFontWeight('bold')
      .setBackground('#f0f0f0')
      .setFontFamily('Google Sans');
    sheet.setFrozenRows(1);

    // Explicitly format due_date as yyyy-MM-dd so display values are always exact ISO dates
    sheet.getRange(2, 5, sheet.getMaxRows() - 1, 1).setNumberFormat('yyyy-MM-dd');
    // Format other text columns as plain text (@)
    sheet.getRange(2, 1, sheet.getMaxRows() - 1, 4).setNumberFormat('@');
    sheet.getRange(2, 6, sheet.getMaxRows() - 1, HEADERS_.length - 5).setNumberFormat('@');

    // Auto-resize columns for readability
    for (let c = 1; c <= HEADERS_.length; c++) sheet.autoResizeColumn(c);

    Logger.log('✅ Created Sheet: ' + ss.getUrl());
  } else {
    try {
      const ss = SpreadsheetApp.openById(sheetId);
      const sheet = ss.getSheetByName(SHEET_NAME_);
      if (sheet) {
        // Upgrade existing header row to include new columns if needed
        sheet.getRange(1, 1, 1, HEADERS_.length).setValues([HEADERS_]);
        sheet.getRange(1, 1, 1, HEADERS_.length)
          .setFontWeight('bold')
          .setBackground('#f0f0f0');
        // Ensure due_date is formatted as yyyy-MM-dd and others as @
        sheet.getRange(2, 5, sheet.getMaxRows() - 1, 1).setNumberFormat('yyyy-MM-dd');
        sheet.getRange(2, 6, sheet.getMaxRows() - 1, HEADERS_.length - 5).setNumberFormat('@');
      }
    } catch (_) {}
    Logger.log('ℹ️  Sheet updated/verified (ID: ' + sheetId + ')');
  }

  /* ── Google Calendar ── */
  if (!calendarId) {
    const cal = CalendarApp.createCalendar(CALENDAR_NAME_, {
      summary: 'Homework deadlines and study blocks',
      color: CalendarApp.Color.CYAN
    });
    calendarId = cal.getId();
    PROPS_.setProperty('CALENDAR_ID', calendarId);
    Logger.log('✅ Created Calendar: ' + CALENDAR_NAME_ + ' (' + calendarId + ')');
  } else {
    Logger.log('ℹ️  Calendar already exists (ID: ' + calendarId + ')');
  }

  Logger.log('');
  Logger.log('🎉 Setup complete!');
  Logger.log('   SHEET_ID    = ' + sheetId);
  Logger.log('   CALENDAR_ID = ' + calendarId);
}
