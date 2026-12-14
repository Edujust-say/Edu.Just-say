#!/usr/bin/env ruby
# frozen_string_literal: true

require 'json'
require 'date'

WORKSPACE_DIR = File.expand_path('..', __dir__)
require File.join(WORKSPACE_DIR, 'db')
JustSayDB.init_schema!

APP_URI = 'ui://edu-just-say/app.html'
APP_HTML_PATH = File.join(__dir__, 'app.html')

$stdout.sync = true
$stderr.sync = true

def build_dashboard_payload(school_code = nil, class_id = nil)
  schools = JustSayDB.query('SELECT id, school_code, name, city, district, board, status FROM schools ORDER BY id ASC')
  school = if school_code && !school_code.empty?
             schools.find { |s| s['school_code'].casecmp?(school_code) } || schools.first
           else
             schools.first
           end
  return { schools: [], error: 'No schools found' } unless school

  sid = school['id']
  classes = JustSayDB.query(
    <<~SQL,
      SELECT c.*,
        (SELECT COUNT(*) FROM students st WHERE st.school_id = c.school_id AND st.class_name = c.class_name AND st.section = c.section AND st.status = 'Active') AS student_count
      FROM school_classes c WHERE c.school_id = ? ORDER BY c.class_name ASC, c.section ASC
    SQL
    [sid]
  )
  active_cls = if class_id && class_id.to_i > 0
                 classes.find { |c| c['id'].to_i == class_id.to_i } || classes.first
               else
                 classes.first
               end

  students = if active_cls
               JustSayDB.query(
                 'SELECT id, admission_no, full_name, class_name, section, roll_number, father_name, father_phone, mother_name, status FROM students WHERE school_id = ? AND class_name = ? AND section = ? ORDER BY CAST(roll_number AS INTEGER) ASC, full_name ASC',
                 [sid, active_cls['class_name'], active_cls['section']]
               )
             else
               []
             end

  today = Date.today.strftime('%Y-%m-%d')
  att = if active_cls
          JustSayDB.query(
            'SELECT student_id, status, absent_note FROM student_attendance WHERE school_id = ? AND class_id = ? AND att_date = ?',
            [sid, active_cls['id'], today]
          )
        else
          []
        end

  periods = if active_cls
              JustSayDB.query('SELECT period_number, time_slot, subject, teacher_name FROM class_timetable WHERE school_id = ? AND class_id = ? ORDER BY period_number ASC', [sid, active_cls['id']])
            else
              []
            end

  {
    schools: schools,
    school: school,
    kpis: {
      classes: classes.length,
      students: JustSayDB.query_one("SELECT COUNT(*) AS c FROM students WHERE school_id = ? AND status = 'Active'", [sid])['c'],
      buildings: JustSayDB.query_one('SELECT COUNT(*) AS c FROM buildings WHERE school_id = ?', [sid])['c'],
      open_tickets: JustSayDB.query_one("SELECT COUNT(*) AS c FROM maintenance_tickets WHERE school_id = ? AND status IN ('Open', 'In Progress')", [sid])['c']
    },
    classes: classes,
    active_class: active_cls,
    students: students,
    attendance_today: att,
    today: today,
    periods: periods
  }
end

def handle_app_action(args)
  action = args['action'].to_s
  case action
  when 'load'
    build_dashboard_payload(args['school_code'].to_s, args['class_id'])
  when 'student_detail'
    st_id = args['student_id'].to_i
    st = JustSayDB.query_one('SELECT * FROM students WHERE id = ?', [st_id])
    return { error: 'Student not found' } unless st
    marks = JustSayDB.query('SELECT semester, subject, marks_obtained, max_marks, remarks FROM student_marks WHERE student_id = ? ORDER BY semester ASC', [st_id])
    activities = JustSayDB.query('SELECT category, activity_name, achievement, score_points FROM student_activities WHERE student_id = ?', [st_id])
    feedback = JustSayDB.query('SELECT semester, academic_remark, behavior_remark, attendance_pct, rating, teacher_name FROM student_feedback WHERE student_id = ? ORDER BY id DESC', [st_id])
    { student: st, marks: marks, activities: activities, feedback: feedback }
  when 'mark_attendance'
    sid = args['school_id'].to_i
    cid = args['class_id'].to_i
    st_id = args['student_id'].to_i
    status = %w[Present Absent Late].include?(args['status']) ? args['status'] : 'Present'
    note = args['absent_note'].to_s
    today = Date.today.strftime('%Y-%m-%d')
    JustSayDB.execute(
      <<~SQL,
        INSERT INTO student_attendance (school_id, class_id, student_id, att_date, status, absent_note, marked_by, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, 'MCP App', datetime('now'))
        ON CONFLICT(school_id, student_id, att_date) DO UPDATE SET
          status = excluded.status, absent_note = excluded.absent_note, updated_at = datetime('now')
      SQL
      [sid, cid, st_id, today, status, note]
    )
    { ok: true, student_id: st_id, status: status, date: today }
  else
    { error: "Unknown action: #{action}" }
  end
