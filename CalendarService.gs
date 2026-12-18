/**
 * CalendarService.gs — The ONLY file that touches CalendarApp.
 * All operations target the dedicated "Homework & Study" calendar.
 * Never reads or writes the user's primary calendar.
 */

/** Returns the secondary homework calendar (never the primary). */
function getHomeworkCalendar_() {
  const calId = getCalendarId_();
  if (!calId) throw new Error('Calendar not configured. Run setupEnvironment() first.');
  const cal = CalendarApp.getCalendarById(calId);
  if (!cal) throw new Error('Calendar not found for ID: ' + calId);
  return cal;
}

/** Google Calendar native 11 event colors */
const GCAL_PALETTE_ = [
  { id: '1',  hex: '#7986cb', r: 121, g: 134, b: 203, name: 'Lavender' },
  { id: '2',  hex: '#33b679', r: 51,  g: 182, b: 121, name: 'Sage' },
  { id: '3',  hex: '#8e24aa', r: 142, g: 36,  b: 170, name: 'Grape' },
  { id: '4',  hex: '#e67c73', r: 230, g: 124, b: 115, name: 'Flamingo' },
  { id: '5',  hex: '#f6bf26', r: 246, g: 191, b: 38,  name: 'Banana' },
  { id: '6',  hex: '#f4511e', r: 244, g: 81,  b: 30,  name: 'Tangerine' },
  { id: '7',  hex: '#039be5', r: 3,   g: 155, b: 229, name: 'Peacock' },
  { id: '8',  hex: '#616161', r: 97,  g: 97,  b: 97,  name: 'Graphite' },
  { id: '9',  hex: '#3f51b5', r: 63,  g: 81,  b: 181, name: 'Blueberry' },
  { id: '10', hex: '#0b8043', r: 11,  g: 128, b: 67,  name: 'Basil' },
  { id: '11', hex: '#d50000', r: 213, g: 0,   b: 0,   name: 'Tomato' }
];

/** Maps any hex or color identifier to Google Calendar's 1-11 color ID */
function hexToGCalColorId_(hex) {
  if (!hex) return '';
  var s = String(hex).trim();
  if (/^([1-9]|1[0-1])$/.test(s)) return s;
  var cleanHex = s.replace('#', '').toLowerCase();
  if (cleanHex.length === 3) {
    cleanHex = cleanHex[0]+cleanHex[0]+cleanHex[1]+cleanHex[1]+cleanHex[2]+cleanHex[2];
  }
  if (cleanHex.length !== 6) return '';
  var r = parseInt(cleanHex.substring(0, 2), 16);
  var g = parseInt(cleanHex.substring(2, 4), 16);
  var b = parseInt(cleanHex.substring(4, 6), 16);
  if (isNaN(r) || isNaN(g) || isNaN(b)) return '';

  var bestDist = Infinity;
  var bestId = '1';
  for (var i = 0; i < GCAL_PALETTE_.length; i++) {
    var c = GCAL_PALETTE_[i];
    var dr = r - c.r;
    var dg = g - c.g;
    var db = b - c.b;
    var dist = dr * dr + dg * dg + db * db;
    if (dist < bestDist) {
      bestDist = dist;
      bestId = c.id;
    }
  }
  return bestId;
}

/** Get configured event colors for a task based on its course */
function getCourseEventColors_(task) {
  var settings = getCourseSettings_();
  var courseConf = (task.course && settings[task.course]) ? settings[task.course] : {};
  var baseColor = courseConf.color || task.course_color || '';
  return {
    dueColor:  courseConf.dueColor  || baseColor,
    openColor: courseConf.openColor || baseColor,
    workColor: courseConf.workColor || baseColor
  };
}

/** Applies event color safely */
function applyEventColor_(ev, color) {
  if (!ev || !color) return;
  var colorId = hexToGCalColorId_(color);
  if (colorId) {
    try { ev.setColor(colorId); } catch (_) {}
  }
}

/**
 * Safely parse a YYYY-MM-DD date string into a Date at noon (12:00:00).
 * Setting the time to 12:00 prevents timezone offsets or daylight saving boundaries
 * from accidentally shifting the all-day event to the previous or next day.
 */
function parseDueDateForCalendar_(dateStr) {
  if (!dateStr) return null;
  const parts = dateStr.split('-');
  if (parts.length < 3) return null;
  const year = parseInt(parts[0], 10);
  const month = parseInt(parts[1], 10) - 1;
  const day = parseInt(parts[2], 10);
  return new Date(year, month, day, 12, 0, 0);
}

