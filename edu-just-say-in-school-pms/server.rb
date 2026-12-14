require 'webrick'
require 'json'
require 'openssl'
require 'securerandom'
require 'digest'
require 'time'
require 'fileutils'
require_relative './db'

JustSayDB.init_schema!

module JustSayServer
  PUBLIC_DIR = File.expand_path('public', __dir__)
  SECRET_FILE = File.join(__dir__, 'data', '.session_secret')
  COOKIE_NAME = 'js_school_session'
  SESSION_TTL_SECONDS = 12 * 3600

  MIME_TYPES = {
    '.html' => 'text/html; charset=utf-8',
    '.css'  => 'text/css; charset=utf-8',
    '.js'   => 'application/javascript; charset=utf-8',
    '.json' => 'application/json; charset=utf-8',
    '.svg'  => 'image/svg+xml',
    '.png'  => 'image/png',
    '.ico'  => 'image/x-icon'
  }.freeze

  module_function

  def session_secret
    @session_secret ||= begin
      FileUtils.mkdir_p(File.dirname(SECRET_FILE))
      if File.exist?(SECRET_FILE)
        File.read(SECRET_FILE).strip
      else
        secret = SecureRandom.hex(32)
        File.write(SECRET_FILE, secret)
        File.chmod(0o600, SECRET_FILE) rescue nil
        secret
      end
    end
  end

  def sign_token(raw_token)
    mac = OpenSSL::HMAC.hexdigest('SHA256', session_secret, raw_token)
    "#{raw_token}.#{mac}"
  end

  def verify_signed_token(cookie_val)
    return nil if cookie_val.nil? || cookie_val.empty?
    raw_token, mac = cookie_val.split('.', 2)
    return nil if raw_token.nil? || mac.nil?
    expected = OpenSSL::HMAC.hexdigest('SHA256', session_secret, raw_token)
    return nil unless JustSayDB.secure_compare(mac, expected)
    raw_token
  end

  def token_digest(raw_token)
    Digest::SHA256.hexdigest(raw_token)
  end

  def json_response(res, status, payload)
    res.status = status
    res['Content-Type'] = 'application/json; charset=utf-8'
    res['Cache-Control'] = 'no-store'
    apply_security_headers(res)
    res.body = JSON.generate(payload)
  end

  def apply_security_headers(res)
    res['X-Content-Type-Options'] = 'nosniff'
    res['X-Frame-Options'] = 'DENY'
    res['Referrer-Policy'] = 'strict-origin-when-cross-origin'
  end

  def parse_json_body(req)
    return {} if req.body.nil? || req.body.strip.empty?
    JSON.parse(req.body)
  rescue JSON::ParserError
    nil
  end

  def extract_cookie(req, name)
    cookie = req.cookies.find { |c| c.name == name }
    cookie ? cookie.value : nil
  end

  def current_session_user(req)
    signed = extract_cookie(req, COOKIE_NAME)
    raw_token = verify_signed_token(signed)
    return nil unless raw_token

    digest = token_digest(raw_token)
    row = JustSayDB.query_one(
      <<~SQL,
        SELECT s.id AS session_id, s.expires_at,
               u.id, u.school_id, u.branch_id, u.assigned_class_id, u.username, u.full_name, u.email, u.phone,
               u.subject_specialty, u.qualification, u.experience_years, u.role, u.is_active,
               sc.school_code, sc.name AS school_name, sc.city AS school_city, sc.district AS school_district,
               sc.board AS school_board, sc.status AS school_status, sc.subscription_plan,
               br.name AS branch_name, br.branch_code
        FROM sessions s
        JOIN users u ON u.id = s.user_id
        LEFT JOIN schools sc ON sc.id = u.school_id
        LEFT JOIN school_branches br ON br.id = u.branch_id
        WHERE s.token_hash = ?
          AND datetime(s.expires_at) > datetime('now')
      SQL
      [digest]
    )
    return nil unless row
    return nil unless row['is_active'].to_i == 1
    if row['role'] != 'super_admin' && row['school_status'] != 'active'
      return nil
    end
    row
  end

  def log_audit(school_id, user, action, details)
    actor = user ? "#{user['username']} (#{user['role']})" : 'system'
    uid = user ? user['id'] : nil
    JustSayDB.execute(
      "INSERT INTO audit_logs (school_id, user_id, actor_label, action, details) VALUES (?, ?, ?, ?, ?)",
      [school_id, uid, actor, action, details.to_s]
    )
  end

  def sanitize_user(u)
    return nil unless u
    {
      id: u['id'],
      school_id: u['school_id'],
      branch_id: u['branch_id'],
      branch_name: u['branch_name'],
      branch_code: u['branch_code'],
      assigned_class_id: u['assigned_class_id'],
      school_code: u['school_code'],
      school_name: u['school_name'],
      school_city: u['school_city'],
      school_district: u['school_district'],
      school_board: u['school_board'],
      subscription_plan: u['subscription_plan'],
      username: u['username'],
      full_name: u['full_name'],
      email: u['email'],
      phone: u['phone'],
      subject_specialty: u['subject_specialty'],
      qualification: u['qualification'],
      experience_years: u['experience_years'],
      role: u['role']
    }
  end

  def handle_request(req, res)
    path = req.path
    method = req.request_method

    if path.start_with?('/api/')
      handle_api(req, res, method, path)
    else
      serve_static(req, res, path)
    end
  rescue => e
    warn "[ERROR] #{e.class}: #{e.message}\n#{e.backtrace.first(5).join("\n")}"
    json_response(res, 500, { error: 'Internal server error' })
  end

  def serve_static(req, res, path)
    clean = path == '/' ? '/index.html' : path
    clean = clean.split('?').first
    target = File.expand_path(File.join(PUBLIC_DIR, clean))
    unless target.start_with?(PUBLIC_DIR) && File.file?(target)
      # SPA fallback
      target = File.join(PUBLIC_DIR, 'index.html')
    end

    if File.file?(target)
      ext = File.extname(target).downcase
      res.status = 200
      res['Content-Type'] = MIME_TYPES[ext] || 'application/octet-stream'
      apply_security_headers(res)
      res.body = File.binread(target)
    else
      res.status = 404
      res.body = 'Not found'
    end
  end

  def require_auth(req, res, allowed_roles = nil)
    user = current_session_user(req)
    unless user
      json_response(res, 401, { error: 'Authentication required. Please sign in.' })
      return nil
    end
    if allowed_roles && !allowed_roles.include?(user['role'])
      json_response(res, 403, { error: 'Forbidden: insufficient permissions for this action.' })
      return nil
    end
    user
  end

  def handle_api(req, res, method, path)
    # Health
    if method == 'GET' && path == '/api/health'
      return json_response(res, 200, { ok: true, service: 'just-say.in School PMS', time: Time.now.iso8601 })
    end

    # Auth: Login
    if method == 'POST' && path == '/api/auth/login'
      return handle_login(req, res)
    end

    # Auth: Logout
    if method == 'POST' && path == '/api/auth/logout'
      signed = extract_cookie(req, COOKIE_NAME)
      raw_token = verify_signed_token(signed)
      if raw_token
        JustSayDB.execute("DELETE FROM sessions WHERE token_hash = ?", [token_digest(raw_token)])
      end
      res['Set-Cookie'] = "#{COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0"
      return json_response(res, 200, { ok: true })
    end

    # Auth: Me
    if method == 'GET' && path == '/api/auth/me'
      user = current_session_user(req)
      return json_response(res, 401, { error: 'Not authenticated' }) unless user
      return json_response(res, 200, { user: sanitize_user(user) })
    end

    # Auth: Change password
    if method == 'POST' && path == '/api/auth/change-password'
      user = require_auth(req, res)
      return unless user
      body = parse_json_body(req)
      return json_response(res, 400, { error: 'Invalid JSON' }) unless body

      current_pw = body['current_password'].to_s
      new_pw = body['new_password'].to_s
      return json_response(res, 400, { error: 'New password must be at least 8 characters.' }) if new_pw.length < 8

      db_user = JustSayDB.query_one("SELECT id, password_hash FROM users WHERE id = ?", [user['id']])
      unless JustSayDB.verify_password(current_pw, db_user['password_hash'])
        return json_response(res, 400, { error: 'Current password is incorrect.' })
      end

      JustSayDB.execute("UPDATE users SET password_hash = ? WHERE id = ?", [JustSayDB.hash_password(new_pw), user['id']])
      log_audit(user['school_id'], user, 'PASSWORD_CHANGED', "User #{user['username']} updated their password")
      return json_response(res, 200, { ok: true, message: 'Password updated successfully.' })
    end

    # ==================== SUPER ADMIN ROUTES ====================
    if path.start_with?('/api/admin/')
      user = require_auth(req, res, ['super_admin'])
      return unless user
      return handle_admin_routes(req, res, method, path, user)
    end

    # Public Shared Result Link (Parents)
    if method == 'GET' && path =~ %r{\A/api/public/result/([a-f0-9]+)\z}
      token = Regexp.last_match(1)
      sr = JustSayDB.query_one("SELECT * FROM shared_results WHERE share_token = ?", [token])
      return json_response(res, 404, { error: 'Shared result link not found.' }) unless sr
      student = JustSayDB.query_one("SELECT * FROM students WHERE id = ? AND school_id = ?", [sr['student_id'], sr['school_id']])
      return json_response(res, 404, { error: 'Student not found.' }) unless student
      school = JustSayDB.query_one("SELECT school_code, name, city, district, board, address, principal_name FROM schools WHERE id = ?", [sr['school_id']])
      marks = JustSayDB.query("SELECT * FROM student_marks WHERE student_id = ? AND school_id = ? ORDER BY semester ASC, subject ASC", [sr['student_id'], sr['school_id']])
      activities = JustSayDB.query("SELECT * FROM student_activities WHERE student_id = ? AND school_id = ? ORDER BY id DESC", [sr['student_id'], sr['school_id']])
      feedback = JustSayDB.query("SELECT * FROM student_feedback WHERE student_id = ? AND school_id = ? ORDER BY id DESC", [sr['student_id'], sr['school_id']])
      return json_response(res, 200, {
        school: school,
        student: student,
        marks: marks,
        activities: activities,
        feedback: feedback,
        results: compute_student_results(marks)
      })
    end

    # ==================== SCHOOL MANAGEMENT ROUTES ====================
    if path.start_with?('/api/school/')
      user = require_auth(req, res, %w[school_admin facility_manager class_teacher subject_teacher property_head])
      return unless user
      return handle_school_routes(req, res, method, path, user)
    end

    json_response(res, 404, { error: 'API endpoint not found' })
  end

  def handle_login(req, res)
    body = parse_json_body(req)
    return json_response(res, 400, { error: 'Invalid JSON payload' }) unless body

    mode = body['mode'].to_s.strip
    username = body['username'].to_s.strip.downcase
    password = body['password'].to_s
    school_code = body['school_code'].to_s.strip.upcase

    if username.empty? || password.empty?
      return json_response(res, 400, { error: 'Username and password are required.' })
    end

    if mode == 'super_admin'
      user = JustSayDB.query_one(
        "SELECT * FROM users WHERE school_id IS NULL AND LOWER(username) = ? AND role = 'super_admin'",
        [username]
      )
    else
      if school_code.empty?
        return json_response(res, 400, { error: 'School ID (e.g. KAN-GVS-001) is required for school login.' })
      end
      user = JustSayDB.query_one(
        <<~SQL,
          SELECT u.*, sc.school_code, sc.name AS school_name, sc.city AS school_city,
                 sc.district AS school_district, sc.board AS school_board,
                 sc.status AS school_status, sc.subscription_plan
          FROM users u
          JOIN schools sc ON sc.id = u.school_id
          WHERE UPPER(sc.school_code) = ? AND LOWER(u.username) = ?
        SQL
        [school_code, username]
      )
    end

    unless user
      return json_response(res, 401, { error: 'Invalid credentials or School ID.' })
    end

    if user['is_active'].to_i != 1
      return json_response(res, 403, { error: 'This user account is deactivated. Contact your administrator.' })
    end

    if user['role'] != 'super_admin' && user['school_status'] != 'active'
      return json_response(res, 403, { error: 'This School ID is currently suspended by Just-Say.in Admin.' })
    end

    # Check brute-force lock
    if user['locked_until'] && !user['locked_until'].empty?
      lock_check = JustSayDB.query_one("SELECT datetime(?) > datetime('now') AS locked", [user['locked_until']])
      if lock_check && lock_check['locked'].to_i == 1
        return json_response(res, 429, { error: 'Too many failed login attempts. Account locked for 5 minutes.' })
      end
    end

    unless JustSayDB.verify_password(password, user['password_hash'])
      attempts = user['failed_attempts'].to_i + 1
      if attempts >= 5
        JustSayDB.execute(
          "UPDATE users SET failed_attempts = ?, locked_until = datetime('now', '+5 minutes') WHERE id = ?",
          [attempts, user['id']]
        )
        return json_response(res, 429, { error: 'Account locked for 5 minutes due to 5 failed attempts.' })
      else
        JustSayDB.execute("UPDATE users SET failed_attempts = ? WHERE id = ?", [attempts, user['id']])
        return json_response(res, 401, { error: 'Invalid password.' })
      end
    end

    # Successful login: reset failed attempts, create session
    JustSayDB.execute(
      "UPDATE users SET failed_attempts = 0, locked_until = NULL, last_login_at = datetime('now') WHERE id = ?",
      [user['id']]
    )

    raw_token = SecureRandom.hex(32)
    digest = token_digest(raw_token)
    JustSayDB.execute(
      "INSERT INTO sessions (token_hash, user_id, ip_address, user_agent, expires_at) VALUES (?, ?, ?, ?, datetime('now', '+12 hours'))",
      [digest, user['id'], req.peeraddr[3].to_s, req['User-Agent'].to_s[0, 200]]
    )

    log_audit(user['school_id'], user, 'LOGIN_SUCCESS', "Signed in from #{req.peeraddr[3]}")

    signed = sign_token(raw_token)
    res['Set-Cookie'] = "#{COOKIE_NAME}=#{signed}; Path=/; HttpOnly; SameSite=Lax; Max-Age=#{SESSION_TTL_SECONDS}"
    json_response(res, 200, { user: sanitize_user(user) })
  end

  def handle_admin_routes(req, res, method, path, user)
    if method == 'GET' && path == '/api/admin/overview'
      stats = {
        total_schools: JustSayDB.query_one("SELECT COUNT(*) AS c FROM schools")['c'],
        active_schools: JustSayDB.query_one("SELECT COUNT(*) AS c FROM schools WHERE status = 'active'")['c'],
        total_buildings: JustSayDB.query_one("SELECT COUNT(*) AS c FROM buildings")['c'],
        total_rooms: JustSayDB.query_one("SELECT COUNT(*) AS c FROM rooms")['c'],
        total_assets: JustSayDB.query_one("SELECT COALESCE(SUM(quantity), 0) AS c FROM assets")['c'],
        open_tickets: JustSayDB.query_one("SELECT COUNT(*) AS c FROM maintenance_tickets WHERE status IN ('Open', 'In Progress')")['c'],
        districts: JustSayDB.query("SELECT district, COUNT(*) AS school_count FROM schools GROUP BY district ORDER BY school_count DESC")
      }
      return json_response(res, 200, stats)
    end

    if method == 'GET' && path == '/api/admin/schools'
      schools = JustSayDB.query(
        <<~SQL
          SELECT s.*,
            (SELECT COUNT(*) FROM buildings b WHERE b.school_id = s.id) AS buildings_count,
            (SELECT COUNT(*) FROM rooms r WHERE r.school_id = s.id) AS rooms_count,
            (SELECT COUNT(*) FROM maintenance_tickets t WHERE t.school_id = s.id AND t.status IN ('Open', 'In Progress')) AS open_tickets_count,
            (SELECT username FROM users u WHERE u.school_id = s.id AND u.role = 'school_admin' ORDER BY u.id ASC LIMIT 1) AS primary_username
          FROM schools s
          ORDER BY s.created_at DESC
        SQL
      )
      return json_response(res, 200, { schools: schools })
    end

    if method == 'POST' && path == '/api/admin/schools'
      body = parse_json_body(req)
      return json_response(res, 400, { error: 'Invalid JSON' }) unless body

      name = body['name'].to_s.strip
      city = body['city'].to_s.strip
      district = body['district'].to_s.strip
      board = body['board'].to_s.strip
      school_code = body['school_code'].to_s.strip.upcase
      admin_username = body['admin_username'].to_s.strip.downcase
      admin_password = body['admin_password'].to_s
      admin_name = body['admin_name'].to_s.strip

      if name.empty? || city.empty? || admin_username.empty? || admin_password.length < 6
        return json_response(res, 400, { error: 'School name, city, admin username, and password (min 6 chars) are required.' })
      end

      if school_code.empty?
        prefix = city[0, 3].upcase.gsub(/[^A-Z]/, 'K')
        initials = name.split.map { |w| w[0] }.join.upcase.gsub(/[^A-Z]/, '')[0, 3]
        initials = 'SCH' if initials.empty?
        seq = format('%03d', JustSayDB.query_one("SELECT COUNT(*) + 1 AS n FROM schools")['n'].to_i)
        school_code = "#{prefix}-#{initials}-#{seq}"
      end

      existing = JustSayDB.query_one("SELECT id FROM schools WHERE UPPER(school_code) = ?", [school_code])
      if existing
        return json_response(res, 409, { error: "School ID #{school_code} already exists." })
      end

      JustSayDB.execute(
        <<~SQL,
          INSERT INTO schools (school_code, name, board, city, district, address, pincode, principal_name, contact_phone, contact_email, status, subscription_plan)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?)
        SQL
        [
          school_code,
          name,
          board.empty? ? 'CBSE' : board,
          city,
          district.empty? ? 'Kanpur Nagar' : district,
          body['address'].to_s.strip,
          body['pincode'].to_s.strip,
          admin_name.empty? ? body['principal_name'].to_s.strip : admin_name,
          body['contact_phone'].to_s.strip,
          body['contact_email'].to_s.strip,
          body['subscription_plan'].to_s.strip.empty? ? 'Campus Pro' : body['subscription_plan'].to_s.strip
        ]
      )

      created_school = JustSayDB.query_one("SELECT * FROM schools WHERE school_code = ?", [school_code])
      JustSayDB.execute(
        <<~SQL,
          INSERT INTO users (school_id, username, full_name, email, phone, role, password_hash)
          VALUES (?, ?, ?, ?, ?, 'school_admin', ?)
        SQL
        [
          created_school['id'],
          admin_username,
          admin_name.empty? ? "#{name} Admin" : admin_name,
          body['contact_email'].to_s.strip,
          body['contact_phone'].to_s.strip,
          JustSayDB.hash_password(admin_password)
        ]
      )

      log_audit(created_school['id'], user, 'SCHOOL_CREATED', "Created school #{school_code} (#{name}, #{city}) with admin user '#{admin_username}'")
      return json_response(res, 201, { school: created_school, credentials: { school_code: school_code, username: admin_username } })
    end

    if method == 'PATCH' && path =~ %r{\A/api/admin/schools/(\d+)\z}
      sid = Regexp.last_match(1).to_i
      school = JustSayDB.query_one("SELECT * FROM schools WHERE id = ?", [sid])
      return json_response(res, 404, { error: 'School not found' }) unless school

      body = parse_json_body(req)
      return json_response(res, 400, { error: 'Invalid JSON' }) unless body

      new_status = %w[active suspended].include?(body['status']) ? body['status'] : school['status']
      new_plan = body['subscription_plan'].to_s.strip
      new_plan = school['subscription_plan'] if new_plan.empty?
      new_name = body['name'].to_s.strip
      new_name = school['name'] if new_name.empty?

      JustSayDB.execute(
        "UPDATE schools SET name = ?, status = ?, subscription_plan = ? WHERE id = ?",
        [new_name, new_status, new_plan, sid]
      )
      log_audit(sid, user, 'SCHOOL_UPDATED', "Updated #{school['school_code']}: status=#{new_status}, plan=#{new_plan}")
      updated = JustSayDB.query_one("SELECT * FROM schools WHERE id = ?", [sid])
      return json_response(res, 200, { school: updated })
    end

    if method == 'POST' && path =~ %r{\A/api/admin/schools/(\d+)/reset-password\z}
      sid = Regexp.last_match(1).to_i
      school = JustSayDB.query_one("SELECT * FROM schools WHERE id = ?", [sid])
      return json_response(res, 404, { error: 'School not found' }) unless school

      body = parse_json_body(req)
      return json_response(res, 400, { error: 'Invalid JSON' }) unless body

      new_pw = body['new_password'].to_s
      return json_response(res, 400, { error: 'New password must be at least 6 characters.' }) if new_pw.length < 6

      admin_user = JustSayDB.query_one("SELECT id, username FROM users WHERE school_id = ? AND role = 'school_admin' ORDER BY id ASC LIMIT 1", [sid])
      return json_response(res, 404, { error: 'School admin user not found' }) unless admin_user

      JustSayDB.execute(
        "UPDATE users SET password_hash = ?, failed_attempts = 0, locked_until = NULL WHERE id = ?",
        [JustSayDB.hash_password(new_pw), admin_user['id']]
      )
      log_audit(sid, user, 'ADMIN_PASSWORD_RESET', "Reset password for #{school['school_code']} (#{admin_user['username']})")
      return json_response(res, 200, { ok: true, message: "Password reset for #{school['school_code']} (#{admin_user['username']})" })
    end

    if method == 'GET' && path == '/api/admin/audit-logs'
      logs = JustSayDB.query(
        <<~SQL
          SELECT a.*, s.school_code
          FROM audit_logs a
          LEFT JOIN schools s ON s.id = a.school_id
          ORDER BY a.id DESC
          LIMIT 60
        SQL
      )
      return json_response(res, 200, { logs: logs })
    end

    json_response(res, 404, { error: 'Admin endpoint not found' })
  end

  def grade_for_pct(pct)
    return 'A+' if pct >= 90
    return 'A'  if pct >= 80
    return 'B+' if pct >= 70
    return 'B'  if pct >= 60
    return 'C'  if pct >= 50
    return 'D'  if pct >= 35
    'F'
  end

  def compute_student_results(marks)
    by_sem = {}
    marks.each do |m|
      sem = m['semester']
      by_sem[sem] ||= { semester: sem, subjects: [], obtained: 0.0, max_marks: 0.0 }
      by_sem[sem][:subjects] << m
      by_sem[sem][:obtained] += m['marks_obtained'].to_f
      by_sem[sem][:max_marks] += m['max_marks'].to_f
    end
    semesters = by_sem.values.map do |s|
      pct = s[:max_marks] > 0 ? ((s[:obtained] / s[:max_marks]) * 100.0).round(2) : 0.0
      s.merge(percentage: pct, grade: grade_for_pct(pct), result_status: pct >= 35 ? 'PASS' : 'NEEDS IMPROVEMENT')
    end
    total_obt = semesters.sum { |s| s[:obtained] }
    total_max = semesters.sum { |s| s[:max_marks] }
    overall_pct = total_max > 0 ? ((total_obt / total_max) * 100.0).round(2) : 0.0
    {
      semesters: semesters,
      overall: {
        obtained: total_obt,
        max_marks: total_max,
        percentage: overall_pct,
        grade: grade_for_pct(overall_pct),
        result_status: total_max > 0 ? (overall_pct >= 35 ? 'PASS' : 'NEEDS IMPROVEMENT') : 'PENDING'
      }
    }
  end

  def teacher_assigned_class(user)
    return nil unless user['role'] == 'class_teacher' && user['assigned_class_id']
    JustSayDB.query_one("SELECT * FROM school_classes WHERE id = ? AND school_id = ?", [user['assigned_class_id'], user['school_id']])
  end

  def handle_school_routes(req, res, method, path, user)
    sid = user['school_id'].to_i

    if method == 'GET' && path == '/api/school/dashboard'
      data = {
        school: JustSayDB.query_one("SELECT * FROM schools WHERE id = ?", [sid]),
        kpis: {
          buildings: JustSayDB.query_one("SELECT COUNT(*) AS c FROM buildings WHERE school_id = ?", [sid])['c'],
          rooms: JustSayDB.query_one("SELECT COUNT(*) AS c FROM rooms WHERE school_id = ?", [sid])['c'],
          total_capacity: JustSayDB.query_one("SELECT COALESCE(SUM(capacity), 0) AS c FROM rooms WHERE school_id = ?", [sid])['c'],
          assets_qty: JustSayDB.query_one("SELECT COALESCE(SUM(quantity), 0) AS c FROM assets WHERE school_id = ?", [sid])['c'],
          assets_value_inr: JustSayDB.query_one("SELECT COALESCE(SUM(value_inr), 0) AS c FROM assets WHERE school_id = ?", [sid])['c'],
          open_tickets: JustSayDB.query_one("SELECT COUNT(*) AS c FROM maintenance_tickets WHERE school_id = ? AND status IN ('Open', 'In Progress')", [sid])['c'],
          urgent_tickets: JustSayDB.query_one("SELECT COUNT(*) AS c FROM maintenance_tickets WHERE school_id = ? AND priority IN ('High', 'Urgent') AND status IN ('Open', 'In Progress')", [sid])['c'],
          fire_alerts: JustSayDB.query_one("SELECT COUNT(*) AS c FROM buildings WHERE school_id = ? AND fire_safety_status != 'Compliant'", [sid])['c'],
          students: JustSayDB.query_one("SELECT COUNT(*) AS c FROM students WHERE school_id = ? AND status = 'Active'", [sid])['c'],
          pending_student_tasks: JustSayDB.query_one("SELECT COUNT(*) AS c FROM student_communications WHERE school_id = ? AND status IN ('Pending', 'Scheduled', 'In Progress')", [sid])['c']
        },
        room_conditions: JustSayDB.query("SELECT condition, COUNT(*) AS count FROM rooms WHERE school_id = ? GROUP BY condition", [sid]),
        recent_tickets: JustSayDB.query(
          <<~SQL,
            SELECT t.*, b.name AS building_name, r.room_number
            FROM maintenance_tickets t
            LEFT JOIN buildings b ON b.id = t.building_id
            LEFT JOIN rooms r ON r.id = t.room_id
            WHERE t.school_id = ?
            ORDER BY t.id DESC LIMIT 6
          SQL
          [sid]
        )
      }
      return json_response(res, 200, data)
    end

    # School Profile
    if method == 'GET' && path == '/api/school/profile'
      return json_response(res, 200, { school: JustSayDB.query_one("SELECT * FROM schools WHERE id = ?", [sid]) })
    end

    if method == 'PATCH' && path == '/api/school/profile'
      return json_response(res, 403, { error: 'Only School Admin can edit school profile.' }) unless user['role'] == 'school_admin'
      body = parse_json_body(req)
      return json_response(res, 400, { error: 'Invalid JSON' }) unless body
      current = JustSayDB.query_one("SELECT * FROM schools WHERE id = ?", [sid])
      JustSayDB.execute(
        "UPDATE schools SET principal_name = ?, contact_phone = ?, contact_email = ?, address = ?, pincode = ? WHERE id = ?",
        [
          body['principal_name'] || current['principal_name'],
          body['contact_phone'] || current['contact_phone'],
          body['contact_email'] || current['contact_email'],
          body['address'] || current['address'],
          body['pincode'] || current['pincode'],
          sid
        ]
      )
      log_audit(sid, user, 'PROFILE_UPDATED', 'Updated school contact and address details')
      return json_response(res, 200, { school: JustSayDB.query_one("SELECT * FROM schools WHERE id = ?", [sid]) })
    end

    # Staff (School Admin / Property Head)
    if method == 'GET' && path == '/api/school/staff'
      staff = JustSayDB.query(
        <<~SQL,
          SELECT u.id, u.username, u.full_name, u.email, u.phone, u.role, u.assigned_class_id, u.branch_id,
                 u.subject_specialty, u.qualification, u.experience_years, u.is_active, u.last_login_at, u.created_at,
                 c.class_name AS assigned_class_name, c.section AS assigned_section,
                 br.name AS branch_name
          FROM users u
          LEFT JOIN school_classes c ON c.id = u.assigned_class_id
          LEFT JOIN school_branches br ON br.id = u.branch_id
          WHERE u.school_id = ?
          ORDER BY u.id ASC
        SQL
        [sid]
      )
      return json_response(res, 200, { staff: staff })
    end

    if method == 'POST' && path == '/api/school/staff'
      return json_response(res, 403, { error: 'Only School Admin or Property Head can create staff accounts.' }) unless %w[school_admin property_head].include?(user['role'])
      body = parse_json_body(req)
      return json_response(res, 400, { error: 'Invalid JSON' }) unless body
      uname = body['username'].to_s.strip.downcase
      fname = body['full_name'].to_s.strip
      pw = body['password'].to_s
      role = %w[school_admin facility_manager class_teacher subject_teacher property_head].include?(body['role']) ? body['role'] : 'facility_manager'
      assigned_class_id = body['assigned_class_id'].to_i > 0 ? body['assigned_class_id'].to_i : nil
      branch_id = body['branch_id'].to_i > 0 ? body['branch_id'].to_i : user['branch_id']
      if role == 'class_teacher'
        return json_response(res, 400, { error: 'Please assign a class for the Class Teacher.' }) unless assigned_class_id
        valid_cls = JustSayDB.query_one("SELECT id FROM school_classes WHERE id = ? AND school_id = ?", [assigned_class_id, sid])
        return json_response(res, 400, { error: 'Invalid assigned class.' }) unless valid_cls
      else
        assigned_class_id = nil
      end
      if uname.empty? || fname.empty? || pw.length < 6
        return json_response(res, 400, { error: 'Username, full name, and password (min 6 chars) are required.' })
      end
      dup = JustSayDB.query_one("SELECT id FROM users WHERE school_id = ? AND LOWER(username) = ?", [sid, uname])
      return json_response(res, 409, { error: 'Username already exists in this school.' }) if dup

      JustSayDB.execute(
        "INSERT INTO users (school_id, branch_id, assigned_class_id, username, full_name, email, phone, subject_specialty, qualification, experience_years, role, password_hash) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        [
          sid, branch_id, assigned_class_id, uname, fname,
          body['email'].to_s.strip, body['phone'].to_s.strip,
          body['subject_specialty'].to_s.strip, body['qualification'].to_s.strip, body['experience_years'].to_i,
          role, JustSayDB.hash_password(pw)
        ]
      )
      if role == 'class_teacher' && assigned_class_id
        JustSayDB.execute(
          "UPDATE school_classes SET class_teacher_name = ?, class_teacher_phone = ?, class_teacher_email = ? WHERE id = ? AND school_id = ?",
          [fname, body['phone'].to_s.strip, body['email'].to_s.strip, assigned_class_id, sid]
        )
      end
      log_audit(sid, user, 'STAFF_CREATED', "Created #{role} user '#{uname}'")
      return json_response(res, 201, { ok: true })
    end

    if method == 'PATCH' && path =~ %r{\A/api/school/staff/(\d+)\z}
      return json_response(res, 403, { error: 'Only School Admin can manage staff accounts.' }) unless user['role'] == 'school_admin'
      target_id = Regexp.last_match(1).to_i
      return json_response(res, 400, { error: 'Cannot deactivate your own account.' }) if target_id == user['id'].to_i
      body = parse_json_body(req)
      return json_response(res, 400, { error: 'Invalid JSON' }) unless body
      active = body['is_active'].to_i == 1 ? 1 : 0
      JustSayDB.execute("UPDATE users SET is_active = ? WHERE id = ? AND school_id = ?", [active, target_id, sid])
      log_audit(sid, user, 'STAFF_STATUS_CHANGED', "Set user ##{target_id} is_active=#{active}")
      return json_response(res, 200, { ok: true })
    end

    # Buildings
    if method == 'GET' && path == '/api/school/buildings'
      rows = JustSayDB.query(
        <<~SQL,
          SELECT b.*, (SELECT COUNT(*) FROM rooms r WHERE r.building_id = b.id) AS room_count
          FROM buildings b WHERE b.school_id = ? ORDER BY b.id DESC
        SQL
        [sid]
      )
      return json_response(res, 200, { buildings: rows })
    end

    if method == 'POST' && path == '/api/school/buildings'
      body = parse_json_body(req)
      return json_response(res, 400, { error: 'Invalid JSON' }) unless body
      name = body['name'].to_s.strip
      return json_response(res, 400, { error: 'Building name is required.' }) if name.empty?
      fire_status = %w[Compliant Renewal\ Due Pending].include?(body['fire_safety_status']) ? body['fire_safety_status'] : 'Compliant'
      JustSayDB.execute(
        "INSERT INTO buildings (school_id, name, code, floors, area_sqft, built_year, fire_safety_status, notes) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        [sid, name, body['code'].to_s.strip.upcase, body['floors'].to_i, body['area_sqft'].to_i, body['built_year'].to_i.zero? ? nil : body['built_year'].to_i, fire_status, body['notes'].to_s.strip]
      )
      log_audit(sid, user, 'BUILDING_ADDED', "Added building #{name}")
      return json_response(res, 201, { ok: true })
    end

    if method == 'PATCH' && path =~ %r{\A/api/school/buildings/(\d+)\z}
      bid = Regexp.last_match(1).to_i
      body = parse_json_body(req)
      return json_response(res, 400, { error: 'Invalid JSON' }) unless body
      b = JustSayDB.query_one("SELECT * FROM buildings WHERE id = ? AND school_id = ?", [bid, sid])
      return json_response(res, 404, { error: 'Building not found' }) unless b
      fire_status = %w[Compliant Renewal\ Due Pending].include?(body['fire_safety_status']) ? body['fire_safety_status'] : b['fire_safety_status']
      JustSayDB.execute(
        "UPDATE buildings SET name = ?, code = ?, floors = ?, area_sqft = ?, fire_safety_status = ?, notes = ? WHERE id = ? AND school_id = ?",
        [body['name'] || b['name'], body['code'] || b['code'], (body['floors'] || b['floors']).to_i, (body['area_sqft'] || b['area_sqft']).to_i, fire_status, body['notes'] || b['notes'], bid, sid]
      )
      return json_response(res, 200, { ok: true })
    end

    if method == 'DELETE' && path =~ %r{\A/api/school/buildings/(\d+)\z}
      bid = Regexp.last_match(1).to_i
      JustSayDB.execute("DELETE FROM buildings WHERE id = ? AND school_id = ?", [bid, sid])
      log_audit(sid, user, 'BUILDING_DELETED', "Deleted building ##{bid}")
      return json_response(res, 200, { ok: true })
    end

    # Rooms
    if method == 'GET' && path == '/api/school/rooms'
      rows = JustSayDB.query(
        <<~SQL,
          SELECT r.*, b.name AS building_name, b.code AS building_code
          FROM rooms r
          JOIN buildings b ON b.id = r.building_id
          WHERE r.school_id = ?
          ORDER BY b.name ASC, r.room_number ASC
        SQL
        [sid]
      )
      return json_response(res, 200, { rooms: rows })
    end

    if method == 'POST' && path == '/api/school/rooms'
      body = parse_json_body(req)
      return json_response(res, 400, { error: 'Invalid JSON' }) unless body
      bid = body['building_id'].to_i
      b = JustSayDB.query_one("SELECT id FROM buildings WHERE id = ? AND school_id = ?", [bid, sid])
      return json_response(res, 400, { error: 'Valid building is required.' }) unless b
      rnum = body['room_number'].to_s.strip
      rname = body['name'].to_s.strip
      return json_response(res, 400, { error: 'Room number and name are required.' }) if rnum.empty? || rname.empty?

      cond = %w[Good Needs\ Repair Under\ Maintenance].include?(body['condition']) ? body['condition'] : 'Good'
      occ = %w[Allocated Available Reserved Closed].include?(body['occupancy_status']) ? body['occupancy_status'] : 'Allocated'
      JustSayDB.execute(
        "INSERT INTO rooms (school_id, building_id, room_number, name, room_type, floor, capacity, condition, occupancy_status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
        [sid, bid, rnum, rname, body['room_type'].to_s.empty? ? 'Classroom' : body['room_type'], body['floor'].to_i, body['capacity'].to_i, cond, occ]
      )
      return json_response(res, 201, { ok: true })
    end

    if method == 'PATCH' && path =~ %r{\A/api/school/rooms/(\d+)\z}
      rid = Regexp.last_match(1).to_i
      r = JustSayDB.query_one("SELECT * FROM rooms WHERE id = ? AND school_id = ?", [rid, sid])
      return json_response(res, 404, { error: 'Room not found' }) unless r
      body = parse_json_body(req)
      return json_response(res, 400, { error: 'Invalid JSON' }) unless body
      cond = %w[Good Needs\ Repair Under\ Maintenance].include?(body['condition']) ? body['condition'] : r['condition']
      occ = %w[Allocated Available Reserved Closed].include?(body['occupancy_status']) ? body['occupancy_status'] : r['occupancy_status']
      JustSayDB.execute(
        "UPDATE rooms SET name = ?, room_type = ?, capacity = ?, condition = ?, occupancy_status = ? WHERE id = ? AND school_id = ?",
        [body['name'] || r['name'], body['room_type'] || r['room_type'], (body['capacity'] || r['capacity']).to_i, cond, occ, rid, sid]
      )
      return json_response(res, 200, { ok: true })
    end

    if method == 'DELETE' && path =~ %r{\A/api/school/rooms/(\d+)\z}
      rid = Regexp.last_match(1).to_i
      JustSayDB.execute("DELETE FROM rooms WHERE id = ? AND school_id = ?", [rid, sid])
      return json_response(res, 200, { ok: true })
    end

    # Assets
    if method == 'GET' && path == '/api/school/assets'
      rows = JustSayDB.query(
        <<~SQL,
          SELECT a.*, r.room_number, r.name AS room_name
          FROM assets a
          LEFT JOIN rooms r ON r.id = a.room_id
          WHERE a.school_id = ?
          ORDER BY a.id DESC
        SQL
        [sid]
      )
      return json_response(res, 200, { assets: rows })
    end

    if method == 'POST' && path == '/api/school/assets'
      body = parse_json_body(req)
      return json_response(res, 400, { error: 'Invalid JSON' }) unless body
      tag = body['asset_tag'].to_s.strip.upcase
      name = body['name'].to_s.strip
      return json_response(res, 400, { error: 'Asset tag and name are required.' }) if tag.empty? || name.empty?

      room_id = body['room_id'].to_i > 0 ? body['room_id'].to_i : nil
      if room_id
        valid_room = JustSayDB.query_one("SELECT id FROM rooms WHERE id = ? AND school_id = ?", [room_id, sid])
        room_id = nil unless valid_room
      end
      cond = %w[Good Fair Needs\ Repair Condemned].include?(body['condition']) ? body['condition'] : 'Good'
      JustSayDB.execute(
        "INSERT INTO assets (school_id, room_id, asset_tag, name, category, quantity, purchase_date, warranty_until, value_inr, condition, notes) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        [sid, room_id, tag, name, body['category'] || 'Furniture', [body['quantity'].to_i, 1].max, body['purchase_date'].to_s, body['warranty_until'].to_s, body['value_inr'].to_f, cond, body['notes'].to_s]
      )
      return json_response(res, 201, { ok: true })
    end

    if method == 'PATCH' && path =~ %r{\A/api/school/assets/(\d+)\z}
      aid = Regexp.last_match(1).to_i
      a = JustSayDB.query_one("SELECT * FROM assets WHERE id = ? AND school_id = ?", [aid, sid])
      return json_response(res, 404, { error: 'Asset not found' }) unless a
      body = parse_json_body(req)
      return json_response(res, 400, { error: 'Invalid JSON' }) unless body
      cond = %w[Good Fair Needs\ Repair Condemned].include?(body['condition']) ? body['condition'] : a['condition']
      JustSayDB.execute(
        "UPDATE assets SET condition = ?, quantity = ?, notes = ? WHERE id = ? AND school_id = ?",
        [cond, (body['quantity'] || a['quantity']).to_i, body['notes'] || a['notes'], aid, sid]
      )
      return json_response(res, 200, { ok: true })
    end

    if method == 'DELETE' && path =~ %r{\A/api/school/assets/(\d+)\z}
      aid = Regexp.last_match(1).to_i
      JustSayDB.execute("DELETE FROM assets WHERE id = ? AND school_id = ?", [aid, sid])
      return json_response(res, 200, { ok: true })
    end

    # Vendors
    if method == 'GET' && path == '/api/school/vendors'
      rows = JustSayDB.query("SELECT * FROM vendors WHERE school_id = ? ORDER BY id DESC", [sid])
      return json_response(res, 200, { vendors: rows })
    end

    if method == 'POST' && path == '/api/school/vendors'
      body = parse_json_body(req)
      return json_response(res, 400, { error: 'Invalid JSON' }) unless body
      name = body['name'].to_s.strip
      return json_response(res, 400, { error: 'Vendor name is required.' }) if name.empty?
      JustSayDB.execute(
        "INSERT INTO vendors (school_id, name, specialty, phone, city, rating, notes) VALUES (?, ?, ?, ?, ?, ?, ?)",
        [sid, name, body['specialty'] || 'General Maintenance', body['phone'].to_s, body['city'] || 'Kanpur', [[body['rating'].to_i, 1].max, 5].min, body['notes'].to_s]
      )
      return json_response(res, 201, { ok: true })
    end

    if method == 'DELETE' && path =~ %r{\A/api/school/vendors/(\d+)\z}
      vid = Regexp.last_match(1).to_i
      JustSayDB.execute("DELETE FROM vendors WHERE id = ? AND school_id = ?", [vid, sid])
      return json_response(res, 200, { ok: true })
    end

    # Maintenance Tickets (including Classroom Update Requests & Budget Finalization)
    if method == 'GET' && path == '/api/school/tickets'
      if %w[class_teacher subject_teacher].include?(user['role'])
        rows = JustSayDB.query(
          <<~SQL,
            SELECT t.*, b.name AS building_name, r.room_number, v.name AS vendor_name, c.class_name, c.section
            FROM maintenance_tickets t
            LEFT JOIN buildings b ON b.id = t.building_id
            LEFT JOIN rooms r ON r.id = t.room_id
            LEFT JOIN vendors v ON v.id = t.vendor_id
            LEFT JOIN school_classes c ON c.id = t.class_id
            WHERE t.school_id = ? AND t.raised_by_user_id = ?
            ORDER BY t.id DESC
          SQL
          [sid, user['id']]
        )
      else
        rows = JustSayDB.query(
          <<~SQL,
            SELECT t.*, b.name AS building_name, r.room_number, v.name AS vendor_name, c.class_name, c.section
            FROM maintenance_tickets t
            LEFT JOIN buildings b ON b.id = t.building_id
            LEFT JOIN rooms r ON r.id = t.room_id
            LEFT JOIN vendors v ON v.id = t.vendor_id
            LEFT JOIN school_classes c ON c.id = t.class_id
            WHERE t.school_id = ?
            ORDER BY t.id DESC
          SQL
          [sid]
        )
      end
      return json_response(res, 200, { tickets: rows })
    end

    if method == 'POST' && path == '/api/school/tickets'
      body = parse_json_body(req)
      return json_response(res, 400, { error: 'Invalid JSON' }) unless body
      title = body['title'].to_s.strip
      return json_response(res, 400, { error: 'Ticket title is required.' }) if title.empty?

      bid = body['building_id'].to_i > 0 ? body['building_id'].to_i : nil
      rid = body['room_id'].to_i > 0 ? body['room_id'].to_i : nil
      vid = body['vendor_id'].to_i > 0 ? body['vendor_id'].to_i : nil
      cid = body['class_id'].to_i > 0 ? body['class_id'].to_i : user['assigned_class_id']
      prio = %w[Low Medium High Urgent].include?(body['priority']) ? body['priority'] : 'Medium'
      JustSayDB.execute(
        <<~SQL,
          INSERT INTO maintenance_tickets (school_id, building_id, room_id, vendor_id, class_id, raised_by_user_id, title, category, priority, status, estimated_cost_inr, budget_status, reported_by, description, due_date)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'Open', ?, 'Pending Budget', ?, ?, ?)
        SQL
        [sid, bid, rid, vid, cid, user['id'], title, body['category'] || 'Classroom Update', prio, body['estimated_cost_inr'].to_f, body['reported_by'] || user['full_name'], body['description'].to_s, body['due_date'].to_s]
      )
      log_audit(sid, user, 'TICKET_CREATED', "Logged ticket: #{title} (#{prio}, Est ₹#{body['estimated_cost_inr'].to_f})")
      return json_response(res, 201, { ok: true })
    end

    if method == 'PATCH' && path =~ %r{\A/api/school/tickets/(\d+)\z}
      tid = Regexp.last_match(1).to_i
      t = JustSayDB.query_one("SELECT * FROM maintenance_tickets WHERE id = ? AND school_id = ?", [tid, sid])
      return json_response(res, 404, { error: 'Ticket not found' }) unless t
      body = parse_json_body(req)
      return json_response(res, 400, { error: 'Invalid JSON' }) unless body

      status = %w[Open In\ Progress Resolved Closed].include?(body['status']) ? body['status'] : t['status']
      prio = %w[Low Medium High Urgent].include?(body['priority']) ? body['priority'] : t['priority']
      actual_cost = body.key?('actual_cost_inr') ? body['actual_cost_inr'].to_f : t['actual_cost_inr'].to_f
      approved_budget = body.key?('approved_budget_inr') ? body['approved_budget_inr'].to_f : t['approved_budget_inr'].to_f
      budget_status = %w[Pending\ Budget Budget\ Finalized Rejected Completed].include?(body['budget_status']) ? body['budget_status'] : t['budget_status']
      JustSayDB.execute(
        "UPDATE maintenance_tickets SET status = ?, priority = ?, actual_cost_inr = ?, approved_budget_inr = ?, budget_status = ?, updated_at = datetime('now') WHERE id = ? AND school_id = ?",
        [status, prio, actual_cost, approved_budget, budget_status, tid, sid]
      )
      log_audit(sid, user, 'TICKET_UPDATED', "Ticket ##{tid}: status=#{status}, budget=#{budget_status} (₹#{approved_budget})")
      return json_response(res, 200, { ok: true })
    end

    if method == 'DELETE' && path =~ %r{\A/api/school/tickets/(\d+)\z}
      tid = Regexp.last_match(1).to_i
      JustSayDB.execute("DELETE FROM maintenance_tickets WHERE id = ? AND school_id = ?", [tid, sid])
      return json_response(res, 200, { ok: true })
    end

    if method == 'GET' && path == '/api/school/audit-logs'
      logs = JustSayDB.query("SELECT * FROM audit_logs WHERE school_id = ? ORDER BY id DESC LIMIT 40", [sid])
      return json_response(res, 200, { logs: logs })
    end

    # ==================== STUDENTS, FAMILY & COMMUNICATIONS ====================
    if method == 'GET' && path == '/api/school/students'
      tc = teacher_assigned_class(user)
      if tc
        students = JustSayDB.query(
          <<~SQL,
            SELECT st.*,
              (SELECT COUNT(*) FROM student_communications sc WHERE sc.student_id = st.id AND sc.status IN ('Pending', 'Scheduled', 'In Progress')) AS open_items_count,
              (SELECT COUNT(*) FROM student_communications sc WHERE sc.student_id = st.id) AS total_items_count
            FROM students st
            WHERE st.school_id = ? AND st.class_name = ? AND st.section = ?
            ORDER BY CAST(st.roll_number AS INTEGER) ASC, st.full_name ASC
          SQL
          [sid, tc['class_name'], tc['section']]
        )
      else
        students = JustSayDB.query(
          <<~SQL,
            SELECT st.*,
              (SELECT COUNT(*) FROM student_communications sc WHERE sc.student_id = st.id AND sc.status IN ('Pending', 'Scheduled', 'In Progress')) AS open_items_count,
              (SELECT COUNT(*) FROM student_communications sc WHERE sc.student_id = st.id) AS total_items_count
            FROM students st
            WHERE st.school_id = ?
            ORDER BY st.class_name ASC, st.section ASC, st.full_name ASC
          SQL
          [sid]
        )
      end
      return json_response(res, 200, { students: students })
    end

    if method == 'POST' && path == '/api/school/students'
      body = parse_json_body(req)
      return json_response(res, 400, { error: 'Invalid JSON' }) unless body
      adm = body['admission_no'].to_s.strip.upcase
      fname = body['full_name'].to_s.strip
      return json_response(res, 400, { error: 'Admission number and student full name are required.' }) if adm.empty? || fname.empty?

      dup = JustSayDB.query_one("SELECT id FROM students WHERE school_id = ? AND UPPER(admission_no) = ?", [sid, adm])
      return json_response(res, 409, { error: "Admission No #{adm} already exists." }) if dup

      tc = teacher_assigned_class(user)
      cls_name = tc ? tc['class_name'] : (body['class_name'].to_s.strip.empty? ? 'Class X' : body['class_name'].to_s.strip)
      sec_name = tc ? tc['section'] : (body['section'].to_s.strip.empty? ? 'A' : body['section'].to_s.strip.upcase)

      status = %w[Active Alumni Transferred].include?(body['status']) ? body['status'] : 'Active'
      JustSayDB.execute(
        <<~SQL,
          INSERT INTO students (
            school_id, admission_no, full_name, class_name, section, roll_number, dob, gender, blood_group, address,
            father_name, father_phone, father_occupation, mother_name, mother_phone, mother_occupation,
            guardian_name, guardian_phone, guardian_relation, family_email, emergency_contact, status
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        SQL
        [
          sid, adm, fname,
          cls_name,
          sec_name,
          body['roll_number'].to_s.strip,
          body['dob'].to_s.strip,
          body['gender'].to_s.strip.empty? ? 'Male' : body['gender'].to_s.strip,
          body['blood_group'].to_s.strip,
          body['address'].to_s.strip,
          body['father_name'].to_s.strip,
          body['father_phone'].to_s.strip,
          body['father_occupation'].to_s.strip,
          body['mother_name'].to_s.strip,
          body['mother_phone'].to_s.strip,
          body['mother_occupation'].to_s.strip,
          body['guardian_name'].to_s.strip,
          body['guardian_phone'].to_s.strip,
          body['guardian_relation'].to_s.strip,
          body['family_email'].to_s.strip,
          body['emergency_contact'].to_s.strip,
          status
        ]
      )
      log_audit(sid, user, 'STUDENT_ADDED', "Registered student #{fname} (#{adm})")
      return json_response(res, 201, { ok: true })
    end

    if method == 'GET' && path =~ %r{\A/api/school/students/(\d+)\z}
      st_id = Regexp.last_match(1).to_i
      student = JustSayDB.query_one("SELECT * FROM students WHERE id = ? AND school_id = ?", [st_id, sid])
      return json_response(res, 404, { error: 'Student not found' }) unless student
      tc = teacher_assigned_class(user)
      if tc && (student['class_name'] != tc['class_name'] || student['section'] != tc['section'])
        return json_response(res, 403, { error: 'Forbidden: student is not in your assigned class.' })
      end
      comms = JustSayDB.query(
        "SELECT * FROM student_communications WHERE student_id = ? AND school_id = ? ORDER BY id DESC",
        [st_id, sid]
      )
      feedback = JustSayDB.query(
        "SELECT * FROM student_feedback WHERE student_id = ? AND school_id = ? ORDER BY id DESC",
        [st_id, sid]
      )
      marks = JustSayDB.query(
        "SELECT * FROM student_marks WHERE student_id = ? AND school_id = ? ORDER BY semester ASC, subject ASC",
        [st_id, sid]
      )
      activities = JustSayDB.query(
        "SELECT * FROM student_activities WHERE student_id = ? AND school_id = ? ORDER BY id DESC",
        [st_id, sid]
      )
      res_calc = compute_student_results(marks)
      activity_pts = activities.sum { |a| a['score_points'].to_f }
      perf_score = (res_calc[:overall][:percentage] + [activity_pts * 0.25, 15.0].min).round(2)
      return json_response(res, 200, {
        student: student,
        communications: comms,
        feedback: feedback,
        marks: marks,
        activities: activities,
        results: res_calc,
        performance_score: perf_score,
        activity_points: activity_pts
      })
    end

    if method == 'PATCH' && path =~ %r{\A/api/school/students/(\d+)\z}
      st_id = Regexp.last_match(1).to_i
      st = JustSayDB.query_one("SELECT * FROM students WHERE id = ? AND school_id = ?", [st_id, sid])
      return json_response(res, 404, { error: 'Student not found' }) unless st
      body = parse_json_body(req)
      return json_response(res, 400, { error: 'Invalid JSON' }) unless body
      status = %w[Active Alumni Transferred].include?(body['status']) ? body['status'] : st['status']

      JustSayDB.execute(
        <<~SQL,
          UPDATE students SET
            full_name = ?, class_name = ?, section = ?, roll_number = ?, dob = ?, gender = ?, blood_group = ?, address = ?,
            father_name = ?, father_phone = ?, father_occupation = ?,
            mother_name = ?, mother_phone = ?, mother_occupation = ?,
            guardian_name = ?, guardian_phone = ?, guardian_relation = ?,
            family_email = ?, emergency_contact = ?, status = ?, photo_data = ?
          WHERE id = ? AND school_id = ?
        SQL
        [
          body['full_name'] || st['full_name'],
          body['class_name'] || st['class_name'],
          body['section'] || st['section'],
          body.key?('roll_number') ? body['roll_number'].to_s : st['roll_number'],
          body.key?('dob') ? body['dob'].to_s : st['dob'],
          body['gender'] || st['gender'],
          body.key?('blood_group') ? body['blood_group'].to_s : st['blood_group'],
          body.key?('address') ? body['address'].to_s : st['address'],
          body.key?('father_name') ? body['father_name'].to_s : st['father_name'],
          body.key?('father_phone') ? body['father_phone'].to_s : st['father_phone'],
          body.key?('father_occupation') ? body['father_occupation'].to_s : st['father_occupation'],
          body.key?('mother_name') ? body['mother_name'].to_s : st['mother_name'],
          body.key?('mother_phone') ? body['mother_phone'].to_s : st['mother_phone'],
          body.key?('mother_occupation') ? body['mother_occupation'].to_s : st['mother_occupation'],
          body.key?('guardian_name') ? body['guardian_name'].to_s : st['guardian_name'],
          body.key?('guardian_phone') ? body['guardian_phone'].to_s : st['guardian_phone'],
          body.key?('guardian_relation') ? body['guardian_relation'].to_s : st['guardian_relation'],
          body.key?('family_email') ? body['family_email'].to_s : st['family_email'],
          body.key?('emergency_contact') ? body['emergency_contact'].to_s : st['emergency_contact'],
          status,
          body.key?('photo_data') ? body['photo_data'].to_s : st['photo_data'].to_s,
          st_id, sid
        ]
      )
      return json_response(res, 200, { ok: true })
    end

    if method == 'DELETE' && path =~ %r{\A/api/school/students/(\d+)\z}
      st_id = Regexp.last_match(1).to_i
      JustSayDB.execute("DELETE FROM students WHERE id = ? AND school_id = ?", [st_id, sid])
      return json_response(res, 200, { ok: true })
    end

    if method == 'POST' && path =~ %r{\A/api/school/students/(\d+)/communications\z}
      st_id = Regexp.last_match(1).to_i
      st = JustSayDB.query_one("SELECT id, full_name, admission_no FROM students WHERE id = ? AND school_id = ?", [st_id, sid])
      return json_response(res, 404, { error: 'Student not found' }) unless st
      body = parse_json_body(req)
      return json_response(res, 400, { error: 'Invalid JSON' }) unless body

      title = body['title'].to_s.strip
      return json_response(res, 400, { error: 'Title is required.' }) if title.empty?

      item_type = %w[PTM School\ Event Complaint Task Notice].include?(body['item_type']) ? body['item_type'] : 'PTM'
      priority = %w[Low Medium High Urgent].include?(body['priority']) ? body['priority'] : 'Medium'
      status = %w[Pending Scheduled In\ Progress Completed Resolved].include?(body['status']) ? body['status'] : (item_type == 'PTM' ? 'Scheduled' : 'Pending')

      JustSayDB.execute(
        <<~SQL,
          INSERT INTO student_communications (school_id, student_id, item_type, title, description, scheduled_date, priority, status, assigned_by, parent_response)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        SQL
        [sid, st_id, item_type, title, body['description'].to_s.strip, body['scheduled_date'].to_s.strip, priority, status, user['full_name'], body['parent_response'].to_s.strip]
      )
      log_audit(sid, user, 'STUDENT_COMM_ASSIGNED', "Assigned #{item_type} '#{title}' to #{st['full_name']} (#{st['admission_no']})")
      return json_response(res, 201, { ok: true })
    end

    if method == 'PATCH' && path =~ %r{\A/api/school/communications/(\d+)\z}
      cid = Regexp.last_match(1).to_i
      c = JustSayDB.query_one("SELECT * FROM student_communications WHERE id = ? AND school_id = ?", [cid, sid])
      return json_response(res, 404, { error: 'Communication record not found' }) unless c
      body = parse_json_body(req)
      return json_response(res, 400, { error: 'Invalid JSON' }) unless body

      status = %w[Pending Scheduled In\ Progress Completed Resolved].include?(body['status']) ? body['status'] : c['status']
      parent_resp = body.key?('parent_response') ? body['parent_response'].to_s : c['parent_response']
      JustSayDB.execute(
        "UPDATE student_communications SET status = ?, parent_response = ?, updated_at = datetime('now') WHERE id = ? AND school_id = ?",
        [status, parent_resp, cid, sid]
      )
      return json_response(res, 200, { ok: true })
    end

    if method == 'DELETE' && path =~ %r{\A/api/school/communications/(\d+)\z}
      cid = Regexp.last_match(1).to_i
      JustSayDB.execute("DELETE FROM student_communications WHERE id = ? AND school_id = ?", [cid, sid])
      return json_response(res, 200, { ok: true })
    end

    # ==================== CLASSES, CLASS TEACHERS & 1-CLICK NOTIFY ====================
    if method == 'GET' && path == '/api/school/classes'
      # Ensure any class/section from students exists in school_classes
      JustSayDB.execute(
        <<~SQL,
          INSERT OR IGNORE INTO school_classes (school_id, class_name, section)
          SELECT DISTINCT school_id, class_name, section FROM students WHERE school_id = ?
        SQL
        [sid]
      )
      tc = teacher_assigned_class(user)
      if tc
        classes = JustSayDB.query(
          <<~SQL,
            SELECT c.*,
              (SELECT COUNT(*) FROM students st WHERE st.school_id = c.school_id AND st.class_name = c.class_name AND st.section = c.section AND st.status = 'Active') AS student_count,
              (SELECT COUNT(*) FROM student_communications sc
                JOIN students st ON st.id = sc.student_id
                WHERE st.school_id = c.school_id AND st.class_name = c.class_name AND st.section = c.section
                  AND sc.status IN ('Pending', 'Scheduled', 'In Progress')) AS active_comms_count
            FROM school_classes c
            WHERE c.school_id = ? AND c.id = ?
          SQL
          [sid, tc['id']]
        )
      else
        classes = JustSayDB.query(
          <<~SQL,
            SELECT c.*,
              (SELECT COUNT(*) FROM students st WHERE st.school_id = c.school_id AND st.class_name = c.class_name AND st.section = c.section AND st.status = 'Active') AS student_count,
              (SELECT COUNT(*) FROM student_communications sc
                JOIN students st ON st.id = sc.student_id
                WHERE st.school_id = c.school_id AND st.class_name = c.class_name AND st.section = c.section
                  AND sc.status IN ('Pending', 'Scheduled', 'In Progress')) AS active_comms_count
            FROM school_classes c
            WHERE c.school_id = ?
            ORDER BY c.class_name ASC, c.section ASC
          SQL
          [sid]
        )
      end
      return json_response(res, 200, { classes: classes })
    end

    if method == 'POST' && path == '/api/school/classes'
      body = parse_json_body(req)
      return json_response(res, 400, { error: 'Invalid JSON' }) unless body
      cname = body['class_name'].to_s.strip
      sec = body['section'].to_s.strip.upcase
      sec = 'A' if sec.empty?
      return json_response(res, 400, { error: 'Class name is required.' }) if cname.empty?

      dup = JustSayDB.query_one("SELECT id FROM school_classes WHERE school_id = ? AND LOWER(class_name) = LOWER(?) AND UPPER(section) = ?", [sid, cname, sec])
      return json_response(res, 409, { error: "#{cname} - #{sec} already exists." }) if dup

      JustSayDB.execute(
        "INSERT INTO school_classes (school_id, class_name, section, class_teacher_name, class_teacher_phone, class_teacher_email, room_number) VALUES (?, ?, ?, ?, ?, ?, ?)",
        [sid, cname, sec, body['class_teacher_name'].to_s.strip, body['class_teacher_phone'].to_s.strip, body['class_teacher_email'].to_s.strip, body['room_number'].to_s.strip]
      )
      log_audit(sid, user, 'CLASS_CREATED', "Created class #{cname} - #{sec} (Teacher: #{body['class_teacher_name']})")
      return json_response(res, 201, { ok: true })
    end

    if method == 'GET' && path =~ %r{\A/api/school/classes/(\d+)\z}
      cid = Regexp.last_match(1).to_i
      tc = teacher_assigned_class(user)
      return json_response(res, 403, { error: 'Forbidden: you can only view your assigned class.' }) if tc && tc['id'].to_i != cid
      cls = JustSayDB.query_one("SELECT * FROM school_classes WHERE id = ? AND school_id = ?", [cid, sid])
      return json_response(res, 404, { error: 'Class not found' }) unless cls

      students = JustSayDB.query(
        <<~SQL,
          SELECT st.*,
            (SELECT COUNT(*) FROM student_communications sc WHERE sc.student_id = st.id AND sc.status IN ('Pending', 'Scheduled', 'In Progress')) AS open_items_count,
            (SELECT COUNT(*) FROM student_communications sc WHERE sc.student_id = st.id) AS total_items_count
          FROM students st
          WHERE st.school_id = ? AND st.class_name = ? AND st.section = ?
          ORDER BY CAST(st.roll_number AS INTEGER) ASC, st.full_name ASC
        SQL
        [sid, cls['class_name'], cls['section']]
      )
      papers = JustSayDB.query(
        "SELECT * FROM class_papers WHERE class_id = ? AND school_id = ? ORDER BY id DESC",
        [cid, sid]
      )
      return json_response(res, 200, { school_class: cls, students: students, papers: papers })
    end

    if method == 'PATCH' && path =~ %r{\A/api/school/classes/(\d+)\z}
      cid = Regexp.last_match(1).to_i
      cls = JustSayDB.query_one("SELECT * FROM school_classes WHERE id = ? AND school_id = ?", [cid, sid])
      return json_response(res, 404, { error: 'Class not found' }) unless cls
      body = parse_json_body(req)
      return json_response(res, 400, { error: 'Invalid JSON' }) unless body

      JustSayDB.execute(
        "UPDATE school_classes SET class_teacher_name = ?, class_teacher_phone = ?, class_teacher_email = ?, room_number = ? WHERE id = ? AND school_id = ?",
        [
          body.key?('class_teacher_name') ? body['class_teacher_name'].to_s.strip : cls['class_teacher_name'],
          body.key?('class_teacher_phone') ? body['class_teacher_phone'].to_s.strip : cls['class_teacher_phone'],
          body.key?('class_teacher_email') ? body['class_teacher_email'].to_s.strip : cls['class_teacher_email'],
          body.key?('room_number') ? body['room_number'].to_s.strip : cls['room_number'],
          cid, sid
        ]
      )
      log_audit(sid, user, 'CLASS_TEACHER_UPDATED', "Updated Class Teacher for #{cls['class_name']}-#{cls['section']}")
      return json_response(res, 200, { ok: true })
    end

    if method == 'DELETE' && path =~ %r{\A/api/school/classes/(\d+)\z}
      cid = Regexp.last_match(1).to_i
      JustSayDB.execute("DELETE FROM school_classes WHERE id = ? AND school_id = ?", [cid, sid])
      return json_response(res, 200, { ok: true })
    end

    if method == 'POST' && path =~ %r{\A/api/school/classes/(\d+)/notify-parents\z}
      cid = Regexp.last_match(1).to_i
      cls = JustSayDB.query_one("SELECT * FROM school_classes WHERE id = ? AND school_id = ?", [cid, sid])
      return json_response(res, 404, { error: 'Class not found' }) unless cls
      body = parse_json_body(req)
      return json_response(res, 400, { error: 'Invalid JSON' }) unless body

      title = body['title'].to_s.strip
      return json_response(res, 400, { error: 'Notification title is required.' }) if title.empty?

      item_type = %w[PTM School\ Event Complaint Task Notice].include?(body['item_type']) ? body['item_type'] : 'Notice'
      priority = %w[Low Medium High Urgent].include?(body['priority']) ? body['priority'] : 'Medium'
      status = item_type == 'PTM' ? 'Scheduled' : 'Pending'
      sender_label = cls['class_teacher_name'].to_s.empty? ? user['full_name'] : "#{cls['class_teacher_name']} (Class Teacher)"

      students = JustSayDB.query(
        "SELECT id FROM students WHERE school_id = ? AND class_name = ? AND section = ? AND status = 'Active'",
        [sid, cls['class_name'], cls['section']]
      )
      return json_response(res, 400, { error: "No active students found in #{cls['class_name']} - #{cls['section']}." }) if students.empty?

      students.each do |st|
        JustSayDB.execute(
          <<~SQL,
            INSERT INTO student_communications (school_id, student_id, item_type, title, description, scheduled_date, priority, status, assigned_by, parent_response)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, '')
          SQL
          [sid, st['id'], item_type, title, body['description'].to_s.strip, body['scheduled_date'].to_s.strip, priority, status, sender_label]
        )
      end

      log_audit(sid, user, 'CLASS_PARENT_BROADCAST', "Sent #{item_type} '#{title}' to #{students.length} parent(s) in #{cls['class_name']}-#{cls['section']}")
      return json_response(res, 201, { ok: true, notified_count: students.length })
    end

    # ==================== ASSIGN PAPERS, FEEDBACK & SEMESTER RESULTS ====================
    if method == 'POST' && path =~ %r{\A/api/school/classes/(\d+)/papers\z}
      cid = Regexp.last_match(1).to_i
      tc = teacher_assigned_class(user)
      return json_response(res, 403, { error: 'Forbidden: you can only assign papers to your own class.' }) if tc && tc['id'].to_i != cid
      cls = JustSayDB.query_one("SELECT * FROM school_classes WHERE id = ? AND school_id = ?", [cid, sid])
      return json_response(res, 404, { error: 'Class not found' }) unless cls
      body = parse_json_body(req)
      return json_response(res, 400, { error: 'Invalid JSON' }) unless body

      subject = body['subject'].to_s.strip
      title = body['title'].to_s.strip
      return json_response(res, 400, { error: 'Subject and paper title are required.' }) if subject.empty? || title.empty?

      JustSayDB.execute(
        <<~SQL,
          INSERT INTO class_papers (school_id, class_id, semester, subject, paper_type, title, exam_date, max_marks, instructions, created_by)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        SQL
        [
          sid, cid,
          body['semester'].to_s.strip.empty? ? 'Semester 1 (Half-Yearly)' : body['semester'].to_s.strip,
          subject,
          body['paper_type'].to_s.strip.empty? ? 'Unit Test' : body['paper_type'].to_s.strip,
          title,
          body['exam_date'].to_s.strip,
          (body['max_marks'] || 100).to_f,
          body['instructions'].to_s.strip,
          user['full_name']
        ]
      )
      log_audit(sid, user, 'PAPER_ASSIGNED', "Assigned paper '#{title}' (#{subject}) to #{cls['class_name']}-#{cls['section']}")
      return json_response(res, 201, { ok: true })
    end

    if method == 'DELETE' && path =~ %r{\A/api/school/papers/(\d+)\z}
      pid = Regexp.last_match(1).to_i
      JustSayDB.execute("DELETE FROM class_papers WHERE id = ? AND school_id = ?", [pid, sid])
      return json_response(res, 200, { ok: true })
    end

    if method == 'POST' && path =~ %r{\A/api/school/students/(\d+)/feedback\z}
      st_id = Regexp.last_match(1).to_i
      st = JustSayDB.query_one("SELECT * FROM students WHERE id = ? AND school_id = ?", [st_id, sid])
      return json_response(res, 404, { error: 'Student not found' }) unless st
      tc = teacher_assigned_class(user)
      if tc && (st['class_name'] != tc['class_name'] || st['section'] != tc['section'])
        return json_response(res, 403, { error: 'Forbidden: student is not in your assigned class.' })
      end
      body = parse_json_body(req)
      return json_response(res, 400, { error: 'Invalid JSON' }) unless body

      JustSayDB.execute(
        <<~SQL,
          INSERT INTO student_feedback (school_id, student_id, semester, academic_remark, behavior_remark, attendance_pct, rating, teacher_name)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        SQL
        [
          sid, st_id,
          body['semester'].to_s.strip.empty? ? 'Semester 1 (Half-Yearly)' : body['semester'].to_s.strip,
          body['academic_remark'].to_s.strip,
          body['behavior_remark'].to_s.strip,
          (body['attendance_pct'] || 90).to_f,
          [[(body['rating'] || 4).to_i, 1].max, 5].min,
          user['full_name']
        ]
      )
      log_audit(sid, user, 'TEACHER_FEEDBACK_ADDED', "Added Class Teacher feedback for #{st['full_name']} (#{st['admission_no']})")
      return json_response(res, 201, { ok: true })
    end

    if method == 'DELETE' && path =~ %r{\A/api/school/feedback/(\d+)\z}
      fid = Regexp.last_match(1).to_i
      JustSayDB.execute("DELETE FROM student_feedback WHERE id = ? AND school_id = ?", [fid, sid])
      return json_response(res, 200, { ok: true })
    end

    if method == 'POST' && path =~ %r{\A/api/school/students/(\d+)/marks\z}
      st_id = Regexp.last_match(1).to_i
      st = JustSayDB.query_one("SELECT * FROM students WHERE id = ? AND school_id = ?", [st_id, sid])
      return json_response(res, 404, { error: 'Student not found' }) unless st
      tc = teacher_assigned_class(user)
      if tc && (st['class_name'] != tc['class_name'] || st['section'] != tc['section'])
        return json_response(res, 403, { error: 'Forbidden: student is not in your assigned class.' })
      end
      body = parse_json_body(req)
      return json_response(res, 400, { error: 'Invalid JSON' }) unless body

      sem = body['semester'].to_s.strip
      subj = body['subject'].to_s.strip
      return json_response(res, 400, { error: 'Semester and subject are required.' }) if sem.empty? || subj.empty?

      obt = body['marks_obtained'].to_f
      maxm = [body['max_marks'].to_f, 1.0].max
      return json_response(res, 400, { error: 'Marks obtained cannot exceed max marks.' }) if obt > maxm || obt < 0

      JustSayDB.execute(
        <<~SQL,
          INSERT INTO student_marks (school_id, student_id, semester, subject, marks_obtained, max_marks, remarks, entered_by)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(school_id, student_id, semester, subject) DO UPDATE SET
            marks_obtained = excluded.marks_obtained,
            max_marks = excluded.max_marks,
            remarks = excluded.remarks,
            entered_by = excluded.entered_by
        SQL
        [sid, st_id, sem, subj, obt, maxm, body['remarks'].to_s.strip, user['full_name']]
      )
      log_audit(sid, user, 'MARKS_RECORDED', "Saved #{sem} #{subj} marks (#{obt}/#{maxm}) for #{st['full_name']}")
      return json_response(res, 201, { ok: true })
    end

    if method == 'DELETE' && path =~ %r{\A/api/school/marks/(\d+)\z}
      mid = Regexp.last_match(1).to_i
      JustSayDB.execute("DELETE FROM student_marks WHERE id = ? AND school_id = ?", [mid, sid])
      return json_response(res, 200, { ok: true })
    end

    # ==================== SECOND PROPERTY / BRANCHES ====================
    if method == 'GET' && path == '/api/school/branches'
      branches = JustSayDB.query("SELECT * FROM school_branches WHERE school_id = ? ORDER BY id ASC", [sid])
      return json_response(res, 200, { branches: branches })
    end

    if method == 'POST' && path == '/api/school/branches'
      return json_response(res, 403, { error: 'Only School Admin can add school properties/branches.' }) unless user['role'] == 'school_admin'
      body = parse_json_body(req)
      return json_response(res, 400, { error: 'Invalid JSON' }) unless body
      name = body['name'].to_s.strip
      bcode = body['branch_code'].to_s.strip.upcase
      return json_response(res, 400, { error: 'Property name and branch code are required.' }) if name.empty? || bcode.empty?

      dup = JustSayDB.query_one("SELECT id FROM school_branches WHERE school_id = ? AND UPPER(branch_code) = ?", [sid, bcode])
      return json_response(res, 409, { error: "Branch code #{bcode} already exists." }) if dup

      JustSayDB.execute(
        "INSERT INTO school_branches (school_id, branch_code, name, city, address, head_lead_name, head_lead_phone) VALUES (?, ?, ?, ?, ?, ?, ?)",
        [sid, bcode, name, body['city'].to_s.strip.empty? ? 'Kanpur' : body['city'].to_s.strip, body['address'].to_s.strip, body['head_lead_name'].to_s.strip, body['head_lead_phone'].to_s.strip]
      )
      br = JustSayDB.query_one("SELECT id FROM school_branches WHERE school_id = ? AND branch_code = ?", [sid, bcode])
      head_user = body['head_username'].to_s.strip.downcase
      head_pw = body['head_password'].to_s
      if !head_user.empty? && head_pw.length >= 6 && br
        JustSayDB.execute(
          "INSERT OR IGNORE INTO users (school_id, branch_id, username, full_name, phone, role, password_hash) VALUES (?, ?, ?, ?, ?, 'property_head', ?)",
          [sid, br['id'], head_user, body['head_lead_name'].to_s.strip.empty? ? "#{name} Head Lead" : body['head_lead_name'].to_s.strip, body['head_lead_phone'].to_s.strip, JustSayDB.hash_password(head_pw)]
        )
      end
      log_audit(sid, user, 'BRANCH_ADDED', "Added property #{name} (#{bcode}) with Head Lead #{body['head_lead_name']}")
      return json_response(res, 201, { ok: true })
    end

    # ==================== TEACHER & STUDENT DAILY ATTENDANCE ====================
    if method == 'GET' && path == '/api/school/attendance/teacher'
      att_date = req.query['date'].to_s.strip
      att_date = Time.now.strftime('%Y-%m-%d') if att_date.empty?
      today_rec = JustSayDB.query_one("SELECT * FROM teacher_attendance WHERE school_id = ? AND user_id = ? AND att_date = ?", [sid, user['id'], att_date])
      history = JustSayDB.query("SELECT * FROM teacher_attendance WHERE school_id = ? AND user_id = ? ORDER BY att_date DESC LIMIT 30", [sid, user['id']])
      return json_response(res, 200, { today: today_rec, history: history, date: att_date })
    end

    if method == 'POST' && path == '/api/school/attendance/teacher'
      body = parse_json_body(req)
      return json_response(res, 400, { error: 'Invalid JSON' }) unless body
      att_date = body['att_date'].to_s.strip
      att_date = Time.now.strftime('%Y-%m-%d') if att_date.empty?
      status = %w[Present Half-Day On\ Leave].include?(body['status']) ? body['status'] : 'Present'
      JustSayDB.execute(
        <<~SQL,
          INSERT INTO teacher_attendance (school_id, user_id, att_date, status, note, marked_at)
          VALUES (?, ?, ?, ?, ?, datetime('now'))
          ON CONFLICT(school_id, user_id, att_date) DO UPDATE SET
            status = excluded.status, note = excluded.note, marked_at = datetime('now')
        SQL
        [sid, user['id'], att_date, status, body['note'].to_s.strip]
      )
      return json_response(res, 201, { ok: true })
    end

    if method == 'GET' && path =~ %r{\A/api/school/classes/(\d+)/attendance\z}
      cid = Regexp.last_match(1).to_i
      att_date = req.query['date'].to_s.strip
      att_date = Time.now.strftime('%Y-%m-%d') if att_date.empty?
      cls = JustSayDB.query_one("SELECT * FROM school_classes WHERE id = ? AND school_id = ?", [cid, sid])
      return json_response(res, 404, { error: 'Class not found' }) unless cls

      rows = JustSayDB.query(
        <<~SQL,
          SELECT st.id AS student_id, st.admission_no, st.full_name, st.roll_number, st.photo_data,
                 st.father_name, st.father_phone, st.mother_name, st.mother_phone, st.emergency_contact,
                 sa.status AS att_status, sa.absent_note, sa.marked_by, sa.updated_at
          FROM students st
          LEFT JOIN student_attendance sa ON sa.student_id = st.id AND sa.att_date = ?
          WHERE st.school_id = ? AND st.class_name = ? AND st.section = ? AND st.status = 'Active'
          ORDER BY CAST(st.roll_number AS INTEGER) ASC, st.full_name ASC
        SQL
        [att_date, sid, cls['class_name'], cls['section']]
      )
      return json_response(res, 200, { school_class: cls, date: att_date, attendance: rows })
    end

    if method == 'POST' && path =~ %r{\A/api/school/classes/(\d+)/attendance\z}
      cid = Regexp.last_match(1).to_i
      cls = JustSayDB.query_one("SELECT * FROM school_classes WHERE id = ? AND school_id = ?", [cid, sid])
      return json_response(res, 404, { error: 'Class not found' }) unless cls
      body = parse_json_body(req)
      return json_response(res, 400, { error: 'Invalid JSON' }) unless body
      att_date = body['att_date'].to_s.strip
      att_date = Time.now.strftime('%Y-%m-%d') if att_date.empty?
      records = body['records'] || []

      records.each do |rec|
        st_id = rec['student_id'].to_i
        st_status = %w[Present Absent Late].include?(rec['status']) ? rec['status'] : 'Present'
        note = rec['absent_note'].to_s.strip
        JustSayDB.execute(
          <<~SQL,
            INSERT INTO student_attendance (school_id, class_id, student_id, att_date, status, absent_note, marked_by, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'))
            ON CONFLICT(school_id, student_id, att_date) DO UPDATE SET
              status = excluded.status, absent_note = excluded.absent_note, marked_by = excluded.marked_by, updated_at = datetime('now')
          SQL
          [sid, cid, st_id, att_date, st_status, note, user['full_name']]
        )
      end
      log_audit(sid, user, 'ATTENDANCE_MARKED', "Marked attendance for #{cls['class_name']}-#{cls['section']} on #{att_date} (#{records.length} students)")
      return json_response(res, 201, { ok: true, saved_count: records.length })
    end

    # ==================== EXTRACURRICULAR / SPORTS ACTIVITIES ====================
    if method == 'POST' && path =~ %r{\A/api/school/students/(\d+)/activities\z}
      st_id = Regexp.last_match(1).to_i
      st = JustSayDB.query_one("SELECT id FROM students WHERE id = ? AND school_id = ?", [st_id, sid])
      return json_response(res, 404, { error: 'Student not found' }) unless st
      body = parse_json_body(req)
      return json_response(res, 400, { error: 'Invalid JSON' }) unless body
      aname = body['activity_name'].to_s.strip
      return json_response(res, 400, { error: 'Activity name is required.' }) if aname.empty?

      cat = %w[Sports Cultural Science\ &\ Tech NCC\ /\ Scouts Leadership].include?(body['category']) ? body['category'] : 'Sports'
      JustSayDB.execute(
        "INSERT INTO student_activities (school_id, student_id, category, activity_name, achievement, score_points, activity_date, recorded_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        [sid, st_id, cat, aname, body['achievement'].to_s.strip, body['score_points'].to_f, body['activity_date'].to_s.strip, user['full_name']]
      )
      return json_response(res, 201, { ok: true })
    end

    if method == 'DELETE' && path =~ %r{\A/api/school/activities/(\d+)\z}
      aid = Regexp.last_match(1).to_i
      JustSayDB.execute("DELETE FROM student_activities WHERE id = ? AND school_id = ?", [aid, sid])
      return json_response(res, 200, { ok: true })
    end

    # ==================== TOP 3 PERFORMERS & TEACHER PERFORMANCE ====================
    if method == 'GET' && path == '/api/school/top-performers'
      classes = JustSayDB.query("SELECT id, class_name, section, class_teacher_name FROM school_classes WHERE school_id = ? ORDER BY class_name ASC, section ASC", [sid])
      by_class = classes.map do |cls|
        students = JustSayDB.query(
          <<~SQL,
            SELECT st.id, st.admission_no, st.full_name, st.roll_number, st.photo_data,
                   COALESCE((SELECT SUM(m.marks_obtained) * 100.0 / NULLIF(SUM(m.max_marks), 0) FROM student_marks m WHERE m.student_id = st.id), 0) AS academic_pct,
                   COALESCE((SELECT SUM(a.score_points) FROM student_activities a WHERE a.student_id = st.id), 0) AS activity_pts
            FROM students st
            WHERE st.school_id = ? AND st.class_name = ? AND st.section = ? AND st.status = 'Active'
          SQL
          [sid, cls['class_name'], cls['section']]
        )
        ranked = students.map do |s|
          acad = s['academic_pct'].to_f.round(2)
          acts = s['activity_pts'].to_f
          total_score = (acad + [acts * 0.25, 15.0].min).round(2)
          s.merge('academic_pct' => acad, 'activity_pts' => acts, 'performance_score' => total_score)
        end.sort_by { |s| -s['performance_score'] }.first(3)

        {
          class_id: cls['id'],
          class_name: cls['class_name'],
          section: cls['section'],
          class_teacher_name: cls['class_teacher_name'],
          top_students: ranked
        }
      end
      return json_response(res, 200, { classes: by_class })
    end

    if method == 'GET' && path == '/api/school/teacher-performance'
      classes = JustSayDB.query("SELECT id, class_name, section, class_teacher_name FROM school_classes WHERE school_id = ? ORDER BY class_name ASC, section ASC", [sid])
      profiles = classes.map do |cls|
        stats = JustSayDB.query_one(
          <<~SQL,
            SELECT COUNT(DISTINCT st.id) AS student_count,
                   COALESCE(AVG(sub.pct), 0) AS avg_academic_pct,
                   COALESCE(SUM(sub.act_pts), 0) AS total_activity_pts
            FROM students st
            LEFT JOIN (
              SELECT st2.id AS sid,
                     (SELECT SUM(m.marks_obtained) * 100.0 / NULLIF(SUM(m.max_marks), 0) FROM student_marks m WHERE m.student_id = st2.id) AS pct,
                     (SELECT SUM(a.score_points) FROM student_activities a WHERE a.student_id = st2.id) AS act_pts
              FROM students st2
            ) sub ON sub.sid = st.id
            WHERE st.school_id = ? AND st.class_name = ? AND st.section = ? AND st.status = 'Active'
          SQL
          [sid, cls['class_name'], cls['section']]
        )
        avg_pct = stats['avg_academic_pct'].to_f.round(2)
        act_pts = stats['total_activity_pts'].to_f
        teacher_score = [avg_pct + [act_pts * 0.1, 10.0].min, 100.0].min.round(2)
        {
          class_id: cls['id'],
          class_label: "#{cls['class_name']} - #{cls['section']}",
          teacher_name: cls['class_teacher_name'] || 'Unassigned',
          student_count: stats['student_count'].to_i,
          avg_academic_pct: avg_pct,
          total_activity_pts: act_pts,
          teacher_score: teacher_score,
          grade: grade_for_pct(teacher_score)
        }
      end
      return json_response(res, 200, { teacher_profiles: profiles })
    end

    # ==================== SUBJECT TEACHER REPORTS ====================
    if method == 'GET' && path == '/api/school/subject-reports'
      tc = teacher_assigned_class(user)
      if tc
        reports = JustSayDB.query(
          "SELECT sr.*, c.class_name, c.section FROM subject_reports sr JOIN school_classes c ON c.id = sr.class_id WHERE sr.school_id = ? AND sr.class_id = ? ORDER BY sr.id DESC",
          [sid, tc['id']]
        )
      else
        reports = JustSayDB.query(
          "SELECT sr.*, c.class_name, c.section FROM subject_reports sr JOIN school_classes c ON c.id = sr.class_id WHERE sr.school_id = ? ORDER BY sr.id DESC",
          [sid]
        )
      end
      return json_response(res, 200, { reports: reports })
    end

    if method == 'POST' && path == '/api/school/subject-reports'
      body = parse_json_body(req)
      return json_response(res, 400, { error: 'Invalid JSON' }) unless body
      cid = body['class_id'].to_i
      subj = body['subject'].to_s.strip
      return json_response(res, 400, { error: 'Class and subject are required.' }) if cid <= 0 || subj.empty?

      JustSayDB.execute(
        "INSERT INTO subject_reports (school_id, class_id, semester, subject, teacher_name, average_score, pass_percentage, summary_notes) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        [sid, cid, body['semester'] || 'Semester 1 (Half-Yearly)', subj, user['full_name'], body['average_score'].to_f, body['pass_percentage'].to_f, body['summary_notes'].to_s.strip]
      )
      log_audit(sid, user, 'SUBJECT_REPORT_SHARED', "Shared #{subj} report for class ##{cid} to Class Teacher")
      return json_response(res, 201, { ok: true })
    end

    # ==================== SHAREABLE RESULT LINK ====================
    if method == 'POST' && path =~ %r{\A/api/school/students/(\d+)/share-result\z}
      st_id = Regexp.last_match(1).to_i
      st = JustSayDB.query_one("SELECT id FROM students WHERE id = ? AND school_id = ?", [st_id, sid])
      return json_response(res, 404, { error: 'Student not found' }) unless st
      existing = JustSayDB.query_one("SELECT share_token FROM shared_results WHERE school_id = ? AND student_id = ? LIMIT 1", [sid, st_id])
      token = existing ? existing['share_token'] : SecureRandom.hex(12)
      unless existing
        JustSayDB.execute(
          "INSERT INTO shared_results (school_id, student_id, share_token, semester, created_by) VALUES (?, ?, ?, 'ALL', ?)",
          [sid, st_id, token, user['full_name']]
        )
      end
      return json_response(res, 201, { share_token: token })
    end

    # ==================== TRAIN-COACH TIMETABLE ====================
    if method == 'GET' && path == '/api/school/timetable'
      classes = JustSayDB.query("SELECT id, class_name, section, class_teacher_name, room_number FROM school_classes WHERE school_id = ? ORDER BY class_name ASC, section ASC", [sid])
      periods = JustSayDB.query("SELECT * FROM class_timetable WHERE school_id = ? ORDER BY period_number ASC", [sid])
      by_cls = periods.group_by { |p| p['class_id'].to_i }
      coaches = classes.map { |c| c.merge('periods' => (by_cls[c['id'].to_i] || [])) }
      return json_response(res, 200, { coaches: coaches })
    end

    if method == 'POST' && path =~ %r{\A/api/school/classes/(\d+)/timetable\z}
      cid = Regexp.last_match(1).to_i
      body = parse_json_body(req)
      return json_response(res, 400, { error: 'Invalid JSON' }) unless body
      pnum = body['period_number'].to_i
      subj = body['subject'].to_s.strip
      return json_response(res, 400, { error: 'Period number (1-8) and subject are required.' }) if pnum < 1 || pnum > 10 || subj.empty?

      JustSayDB.execute(
        <<~SQL,
          INSERT INTO class_timetable (school_id, class_id, period_number, time_slot, subject, teacher_name)
          VALUES (?, ?, ?, ?, ?, ?)
          ON CONFLICT(school_id, class_id, period_number) DO UPDATE SET
            time_slot = excluded.time_slot, subject = excluded.subject, teacher_name = excluded.teacher_name
        SQL
        [sid, cid, pnum, body['time_slot'].to_s.strip, subj, body['teacher_name'].to_s.strip]
      )
      return json_response(res, 201, { ok: true })
    end

    # ==================== LIVE FLOW NOTIFICATIONS ====================
    if method == 'GET' && path == '/api/school/notifications'
      if %w[school_admin property_head].include?(user['role'])
        notes = JustSayDB.query(
          "SELECT n.*, u.full_name AS target_user_name FROM teacher_notifications n LEFT JOIN users u ON u.id = n.target_user_id WHERE n.school_id = ? ORDER BY n.id DESC LIMIT 30",
          [sid]
        )
      elsif user['role'] == 'class_teacher'
        notes = JustSayDB.query(
          "SELECT * FROM teacher_notifications WHERE school_id = ? AND (target_scope IN ('all_teachers', 'all_class_teachers') OR (target_scope = 'individual' AND target_user_id = ?)) ORDER BY id DESC LIMIT 20",
          [sid, user['id']]
        )
      else
        notes = JustSayDB.query(
          "SELECT * FROM teacher_notifications WHERE school_id = ? AND (target_scope = 'all_teachers' OR (target_scope = 'individual' AND target_user_id = ?)) ORDER BY id DESC LIMIT 20",
          [sid, user['id']]
        )
      end
      return json_response(res, 200, { notifications: notes })
    end

    if method == 'POST' && path == '/api/school/notifications'
      return json_response(res, 403, { error: 'Only School Admin or Property Head can send live notifications.' }) unless %w[school_admin property_head].include?(user['role'])
      body = parse_json_body(req)
      return json_response(res, 400, { error: 'Invalid JSON' }) unless body
      title = body['title'].to_s.strip
      msg = body['message'].to_s.strip
      return json_response(res, 400, { error: 'Title and message are required.' }) if title.empty? || msg.empty?

      scope = %w[all_teachers all_class_teachers individual].include?(body['target_scope']) ? body['target_scope'] : 'all_teachers'
      target_uid = scope == 'individual' ? body['target_user_id'].to_i : nil
      prio = %w[Normal Important Urgent].include?(body['priority']) ? body['priority'] : 'Normal'
      JustSayDB.execute(
        "INSERT INTO teacher_notifications (school_id, target_scope, target_user_id, title, message, priority, sent_by) VALUES (?, ?, ?, ?, ?, ?, ?)",
        [sid, scope, target_uid, title, msg, prio, user['full_name']]
      )
      log_audit(sid, user, 'LIVE_NOTIFICATION_SENT', "Sent '#{title}' (#{scope})")
      return json_response(res, 201, { ok: true })
    end

    json_response(res, 404, { error: 'School endpoint not found' })
  end
end

if __FILE__ == $PROGRAM_NAME
  port = (ENV['PORT'] || 8080).to_i
  server = WEBrick::HTTPServer.new(
    Port: port,
    BindAddress: '0.0.0.0',
    AccessLog: [],
    Logger: WEBrick::Log.new($stderr, WEBrick::Log::WARN)
  )

  server.mount_proc('/') do |req, res|
    JustSayServer.handle_request(req, res)
  end

  trap('INT') { server.shutdown }
  trap('TERM') { server.shutdown }

  puts "Just-Say.in School PMS running at http://localhost:#{port}"
  server.start
end
