require 'open3'
require 'json'
require 'openssl'
require 'securerandom'
require 'fileutils'

module JustSayDB
  DB_PATH = File.join(__dir__, 'data', 'just_say_school.db')

  module_function

  def ensure_db_dir
    FileUtils.mkdir_p(File.dirname(DB_PATH))
  end

  # Safely format a Ruby value into a SQLite literal
  def sql_literal(val)
    case val
    when nil
      'NULL'
    when Integer, Float
      val.to_s
    when TrueClass
      '1'
    when FalseClass
      '0'
    else
      "'" + val.to_s.gsub("'", "''") + "'"
    end
  end

  # Execute a SQL statement with positional '?' parameters.
  # Returns an array of hashes (with string keys) for SELECT/RETURNING queries, or [] otherwise.
  def query(sql, params = [], json_output: true)
    ensure_db_dir
    idx = 0
    bound_sql = sql.gsub('?') do
      raise ArgumentError, "Missing SQL parameter for placeholder ##{idx + 1}" if idx >= params.length
      lit = sql_literal(params[idx])
      idx += 1
      lit
    end
    raise ArgumentError, "Too many SQL parameters (#{params.length} given, #{idx} used)" if idx != params.length

    full_sql = "PRAGMA foreign_keys = ON;\n#{bound_sql}"
    args = [DB_PATH]
    args << '-json' if json_output

    stdout, stderr, status = Open3.capture3('sqlite3', *args, stdin_data: full_sql)
    unless status.success?
      raise "SQLite error: #{stderr.strip} | SQL: #{bound_sql}"
    end

    return [] unless json_output
    trimmed = stdout.strip
    return [] if trimmed.empty?
    JSON.parse(trimmed)
  end

  def execute(sql, params = [])
    query(sql, params, json_output: false)
  end

  def query_one(sql, params = [])
    rows = query(sql, params)
    rows.first
  end

  # PBKDF2-HMAC-SHA256 password hashing with per-user random salt
  def hash_password(password, salt = nil)
    salt ||= SecureRandom.hex(16)
    iterations = 100_000
    digest = OpenSSL::Digest::SHA256.new
    derived = OpenSSL::PKCS5.pbkdf2_hmac(password, salt, iterations, 32, digest)
    "pbkdf2_sha256$#{iterations}$#{salt}$#{derived.unpack1('H*')}"
  end

  def verify_password(password, stored_hash)
    parts = stored_hash.to_s.split('$')
    return false unless parts.length == 4 && parts[0] == 'pbkdf2_sha256'

    iterations = parts[1].to_i
    salt = parts[2]
    expected_hex = parts[3]
    digest = OpenSSL::Digest::SHA256.new
    derived_hex = OpenSSL::PKCS5.pbkdf2_hmac(password, salt, iterations, 32, digest).unpack1('H*')
    secure_compare(derived_hex, expected_hex)
  end

  def secure_compare(a, b)
    return false unless a.bytesize == b.bytesize
    l = a.unpack('C*')
    res = 0
    b.each_byte.with_index { |byte, i| res |= byte ^ l[i] }
    res == 0
  end

  def init_schema!
    ensure_db_dir
    schema_sql = <<~SQL
      PRAGMA journal_mode = WAL;
      PRAGMA foreign_keys = ON;

      CREATE TABLE IF NOT EXISTS schools (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        school_code TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        board TEXT NOT NULL DEFAULT 'CBSE',
        city TEXT NOT NULL DEFAULT 'Kanpur',
        district TEXT NOT NULL DEFAULT 'Kanpur Nagar',
        address TEXT NOT NULL DEFAULT '',
        pincode TEXT NOT NULL DEFAULT '',
        principal_name TEXT NOT NULL DEFAULT '',
        contact_phone TEXT NOT NULL DEFAULT '',
        contact_email TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended')),
        subscription_plan TEXT NOT NULL DEFAULT 'Campus Pro',
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        school_id INTEGER REFERENCES schools(id) ON DELETE CASCADE,
        branch_id INTEGER,
        assigned_class_id INTEGER,
        username TEXT NOT NULL,
        full_name TEXT NOT NULL,
        email TEXT NOT NULL DEFAULT '',
        phone TEXT NOT NULL DEFAULT '',
        subject_specialty TEXT NOT NULL DEFAULT '',
        qualification TEXT NOT NULL DEFAULT '',
        experience_years INTEGER NOT NULL DEFAULT 0,
        role TEXT NOT NULL CHECK (role IN ('super_admin', 'school_admin', 'facility_manager', 'class_teacher', 'subject_teacher', 'property_head')),
        password_hash TEXT NOT NULL,
        is_active INTEGER NOT NULL DEFAULT 1,
        failed_attempts INTEGER NOT NULL DEFAULT 0,
        locked_until TEXT,
        last_login_at TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        UNIQUE(school_id, username)
      );

      CREATE UNIQUE INDEX IF NOT EXISTS idx_super_admin_username
        ON users(username) WHERE school_id IS NULL;

      CREATE TABLE IF NOT EXISTS sessions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        token_hash TEXT NOT NULL UNIQUE,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        ip_address TEXT NOT NULL DEFAULT '',
        user_agent TEXT NOT NULL DEFAULT '',
        expires_at TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS buildings (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        code TEXT NOT NULL DEFAULT '',
        floors INTEGER NOT NULL DEFAULT 1,
        area_sqft INTEGER NOT NULL DEFAULT 0,
        built_year INTEGER,
        fire_safety_status TEXT NOT NULL DEFAULT 'Compliant' CHECK (fire_safety_status IN ('Compliant', 'Renewal Due', 'Pending')),
        notes TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS rooms (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
        building_id INTEGER NOT NULL REFERENCES buildings(id) ON DELETE CASCADE,
        room_number TEXT NOT NULL,
        name TEXT NOT NULL,
        room_type TEXT NOT NULL DEFAULT 'Classroom',
        floor INTEGER NOT NULL DEFAULT 0,
        capacity INTEGER NOT NULL DEFAULT 40,
        condition TEXT NOT NULL DEFAULT 'Good' CHECK (condition IN ('Good', 'Needs Repair', 'Under Maintenance')),
        occupancy_status TEXT NOT NULL DEFAULT 'Allocated' CHECK (occupancy_status IN ('Allocated', 'Available', 'Reserved', 'Closed')),
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS assets (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
        room_id INTEGER REFERENCES rooms(id) ON DELETE SET NULL,
        asset_tag TEXT NOT NULL,
        name TEXT NOT NULL,
        category TEXT NOT NULL DEFAULT 'Furniture',
        quantity INTEGER NOT NULL DEFAULT 1,
        purchase_date TEXT NOT NULL DEFAULT '',
        warranty_until TEXT NOT NULL DEFAULT '',
        value_inr REAL NOT NULL DEFAULT 0,
        condition TEXT NOT NULL DEFAULT 'Good' CHECK (condition IN ('Good', 'Fair', 'Needs Repair', 'Condemned')),
        notes TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        UNIQUE(school_id, asset_tag)
      );

      CREATE TABLE IF NOT EXISTS vendors (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        specialty TEXT NOT NULL DEFAULT 'General Maintenance',
        phone TEXT NOT NULL DEFAULT '',
        city TEXT NOT NULL DEFAULT 'Kanpur',
        rating INTEGER NOT NULL DEFAULT 5,
        notes TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS maintenance_tickets (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
        building_id INTEGER REFERENCES buildings(id) ON DELETE SET NULL,
        room_id INTEGER REFERENCES rooms(id) ON DELETE SET NULL,
        vendor_id INTEGER REFERENCES vendors(id) ON DELETE SET NULL,
        title TEXT NOT NULL,
        category TEXT NOT NULL DEFAULT 'Electrical',
        priority TEXT NOT NULL DEFAULT 'Medium' CHECK (priority IN ('Low', 'Medium', 'High', 'Urgent')),
        status TEXT NOT NULL DEFAULT 'Open' CHECK (status IN ('Open', 'In Progress', 'Resolved', 'Closed')),
        estimated_cost_inr REAL NOT NULL DEFAULT 0,
        actual_cost_inr REAL NOT NULL DEFAULT 0,
        reported_by TEXT NOT NULL DEFAULT '',
        description TEXT NOT NULL DEFAULT '',
        due_date TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS audit_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        school_id INTEGER REFERENCES schools(id) ON DELETE SET NULL,
        user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        actor_label TEXT NOT NULL,
        action TEXT NOT NULL,
        details TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS students (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
        admission_no TEXT NOT NULL,
        full_name TEXT NOT NULL,
        class_name TEXT NOT NULL DEFAULT 'Class X',
        section TEXT NOT NULL DEFAULT 'A',
        roll_number TEXT NOT NULL DEFAULT '',
        dob TEXT NOT NULL DEFAULT '',
        gender TEXT NOT NULL DEFAULT 'Male',
        blood_group TEXT NOT NULL DEFAULT '',
        address TEXT NOT NULL DEFAULT '',
        father_name TEXT NOT NULL DEFAULT '',
        father_phone TEXT NOT NULL DEFAULT '',
        father_occupation TEXT NOT NULL DEFAULT '',
        mother_name TEXT NOT NULL DEFAULT '',
        mother_phone TEXT NOT NULL DEFAULT '',
        mother_occupation TEXT NOT NULL DEFAULT '',
        guardian_name TEXT NOT NULL DEFAULT '',
        guardian_phone TEXT NOT NULL DEFAULT '',
        guardian_relation TEXT NOT NULL DEFAULT '',
        family_email TEXT NOT NULL DEFAULT '',
        emergency_contact TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'Active' CHECK (status IN ('Active', 'Alumni', 'Transferred')),
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        UNIQUE(school_id, admission_no)
      );

      CREATE TABLE IF NOT EXISTS school_classes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
        class_name TEXT NOT NULL,
        section TEXT NOT NULL DEFAULT 'A',
        class_teacher_name TEXT NOT NULL DEFAULT '',
        class_teacher_phone TEXT NOT NULL DEFAULT '',
        class_teacher_email TEXT NOT NULL DEFAULT '',
        room_number TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        UNIQUE(school_id, class_name, section)
      );

      CREATE TABLE IF NOT EXISTS student_communications (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
        student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
        item_type TEXT NOT NULL DEFAULT 'PTM' CHECK (item_type IN ('PTM', 'School Event', 'Complaint', 'Task', 'Notice')),
        title TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        scheduled_date TEXT NOT NULL DEFAULT '',
        priority TEXT NOT NULL DEFAULT 'Medium' CHECK (priority IN ('Low', 'Medium', 'High', 'Urgent')),
        status TEXT NOT NULL DEFAULT 'Pending' CHECK (status IN ('Pending', 'Scheduled', 'In Progress', 'Completed', 'Resolved')),
        assigned_by TEXT NOT NULL DEFAULT '',
        parent_response TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS class_papers (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
        class_id INTEGER NOT NULL REFERENCES school_classes(id) ON DELETE CASCADE,
        semester TEXT NOT NULL DEFAULT 'Semester 1 (Half-Yearly)',
        subject TEXT NOT NULL,
        paper_type TEXT NOT NULL DEFAULT 'Unit Test',
        title TEXT NOT NULL,
        exam_date TEXT NOT NULL DEFAULT '',
        max_marks REAL NOT NULL DEFAULT 100,
        instructions TEXT NOT NULL DEFAULT '',
        created_by TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS student_feedback (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
        student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
        semester TEXT NOT NULL DEFAULT 'Semester 1 (Half-Yearly)',
        academic_remark TEXT NOT NULL DEFAULT '',
        behavior_remark TEXT NOT NULL DEFAULT '',
        attendance_pct REAL NOT NULL DEFAULT 90,
        rating INTEGER NOT NULL DEFAULT 4,
        teacher_name TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS student_marks (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
        student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
        semester TEXT NOT NULL DEFAULT 'Semester 1 (Half-Yearly)',
        subject TEXT NOT NULL,
        marks_obtained REAL NOT NULL DEFAULT 0,
        max_marks REAL NOT NULL DEFAULT 100,
        remarks TEXT NOT NULL DEFAULT '',
        entered_by TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        UNIQUE(school_id, student_id, semester, subject)
      );

      CREATE TABLE IF NOT EXISTS school_branches (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
        branch_code TEXT NOT NULL,
        name TEXT NOT NULL,
        city TEXT NOT NULL DEFAULT 'Kanpur',
        address TEXT NOT NULL DEFAULT '',
        head_lead_name TEXT NOT NULL DEFAULT '',
        head_lead_phone TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        UNIQUE(school_id, branch_code)
      );

      CREATE TABLE IF NOT EXISTS teacher_attendance (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        att_date TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'Present' CHECK (status IN ('Present', 'Half-Day', 'On Leave')),
        note TEXT NOT NULL DEFAULT '',
        marked_at TEXT NOT NULL DEFAULT (datetime('now')),
        UNIQUE(school_id, user_id, att_date)
      );

      CREATE TABLE IF NOT EXISTS student_attendance (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
        class_id INTEGER NOT NULL REFERENCES school_classes(id) ON DELETE CASCADE,
        student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
        att_date TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'Present' CHECK (status IN ('Present', 'Absent', 'Late')),
        absent_note TEXT NOT NULL DEFAULT '',
        marked_by TEXT NOT NULL DEFAULT '',
        updated_at TEXT NOT NULL DEFAULT (datetime('now')),
        UNIQUE(school_id, student_id, att_date)
      );

      CREATE TABLE IF NOT EXISTS student_activities (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
        student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
        category TEXT NOT NULL DEFAULT 'Sports' CHECK (category IN ('Sports', 'Cultural', 'Science & Tech', 'NCC / Scouts', 'Leadership')),
        activity_name TEXT NOT NULL,
        achievement TEXT NOT NULL DEFAULT '',
        score_points REAL NOT NULL DEFAULT 10,
        activity_date TEXT NOT NULL DEFAULT '',
        recorded_by TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS subject_reports (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
        class_id INTEGER NOT NULL REFERENCES school_classes(id) ON DELETE CASCADE,
        semester TEXT NOT NULL DEFAULT 'Semester 1 (Half-Yearly)',
        subject TEXT NOT NULL,
        teacher_name TEXT NOT NULL,
        average_score REAL NOT NULL DEFAULT 0,
        pass_percentage REAL NOT NULL DEFAULT 100,
        summary_notes TEXT NOT NULL DEFAULT '',
        shared_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS class_timetable (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
        class_id INTEGER NOT NULL REFERENCES school_classes(id) ON DELETE CASCADE,
        period_number INTEGER NOT NULL,
        time_slot TEXT NOT NULL DEFAULT '08:00 - 08:45',
        subject TEXT NOT NULL,
        teacher_name TEXT NOT NULL DEFAULT '',
        UNIQUE(school_id, class_id, period_number)
      );

      CREATE TABLE IF NOT EXISTS teacher_notifications (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
        target_scope TEXT NOT NULL DEFAULT 'all_teachers' CHECK (target_scope IN ('all_teachers', 'all_class_teachers', 'individual')),
        target_user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        message TEXT NOT NULL,
        priority TEXT NOT NULL DEFAULT 'Normal' CHECK (priority IN ('Normal', 'Important', 'Urgent')),
        sent_by TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS shared_results (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
        student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
        share_token TEXT NOT NULL UNIQUE,
        semester TEXT NOT NULL DEFAULT 'ALL',
        created_by TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
    SQL

    execute(schema_sql)
    migrate_users_for_class_teacher!
    migrate_extra_columns!
    seed_if_empty!
    seed_students_if_empty!
    seed_classes_if_empty!
    seed_academics_if_empty!
    seed_v2_features!
  end

  def add_column_if_missing(table, column, definition)
    cols = query("PRAGMA table_info(#{table})").map { |c| c['name'] }
    return if cols.include?(column)
    execute("ALTER TABLE #{table} ADD COLUMN #{column} #{definition};")
  end

  def migrate_extra_columns!
    add_column_if_missing('students', 'photo_data', "TEXT NOT NULL DEFAULT ''")
    add_column_if_missing('students', 'branch_id', 'INTEGER')
    add_column_if_missing('school_classes', 'branch_id', 'INTEGER')
    add_column_if_missing('maintenance_tickets', 'approved_budget_inr', 'REAL NOT NULL DEFAULT 0')
    add_column_if_missing('maintenance_tickets', 'budget_status', "TEXT NOT NULL DEFAULT 'Pending Budget'")
    add_column_if_missing('maintenance_tickets', 'raised_by_user_id', 'INTEGER')
    add_column_if_missing('maintenance_tickets', 'class_id', 'INTEGER')
  end

  def migrate_users_for_class_teacher!
    tbl = query_one("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'users'")
    return unless tbl && (!tbl['sql'].include?('subject_teacher') || !tbl['sql'].include?('property_head'))

    cols = query("PRAGMA table_info(users)").map { |c| c['name'] }
    has_assigned = cols.include?('assigned_class_id')
    has_branch = cols.include?('branch_id')
    has_subj = cols.include?('subject_specialty')
    has_qual = cols.include?('qualification')
    has_exp = cols.include?('experience_years')

    execute(<<~SQL)
      PRAGMA foreign_keys = OFF;
      BEGIN TRANSACTION;
      CREATE TABLE users_new (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        school_id INTEGER REFERENCES schools(id) ON DELETE CASCADE,
        branch_id INTEGER,
        assigned_class_id INTEGER,
        username TEXT NOT NULL,
        full_name TEXT NOT NULL,
        email TEXT NOT NULL DEFAULT '',
        phone TEXT NOT NULL DEFAULT '',
        subject_specialty TEXT NOT NULL DEFAULT '',
        qualification TEXT NOT NULL DEFAULT '',
        experience_years INTEGER NOT NULL DEFAULT 0,
        role TEXT NOT NULL CHECK (role IN ('super_admin', 'school_admin', 'facility_manager', 'class_teacher', 'subject_teacher', 'property_head')),
        password_hash TEXT NOT NULL,
        is_active INTEGER NOT NULL DEFAULT 1,
        failed_attempts INTEGER NOT NULL DEFAULT 0,
        locked_until TEXT,
        last_login_at TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        UNIQUE(school_id, username)
      );
      INSERT INTO users_new (id, school_id, branch_id, assigned_class_id, username, full_name, email, phone, subject_specialty, qualification, experience_years, role, password_hash, is_active, failed_attempts, locked_until, last_login_at, created_at)
      SELECT id, school_id,
             #{has_branch ? 'branch_id' : 'NULL'},
             #{has_assigned ? 'assigned_class_id' : 'NULL'},
             username, full_name, email, phone,
             #{has_subj ? 'subject_specialty' : "''"},
             #{has_qual ? 'qualification' : "''"},
             #{has_exp ? 'experience_years' : '0'},
             role, password_hash, is_active, failed_attempts, locked_until, last_login_at, created_at FROM users;
      DROP TABLE users;
      ALTER TABLE users_new RENAME TO users;
      CREATE UNIQUE INDEX IF NOT EXISTS idx_super_admin_username ON users(username) WHERE school_id IS NULL;
      COMMIT;
      PRAGMA foreign_keys = ON;
    SQL
  end

  def seed_v2_features!
    kan_school = query_one("SELECT id FROM schools WHERE school_code = 'KAN-GVS-001' LIMIT 1")
    return unless kan_school
    sid = kan_school['id']

    unless query_one("SELECT id FROM school_branches LIMIT 1")
      execute(
        "INSERT INTO school_branches (school_id, branch_code, name, city, address, head_lead_name, head_lead_phone) VALUES (?, ?, ?, ?, ?, ?, ?)",
        [sid, 'MAIN-SWP', 'Swaroop Nagar Main Campus', 'Kanpur', '114/22 Swaroop Nagar, Kanpur', 'Dr. Arvind Mishra', '+91-512-2554100']
      )
      execute(
        "INSERT INTO school_branches (school_id, branch_code, name, city, address, head_lead_name, head_lead_phone) VALUES (?, ?, ?, ?, ?, ?, ?)",
        [sid, 'BR-KLP', 'Kalyanpur Second Property', 'Kanpur', 'Bithoor Road, Kalyanpur, Kanpur', 'Mr. Alok Chaturvedi', '+91-98395-77001']
      )
      br2 = query_one("SELECT id FROM school_branches WHERE school_id = ? AND branch_code = 'BR-KLP'", [sid])
      if br2
        execute(
          "INSERT OR IGNORE INTO users (school_id, branch_id, username, full_name, email, phone, role, password_hash) VALUES (?, ?, ?, ?, ?, ?, 'property_head', ?)",
          [sid, br2['id'], 'kalyanpur_head', 'Mr. Alok Chaturvedi', 'kalyanpur@gangavalley.edu.in', '+91-98395-77001', hash_password('Branch@123')]
        )
      end
    end

    unless query_one("SELECT id FROM users WHERE school_id = ? AND role = 'subject_teacher'", [sid])
      execute(
        "INSERT OR IGNORE INTO users (school_id, username, full_name, email, phone, subject_specialty, qualification, experience_years, role, password_hash) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'subject_teacher', ?)",
        [sid, 'math_sir', 'Mr. Saurabh Trivedi', 'saurabh.math@gangavalley.edu.in', '+91-98393-45001', 'Mathematics', 'M.Sc. Mathematics, B.Ed.', 9, hash_password('Subject@123')]
      )
    end

    cls_10a = query_one("SELECT id FROM school_classes WHERE school_id = ? AND class_name = 'Class X' AND section = 'A'", [sid])
    if cls_10a && !query_one("SELECT id FROM class_timetable WHERE class_id = ?", [cls_10a['id']])
      [
        [1, '08:00 - 08:45', 'Mathematics', 'Mr. Saurabh Trivedi'],
        [2, '08:45 - 09:30', 'Science (Physics/Chem)', 'Mrs. Anjali Bajpai'],
        [3, '09:30 - 10:15', 'English Literature', 'Ms. Ritu Kapoor'],
        [4, '10:35 - 11:20', 'Computer & AI', 'Mr. Deepak Verma'],
        [5, '11:20 - 12:05', 'Social Studies', 'Mr. Hariom Tiwari'],
        [6, '12:05 - 12:50', 'Sports / Robotics Lab', 'Coach Vikram Singh']
      ].each do |p, slot, subj, tname|
        execute(
          "INSERT OR IGNORE INTO class_timetable (school_id, class_id, period_number, time_slot, subject, teacher_name) VALUES (?, ?, ?, ?, ?, ?)",
          [sid, cls_10a['id'], p, slot, subj, tname]
        )
      end
    end

    st1 = query_one("SELECT id FROM students WHERE school_id = ? AND admission_no = 'GVS-2026-101'", [sid])
    if st1 && !query_one("SELECT id FROM student_activities WHERE student_id = ?", [st1['id']])
      execute(
        "INSERT INTO student_activities (school_id, student_id, category, activity_name, achievement, score_points, activity_date, recorded_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        [sid, st1['id'], 'Sports', 'Kanpur Inter-School Badminton', 'District Runner-Up', 18, '2026-11-18', 'Mrs. Anjali Bajpai']
      )
      execute(
        "INSERT INTO student_activities (school_id, student_id, category, activity_name, achievement, score_points, activity_date, recorded_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        [sid, st1['id'], 'Science & Tech', 'UP State Robotics Challenge', '1st Prize Winner', 25, '2026-11-25', 'Mrs. Anjali Bajpai']
      )
    end

    unless query_one("SELECT id FROM teacher_notifications WHERE school_id = ?", [sid])
      execute(
        "INSERT INTO teacher_notifications (school_id, target_scope, title, message, priority, sent_by) VALUES (?, 'all_teachers', ?, ?, 'Important', ?)",
        [sid, 'Half-Yearly Marks & Attendance Submission', 'All Class Teachers and Subject Teachers are requested to upload Half-Yearly marks and daily attendance before Friday 4:00 PM.', 'Dr. Arvind Mishra (Principal)']
      )
    end
  end

  def seed_academics_if_empty!
    kan_school = query_one("SELECT id FROM schools WHERE school_code = 'KAN-GVS-001' LIMIT 1")
    return unless kan_school
    sid = kan_school['id']
    cls_10a = query_one("SELECT id FROM school_classes WHERE school_id = ? AND class_name = 'Class X' AND section = 'A'", [sid])
    return unless cls_10a

    existing_teacher = query_one("SELECT id FROM users WHERE school_id = ? AND role = 'class_teacher' LIMIT 1", [sid])
    unless existing_teacher
      execute(
        "INSERT OR IGNORE INTO users (school_id, assigned_class_id, username, full_name, email, phone, role, password_hash) VALUES (?, ?, ?, ?, ?, ?, 'class_teacher', ?)",
        [sid, cls_10a['id'], 'teacher_10a', 'Mrs. Anjali Bajpai', 'anjali.bajpai@gangavalley.edu.in', '+91-98392-31010', hash_password('Teacher@123')]
      )
    end

    return if query_one("SELECT id FROM class_papers LIMIT 1")
    execute(
      "INSERT INTO class_papers (school_id, class_id, semester, subject, paper_type, title, exam_date, max_marks, instructions, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      [sid, cls_10a['id'], 'Semester 1 (Half-Yearly)', 'Mathematics', 'Half-Yearly Exam', 'Class X-A Half-Yearly Mathematics Paper', '2026-12-18', 100, 'All questions compulsory. Show step-by-step calculations.', 'Mrs. Anjali Bajpai']
    )

    st1 = query_one("SELECT id FROM students WHERE school_id = ? AND admission_no = 'GVS-2026-101'", [sid])
    return unless st1

    execute(
      "INSERT INTO student_feedback (school_id, student_id, semester, academic_remark, behavior_remark, attendance_pct, rating, teacher_name) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      [sid, st1['id'], 'Semester 1 (Half-Yearly)', 'Strong analytical skills in Mathematics and Science.', 'Disciplined, helpful to peers, active in robotics club.', 94.5, 5, 'Mrs. Anjali Bajpai']
    )

    [
      ['Semester 1 (Half-Yearly)', 'Mathematics', 91, 100, 'Excellent problem solving'],
      ['Semester 1 (Half-Yearly)', 'Science', 88, 100, 'Very good lab work'],
      ['Semester 1 (Half-Yearly)', 'English', 84, 100, 'Good comprehension'],
      ['Semester 2 (Annual)', 'Mathematics', 95, 100, 'Top performer in Pre-Board'],
      ['Semester 2 (Annual)', 'Science', 90, 100, 'Consistent progress']
    ].each do |sem, subj, obt, maxm, rem|
      execute(
        "INSERT OR IGNORE INTO student_marks (school_id, student_id, semester, subject, marks_obtained, max_marks, remarks, entered_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        [sid, st1['id'], sem, subj, obt, maxm, rem, 'Mrs. Anjali Bajpai']
      )
    end
  end

  def seed_classes_if_empty!
    existing = query_one("SELECT id FROM school_classes LIMIT 1")
    return if existing

    kan_school = query_one("SELECT id FROM schools WHERE school_code = 'KAN-GVS-001' LIMIT 1")
    return unless kan_school
    sid = kan_school['id']

    [
      ['Class 1', 'A', 'Mrs. Neha Saxena', '+91-98392-31001', 'neha.saxena@gangavalley.edu.in', 'A-001'],
      ['Class VIII', 'A', 'Mr. Vivek Shukla', '+91-98392-31008', 'vivek.shukla@gangavalley.edu.in', 'A-105'],
      ['Class X', 'A', 'Mrs. Anjali Bajpai', '+91-98392-31010', 'anjali.bajpai@gangavalley.edu.in', 'A-101'],
      ['Class X', 'B', 'Mr. Rohit Awasthi', '+91-98392-31011', 'rohit.awasthi@gangavalley.edu.in', 'A-102']
    ].each do |cls, sec, tname, tphone, temail, rnum|
      execute(
        "INSERT OR IGNORE INTO school_classes (school_id, class_name, section, class_teacher_name, class_teacher_phone, class_teacher_email, room_number) VALUES (?, ?, ?, ?, ?, ?, ?)",
        [sid, cls, sec, tname, tphone, temail, rnum]
      )
    end
  end

  def seed_students_if_empty!
    existing_student = query_one("SELECT id FROM students LIMIT 1")
    return if existing_student

    kan_school = query_one("SELECT id FROM schools WHERE school_code = 'KAN-GVS-001' LIMIT 1")
    return unless kan_school
    sid = kan_school['id']

    execute(
      <<~SQL,
        INSERT INTO students (
          school_id, admission_no, full_name, class_name, section, roll_number, dob, gender, blood_group, address,
          father_name, father_phone, father_occupation, mother_name, mother_phone, mother_occupation,
          guardian_name, guardian_phone, guardian_relation, family_email, emergency_contact, status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Active')
      SQL
      [
        sid, 'GVS-2026-101', 'Aarav Sharma', 'Class X', 'A', '101', '2011-05-14', 'Male', 'B+', '78/4 Kakadeo, Kanpur',
        'Rajesh Sharma', '+91-98391-10021', 'Chartered Accountant', 'Sunita Sharma', '+91-98391-10022', 'Homemaker',
        'Rajesh Sharma', '+91-98391-10021', 'Father', 'sharma.family.knp@gmail.com', '+91-98391-10021'
      ]
    )
    execute(
      <<~SQL,
        INSERT INTO students (
          school_id, admission_no, full_name, class_name, section, roll_number, dob, gender, blood_group, address,
          father_name, father_phone, father_occupation, mother_name, mother_phone, mother_occupation,
          guardian_name, guardian_phone, guardian_relation, family_email, emergency_contact, status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Active')
      SQL
      [
        sid, 'GVS-2026-102', 'Ananya Mishra', 'Class X', 'B', '108', '2011-08-22', 'Female', 'O+', '12/19 Swaroop Nagar, Kanpur',
        'Pradeep Mishra', '+91-99350-44510', 'Civil Engineer', 'Meera Mishra', '+91-99350-44511', 'School Lecturer',
        'Pradeep Mishra', '+91-99350-44510', 'Father', 'mishra.pradeep@yahoo.co.in', '+91-99350-44511'
      ]
    )
    execute(
      <<~SQL,
        INSERT INTO students (
          school_id, admission_no, full_name, class_name, section, roll_number, dob, gender, blood_group, address,
          father_name, father_phone, father_occupation, mother_name, mother_phone, mother_occupation,
          guardian_name, guardian_phone, guardian_relation, family_email, emergency_contact, status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Active')
      SQL
      [
        sid, 'GVS-2026-103', 'Vihaan Gupta', 'Class VIII', 'A', '204', '2013-02-11', 'Male', 'A+', '45 Govind Nagar, Kanpur',
        'Sandeep Gupta', '+91-94151-88901', 'Business Owner', 'Pooja Gupta', '+91-94151-88902', 'Interior Designer',
        'Sandeep Gupta', '+91-94151-88901', 'Father', 'sandeep.gupta@kanpurbiz.in', '+91-94151-88901'
      ]
    )

    st1 = query_one("SELECT id FROM students WHERE school_id = ? AND admission_no = 'GVS-2026-101'", [sid])['id']
    st2 = query_one("SELECT id FROM students WHERE school_id = ? AND admission_no = 'GVS-2026-102'", [sid])['id']

    execute(
      "INSERT INTO student_communications (school_id, student_id, item_type, title, description, scheduled_date, priority, status, assigned_by, parent_response) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      [sid, st1, 'PTM', 'Term-1 Parents Teacher Meeting (Class X-A)', 'Discuss Pre-Board Mathematics & Science lab performance with parents.', '2026-12-08', 'High', 'Scheduled', 'Dr. Arvind Mishra', 'Father confirmed 11:00 AM slot.']
    )
    execute(
      "INSERT INTO student_communications (school_id, student_id, item_type, title, description, scheduled_date, priority, status, assigned_by, parent_response) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      [sid, st1, 'School Event', 'Annual Science & Robotics Exhibition Participation', 'Student selected to present Smart Irrigation project in Science Wing.', '2026-12-15', 'Medium', 'Pending', 'Dr. Arvind Mishra', '']
    )
    execute(
      "INSERT INTO student_communications (school_id, student_id, item_type, title, description, scheduled_date, priority, status, assigned_by, parent_response) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      [sid, st2, 'Complaint', 'Bus Route #4 Morning Delay Follow-up', 'Parent reported 15-minute delay near Rawatpur crossing; transport officer notified.', '2026-12-03', 'High', 'In Progress', 'Dr. Arvind Mishra', 'Mother requested SMS alert when bus leaves depot.']
    )
  end

  def seed_if_empty!
    existing_admin = query_one("SELECT id FROM users WHERE role = 'super_admin' LIMIT 1")
    return if existing_admin

    # 1. Super Admin for just-say.in
    execute(
      "INSERT INTO users (school_id, username, full_name, email, phone, role, password_hash) VALUES (NULL, ?, ?, ?, ?, 'super_admin', ?)",
      ['superadmin', 'Just-Say Platform Admin', 'admin@just-say.in', '+91-98390-00001', hash_password('JustSay@2026')]
    )

    # 2. Sample Schools in Kanpur & nearby UP
    execute(
      "INSERT INTO schools (school_code, name, board, city, district, address, pincode, principal_name, contact_phone, contact_email, status, subscription_plan) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?)",
      ['KAN-GVS-001', 'Ganga Valley Public School', 'CBSE', 'Kanpur', 'Kanpur Nagar', '114/22 Swaroop Nagar, Kanpur', '208002', 'Dr. Arvind Mishra', '+91-512-2554100', 'office@gangavalley.edu.in', 'Campus Pro']
    )
    kan_school = query_one("SELECT id FROM schools WHERE school_code = ?", ['KAN-GVS-001'])
    sid1 = kan_school['id']

    execute(
      "INSERT INTO schools (school_code, name, board, city, district, address, pincode, principal_name, contact_phone, contact_email, status, subscription_plan) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?)",
      ['UNN-SVM-002', 'Saraswati Vidya Mandir Inter College', 'UP Board', 'Unnao', 'Unnao', 'Civil Lines, Station Road, Unnao', '209801', 'Smt. Kavita Shukla', '+91-515-2820412', 'admin@svmunnao.org', 'Standard']
    )
    unn_school = query_one("SELECT id FROM schools WHERE school_code = ?", ['UNN-SVM-002'])
    sid2 = unn_school['id']

    # School Admins
    execute(
      "INSERT INTO users (school_id, username, full_name, email, phone, role, password_hash) VALUES (?, ?, ?, ?, ?, 'school_admin', ?)",
      [sid1, 'principal', 'Dr. Arvind Mishra', 'principal@gangavalley.edu.in', '+91-98391-11223', hash_password('Kanpur@123')]
    )
    execute(
      "INSERT INTO users (school_id, username, full_name, email, phone, role, password_hash) VALUES (?, ?, ?, ?, ?, 'facility_manager', ?)",
      [sid1, 'estate', 'Ramesh Tiwari (Estate Officer)', 'estate@gangavalley.edu.in', '+91-98391-44556', hash_password('Estate@123')]
    )
    execute(
      "INSERT INTO users (school_id, username, full_name, email, phone, role, password_hash) VALUES (?, ?, ?, ?, ?, 'school_admin', ?)",
      [sid2, 'admin', 'Smt. Kavita Shukla', 'admin@svmunnao.org', '+91-94150-77889', hash_password('Unnao@123')]
    )

    # Buildings for School 1
    execute(
      "INSERT INTO buildings (school_id, name, code, floors, area_sqft, built_year, fire_safety_status, notes) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      [sid1, 'Academic Block A (Senior Wing)', 'BLK-A', 3, 28500, 2016, 'Compliant', 'Classes IX to XII, Principal Office, Staff Room']
    )
    execute(
      "INSERT INTO buildings (school_id, name, code, floors, area_sqft, built_year, fire_safety_status, notes) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      [sid1, 'Science & Robotics Wing', 'BLK-S', 2, 14200, 2021, 'Compliant', 'Physics, Chemistry, Biology & Atal Tinkering Lab']
    )
    execute(
      "INSERT INTO buildings (school_id, name, code, floors, area_sqft, built_year, fire_safety_status, notes) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      [sid1, 'Sports & Multipurpose Hall', 'BLK-M', 1, 11000, 2019, 'Renewal Due', 'Indoor badminton courts & auditorium']
    )

    b1 = query_one("SELECT id FROM buildings WHERE school_id = ? AND code = 'BLK-A'", [sid1])['id']
    b2 = query_one("SELECT id FROM buildings WHERE school_id = ? AND code = 'BLK-S'", [sid1])['id']
    b3 = query_one("SELECT id FROM buildings WHERE school_id = ? AND code = 'BLK-M'", [sid1])['id']

    # Rooms for School 1
    execute(
      "INSERT INTO rooms (school_id, building_id, room_number, name, room_type, floor, capacity, condition, occupancy_status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
      [sid1, b1, 'A-101', 'Class X-A Smart Room', 'Classroom', 1, 45, 'Good', 'Allocated']
    )
    execute(
      "INSERT INTO rooms (school_id, building_id, room_number, name, room_type, floor, capacity, condition, occupancy_status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
      [sid1, b1, 'A-102', 'Class X-B Smart Room', 'Classroom', 1, 45, 'Needs Repair', 'Allocated']
    )
    execute(
      "INSERT INTO rooms (school_id, building_id, room_number, name, room_type, floor, capacity, condition, occupancy_status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
      [sid1, b2, 'S-201', 'Senior Chemistry Lab', 'Science Lab', 2, 32, 'Good', 'Allocated']
    )
    execute(
      "INSERT INTO rooms (school_id, building_id, room_number, name, room_type, floor, capacity, condition, occupancy_status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
      [sid1, b2, 'S-102', 'Computer & AI Lab', 'Computer Lab', 1, 40, 'Good', 'Allocated']
    )
    execute(
      "INSERT INTO rooms (school_id, building_id, room_number, name, room_type, floor, capacity, condition, occupancy_status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
      [sid1, b3, 'M-001', 'Main Auditorium', 'Auditorium', 0, 450, 'Under Maintenance', 'Reserved']
    )

    r1 = query_one("SELECT id FROM rooms WHERE school_id = ? AND room_number = 'A-101'", [sid1])['id']
    r2 = query_one("SELECT id FROM rooms WHERE school_id = ? AND room_number = 'A-102'", [sid1])['id']
    r3 = query_one("SELECT id FROM rooms WHERE school_id = ? AND room_number = 'S-201'", [sid1])['id']
    r5 = query_one("SELECT id FROM rooms WHERE school_id = ? AND room_number = 'M-001'", [sid1])['id']

    # Vendors in Kanpur
    execute(
      "INSERT INTO vendors (school_id, name, specialty, phone, city, rating, notes) VALUES (?, ?, ?, ?, ?, ?, ?)",
      [sid1, 'Kanpur CoolTech HVAC & Electricals', 'Electrical & AC', '+91-98390-55112', 'Kanpur', 5, 'AMC for split ACs and auditorium chillers']
    )
    execute(
      "INSERT INTO vendors (school_id, name, specialty, phone, city, rating, notes) VALUES (?, ?, ?, ?, ?, ?, ?)",
      [sid1, 'Shukla Civil & Plumbing Works', 'Civil & Plumbing', '+91-99350-22109', 'Kanpur', 4, 'Waterproofing, RO pipelines & washroom upkeep']
    )
    v1 = query_one("SELECT id FROM vendors WHERE school_id = ? LIMIT 1", [sid1])['id']

    # Assets
    execute(
      "INSERT INTO assets (school_id, room_id, asset_tag, name, category, quantity, purchase_date, warranty_until, value_inr, condition, notes) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      [sid1, r1, 'GVS-IT-001', '75-inch Interactive Smart Panel', 'IT & AV', 1, '2025-04-10', '2028-04-10', 145000, 'Good', 'Mounted on front wall']
    )
    execute(
      "INSERT INTO assets (school_id, room_id, asset_tag, name, category, quantity, purchase_date, warranty_until, value_inr, condition, notes) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      [sid1, r2, 'GVS-FUR-014', 'Dual Student Desk & Bench Sets', 'Furniture', 23, '2022-07-01', '', 92000, 'Fair', '2 benches need weld repair']
    )
    execute(
      "INSERT INTO assets (school_id, room_id, asset_tag, name, category, quantity, purchase_date, warranty_until, value_inr, condition, notes) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      [sid1, r3, 'GVS-LAB-009', 'Fume Hood & Exhaust System', 'Lab Equipment', 2, '2024-01-15', '2027-01-15', 185000, 'Good', 'Serviced quarterly']
    )

    # Maintenance Tickets
    execute(
      "INSERT INTO maintenance_tickets (school_id, building_id, room_id, vendor_id, title, category, priority, status, estimated_cost_inr, actual_cost_inr, reported_by, description, due_date) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      [sid1, b3, r5, v1, 'Auditorium Central AC Compressor Servicing', 'HVAC', 'High', 'In Progress', 18500, 0, 'Ramesh Tiwari', 'Pre-annual function cooling check and gas top-up.', '2026-12-05']
    )
    execute(
      "INSERT INTO maintenance_tickets (school_id, building_id, room_id, vendor_id, title, category, priority, status, estimated_cost_inr, actual_cost_inr, reported_by, description, due_date) VALUES (?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      [sid1, b1, r2, 'Replace 4 LED Tube Fixtures & Fan Regulator', 'Electrical', 'Medium', 'Open', 3200, 0, 'Class Teacher X-B', 'Flickering lights in back row.', '2026-12-03']
    )

    execute(
      "INSERT INTO audit_logs (school_id, user_id, actor_label, action, details) VALUES (NULL, 1, 'superadmin', 'SYSTEM_SEED', 'Initialized Just-Say.in School Property Management System with Kanpur & Unnao demo schools')"
    )
  end
end