/** Helper to parse a reminder_mins input into an array of integers */
function parseRemindersArray_(reminderMins) {
  if (reminderMins === undefined || reminderMins === null || reminderMins === '') return [];
  var raw = [];
  if (Array.isArray(reminderMins)) {
    raw = reminderMins;
  } else if (typeof reminderMins === 'string') {
    raw = reminderMins.split(',');
  } else {
    raw = [reminderMins];
  }
  var result = [];
  for (var i = 0; i < raw.length; i++) {
    var s = String(raw[i]).trim();
    if (s !== '') {
      var n = parseInt(s, 10);
      if (!isNaN(n) && n >= 0 && result.indexOf(n) === -1) {
        result.push(n);
      }
    }
  }
  return result;
}

/**
 * Configure multiple popup / mobile push reminders on a Google Calendar event.
 * Handles single numbers, comma-separated strings ("10,60,1440"), or arrays [10, 60, 1440].
 */
function applyReminders_(ev, reminderMins) {
  if (!ev) return;
  try {
    ev.removeAllReminders();
    var minsList = parseRemindersArray_(reminderMins);
    minsList.forEach(function (mins) {
      try { ev.addPopupReminder(mins); } catch (_) {}
    });
  } catch (_) {}
}

/**
 * Configure reminders for when an assignment OPENS.
 * Automatically ensures a reminder is sent when the assignment opens (0 mins / morning),
 * plus any other reminders the user configured.
 */
function applyOpenReminders_(ev, reminderMins) {
  if (!ev) return;
  try {
    ev.removeAllReminders();
    // Always remind at time of opening (0 mins)
    try { ev.addPopupReminder(0); } catch (_) {}
    var minsList = parseRemindersArray_(reminderMins);
    minsList.forEach(function (mins) {
      if (mins > 0) {
        try { ev.addPopupReminder(mins); } catch (_) {}
      }
    });
  } catch (_) {}
}

/* ────────────────────── Main Task Event Sync ────────────────────── */

/**
 * Syncs the all-day due-date event.
 * Returns the event ID (or '' if no due date / cleared).
 */
function syncDueEvent_(task) {
  const cal = getHomeworkCalendar_();
  const prefix = task.status === 'DONE' ? '✓ ' : '';
  const colors = getCourseEventColors_(task);

  // No due date → delete existing event
  if (!task.due_date) {
    deleteEventSafely_(cal, task.due_event_id);
    return '';
  }

  const dueDate = parseDueDateForCalendar_(task.due_date);
  if (!dueDate) {
    deleteEventSafely_(cal, task.due_event_id);
    return '';
  }

  const title = prefix + '[DUE] ' + (task.course ? task.course + ': ' : '') + task.title;

  // Try to update existing event
  if (task.due_event_id) {
    try {
      const ev = cal.getEventById(task.due_event_id);
      if (ev) {
        ev.setTitle(title);
        ev.setAllDayDate(dueDate);
        if (task.description) ev.setDescription(task.description);
        applyReminders_(ev, task.reminder_mins);
        applyEventColor_(ev, colors.dueColor);
        return task.due_event_id;
      }
    } catch (_) { /* externally deleted → recreate below */ }
  }

  // Deduplication check: if due_event_id was missing/invalid, find existing event by title on that day
  try {
    const existingEvents = cal.getEventsForDay(dueDate, { search: title });
    for (var i = 0; i < existingEvents.length; i++) {
      if (existingEvents[i].getTitle() === title) {
        var foundEv = existingEvents[i];
        if (task.description) foundEv.setDescription(task.description);
        applyReminders_(foundEv, task.reminder_mins);
        applyEventColor_(foundEv, colors.dueColor);
        // Clean up any extra duplicates
        for (var j = i + 1; j < existingEvents.length; j++) {
          if (existingEvents[j].getTitle() === title) {
            try { existingEvents[j].deleteEvent(); } catch (_) {}
          }
        }
        return foundEv.getId();
      }
    }
  } catch (_) {}

  // Create new all-day event
  const ev = cal.createAllDayEvent(title, dueDate);
  if (task.description) ev.setDescription(task.description);
  applyReminders_(ev, task.reminder_mins);
  applyEventColor_(ev, colors.dueColor);
  return ev.getId();
}

