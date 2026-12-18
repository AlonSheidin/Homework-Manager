/**
 * Code.gs — Thin controller. Web-app entry point and public RPC functions.
 * No direct SpreadsheetApp or CalendarApp calls here — delegates to
 * TaskRepo.gs and CalendarService.gs.
 */

/* ── Web App Entry ── */

function doGet(e) {
  return HtmlService.createTemplateFromFile('Index')
    .evaluate()
    .setTitle('Homework Manager')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL)
    .addMetaTag('viewport', 'width=device-width, initial-scale=1, viewport-fit=cover');
}

/** Include helper for modular HTML (Styles, App.js). */
function include(filename) {
  return HtmlService.createHtmlOutputFromFile(filename).getContent();
}

/* ── Public RPC Functions (called from client via google.script.run) ── */

/**
 * Returns all tasks as plain JS objects (safe for serialization).
 */
function getInitialData() {
  return {
    tasks: getAllTasks_(),
    courseSettings: getCourseSettings_()
  };
}

/**
 * Create or update a task + sync calendar events (including subtasks & reminders).
 * Preserves the exact due_date provided by the client.
 */
function upsertTask(payload) {
  // ── Validate ──
  if (!payload || typeof payload !== 'object') {
    throw new Error('Invalid payload.');
  }
  if (!payload.title || typeof payload.title !== 'string' || !payload.title.trim()) {
    throw new Error('Title is required.');
  }

  payload.title         = String(payload.title).trim().substring(0, 500);
  payload.course        = String(payload.course || '').trim().substring(0, 100);
  payload.description   = String(payload.description || '').trim();
  payload.reminder_mins = payload.reminder_mins !== undefined && payload.reminder_mins !== null ? String(payload.reminder_mins).trim() : '';
  payload.due_date      = payload.due_date ? String(payload.due_date).trim().substring(0, 10) : '';
  payload.open_date     = payload.open_date ? String(payload.open_date).trim().substring(0, 10) : '';

  if (!payload.task_id) {
    payload.task_id = Utilities.getUuid();
  }
  if (!payload.created_at) {
    payload.created_at = new Date().toISOString();
  }
  payload.status = payload.status || 'PENDING';

  // Sanitize subtasks
  if (Array.isArray(payload.subtasks)) {
    payload.subtasks = payload.subtasks.map(function (s) {
      return {
        id:            s.id || Utilities.getUuid(),
        title:         String(s.title || '').trim().substring(0, 300),
        status:        s.status || 'PENDING',
        due_date:      s.due_date ? String(s.due_date).trim().substring(0, 10) : '',
        work_start:    s.work_start || '',
        work_end:      s.work_end || '',
        reminder_mins: s.reminder_mins !== undefined && s.reminder_mins !== null ? String(s.reminder_mins).trim() : '',
        due_event_id:  s.due_event_id || '',
        work_event_id: s.work_event_id || ''
      };
    }).filter(function (s) { return s.title; });
  } else {
    payload.subtasks = [];
  }

  // Preserve existing event IDs when editing
  if (payload.task_id) {
    const existing = getTaskById_(payload.task_id);
    if (existing) {
      payload.due_event_id  = payload.due_event_id  || existing.due_event_id  || '';
      payload.open_event_id = payload.open_event_id || existing.open_event_id || '';
      payload.work_event_id = payload.work_event_id || existing.work_event_id || '';
    }
  }

  // ── 1. Persist to Sheet ──
  let task = upsertTaskRow_(payload);

  // ── 2. Sync Calendar (Parent events + Subtasks events + Reminders) ──
  const eventSync = syncTaskEvents_(task);
  task.due_event_id  = eventSync.due_event_id;
  task.open_event_id = eventSync.open_event_id;
  task.work_event_id = eventSync.work_event_id;
  task.subtasks      = eventSync.subtasks;

  // Update event IDs in the sheet
  updateTaskFields_(task.task_id, {
    due_event_id:  eventSync.due_event_id,
    open_event_id: eventSync.open_event_id,
    work_event_id: eventSync.work_event_id,
    subtasks:      eventSync.subtasks
  });

  // Ensure the returned task retains the exact intended dates
  task.due_date  = payload.due_date;
  task.open_date = payload.open_date;
  return task;
}