end

TOOLS = [
  {
    name: 'open_edu_dashboard',
    title: 'edu.just-say.in',
    description: 'Open the interactive edu.just-say.in School Property & Campus Management App (classes, students, attendance, timetable, results).',
    inputSchema: {
      type: 'object',
      properties: {
        school_code: { type: 'string', description: 'Optional School ID (e.g. KAN-GVS-001)' },
        class_id: { type: 'integer', description: 'Optional Class ID' }
      }
    },
    _meta: {
      ui: { resourceUri: APP_URI },
      'com.google.antigravity/ui' => {
        entrypoints: [
          { type: 'aux_pane', title: 'edu.just-say.in' },
          { type: 'global', title: 'edu.just-say.in' }
        ]
      }
    }
  },
  {
    name: 'app_query_school',
    description: 'App-only tool for loading classes, student profiles, and saving daily attendance.',
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string' },
        school_code: { type: 'string' },
        class_id: { type: 'integer' },
        student_id: { type: 'integer' },
        school_id: { type: 'integer' },
        status: { type: 'string' },
        absent_note: { type: 'string' }
      },
      required: ['action']
    },
    _meta: {
      ui: { visibility: ['app'] }
    }
  }
].freeze

def send_response(id, result)
  $stdout.puts(JSON.generate({ jsonrpc: '2.0', id: id, result: result }))
end

def send_error(id, code, message)
  $stdout.puts(JSON.generate({ jsonrpc: '2.0', id: id, error: { code: code, message: message } }))
end

ARGF.each_line do |line|
  line = line.strip
  next if line.empty?

  req = begin
    JSON.parse(line)
  rescue JSON::ParserError
    nil
  end
  next unless req.is_a?(Hash)

  id = req['id']
  method = req['method'].to_s
  params = req['params'] || {}

  case method
  when 'initialize'
    send_response(id, {
      protocolVersion: params['protocolVersion'] || '2024-11-05',
      capabilities: {
        tools: {},
        resources: {}
      },
      serverInfo: {
        name: 'edu-just-say-mcp',
        version: '1.0.0'
      }
    })
  when 'notifications/initialized', 'ping'
    send_response(id, {}) if id
  when 'tools/list'
    send_response(id, { tools: TOOLS })
  when 'tools/call'
    tname = params['name'].to_s
    targs = params['arguments'] || {}
    if tname == 'open_edu_dashboard'
      payload = build_dashboard_payload(targs['school_code'], targs['class_id'])
      summary = "Loaded #{payload.dig(:school, 'name')} (#{payload.dig(:school, 'school_code')}): #{payload.dig(:kpis, :classes)} classes, #{payload.dig(:kpis, :students)} students."
      send_response(id, {
        content: [{ type: 'text', text: summary }],
        structuredContent: payload
      })
    elsif tname == 'app_query_school'
      res = handle_app_action(targs)
      send_response(id, {
        content: [{ type: 'text', text: JSON.generate(res) }],
        structuredContent: res
      })
    else
      send_error(id, -32601, "Unknown tool: #{tname}")
    end
  when 'resources/list'
    send_response(id, {
      resources: [
        {
          uri: APP_URI,
          name: 'edu.just-say.in School PMS App',
          mimeType: 'text/html;profile=mcp-app'
        }
      ]
    })
  when 'resources/read'
    if params['uri'] == APP_URI
      html = File.read(APP_HTML_PATH, encoding: 'utf-8')
      send_response(id, {
        contents: [
          {
            uri: APP_URI,
            mimeType: 'text/html;profile=mcp-app',
            text: html,
            _meta: { ui: { prefersBorder: false } }
          }
        ]
      })
    else
      send_error(id, -32602, "Unknown resource URI: #{params['uri']}")
    end
  else
    send_error(id, -32601, "Method not found: #{method}") if id
  end
end