/**
 * Syncs the timed work-block event.
 * Returns the event ID (or '' if no work block / cleared).
 */
function syncWorkEvent_(task) {
  const cal = getHomeworkCalendar_();
  const prefix = task.status === 'DONE' ? '✓ ' : '';
  const colors = getCourseEventColors_(task);

  // No work block → delete existing event
  if (!task.work_start) {
    deleteEventSafely_(cal, task.work_event_id);
    return '';
  }

  const title = prefix + 'Work: ' + (task.course ? task.course + ' – ' : '') + task.title;
  const startTime = new Date(task.work_start);
  const endTime = task.work_end
    ? new Date(task.work_end)
    : new Date(startTime.getTime() + 60 * 60 * 1000); // default 1 h

  // Try to update existing event
  if (task.work_event_id) {
    try {
      const ev = cal.getEventById(task.work_event_id);
      if (ev) {
        ev.setTitle(title);
        ev.setTime(startTime, endTime);
        if (task.description) ev.setDescription(task.description);
        applyReminders_(ev, task.reminder_mins);
        applyEventColor_(ev, colors.workColor);
        return task.work_event_id;
      }
    } catch (_) { /* recreate */ }
  }

  const ev = cal.createEvent(title, startTime, endTime);
  if (task.description) ev.setDescription(task.description);
  applyReminders_(ev, task.reminder_mins);
  applyEventColor_(ev, colors.workColor);
  return ev.getId();
}

/* ────────────────────── Subtasks Event Sync ────────────────────── */

/**
 * Syncs calendar events for all subtasks belonging to a task.
 * Updates sub.due_event_id and sub.work_event_id in place.
 */
function syncSubtasksEvents_(task) {
  if (!task.subtasks || !Array.isArray(task.subtasks)) return [];
  const cal = getHomeworkCalendar_();
  const colors = getCourseEventColors_(task);

  task.subtasks.forEach(function (sub) {
    const prefix = sub.status === 'DONE' ? '✓ ' : '';
    const parentCourse = task.course ? task.course + ': ' : '';
    const parentContext = ' (' + task.title + ')';

    // 1. Subtask Due Date Event
    if (sub.due_date) {
      const subDueDate = parseDueDateForCalendar_(sub.due_date);
      if (subDueDate) {
        const title = prefix + '[DUE] ' + parentCourse + sub.title + parentContext;
        if (sub.due_event_id) {
          try {
            const ev = cal.getEventById(sub.due_event_id);
            if (ev) {
              ev.setTitle(title);
              ev.setAllDayDate(subDueDate);
              applyReminders_(ev, sub.reminder_mins);
              applyEventColor_(ev, colors.dueColor);
            } else {
              const newEv = cal.createAllDayEvent(title, subDueDate);
              applyReminders_(newEv, sub.reminder_mins);
              applyEventColor_(newEv, colors.dueColor);
              sub.due_event_id = newEv.getId();
            }
          } catch (_) {
            const newEv = cal.createAllDayEvent(title, subDueDate);
            applyReminders_(newEv, sub.reminder_mins);
            applyEventColor_(newEv, colors.dueColor);
            sub.due_event_id = newEv.getId();
          }
        } else {
          const newEv = cal.createAllDayEvent(title, subDueDate);
          applyReminders_(newEv, sub.reminder_mins);
          applyEventColor_(newEv, colors.dueColor);
          sub.due_event_id = newEv.getId();
        }
      }
    } else if (sub.due_event_id) {
      deleteEventSafely_(cal, sub.due_event_id);
      sub.due_event_id = '';
    }

    // 2. Subtask Work Block Event
    if (sub.work_start) {
      const sTime = new Date(sub.work_start);
      const eTime = sub.work_end ? new Date(sub.work_end) : new Date(sTime.getTime() + 60 * 60 * 1000);
      const title = prefix + 'Work: ' + (task.course ? task.course + ' – ' : '') + sub.title + parentContext;

      if (sub.work_event_id) {
        try {
          const ev = cal.getEventById(sub.work_event_id);
          if (ev) {
            ev.setTitle(title);
            ev.setTime(sTime, eTime);
            applyReminders_(ev, sub.reminder_mins);
            applyEventColor_(ev, colors.workColor);
          } else {
            const newEv = cal.createEvent(title, sTime, eTime);
            applyReminders_(newEv, sub.reminder_mins);
            applyEventColor_(newEv, colors.workColor);
            sub.work_event_id = newEv.getId();
          }
        } catch (_) {
          const newEv = cal.createEvent(title, sTime, eTime);
          applyReminders_(newEv, sub.reminder_mins);
          applyEventColor_(newEv, colors.workColor);
          sub.work_event_id = newEv.getId();
        }
      } else {
        const newEv = cal.createEvent(title, sTime, eTime);
        applyReminders_(newEv, sub.reminder_mins);
        applyEventColor_(newEv, colors.workColor);
        sub.work_event_id = newEv.getId();
      }
    } else if (sub.work_event_id) {
      deleteEventSafely_(cal, sub.work_event_id);
      sub.work_event_id = '';
    }
  });

  return task.subtasks;
}