/**
 * Toggle a task between PENDING ↔ DONE and re-sync calendar titles.
 */
function toggleTaskStatus(taskId) {
  if (!taskId) throw new Error('taskId is required.');

  const task = getTaskById_(taskId);
  if (!task) throw new Error('Task not found.');

  task.status = task.status === 'DONE' ? 'PENDING' : 'DONE';
  updateTaskFields_(taskId, { status: task.status });

  const eventSync = syncTaskEvents_(task);
  task.due_event_id  = eventSync.due_event_id;
  task.open_event_id = eventSync.open_event_id;
  task.work_event_id = eventSync.work_event_id;
  task.subtasks      = eventSync.subtasks;

  updateTaskFields_(taskId, {
    due_event_id:  eventSync.due_event_id,
    open_event_id: eventSync.open_event_id,
    work_event_id: eventSync.work_event_id,
    subtasks:      eventSync.subtasks
  });

  return task;
}

/**
 * Toggle a single subtask's status (PENDING ↔ DONE) and sync calendar.
 */
function toggleSubtaskStatus(taskId, subtaskId) {
  if (!taskId || !subtaskId) throw new Error('taskId and subtaskId are required.');

  const task = getTaskById_(taskId);
  if (!task) throw new Error('Task not found.');

  if (task.subtasks && Array.isArray(task.subtasks)) {
    for (var i = 0; i < task.subtasks.length; i++) {
      if (task.subtasks[i].id === subtaskId) {
        task.subtasks[i].status = task.subtasks[i].status === 'DONE' ? 'PENDING' : 'DONE';
        break;
      }
    }
  }

  const eventSync = syncTaskEvents_(task);
  task.subtasks = eventSync.subtasks;
  updateTaskFields_(taskId, { subtasks: task.subtasks });

  return task;
}

/**
 * Delete a task and clean up all its calendar events (including subtasks).
 */
function deleteTask(taskId) {
  if (!taskId) throw new Error('taskId is required.');

  const task = getTaskById_(taskId);
  if (!task) return { success: true, task_id: taskId };

  deleteAllTaskEvents_(task);
  deleteTaskRow_(taskId);

  return { success: true, task_id: taskId };
}

/**
 * Save course configuration (name, app color, calendar event colors)
 * and update all associated tasks and their calendar events.
 */
function saveCourseSettings(oldName, newName, config) {
  if (!oldName) throw new Error('Course name is required.');
  newName = String(newName || oldName).trim();
  if (!newName) throw new Error('Course name cannot be empty.');

  var settings = getCourseSettings_();
  var courseData = config || {};
  var baseColor = courseData.color || '#4A90D9';

  if (oldName !== newName && settings[oldName]) {
    delete settings[oldName];
  }

  settings[newName] = {
    color:     baseColor,
    openColor: courseData.openColor || '',
    dueColor:  courseData.dueColor  || '',
    workColor: courseData.workColor || ''
  };
  saveCourseSettings_(settings);

  // Update all tasks belonging to this course
  var allTasks = getAllTasks_();
  for (var i = 0; i < allTasks.length; i++) {
    var t = allTasks[i];
    if (t.course === oldName) {
      var fields = { course_color: baseColor };
      if (oldName !== newName) {
        fields.course = newName;
        t.course = newName;
      }
      t.course_color = baseColor;
      updateTaskFields_(t.task_id, fields);
      // Re-sync calendar events with the updated colors
      try { syncTaskEvents_(t); } catch (_) {}
    }
  }

  return {
    success: true,
    tasks: getAllTasks_(),
    courseSettings: settings
  };
}

/** Backward-compatible alias */
function updateCourseColor(oldName, newName, newColor) {
  return saveCourseSettings(oldName, newName, { color: newColor });
}
