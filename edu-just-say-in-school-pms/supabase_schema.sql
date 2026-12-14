-- edu.just-say.in — Complete Supabase (PostgreSQL) Schema
-- Paste this into Supabase Dashboard -> SQL Editor -> Run

CREATE TABLE IF NOT EXISTS schools (
  id BIGSERIAL PRIMARY KEY,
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
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS school_branches (
  id BIGSERIAL PRIMARY KEY,
  school_id BIGINT NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  branch_code TEXT NOT NULL,
  name TEXT NOT NULL,
  city TEXT NOT NULL DEFAULT 'Kanpur',
  address TEXT NOT NULL DEFAULT '',
  head_lead_name TEXT NOT NULL DEFAULT '',
  head_lead_phone TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(school_id, branch_code)
);

CREATE TABLE IF NOT EXISTS school_classes (
  id BIGSERIAL PRIMARY KEY,
  school_id BIGINT NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  branch_id BIGINT REFERENCES school_branches(id) ON DELETE SET NULL,
  class_name TEXT NOT NULL,
  section TEXT NOT NULL DEFAULT 'A',
  class_teacher_name TEXT NOT NULL DEFAULT '',
  class_teacher_phone TEXT NOT NULL DEFAULT '',
  class_teacher_email TEXT NOT NULL DEFAULT '',
  room_number TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(school_id, class_name, section)
);

CREATE TABLE IF NOT EXISTS users (
  id BIGSERIAL PRIMARY KEY,
  school_id BIGINT REFERENCES schools(id) ON DELETE CASCADE,
  branch_id BIGINT REFERENCES school_branches(id) ON DELETE SET NULL,
  assigned_class_id BIGINT REFERENCES school_classes(id) ON DELETE SET NULL,
  username TEXT NOT NULL,
  full_name TEXT NOT NULL,
  email TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  subject_specialty TEXT NOT NULL DEFAULT '',
  qualification TEXT NOT NULL DEFAULT '',
  experience_years INTEGER NOT NULL DEFAULT 0,
  role TEXT NOT NULL CHECK (role IN ('super_admin', 'school_admin', 'facility_manager', 'class_teacher', 'subject_teacher', 'property_head')),
  password_hash TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  failed_attempts INTEGER NOT NULL DEFAULT 0,
  locked_until TIMESTAMPTZ,
  last_login_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(school_id, username)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_super_admin_username ON users(username) WHERE school_id IS NULL;

CREATE TABLE IF NOT EXISTS sessions (
  id BIGSERIAL PRIMARY KEY,
  token_hash TEXT NOT NULL UNIQUE,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  ip_address TEXT NOT NULL DEFAULT '',
  user_agent TEXT NOT NULL DEFAULT '',
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS buildings (
  id BIGSERIAL PRIMARY KEY,
  school_id BIGINT NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  code TEXT NOT NULL DEFAULT '',
  floors INTEGER NOT NULL DEFAULT 1,
  area_sqft INTEGER NOT NULL DEFAULT 0,
  built_year INTEGER,
  fire_safety_status TEXT NOT NULL DEFAULT 'Compliant' CHECK (fire_safety_status IN ('Compliant', 'Renewal Due', 'Pending')),
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS rooms (
  id BIGSERIAL PRIMARY KEY,
  school_id BIGINT NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  building_id BIGINT NOT NULL REFERENCES buildings(id) ON DELETE CASCADE,
  room_number TEXT NOT NULL,
  name TEXT NOT NULL,
  room_type TEXT NOT NULL DEFAULT 'Classroom',
  floor INTEGER NOT NULL DEFAULT 0,
  capacity INTEGER NOT NULL DEFAULT 40,
  condition TEXT NOT NULL DEFAULT 'Good' CHECK (condition IN ('Good', 'Needs Repair', 'Under Maintenance')),
  occupancy_status TEXT NOT NULL DEFAULT 'Allocated' CHECK (occupancy_status IN ('Allocated', 'Available', 'Reserved', 'Closed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS assets (
  id BIGSERIAL PRIMARY KEY,
  school_id BIGINT NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  room_id BIGINT REFERENCES rooms(id) ON DELETE SET NULL,
  asset_tag TEXT NOT NULL,
  name TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'Furniture',
  quantity INTEGER NOT NULL DEFAULT 1,
  purchase_date TEXT NOT NULL DEFAULT '',
  warranty_until TEXT NOT NULL DEFAULT '',
  value_inr NUMERIC(12,2) NOT NULL DEFAULT 0,
  condition TEXT NOT NULL DEFAULT 'Good' CHECK (condition IN ('Good', 'Fair', 'Needs Repair', 'Condemned')),
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(school_id, asset_tag)
);

CREATE TABLE IF NOT EXISTS vendors (
  id BIGSERIAL PRIMARY KEY,
  school_id BIGINT NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  specialty TEXT NOT NULL DEFAULT 'General Maintenance',
  phone TEXT NOT NULL DEFAULT '',
  city TEXT NOT NULL DEFAULT 'Kanpur',
  rating INTEGER NOT NULL DEFAULT 5,
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS maintenance_tickets (
  id BIGSERIAL PRIMARY KEY,
  school_id BIGINT NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  building_id BIGINT REFERENCES buildings(id) ON DELETE SET NULL,
  room_id BIGINT REFERENCES rooms(id) ON DELETE SET NULL,
  vendor_id BIGINT REFERENCES vendors(id) ON DELETE SET NULL,
  class_id BIGINT REFERENCES school_classes(id) ON DELETE SET NULL,
  raised_by_user_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'Electrical',
  priority TEXT NOT NULL DEFAULT 'Medium' CHECK (priority IN ('Low', 'Medium', 'High', 'Urgent')),
  status TEXT NOT NULL DEFAULT 'Open' CHECK (status IN ('Open', 'In Progress', 'Resolved', 'Closed')),
  estimated_cost_inr NUMERIC(12,2) NOT NULL DEFAULT 0,
  approved_budget_inr NUMERIC(12,2) NOT NULL DEFAULT 0,
  budget_status TEXT NOT NULL DEFAULT 'Pending Budget',
  actual_cost_inr NUMERIC(12,2) NOT NULL DEFAULT 0,
  reported_by TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  due_date TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS students (
  id BIGSERIAL PRIMARY KEY,
  school_id BIGINT NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  branch_id BIGINT REFERENCES school_branches(id) ON DELETE SET NULL,
  admission_no TEXT NOT NULL,
  full_name TEXT NOT NULL,
  class_name TEXT NOT NULL DEFAULT 'Class X',
  section TEXT NOT NULL DEFAULT 'A',
  roll_number TEXT NOT NULL DEFAULT '',
  dob TEXT NOT NULL DEFAULT '',
  gender TEXT NOT NULL DEFAULT 'Male',
  blood_group TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '',
  photo_data TEXT NOT NULL DEFAULT '',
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
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(school_id, admission_no)
);

CREATE TABLE IF NOT EXISTS student_communications (
  id BIGSERIAL PRIMARY KEY,
  school_id BIGINT NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  student_id BIGINT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  item_type TEXT NOT NULL DEFAULT 'PTM' CHECK (item_type IN ('PTM', 'School Event', 'Complaint', 'Task', 'Notice')),
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  scheduled_date TEXT NOT NULL DEFAULT '',
  priority TEXT NOT NULL DEFAULT 'Medium' CHECK (priority IN ('Low', 'Medium', 'High', 'Urgent')),
  status TEXT NOT NULL DEFAULT 'Pending' CHECK (status IN ('Pending', 'Scheduled', 'In Progress', 'Completed', 'Resolved')),
  assigned_by TEXT NOT NULL DEFAULT '',
  parent_response TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS class_papers (
  id BIGSERIAL PRIMARY KEY,
  school_id BIGINT NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  class_id BIGINT NOT NULL REFERENCES school_classes(id) ON DELETE CASCADE,
  semester TEXT NOT NULL DEFAULT 'Semester 1 (Half-Yearly)',
  subject TEXT NOT NULL,
  paper_type TEXT NOT NULL DEFAULT 'Unit Test',
  title TEXT NOT NULL,
  exam_date TEXT NOT NULL DEFAULT '',
  max_marks NUMERIC(6,2) NOT NULL DEFAULT 100,
  instructions TEXT NOT NULL DEFAULT '',
  created_by TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS student_feedback (
  id BIGSERIAL PRIMARY KEY,
  school_id BIGINT NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  student_id BIGINT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  semester TEXT NOT NULL DEFAULT 'Semester 1 (Half-Yearly)',
  academic_remark TEXT NOT NULL DEFAULT '',
  behavior_remark TEXT NOT NULL DEFAULT '',
  attendance_pct NUMERIC(5,2) NOT NULL DEFAULT 90,
  rating INTEGER NOT NULL DEFAULT 4,
  teacher_name TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS student_marks (
  id BIGSERIAL PRIMARY KEY,
  school_id BIGINT NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  student_id BIGINT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  semester TEXT NOT NULL DEFAULT 'Semester 1 (Half-Yearly)',
  subject TEXT NOT NULL,
  marks_obtained NUMERIC(6,2) NOT NULL DEFAULT 0,
  max_marks NUMERIC(6,2) NOT NULL DEFAULT 100,
  remarks TEXT NOT NULL DEFAULT '',
  entered_by TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(school_id, student_id, semester, subject)
);

CREATE TABLE IF NOT EXISTS teacher_attendance (
  id BIGSERIAL PRIMARY KEY,
  school_id BIGINT NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  att_date DATE NOT NULL,
  status TEXT NOT NULL DEFAULT 'Present' CHECK (status IN ('Present', 'Half-Day', 'On Leave')),
  note TEXT NOT NULL DEFAULT '',
  marked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(school_id, user_id, att_date)
);

CREATE TABLE IF NOT EXISTS student_attendance (
  id BIGSERIAL PRIMARY KEY,
  school_id BIGINT NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  class_id BIGINT NOT NULL REFERENCES school_classes(id) ON DELETE CASCADE,
  student_id BIGINT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  att_date DATE NOT NULL,
  status TEXT NOT NULL DEFAULT 'Present' CHECK (status IN ('Present', 'Absent', 'Late')),
  absent_note TEXT NOT NULL DEFAULT '',
  marked_by TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(school_id, student_id, att_date)
);

CREATE TABLE IF NOT EXISTS student_activities (
  id BIGSERIAL PRIMARY KEY,
  school_id BIGINT NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  student_id BIGINT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  category TEXT NOT NULL DEFAULT 'Sports' CHECK (category IN ('Sports', 'Cultural', 'Science & Tech', 'NCC / Scouts', 'Leadership')),
  activity_name TEXT NOT NULL,
  achievement TEXT NOT NULL DEFAULT '',
  score_points NUMERIC(6,2) NOT NULL DEFAULT 10,
  activity_date TEXT NOT NULL DEFAULT '',
  recorded_by TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS subject_reports (
  id BIGSERIAL PRIMARY KEY,
  school_id BIGINT NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  class_id BIGINT NOT NULL REFERENCES school_classes(id) ON DELETE CASCADE,
  semester TEXT NOT NULL DEFAULT 'Semester 1 (Half-Yearly)',
  subject TEXT NOT NULL,
  teacher_name TEXT NOT NULL,
  average_score NUMERIC(5,2) NOT NULL DEFAULT 0,
  pass_percentage NUMERIC(5,2) NOT NULL DEFAULT 100,
  summary_notes TEXT NOT NULL DEFAULT '',
  shared_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS class_timetable (
  id BIGSERIAL PRIMARY KEY,
  school_id BIGINT NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  class_id BIGINT NOT NULL REFERENCES school_classes(id) ON DELETE CASCADE,
  period_number INTEGER NOT NULL,
  time_slot TEXT NOT NULL DEFAULT '08:00 - 08:45',
  subject TEXT NOT NULL,
  teacher_name TEXT NOT NULL DEFAULT '',
  UNIQUE(school_id, class_id, period_number)
);

CREATE TABLE IF NOT EXISTS teacher_notifications (
  id BIGSERIAL PRIMARY KEY,
  school_id BIGINT NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  target_scope TEXT NOT NULL DEFAULT 'all_teachers' CHECK (target_scope IN ('all_teachers', 'all_class_teachers', 'individual')),
  target_user_id BIGINT REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  priority TEXT NOT NULL DEFAULT 'Normal' CHECK (priority IN ('Normal', 'Important', 'Urgent')),
  sent_by TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS shared_results (
  id BIGSERIAL PRIMARY KEY,
  school_id BIGINT NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  student_id BIGINT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  share_token TEXT NOT NULL UNIQUE,
  semester TEXT NOT NULL DEFAULT 'ALL',
  created_by TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id BIGSERIAL PRIMARY KEY,
  school_id BIGINT REFERENCES schools(id) ON DELETE SET NULL,
  user_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
  actor_label TEXT NOT NULL,
  action TEXT NOT NULL,
  details TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ==================== INITIAL SEED DATA (IDEMPOTENT) ====================
INSERT INTO users (school_id, username, full_name, email, phone, role, password_hash)
SELECT NULL, 'superadmin', 'edu.just-say.in Platform Admin', 'admin@just-say.in', '+91-98390-00001', 'super_admin',
       'pbkdf2_sha256$100000$300b4cf871dd938aafe3fb043470a1c2$9355b4589db6a2f84c7eafee58fcae60037c768a9aa34f8668ba06abd5cfb7af'
WHERE NOT EXISTS (SELECT 1 FROM users WHERE school_id IS NULL AND username = 'superadmin');

INSERT INTO schools (school_code, name, board, city, district, address, pincode, principal_name, contact_phone, contact_email, status, subscription_plan)
VALUES
  ('KAN-GVS-001', 'Ganga Valley Public School', 'CBSE', 'Kanpur', 'Kanpur Nagar', '114/22 Swaroop Nagar, Kanpur', '208002', 'Dr. Arvind Mishra', '+91-512-2554100', 'office@gangavalley.edu.in', 'active', 'Campus Pro'),
  ('UNN-SVM-002', 'Saraswati Vidya Mandir Inter College', 'UP Board', 'Unnao', 'Unnao', 'Civil Lines, Station Road, Unnao', '209801', 'Smt. Kavita Shukla', '+91-515-2820412', 'admin@svmunnao.org', 'active', 'Standard')
ON CONFLICT (school_code) DO NOTHING;

DO $$
DECLARE
  sid1 BIGINT;
  sid2 BIGINT;
  br2 BIGINT;
  cls10a BIGINT;
  st1 BIGINT;
BEGIN
  SELECT id INTO sid1 FROM schools WHERE school_code = 'KAN-GVS-001';
  SELECT id INTO sid2 FROM schools WHERE school_code = 'UNN-SVM-002';

  INSERT INTO school_branches (school_id, branch_code, name, city, address, head_lead_name, head_lead_phone)
  VALUES
    (sid1, 'MAIN-SWP', 'Swaroop Nagar Main Campus', 'Kanpur', '114/22 Swaroop Nagar, Kanpur', 'Dr. Arvind Mishra', '+91-512-2554100'),
    (sid1, 'BR-KLP', 'Kalyanpur Second Property', 'Kanpur', 'Bithoor Road, Kalyanpur, Kanpur', 'Mr. Alok Chaturvedi', '+91-98395-77001')
  ON CONFLICT (school_id, branch_code) DO NOTHING;

  SELECT id INTO br2 FROM school_branches WHERE school_id = sid1 AND branch_code = 'BR-KLP';

  INSERT INTO school_classes (school_id, class_name, section, class_teacher_name, class_teacher_phone, class_teacher_email, room_number)
  VALUES
    (sid1, 'Class 1', 'A', 'Mrs. Neha Saxena', '+91-98392-31001', 'neha.saxena@gangavalley.edu.in', 'A-001'),
    (sid1, 'Class VIII', 'A', 'Mr. Vivek Shukla', '+91-98392-31008', 'vivek.shukla@gangavalley.edu.in', 'A-105'),
    (sid1, 'Class X', 'A', 'Mrs. Anjali Bajpai', '+91-98392-31010', 'anjali.bajpai@gangavalley.edu.in', 'A-101'),
    (sid1, 'Class X', 'B', 'Mr. Rohit Awasthi', '+91-98392-31011', 'rohit.awasthi@gangavalley.edu.in', 'A-102')
  ON CONFLICT (school_id, class_name, section) DO NOTHING;

  SELECT id INTO cls10a FROM school_classes WHERE school_id = sid1 AND class_name = 'Class X' AND section = 'A';

  INSERT INTO users (school_id, branch_id, assigned_class_id, username, full_name, email, phone, subject_specialty, role, password_hash)
  VALUES
    (sid1, NULL, NULL, 'principal', 'Dr. Arvind Mishra', 'principal@gangavalley.edu.in', '+91-98391-11223', '', 'school_admin', 'pbkdf2_sha256$100000$46d13e802b623764eeb0129edadc6afa$ab16dbdffb1ac67f0177cd3cd62f751749af96849616cdc15f5757d78ab36c5c'),
    (sid2, NULL, NULL, 'admin', 'Smt. Kavita Shukla', 'admin@svmunnao.org', '+91-94150-77889', '', 'school_admin', 'pbkdf2_sha256$100000$36ff739947df68ec648446713d42b7f2$fd5bb789fdb22ca8f9ca88c5eaa513cd2db2b94c5114d125456333f6f9e766a1'),
    (sid1, NULL, cls10a, 'teacher_10a', 'Mrs. Anjali Bajpai', 'anjali.bajpai@gangavalley.edu.in', '+91-98392-31010', 'Science', 'class_teacher', 'pbkdf2_sha256$100000$1e541e4cbaeed638972c5e084b482eaa$1d46e6d3515de4f650f4c2319502b0cf2c3280301d8bc842f648313ecb8b3f0d'),
    (sid1, NULL, NULL, 'math_sir', 'Mr. Saurabh Trivedi', 'saurabh.math@gangavalley.edu.in', '+91-98393-45001', 'Mathematics', 'subject_teacher', 'pbkdf2_sha256$100000$5c5861c86013474d970e8589ccf1a25b$ad145f4dccb572661066c79f40ff9d776e5b73313428e09ecf7dcfca34a99514'),
    (sid1, br2, NULL, 'kalyanpur_head', 'Mr. Alok Chaturvedi', 'kalyanpur@gangavalley.edu.in', '+91-98395-77001', '', 'property_head', 'pbkdf2_sha256$100000$db5dab39bd5a5af0f1f63661e6250ef0$1ce1794e4b361b0a7329b9caaf0a53143b37f19912487d0bd68e0a15af9b0a89')
  ON CONFLICT (school_id, username) DO NOTHING;

  INSERT INTO students (school_id, admission_no, full_name, class_name, section, roll_number, dob, gender, blood_group, address, father_name, father_phone, father_occupation, mother_name, mother_phone, mother_occupation, guardian_name, guardian_phone, guardian_relation, family_email, emergency_contact, status)
  VALUES
    (sid1, 'GVS-2026-101', 'Aarav Sharma', 'Class X', 'A', '101', '2011-05-14', 'Male', 'B+', '78/4 Kakadeo, Kanpur', 'Rajesh Sharma', '+91-98391-10021', 'Chartered Accountant', 'Sunita Sharma', '+91-98391-10022', 'Homemaker', 'Rajesh Sharma', '+91-98391-10021', 'Father', 'sharma.family.knp@gmail.com', '+91-98391-10021', 'Active'),
    (sid1, 'GVS-2026-102', 'Ananya Mishra', 'Class X', 'B', '108', '2011-08-22', 'Female', 'O+', '12/19 Swaroop Nagar, Kanpur', 'Pradeep Mishra', '+91-99350-44510', 'Civil Engineer', 'Meera Mishra', '+91-99350-44511', 'School Lecturer', 'Pradeep Mishra', '+91-99350-44510', 'Father', 'mishra.pradeep@yahoo.co.in', '+91-99350-44511', 'Active')
  ON CONFLICT (school_id, admission_no) DO NOTHING;

  SELECT id INTO st1 FROM students WHERE school_id = sid1 AND admission_no = 'GVS-2026-101';

  INSERT INTO student_marks (school_id, student_id, semester, subject, marks_obtained, max_marks, remarks, entered_by)
  VALUES
    (sid1, st1, 'Semester 1 (Half-Yearly)', 'Mathematics', 91, 100, 'Excellent problem solving', 'Mrs. Anjali Bajpai'),
    (sid1, st1, 'Semester 1 (Half-Yearly)', 'Science', 88, 100, 'Very good lab work', 'Mrs. Anjali Bajpai'),
    (sid1, st1, 'Semester 2 (Annual)', 'Mathematics', 95, 100, 'Top performer in Pre-Board', 'Mrs. Anjali Bajpai')
  ON CONFLICT (school_id, student_id, semester, subject) DO NOTHING;

  INSERT INTO class_timetable (school_id, class_id, period_number, time_slot, subject, teacher_name)
  VALUES
    (sid1, cls10a, 1, '08:00 - 08:45', 'Mathematics', 'Mr. Saurabh Trivedi'),
    (sid1, cls10a, 2, '08:45 - 09:30', 'Science', 'Mrs. Anjali Bajpai'),
    (sid1, cls10a, 3, '09:30 - 10:15', 'English', 'Ms. Ritu Kapoor')
  ON CONFLICT (school_id, class_id, period_number) DO NOTHING;
END $$;
