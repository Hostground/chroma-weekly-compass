-- Werkplanning — MySQL schema
-- Alle tijdstippen worden in UTC bewaard.

CREATE TABLE IF NOT EXISTS users (
  id CHAR(36) NOT NULL PRIMARY KEY,
  email VARCHAR(255) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  full_name VARCHAR(255) NOT NULL DEFAULT '',
  phone VARCHAR(64) NULL,
  deactivated_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS user_roles (
  id CHAR(36) NOT NULL PRIMARY KEY,
  user_id CHAR(36) NOT NULL,
  role ENUM('admin','planner','staff') NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY user_role_unique (user_id, role),
  CONSTRAINT user_roles_user_fk FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS tasks (
  id CHAR(36) NOT NULL PRIMARY KEY,
  title VARCHAR(255) NOT NULL,
  description TEXT NOT NULL,
  starts_at DATETIME NOT NULL,
  ends_at DATETIME NOT NULL,
  status ENUM('planned','in_progress','done') NOT NULL DEFAULT 'planned',
  address VARCHAR(512) NULL,
  latitude DOUBLE NULL,
  longitude DOUBLE NULL,
  assignee_id CHAR(36) NULL,
  created_by CHAR(36) NULL,
  confirmed_at DATETIME NULL,
  is_priority TINYINT(1) NOT NULL DEFAULT 0,
  confirmed_by CHAR(36) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY tasks_starts_idx (starts_at),
  KEY tasks_assignee_idx (assignee_id),
  CONSTRAINT tasks_assignee_fk FOREIGN KEY (assignee_id) REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT tasks_creator_fk FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT tasks_confirmer_fk FOREIGN KEY (confirmed_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS task_photos (
  id CHAR(36) NOT NULL PRIMARY KEY,
  task_id CHAR(36) NOT NULL,
  storage_path VARCHAR(512) NOT NULL,
  uploaded_by CHAR(36) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY task_photos_task_idx (task_id, created_at),
  CONSTRAINT task_photos_task_fk FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE CASCADE,
  CONSTRAINT task_photos_user_fk FOREIGN KEY (uploaded_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS task_reminders (
  id CHAR(36) NOT NULL PRIMARY KEY,
  task_id CHAR(36) NOT NULL,
  recipient_id CHAR(36) NULL,
  channel VARCHAR(16) NOT NULL DEFAULT 'email',
  sent_by CHAR(36) NULL,
  email_ok TINYINT(1) NOT NULL DEFAULT 0,
  push_ok TINYINT(1) NOT NULL DEFAULT 0,
  note VARCHAR(512) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY task_reminders_task_idx (task_id, created_at),
  CONSTRAINT task_reminders_task_fk FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS push_subscriptions (
  id CHAR(36) NOT NULL PRIMARY KEY,
  user_id CHAR(36) NOT NULL,
  token VARCHAR(512) NOT NULL,
  user_agent VARCHAR(512) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_seen_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY push_token_unique (token(191)),
  KEY push_user_idx (user_id),
  CONSTRAINT push_user_fk FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS todo_items (
  id CHAR(36) NOT NULL PRIMARY KEY,
  title VARCHAR(255) NOT NULL,
  description TEXT NULL,
  is_report TINYINT(1) NOT NULL DEFAULT 0,
  scheduled_task_id CHAR(36) NULL,
  is_done TINYINT(1) NOT NULL DEFAULT 0,
  completed_at DATETIME NULL,
  completed_by CHAR(36) NULL,
  assigned_to CHAR(36) NULL,
  is_priority TINYINT(1) NOT NULL DEFAULT 0,
  created_by CHAR(36) NULL,
  position BIGINT NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX todo_items_open_idx (is_done, position, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS todo_photos (
  id CHAR(36) NOT NULL PRIMARY KEY,
  todo_id CHAR(36) NOT NULL,
  storage_path VARCHAR(512) NOT NULL,
  uploaded_by CHAR(36) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY todo_photos_todo_idx (todo_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS app_settings (
  id TINYINT(1) NOT NULL PRIMARY KEY DEFAULT 1,
  company_name VARCHAR(255) NOT NULL DEFAULT 'Werkplanning',
  logo_url VARCHAR(512) NULL,
  day_start_hour INT NOT NULL DEFAULT 7,
  day_end_hour INT NOT NULL DEFAULT 19,
  default_task_duration_minutes INT NOT NULL DEFAULT 120,
  notify_on_assign TINYINT(1) NOT NULL DEFAULT 1,
  notify_on_confirm TINYINT(1) NOT NULL DEFAULT 0,
  language VARCHAR(8) NOT NULL DEFAULT 'nl',
  timezone VARCHAR(64) NOT NULL DEFAULT 'Europe/Brussels',
  date_format VARCHAR(32) NOT NULL DEFAULT 'dd-MM-yyyy',
  sender_name VARCHAR(255) NOT NULL DEFAULT 'Werkplanning',
  sender_email VARCHAR(255) NULL,
  maps_browser_key VARCHAR(255) NULL,
  maps_server_key VARCHAR(255) NULL,
  firebase_web_api_key VARCHAR(255) NULL,
  firebase_project_id VARCHAR(191) NULL,
  firebase_app_id VARCHAR(191) NULL,
  firebase_vapid_key VARCHAR(512) NULL,
  firebase_service_account TEXT NULL,
  smtp_host VARCHAR(191) NULL,
  smtp_port INT NULL,
  smtp_secure VARCHAR(8) NULL,
  smtp_user VARCHAR(191) NULL,
  smtp_pass VARCHAR(255) NULL,
  confirm_secret VARCHAR(128) NULL,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS email_templates (
  `key` VARCHAR(64) NOT NULL PRIMARY KEY,
  category VARCHAR(32) NOT NULL DEFAULT 'task',
  display_name VARCHAR(128) NOT NULL DEFAULT '',
  subject VARCHAR(255) NOT NULL DEFAULT '',
  body TEXT NOT NULL,
  enabled TINYINT(1) NOT NULL DEFAULT 1,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS password_resets (
  id CHAR(36) NOT NULL PRIMARY KEY,
  user_id CHAR(36) NOT NULL,
  token_hash CHAR(64) NOT NULL UNIQUE,
  expires_at DATETIME NOT NULL,
  used_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT password_resets_user_fk FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO app_settings (id) VALUES (1);

INSERT IGNORE INTO email_templates (`key`, category, display_name, subject, body) VALUES
('auth_invite','auth','Uitnodiging','Je bent uitgenodigd voor {{bedrijf}}','Hallo {{naam}},\n\nJe hebt toegang gekregen tot {{bedrijf}}. Klik op onderstaande link om je wachtwoord in te stellen.\n\n{{link}}'),
('auth_recovery','auth','Wachtwoord vergeten','Stel je wachtwoord opnieuw in','Hallo {{naam}},\n\nKlik op onderstaande link om een nieuw wachtwoord te kiezen.\n\n{{link}}'),
('auth_confirm','auth','E-mail bevestigen','Bevestig je e-mailadres','Hallo {{naam}},\n\nBevestig je e-mailadres via onderstaande link.\n\n{{link}}'),
('task_assigned','task','Nieuwe taak toegewezen','Nieuwe taak: {{taak}}','Hallo {{naam}},\n\nEr staat een nieuwe taak voor je ingepland op {{datum}} om {{tijd}}.\n\n{{taak}}\n{{adres}}\n\nBevestig deze taak meteen met één klik:\n{{bevestig_link}}'),
('task_reminder','task','Herinnering','Herinnering: {{taak}}','Hallo {{naam}},\n\nDenk eraan: {{taak}} staat gepland op {{datum}} om {{tijd}}.\n\nBevestig deze taak meteen met één klik:\n{{bevestig_link}}'),
('task_confirmed','task','Taak bevestigd','Taak bevestigd: {{taak}}','{{naam}} heeft de taak {{taak}} van {{datum}} bevestigd.'),
('task_digest','task','Nieuwe taken (overzicht)','Nieuwe taken op je planning ({{aantal}})','Hallo {{naam}},\n\nEr staan {{aantal}} nieuwe taken op je planning:\n\n{{takenlijst}}\nMet vriendelijke groet,\n{{bedrijf}}'),
('task_confirmed_digest','task','Taken bevestigd (overzicht)','{{naam}} heeft {{aantal}} taken bevestigd','{{naam}} heeft {{aantal}} taken bevestigd:\n\n{{takenlijst}}\n{{link}}'),
('report_created','task','Nieuwe melding','Nieuwe melding van {{naam}}: {{taak}}','Hallo,\n\n{{naam}} heeft een nieuwe melding gemaakt:\n\n{{taak}}\n{{omschrijving}}\n\nBekijk en plan de melding in via:\n{{link}}\n\nMet vriendelijke groet,\n{{bedrijf}}');

CREATE TABLE IF NOT EXISTS notifications (
  id CHAR(36) NOT NULL PRIMARY KEY,
  recipient_id CHAR(36) NOT NULL,
  kind VARCHAR(32) NOT NULL,
  title VARCHAR(255) NOT NULL,
  body TEXT NOT NULL,
  actor_name VARCHAR(255) NOT NULL DEFAULT '',
  task_id CHAR(36) NULL,
  read_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY notifications_recipient_idx (recipient_id, read_at, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS notification_queue (
  id CHAR(36) NOT NULL PRIMARY KEY,
  user_id CHAR(36) NOT NULL,
  task_id CHAR(36) NOT NULL,
  send_after DATETIME NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY notification_queue_unique (user_id, task_id),
  KEY notification_queue_due_idx (send_after),
  CONSTRAINT notification_queue_user_fk FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT notification_queue_task_fk FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS delivery_log (
  id CHAR(36) NOT NULL PRIMARY KEY,
  channel ENUM('email','push','telegram') NOT NULL,
  status ENUM('sent','failed','retrying','skipped') NOT NULL,
  recipient_id CHAR(36) NULL,
  recipient_email VARCHAR(255) NULL,
  recipient_name VARCHAR(255) NOT NULL DEFAULT '',
  subject VARCHAR(255) NOT NULL DEFAULT '',
  body MEDIUMTEXT NOT NULL,
  payload TEXT NULL,
  task_id CHAR(36) NULL,
  error VARCHAR(1000) NULL,
  attempts INT NOT NULL DEFAULT 1,
  tracking_token CHAR(32) NULL,
  opened_at DATETIME NULL,
  last_opened_at DATETIME NULL,
  open_count INT NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_attempt_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY delivery_token_unique (tracking_token),
  KEY delivery_status_idx (status, created_at),
  KEY delivery_created_idx (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Terugkerende taken (sinds 1.6.15)
CREATE TABLE IF NOT EXISTS recurring_tasks (
  id CHAR(36) NOT NULL PRIMARY KEY,
  title VARCHAR(255) NOT NULL,
  description TEXT NOT NULL,
  address VARCHAR(512) NULL,
  latitude DOUBLE NULL,
  longitude DOUBLE NULL,
  assignee_id CHAR(36) NULL,
  interval_count INT NOT NULL DEFAULT 1,
  interval_unit ENUM('day','week','month','year') NOT NULL DEFAULT 'week',
  weekdays VARCHAR(20) NULL,
  active_months VARCHAR(40) NULL,
  start_date DATE NOT NULL,
  start_time CHAR(5) NOT NULL DEFAULT '08:00',
  duration_minutes INT NOT NULL DEFAULT 60,
  status ENUM('active','paused','draft') NOT NULL DEFAULT 'active',
  notify TINYINT(1) NOT NULL DEFAULT 1,
  task_type ENUM('standard','todo') NOT NULL DEFAULT 'standard',
  category VARCHAR(100) NULL,
  created_by CHAR(36) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY recurring_status_idx (status),
  CONSTRAINT recurring_assignee_fk FOREIGN KEY (assignee_id) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS recurring_task_occurrences (
  id CHAR(36) NOT NULL PRIMARY KEY,
  recurring_task_id CHAR(36) NOT NULL,
  occurs_on DATE NOT NULL,
  task_id CHAR(36) NULL,
  todo_id CHAR(36) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY recurring_occ_unique (recurring_task_id, occurs_on),
  CONSTRAINT recurring_occ_def_fk FOREIGN KEY (recurring_task_id) REFERENCES recurring_tasks(id) ON DELETE CASCADE,
  CONSTRAINT recurring_occ_task_fk FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Afwezigheid / verlof (sinds 1.8.38)
CREATE TABLE IF NOT EXISTS absences (
  id CHAR(36) NOT NULL PRIMARY KEY,
  user_id CHAR(36) NOT NULL,
  starts_at DATETIME NOT NULL,
  ends_at DATETIME NOT NULL,
  part ENUM('full','morning','afternoon','custom') NOT NULL DEFAULT 'full',
  reason VARCHAR(255) NULL,
  status ENUM('pending','approved','rejected') NOT NULL DEFAULT 'approved',
  created_by CHAR(36) NULL,
  decided_by CHAR(36) NULL,
  decided_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY absences_user_idx (user_id, starts_at),
  KEY absences_range_idx (starts_at, ends_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