/**
 * Syncs the all-day opens-date event.
 * Returns the event ID (or '' if no open date / cleared).
 */
function syncOpenEvent_(task) {
  const cal = getHomeworkCalendar_();
  const prefix = task.status === 'DONE' ? '✓ ' : '';
  const colors = getCourseEventColors_(task);

  if (!task.open_date) {
    deleteEventSafely_(cal, task.open_event_id);
    return '';
  }

  const openDate = parseDueDateForCalendar_(task.open_date);
  if (!openDate) {
    deleteEventSafely_(cal, task.open_event_id);
    return '';
  }

  const title = prefix + '[OPENS] ' + (task.course ? task.course + ': ' : '') + task.title;

  if (task.open_event_id) {
    try {
      const ev = cal.getEventById(task.open_event_id);
      if (ev) {
        ev.setTitle(title);
        ev.setAllDayDate(openDate);
        if (task.description) ev.setDescription(task.description);
        applyOpenReminders_(ev, task.reminder_mins);
        applyEventColor_(ev, colors.openColor);
        return task.open_event_id;
      }
    } catch (_) {}
  }

  // Deduplication check: check if [OPENS] already exists on that date
  try {
    const existingEvents = cal.getEventsForDay(openDate, { search: title });
    for (var i = 0; i < existingEvents.length; i++) {
      if (existingEvents[i].getTitle() === title) {
        var foundEv = existingEvents[i];
        if (task.description) foundEv.setDescription(task.description);
        applyOpenReminders_(foundEv, task.reminder_mins);
        applyEventColor_(foundEv, colors.openColor);
        // Clean up any extra duplicates
        for (var j = i + 1; j < existingEvents.length; j++) {
          if (existingEvents[j].getTitle() === title) {
            try { existingEvents[j].deleteEvent(); } catch (_) {}
          }
        }
        return foundEv.getId();
      }
    }
  } catch (_) {}

  const ev = cal.createAllDayEvent(title, openDate);
  if (task.description) ev.setDescription(task.description);
  applyOpenReminders_(ev, task.reminder_mins);
  applyEventColor_(ev, colors.openColor);
  return ev.getId();
}

/* ────────────────────── Full Sync / Cleanup ────────────────────── */

/** Sync main task events + subtasks events. Returns updated event IDs and subtasks. */
function syncTaskEvents_(task) {
  const due_event_id  = syncDueEvent_(task);
  const open_event_id = syncOpenEvent_(task);
  const work_event_id = syncWorkEvent_(task);
  const updatedSubtasks = syncSubtasksEvents_(task);

  return {
    due_event_id: due_event_id,
    open_event_id: open_event_id,
    work_event_id: work_event_id,
    subtasks: updatedSubtasks
  };
}

/** Delete all calendar events for a task and all its subtasks (cleanup on task deletion). */
function deleteAllTaskEvents_(task) {
  const cal = getHomeworkCalendar_();
  deleteEventSafely_(cal, task.due_event_id);
  deleteEventSafely_(cal, task.open_event_id);
  deleteEventSafely_(cal, task.work_event_id);

  if (task.subtasks && Array.isArray(task.subtasks)) {
    task.subtasks.forEach(function (sub) {
      deleteEventSafely_(cal, sub.due_event_id);
      deleteEventSafely_(cal, sub.work_event_id);
    });
  }
}

/** Safely delete an event by ID, ignoring errors if already gone. */
function deleteEventSafely_(cal, eventId) {
  if (!eventId) return;
  try {
    const ev = cal.getEventById(eventId);
    if (ev) ev.deleteEvent();
  } catch (_) {
    // Already deleted or inaccessible — safe to ignore
  }
}
