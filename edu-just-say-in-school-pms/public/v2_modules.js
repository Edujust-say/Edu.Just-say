// ==================== V2 MODULES: ATTENDANCE, PHOTOS, RESULTS PDF/EXCEL, TIMETABLE, BRANCHES, LIVE WIDGETS ====================

window.avatarHTML = function (photoData, fullName, large = false) {
  const cls = large ? 'avatar avatar-lg' : 'avatar';
  if (photoData && photoData.startsWith('data:image/')) {
    return `<img src="${photoData}" alt="${esc(fullName)}" class="${cls}" />`;
  }
  const initials = String(fullName || 'S').trim().split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase();
  return `<div class="${cls}">${esc(initials || 'ST')}</div>`;
};

window.downloadCSV = function (filename, headers, rows) {
  const csvEscape = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = [headers.map(csvEscape).join(','), ...rows.map(r => r.map(csvEscape).join(','))];
  const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  toast(`Downloaded ${filename}`);
};

window.waLink = function (phone, message) {
  const digits = String(phone || '').replace(/\D/g, '');
  const normalized = digits.length === 10 ? `91${digits}` : digits;
  return `https://wa.me/${normalized}?text=${encodeURIComponent(message)}`;
};

// ==================== PUBLIC SHARED RESULT LINK ====================
window.checkPublicResultRoute = async function () {
  const m = window.location.pathname.match(/^\/result\/([a-f0-9]+)$/i);
  if (!m) return false;
  const token = m[1];
  document.getElementById('login-view').classList.add('hidden');
  document.getElementById('app-view').classList.add('hidden');
  const container = document.getElementById('public-result-view');
  container.classList.remove('hidden');
  container.innerHTML = '<div class="card"><div class="muted">Loading Official Report Card...</div></div>';

  try {
    const data = await api(`/api/public/result/${token}`);
    const s = data.school;
    const st = data.student;
    const r = data.results;
    container.innerHTML = `
      <div class="card">
        <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:2px solid var(--primary);padding-bottom:14px;margin-bottom:16px;flex-wrap:wrap;gap:12px;">
          <div>
            <div class="muted" style="font-size:0.78rem;text-transform:uppercase;font-weight:700;">edu.just-say.in • Official Student Report Card</div>
            <h2 style="margin:2px 0;">${esc(s.name)}</h2>
            <div class="muted">${esc(s.address || s.city)}, ${esc(s.district)} • ${esc(s.board)}</div>
          </div>
          <button class="btn btn-primary no-print" onclick="window.print()">Download / Print PDF</button>
        </div>

        <div style="display:flex;gap:16px;align-items:center;margin-bottom:18px;flex-wrap:wrap;">
          ${avatarHTML(st.photo_data, st.full_name, true)}
          <div>
            <h3 style="margin:0;">${esc(st.full_name)}</h3>
            <div class="muted">Adm #: <strong>${esc(st.admission_no)}</strong> • ${esc(st.class_name)} - ${esc(st.section)} • Roll #${esc(st.roll_number || '-')}</div>
            <div class="muted">Father: ${esc(st.father_name || '-')} • Mother: ${esc(st.mother_name || '-')}</div>
          </div>
        </div>

        ${r && r.overall && r.overall.max_marks > 0 ? `
          <div style="background:var(--emerald-soft);border:1px solid #a7f3d0;border-radius:10px;padding:12px 16px;margin-bottom:16px;display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;">
            <div>
              <div style="font-size:0.75rem;font-weight:700;color:var(--emerald);text-transform:uppercase;">Full Consolidated Result</div>
              <div style="font-size:1.2rem;font-weight:800;">${esc(r.overall.obtained)} / ${esc(r.overall.max_marks)} (${esc(r.overall.percentage)}%) — Grade ${esc(r.overall.grade)}</div>
            </div>
            <span class="badge badge-green">${esc(r.overall.result_status)}</span>
          </div>
          ${r.semesters.map(sem => `
            <div style="margin-bottom:14px;border:1px solid var(--border);border-radius:10px;padding:12px;">
              <div style="display:flex;justify-content:space-between;margin-bottom:8px;">
                <strong>${esc(sem.semester)}</strong>
                <span class="badge badge-blue">${esc(sem.obtained)}/${esc(sem.max_marks)} (${esc(sem.percentage)}%) • Grade ${esc(sem.grade)}</span>
              </div>
              <table>
                <thead><tr><th>Subject</th><th>Obtained</th><th>Max Marks</th><th>Remarks</th></tr></thead>
                <tbody>
                  ${sem.subjects.map(m => `<tr><td><strong>${esc(m.subject)}</strong></td><td>${esc(m.marks_obtained)}</td><td>${esc(m.max_marks)}</td><td>${esc(m.remarks || '-')}</td></tr>`).join('')}
                </tbody>
              </table>
            </div>
          `).join('')}
        ` : '<div class="muted">No marks published yet.</div>'}

        ${data.feedback.length ? `
          <div style="margin-top:14px;">
            <h4>Class Teacher Feedback</h4>
            ${data.feedback.map(f => `<div style="padding:8px 12px;background:var(--surface-2);border-radius:8px;margin-bottom:6px;"><strong>${esc(f.semester)}:</strong> ${esc(f.academic_remark)} <span class="muted">(${esc(f.teacher_name)})</span></div>`).join('')}
          </div>
        ` : ''}
      </div>
    `;
  } catch (err) {
    container.innerHTML = `<div class="alert-error">${esc(err.message)}</div>`;
  }
  return true;
};

// ==================== LIVE FLOW BANNER & NOTIFICATIONS ====================
window.loadLiveFlowBanner = async function () {
  const existing = document.getElementById('live-flow-slot');
  if (!existing || !state.user || state.user.role === 'super_admin') return;
  try {
    const { notifications } = await apiCached('/api/school/notifications', 45000);
    if (notifications && notifications.length) {
      const latest = notifications[0];
      existing.innerHTML = `
        <div class="live-flow-banner">
          <div>
            <span class="live-pulse"></span>
            <strong>${esc(latest.title)}</strong> — ${esc(latest.message)}
            <span style="opacity:0.85;font-size:0.8rem;margin-left:8px;">(${esc(latest.sent_by)})</span>
          </div>
          <span class="badge" style="background:rgba(255,255,255,0.2);color:#fff;">${esc(latest.priority)}</span>
        </div>
      `;
    } else {
      existing.innerHTML = '';
    }
  } catch { /* ignore */ }
};

window.renderNotificationsCenter = async function () {
  setHeader('Live Flow Notifications', 'Send real-time announcements to all teachers, class teachers, or individual staff');
  const isManager = ['school_admin', 'property_head'].includes(state.user.role);
  const [{ notifications }, staffData] = await Promise.all([
    api('/api/school/notifications'),
    isManager ? api('/api/school/staff') : Promise.resolve({ staff: [] })
  ]);
  const teachers = (staffData.staff || []).filter(s => ['class_teacher', 'subject_teacher'].includes(s.role));

  document.getElementById('page-body').innerHTML = `
    ${isManager ? `
      <div class="card">
        <div class="card-header"><h3>Broadcast Live Flow Notification</h3></div>
        <form id="live-notify-form">
          <div class="form-row">
            <div class="form-group">
              <label>Send To *</label>
              <select id="ln-scope" onchange="document.getElementById('ln-ind-wrap').classList.toggle('hidden', this.value !== 'individual')">
                <option value="all_teachers">Every Teacher (Class + Subject Teachers)</option>
                <option value="all_class_teachers">All Class Teachers Only</option>
                <option value="individual">Individual Teacher</option>
              </select>
            </div>
            <div class="form-group">
              <label>Priority</label>
              <select id="ln-prio"><option>Normal</option><option>Important</option><option>Urgent</option></select>
            </div>
          </div>
          <div id="ln-ind-wrap" class="form-group hidden">
            <label>Select Individual Teacher</label>
            <select id="ln-uid">${teachers.map(t => `<option value="${t.id}">${esc(t.full_name)} (${esc(t.role)})</option>`).join('')}</select>
          </div>
          <div class="form-group"><label>Notification Title *</label><input id="ln-title" required placeholder="e.g. Urgent Staff Briefing at 2:00 PM" /></div>
          <div class="form-group"><label>Message *</label><textarea id="ln-msg" rows="2" required placeholder="Enter live announcement..."></textarea></div>
          <button type="submit" class="btn btn-primary">Send Live Notification</button>
        </form>
      </div>
    ` : ''}

    <div class="card">
      <div class="card-header"><h3>Notification Feed (${notifications.length})</h3></div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Priority</th><th>Title &amp; Message</th><th>Target</th><th>Sent By</th><th>Time</th></tr></thead>
          <tbody>
            ${notifications.map(n => `
              <tr>
                <td>${badgeForStatus(n.priority)}</td>
                <td><strong>${esc(n.title)}</strong><div class="muted">${esc(n.message)}</div></td>
                <td><span class="badge badge-blue">${esc(n.target_user_name || n.target_scope)}</span></td>
                <td>${esc(n.sent_by)}</td>
                <td class="muted">${esc(n.created_at)}</td>
              </tr>
            `).join('') || '<tr><td colspan="5" class="muted">No notifications yet.</td></tr>'}
          </tbody>
        </table>
      </div>
    </div>
  `;

  if (isManager) {
    document.getElementById('live-notify-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await api('/api/school/notifications', {
          method: 'POST',
          body: JSON.stringify({
            target_scope: document.getElementById('ln-scope').value,
            target_user_id: document.getElementById('ln-uid')?.value || null,
            priority: document.getElementById('ln-prio').value,
            title: document.getElementById('ln-title').value.trim(),
            message: document.getElementById('ln-msg').value.trim()
          })
        });
        toast('Live notification broadcasted');
        loadLiveFlowBanner();
        renderNotificationsCenter();
      } catch (err) { toast(err.message, 'error'); }
    });
  }
};

// ==================== DAILY LIVE ATTENDANCE (TEACHER SELF + CLASS STUDENTS) ====================
window.renderTeacherAttendance = async function (selectedClassId = null, selectedDate = null) {
  setHeader('Daily Live Attendance', 'Mark your own attendance & daily student attendance with Call/WhatsApp & PDF/Excel');
  const today = selectedDate || new Date().toISOString().slice(0, 10);
  const [{ classes }, teacherAtt] = await Promise.all([
    api('/api/school/classes'),
    api(`/api/school/attendance/teacher?date=${encodeURIComponent(today)}`)
  ]);

  const cid = selectedClassId || state.user.assigned_class_id || (classes[0] && classes[0].id);
  const classAtt = cid ? await api(`/api/school/classes/${cid}/attendance?date=${encodeURIComponent(today)}`) : null;
  window._lastAttData = classAtt;

  const myStatus = teacherAtt.today ? teacherAtt.today.status : 'Not Marked';
  const myTime = teacherAtt.today && teacherAtt.today.marked_at ? formatMarkingTime(teacherAtt.today.marked_at) : '';
  document.getElementById('page-body').innerHTML = `
    <div id="live-flow-slot"></div>
    <div class="card">
      <div class="card-header">
        <h3>My Teacher Self-Attendance (${esc(today)})</h3>
        <span class="badge ${myStatus === 'Present' ? 'badge-green' : 'badge-amber'}">Today: ${esc(myStatus)}${myTime ? ` • ${esc(myTime)}` : ''}</span>
      </div>
      <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;">
        <select id="my-att-status" style="width:auto;">
          ${['Present', 'Half-Day', 'On Leave'].map(s => `<option ${teacherAtt.today && teacherAtt.today.status === s ? 'selected' : ''}>${s}</option>`).join('')}
        </select>
        <input id="my-att-note" placeholder="Optional note (e.g. On time / Gate duty)" value="${esc(teacherAtt.today ? teacherAtt.today.note : '')}" style="max-width:300px;" />
        <button class="btn btn-primary" onclick="saveMyTeacherAttendance('${esc(today)}', ${cid || 'null'})">Mark My Attendance</button>
      </div>
    </div>

    ${classAtt ? `
      <div class="card">
        <div class="card-header">
          <div>
            <h3>Student Attendance — ${esc(classAtt.school_class.class_name)} (${esc(classAtt.school_class.section)})</h3>
            <div class="muted">Date: ${esc(today)} • Absent students show direct Call &amp; WhatsApp parent buttons</div>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;" class="no-print">
            <input type="date" id="att-date-picker" value="${esc(today)}" style="width:auto;" onchange="renderTeacherAttendance(${cid}, this.value)" />
            ${classes.length > 1 ? `
              <select style="width:auto;" onchange="renderTeacherAttendance(Number(this.value), document.getElementById('att-date-picker').value)">
                ${classes.map(c => `<option value="${c.id}" ${c.id === cid ? 'selected' : ''}>${esc(c.class_name)} - ${esc(c.section)}</option>`).join('')}
              </select>
            ` : ''}
            <button class="btn btn-secondary btn-sm" onclick="exportAttendanceExcel()">Export Excel</button>
            <button class="btn btn-secondary btn-sm" onclick="window.print()">Download PDF</button>
            <button class="btn btn-primary btn-sm" onclick="saveClassAttendance(${cid}, '${esc(today)}')">Save All Attendance</button>
          </div>
        </div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Roll</th><th>Student</th><th>Status</th><th>Absentee / Late Note</th><th>Direct Parent Contact</th></tr></thead>
            <tbody>
              ${classAtt.attendance.map(r => {
                const st = r.att_status || 'Present';
                const phone = r.father_phone || r.mother_phone || r.emergency_contact || '';
                const waMsg = `Dear Parent, your ward ${r.full_name} (${classAtt.school_class.class_name}-${classAtt.school_class.section}) is marked ${st} today (${today}). ${r.absent_note ? 'Note: ' + r.absent_note : ''}`;
                return `
                  <tr data-att-student="${r.student_id}">
                    <td><strong>${esc(r.roll_number || '-')}</strong></td>
                    <td>
                      <div style="display:flex;align-items:center;gap:10px;">
                        ${avatarHTML(r.photo_data, r.full_name)}
                        <div><strong>${esc(r.full_name)}</strong><div class="muted">${esc(r.admission_no)}</div></div>
                      </div>
                    </td>
                    <td>
                      <select class="att-status-sel" style="width:auto;padding:5px 8px;">
                        ${['Present', 'Absent', 'Late'].map(opt => `<option ${st === opt ? 'selected' : ''}>${opt}</option>`).join('')}
                      </select>
                    </td>
                    <td><input class="att-note-inp" value="${esc(r.absent_note || '')}" placeholder="Reason / note if absent..." /></td>
                    <td>
                      ${phone ? `
                        <div style="display:flex;gap:6px;flex-wrap:wrap;">
                          <a href="tel:${esc(phone)}" class="btn btn-secondary btn-sm" style="text-decoration:none;">Call</a>
                          <a href="${waLink(phone, waMsg)}" target="_blank" rel="noopener" class="btn btn-primary btn-sm" style="text-decoration:none;background:#059669;">WhatsApp</a>
                        </div>
                      ` : '<span class="muted">No phone</span>'}
                    </td>
                  </tr>
                `;
              }).join('') || '<tr><td colspan="5" class="muted">No active students in this class.</td></tr>'}
            </tbody>
          </table>
        </div>
      </div>
    ` : ''}
  `;
  loadLiveFlowBanner();
};

window.saveMyTeacherAttendance = async function (attDate, cid) {
  try {
    await api('/api/school/attendance/teacher', {
      method: 'POST',
      body: JSON.stringify({
        att_date: attDate,
        status: document.getElementById('my-att-status').value,
        note: document.getElementById('my-att-note').value.trim()
      })
    });
    toast('Teacher self-attendance marked');
    renderTeacherAttendance(cid, attDate);
  } catch (err) { toast(err.message, 'error'); }
};

window.saveClassAttendance = async function (cid, attDate) {
  const rows = [...document.querySelectorAll('tr[data-att-student]')].map(tr => ({
    student_id: Number(tr.dataset.attStudent),
    status: tr.querySelector('.att-status-sel').value,
    absent_note: tr.querySelector('.att-note-inp').value.trim()
  }));
  try {
    const res = await api(`/api/school/classes/${cid}/attendance`, {
      method: 'POST',
      body: JSON.stringify({ att_date: attDate, records: rows })
    });
    toast(`Saved attendance for ${res.saved_count} student(s)`);
    renderTeacherAttendance(cid, attDate);
  } catch (err) { toast(err.message, 'error'); }
};

window.exportAttendanceExcel = function () {
  const d = window._lastAttData;
  if (!d) return;
  const rows = d.attendance.map(r => [
    d.date,
    `${d.school_class.class_name}-${d.school_class.section}`,
    r.roll_number || '',
    r.admission_no,
    r.full_name,
    r.att_status || 'Present',
    r.absent_note || '',
    r.father_phone || r.mother_phone || ''
  ]);
  downloadCSV(`attendance_${d.school_class.class_name}_${d.school_class.section}_${d.date}.csv`,
    ['Date', 'Class', 'Roll #', 'Admission #', 'Student Name', 'Status', 'Absentee Note', 'Parent Phone'], rows);
};

// ==================== CLASSROOM UPDATE TICKETS (TEACHER RAISE -> ADMIN FINALIZE BUDGET) ====================
window.renderTeacherTickets = async function () {
  setHeader('Classroom Update & Budget Requests', 'Raise classroom improvement tickets to Management for budget approval');
  const { tickets } = await api('/api/school/tickets');
  document.getElementById('page-body').innerHTML = `
    <div id="live-flow-slot"></div>
    <div class="card">
      <div class="card-header">
        <h3>My Raised Tickets (${tickets.length})</h3>
        <button class="btn btn-primary" onclick="openRaiseClassroomTicketModal()">+ Raise Classroom Update Ticket</button>
      </div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Request</th><th>Priority</th><th>Est. Cost</th><th>Approved Budget</th><th>Budget Status</th><th>Work Status</th></tr></thead>
          <tbody>
            ${tickets.map(t => `
              <tr>
                <td><strong>${esc(t.title)}</strong><div class="muted">${esc(t.description)}</div></td>
                <td>${badgeForStatus(t.priority)}</td>
                <td>${formatINR(t.estimated_cost_inr)}</td>
                <td><strong>${t.approved_budget_inr > 0 ? formatINR(t.approved_budget_inr) : '-'}</strong></td>
                <td>${badgeForStatus(t.budget_status || 'Pending Budget')}</td>
                <td>${badgeForStatus(t.status)}</td>
              </tr>
            `).join('') || '<tr><td colspan="6" class="muted">No classroom tickets raised yet.</td></tr>'}
          </tbody>
        </table>
      </div>
    </div>
  `;
  loadLiveFlowBanner();
};

window.openRaiseClassroomTicketModal = function () {
  openModal('Raise Classroom Update Ticket to Management', `
    <form id="teacher-ticket-form">
      <div class="form-group"><label>Update / Repair Title *</label><input id="tt-title" required placeholder="e.g. Smart Board Projector Bulb & Whiteboard" /></div>
      <div class="form-row">
        <div class="form-group"><label>Estimated Budget (INR ₹) *</label><input id="tt-cost" type="number" value="5000" min="0" required /></div>
        <div class="form-group"><label>Priority</label><select id="tt-prio"><option>Low</option><option selected>Medium</option><option>High</option><option>Urgent</option></select></div>
      </div>
      <div class="form-group"><label>Details for Principal / Management Lead</label><textarea id="tt-desc" rows="3" placeholder="Explain why this classroom update is needed..."></textarea></div>
      <div class="modal-actions">
        <button type="button" class="btn btn-secondary" onclick="closeModal()">Cancel</button>
        <button type="submit" class="btn btn-primary">Send Ticket for Budget Approval</button>
      </div>
    </form>
  `);
  document.getElementById('teacher-ticket-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api('/api/school/tickets', {
        method: 'POST',
        body: JSON.stringify({
          title: document.getElementById('tt-title').value.trim(),
          category: 'Classroom Update',
          estimated_cost_inr: Number(document.getElementById('tt-cost').value),
          priority: document.getElementById('tt-prio').value,
          description: document.getElementById('tt-desc').value.trim()
        })
      });
      closeModal();
      toast('Ticket sent to Management for budget finalization');
      renderTeacherTickets();
    } catch (err) { toast(err.message, 'error'); }
  });
};

// ==================== SUBJECT TEACHER REPORTS ====================
window.renderSubjectReports = async function () {
  setHeader('Subject Reports & Class Sharing', 'Subject teachers share class-wise subject reports with Class Teachers');
  const [{ reports }, { classes }] = await Promise.all([api('/api/school/subject-reports'), api('/api/school/classes')]);

  document.getElementById('page-body').innerHTML = `
    <div id="live-flow-slot"></div>
    <div class="card">
      <div class="card-header">
        <h3>Shared Subject Reports (${reports.length})</h3>
        <button class="btn btn-primary" onclick="openShareSubjectReportModal()">+ Share Subject Report to Class Teacher</button>
      </div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Class</th><th>Semester</th><th>Subject</th><th>Average %</th><th>Pass %</th><th>Summary Notes</th><th>Teacher</th></tr></thead>
          <tbody>
            ${reports.map(r => `
              <tr>
                <td><strong>${esc(r.class_name)} - ${esc(r.section)}</strong></td>
                <td><span class="badge badge-blue">${esc(r.semester)}</span></td>
                <td><strong>${esc(r.subject)}</strong></td>
                <td>${esc(r.average_score)}%</td>
                <td>${esc(r.pass_percentage)}%</td>
                <td>${esc(r.summary_notes || '-')}</td>
                <td>${esc(r.teacher_name)}</td>
              </tr>
            `).join('') || '<tr><td colspan="7" class="muted">No subject reports shared yet.</td></tr>'}
          </tbody>
        </table>
      </div>
    </div>
  `;
  window._cachedClassesForReports = classes;
  loadLiveFlowBanner();
};

window.openShareSubjectReportModal = function () {
  const classes = window._cachedClassesForReports || [];
  openModal('Share Subject Report to Class Teacher', `
    <form id="share-subj-form">
      <div class="form-row">
        <div class="form-group">
          <label>Target Class *</label>
          <select id="sr-cid">${classes.map(c => `<option value="${c.id}">${esc(c.class_name)} - ${esc(c.section)} (${esc(c.class_teacher_name || 'Teacher')})</option>`).join('')}</select>
        </div>
        <div class="form-group"><label>Subject *</label><input id="sr-subj" value="${esc(state.user.subject_specialty || '')}" required placeholder="e.g. Mathematics" /></div>
      </div>
      <div class="form-row">
        <div class="form-group"><label>Semester</label><select id="sr-sem"><option>Semester 1 (Half-Yearly)</option><option>Semester 2 (Annual)</option></select></div>
        <div class="form-group"><label>Class Average (%)</label><input id="sr-avg" type="number" step="0.1" value="78.5" /></div>
      </div>
      <div class="form-row">
        <div class="form-group"><label>Pass Percentage (%)</label><input id="sr-pass" type="number" step="0.1" value="96" /></div>
        <div class="form-group"><label>Summary Notes</label><input id="sr-notes" placeholder="Ready for final result compilation" /></div>
      </div>
      <div class="modal-actions">
        <button type="button" class="btn btn-secondary" onclick="closeModal()">Cancel</button>
        <button type="submit" class="btn btn-primary">Share with Class Teacher</button>
      </div>
    </form>
  `);
  document.getElementById('share-subj-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api('/api/school/subject-reports', {
        method: 'POST',
        body: JSON.stringify({
          class_id: Number(document.getElementById('sr-cid').value),
          subject: document.getElementById('sr-subj').value.trim(),
          semester: document.getElementById('sr-sem').value,
          average_score: Number(document.getElementById('sr-avg').value),
          pass_percentage: Number(document.getElementById('sr-pass').value),
          summary_notes: document.getElementById('sr-notes').value.trim()
        })
      });
      closeModal();
      toast('Subject report shared with Class Teacher');
      renderSubjectReports();
    } catch (err) { toast(err.message, 'error'); }
  });
};

// ==================== TOP PERFORMERS & TEACHER PERFORMANCE SCORE ====================
window.renderTopPerformersAndTeacherProfile = async function () {
  setHeader('Top Performers & Teacher Performance', 'Combined academic + extracurricular/sports scores & teacher performance index');
  const [{ classes }, { teacher_profiles }] = await Promise.all([
    api('/api/school/top-performers'),
    api('/api/school/teacher-performance')
  ]);
  const isTeacher = state.user.role === 'class_teacher';
  const filteredClasses = isTeacher ? classes.filter(c => c.class_id === state.user.assigned_class_id) : classes;

  document.getElementById('page-body').innerHTML = `
    <div id="live-flow-slot"></div>
    <div class="card">
      <div class="card-header"><h3>Teacher Performance Profile (Based on Student Results &amp; Activities)</h3></div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Class</th><th>Class Teacher</th><th>Students</th><th>Avg Academic %</th><th>Activity Points</th><th>Teacher Score</th><th>Grade</th></tr></thead>
          <tbody>
            ${teacher_profiles.map(tp => `
              <tr>
                <td><strong>${esc(tp.class_label)}</strong></td>
                <td>${esc(tp.teacher_name)}</td>
                <td>${esc(tp.student_count)}</td>
                <td>${esc(tp.avg_academic_pct)}%</td>
                <td>${esc(tp.total_activity_pts)} pts</td>
                <td><strong>${esc(tp.teacher_score)} / 100</strong></td>
                <td><span class="badge badge-green">${esc(tp.grade)}</span></td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    </div>

    <div class="kpi-grid" style="grid-template-columns:repeat(auto-fill, minmax(300px, 1fr));">
      ${filteredClasses.map(c => `
        <div class="card" style="margin-bottom:0;">
          <div class="card-header">
            <h3>Top 3 — ${esc(c.class_name)} (${esc(c.section)})</h3>
            <span class="badge badge-blue">${esc(c.class_teacher_name || 'Teacher')}</span>
          </div>
          ${c.top_students.length ? c.top_students.map((st, idx) => `
            <div style="display:flex;align-items:center;justify-content:space-between;padding:8px 0;border-bottom:1px solid #f1f5f9;">
              <div style="display:flex;align-items:center;gap:10px;">
                <span class="badge ${idx === 0 ? 'badge-green' : 'badge-blue'}">#${idx + 1}</span>
                ${avatarHTML(st.photo_data, st.full_name)}
                <div><strong>${esc(st.full_name)}</strong><div class="muted">Acad: ${esc(st.academic_pct)}% • Sports/Act: ${esc(st.activity_pts)} pts</div></div>
              </div>
              <strong>${esc(st.performance_score)}</strong>
            </div>
          `).join('') : '<div class="muted">No student scores yet.</div>'}
        </div>
      `).join('')}
    </div>
  `;
  loadLiveFlowBanner();
};

// ==================== LIVE TOP-3 PERFORMERS CORNER WIDGET (SCHOOL DASHBOARD) ====================
let topPerformerTimer = null;
window.mountLiveTop3CornerWidget = async function () {
  const slot = document.getElementById('live-top3-corner-slot');
  if (!slot || !state.user || state.user.role === 'super_admin') return;
  try {
    const { classes } = await apiCached('/api/school/top-performers', 45000);
    const nonEmpty = classes.filter(c => c.top_students && c.top_students.length > 0);
    if (!nonEmpty.length) {
      slot.innerHTML = '';
      return;
    }
    let idx = 0;
    const draw = () => {
      const el = document.getElementById('live-top3-corner-slot');
      if (!el) { clearInterval(topPerformerTimer); return; }
      const c = nonEmpty[idx % nonEmpty.length];
      el.innerHTML = `
        <div class="top-performer-corner">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
            <div>
              <span class="live-pulse"></span>
              <strong style="font-size:0.9rem;">LIVE TOP 3 — ${esc(c.class_name)} (${esc(c.section)})</strong>
            </div>
            <div style="display:flex;gap:6px;">
              <button class="btn btn-ghost btn-sm" onclick="window._rotateTop3(-1)">&lsaquo;</button>
              <button class="btn btn-ghost btn-sm" onclick="window._rotateTop3(1)">&rsaquo;</button>
            </div>
          </div>
          ${c.top_students.map((st, i) => `
            <div class="top-performer-row">
              <div style="display:flex;align-items:center;gap:8px;">
                <span class="badge ${i === 0 ? 'badge-green' : 'badge-blue'}">#${i + 1}</span>
                <span><strong>${esc(st.full_name)}</strong></span>
              </div>
              <span style="font-size:0.82rem;color:#93c5fd;">Score: <strong>${esc(st.performance_score)}</strong> (${esc(st.academic_pct)}%)</span>
            </div>
          `).join('')}
        </div>
      `;
    };
    window._rotateTop3 = (delta) => {
      idx = (idx + delta + nonEmpty.length) % nonEmpty.length;
      draw();
    };
    draw();
    if (topPerformerTimer) clearInterval(topPerformerTimer);
    topPerformerTimer = setInterval(() => {
      idx = (idx + 1) % nonEmpty.length;
      draw();
    }, 5000);
  } catch { /* ignore */ }
};

// ==================== TRAIN COACH TIMETABLE ====================
window.renderTimetableCoaches = async function () {
  setHeader('Train-Coach Timetable System', 'Visual class coaches showing Period 1–6+ with Subject & Subject Teacher');
  const { coaches } = await api('/api/school/timetable');
  const canEdit = ['school_admin', 'property_head', 'class_teacher'].includes(state.user.role);

  document.getElementById('page-body').innerHTML = `
    <div id="live-flow-slot"></div>
    <div class="card">
      <div class="card-header">
        <h3>School Timetable Express (${coaches.length} Class Coaches)</h3>
        <div class="muted">Scroll horizontally across connected class coaches</div>
      </div>
      <div class="train-track">
        ${coaches.map((c, idx) => `
          <div class="train-coach">
            <div class="coach-header">
              <div>
                <strong>COACH ${idx + 1}: ${esc(c.class_name)} (${esc(c.section)})</strong>
                <div style="font-size:0.74rem;opacity:0.85;">Class Teacher: ${esc(c.class_teacher_name || 'Unassigned')}</div>
              </div>
              ${canEdit ? `<button class="btn btn-ghost btn-sm" onclick="openAddPeriodModal(${c.id}, '${esc(c.class_name)}', '${esc(c.section)}')">+ Period</button>` : ''}
            </div>
            <div class="coach-window">
              ${c.periods.length ? c.periods.map(p => `
                <div class="period-seat">
                  <div style="font-weight:700;color:var(--primary);">Period ${esc(p.period_number)}</div>
                  <div style="font-weight:600;">${esc(p.subject)}</div>
                  <div class="muted" style="font-size:0.72rem;">${esc(p.teacher_name || '-')}</div>
                  <div class="muted" style="font-size:0.7rem;">${esc(p.time_slot)}</div>
                </div>
              `).join('') : '<div class="muted" style="grid-column:1/-1;padding:12px 0;">No periods scheduled yet. Click "+ Period".</div>'}
            </div>
            <div class="coach-wheels"><span class="wheel"></span><span class="wheel"></span></div>
          </div>
        `).join('')}
      </div>
    </div>
  `;
  loadLiveFlowBanner();
};

window.openAddPeriodModal = function (classId, cname, sec) {
  openModal(`Add / Update Period — ${cname} (${sec})`, `
    <form id="period-form">
      <div class="form-row">
        <div class="form-group"><label>Period Number (1-8) *</label><input id="pd-num" type="number" min="1" max="8" value="1" required /></div>
        <div class="form-group"><label>Time Slot *</label><input id="pd-slot" value="08:00 - 08:45" required /></div>
      </div>
      <div class="form-row">
        <div class="form-group"><label>Subject *</label><input id="pd-subj" required placeholder="e.g. Mathematics" /></div>
        <div class="form-group"><label>Subject Teacher Name *</label><input id="pd-tname" required placeholder="e.g. Mr. Saurabh Trivedi" /></div>
      </div>
      <div class="modal-actions">
        <button type="button" class="btn btn-secondary" onclick="closeModal()">Cancel</button>
        <button type="submit" class="btn btn-primary">Save Period</button>
      </div>
    </form>
  `);
  document.getElementById('period-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api(`/api/school/classes/${classId}/timetable`, {
        method: 'POST',
        body: JSON.stringify({
          period_number: Number(document.getElementById('pd-num').value),
          time_slot: document.getElementById('pd-slot').value.trim(),
          subject: document.getElementById('pd-subj').value.trim(),
          teacher_name: document.getElementById('pd-tname').value.trim()
        })
      });
      closeModal();
      toast('Timetable period saved');
      renderTimetableCoaches();
    } catch (err) { toast(err.message, 'error'); }
  });
};

// ==================== MULTI-PROPERTY / SECOND BRANCHES ====================
window.renderBranches = async function () {
  setHeader('School Properties & Branches', 'Add a second school property under one roof and assign its Head Lead login');
  const { branches } = await api('/api/school/branches');
  document.getElementById('page-body').innerHTML = `
    <div class="card">
      <div class="card-header">
        <h3>School Properties Under One Roof (${branches.length})</h3>
        ${state.user.role === 'school_admin' ? '<button class="btn btn-primary" onclick="openAddBranchModal()">+ Add Second Property &amp; Head Lead</button>' : ''}
      </div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Code</th><th>Property / Branch Name</th><th>City &amp; Address</th><th>Head Lead</th><th>Status</th></tr></thead>
          <tbody>
            ${branches.map(b => `
              <tr>
                <td><code>${esc(b.branch_code)}</code></td>
                <td><strong>${esc(b.name)}</strong></td>
                <td>${esc(b.city)}<div class="muted">${esc(b.address)}</div></td>
                <td><strong>${esc(b.head_lead_name || '-')}</strong><div class="muted">${esc(b.head_lead_phone || '')}</div></td>
                <td>${badgeForStatus(b.status)}</td>
              </tr>
            `).join('') || '<tr><td colspan="5" class="muted">No branches added yet.</td></tr>'}
          </tbody>
        </table>
      </div>
    </div>
  `;
};

window.openAddBranchModal = function () {
  openModal('Add Second School Property & Head Lead', `
    <form id="branch-form">
      <div class="form-row">
        <div class="form-group"><label>Property / Branch Name *</label><input id="br-name" required placeholder="e.g. Barra South Campus" /></div>
        <div class="form-group"><label>Branch Code *</label><input id="br-code" required placeholder="e.g. BR-BARRA" /></div>
      </div>
      <div class="form-row">
        <div class="form-group"><label>City</label><input id="br-city" value="Kanpur" /></div>
        <div class="form-group"><label>Address</label><input id="br-addr" placeholder="Sector / Road, Kanpur" /></div>
      </div>
      <hr style="border:none;border-top:1px solid var(--border);margin:12px 0;" />
      <div class="form-row">
        <div class="form-group"><label>Head Lead Full Name *</label><input id="br-hname" required placeholder="e.g. Mrs. Sunita Tiwari" /></div>
        <div class="form-group"><label>Head Lead Phone</label><input id="br-hphone" placeholder="+91-98390-XXXXX" /></div>
      </div>
      <div class="form-row">
        <div class="form-group"><label>Head Lead Username *</label><input id="br-huser" required placeholder="e.g. barra_head" /></div>
        <div class="form-group"><label>Head Lead Password *</label><input id="br-hpw" type="text" value="Branch@123" minlength="6" required /></div>
      </div>
      <div class="modal-actions">
        <button type="button" class="btn btn-secondary" onclick="closeModal()">Cancel</button>
        <button type="submit" class="btn btn-primary">Create Property &amp; Login</button>
      </div>
    </form>
  `);
  document.getElementById('branch-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api('/api/school/branches', {
        method: 'POST',
        body: JSON.stringify({
          name: document.getElementById('br-name').value.trim(),
          branch_code: document.getElementById('br-code').value.trim(),
          city: document.getElementById('br-city').value.trim(),
          address: document.getElementById('br-addr').value.trim(),
          head_lead_name: document.getElementById('br-hname').value.trim(),
          head_lead_phone: document.getElementById('br-hphone').value.trim(),
          head_username: document.getElementById('br-huser').value.trim(),
          head_password: document.getElementById('br-hpw').value
        })
      });
      closeModal();
      toast('Second property & Head Lead login created');
      renderBranches();
    } catch (err) { toast(err.message, 'error'); }
  });
};

// ==================== STUDENT PHOTO UPLOAD, ACTIVITIES & RESULT EXPORT/SHARE ====================
window.uploadStudentPhoto = function (studentId, inputEl, fromClassId) {
  const file = inputEl.files && inputEl.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    const img = new Image();
    img.onload = async () => {
      const canvas = document.createElement('canvas');
      const maxDim = 220;
      const scale = Math.min(maxDim / img.width, maxDim / img.height, 1);
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
      const dataUrl = canvas.toDataURL('image/jpeg', 0.82);
      try {
        await api(`/api/school/students/${studentId}`, { method: 'PATCH', body: JSON.stringify({ photo_data: dataUrl }) });
        toast('Student profile photo updated');
        viewStudentProfile(studentId, 'All', fromClassId);
      } catch (err) { toast(err.message, 'error'); }
    };
    img.src = reader.result;
  };
  reader.readAsDataURL(file);
};

window.openAddActivityModal = function (studentId, studentName, fromClassId = null) {
  openModal(`Add Extracurricular / Sports Activity — ${studentName}`, `
    <form id="activity-form">
      <div class="form-row">
        <div class="form-group">
          <label>Category *</label>
          <select id="act-cat"><option>Sports</option><option>Cultural</option><option>Science &amp; Tech</option><option>NCC / Scouts</option><option>Leadership</option></select>
        </div>
        <div class="form-group"><label>Score Points (0-30)</label><input id="act-pts" type="number" value="15" min="0" max="50" /></div>
      </div>
      <div class="form-row">
        <div class="form-group"><label>Activity / Event Name *</label><input id="act-name" required placeholder="e.g. District Cricket Tournament" /></div>
        <div class="form-group"><label>Date</label><input id="act-date" type="date" /></div>
      </div>
      <div class="form-group"><label>Achievement / Medal</label><input id="act-ach" placeholder="e.g. Gold Medal / Best Player" /></div>
      <div class="modal-actions">
        <button type="button" class="btn btn-secondary" onclick="closeModal()">Cancel</button>
        <button type="submit" class="btn btn-primary">Save Activity</button>
      </div>
    </form>
  `);
  document.getElementById('activity-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api(`/api/school/students/${studentId}/activities`, {
        method: 'POST',
        body: JSON.stringify({
          category: document.getElementById('act-cat').value,
          score_points: Number(document.getElementById('act-pts').value),
          activity_name: document.getElementById('act-name').value.trim(),
          activity_date: document.getElementById('act-date').value,
          achievement: document.getElementById('act-ach').value.trim()
        })
      });
      closeModal();
      toast('Activity recorded & performance score updated');
      viewStudentProfile(studentId, 'All', fromClassId);
    } catch (err) { toast(err.message, 'error'); }
  });
};

window.exportStudentResultExcel = function (st, marks, results) {
  const rows = marks.map(m => [
    st.admission_no,
    st.full_name,
    `${st.class_name}-${st.section}`,
    m.semester,
    m.subject,
    m.marks_obtained,
    m.max_marks,
    m.remarks || ''
  ]);
  if (results && results.overall && results.overall.max_marks > 0) {
    rows.push([st.admission_no, st.full_name, `${st.class_name}-${st.section}`, 'CONSOLIDATED', 'ALL SUBJECTS', results.overall.obtained, results.overall.max_marks, `${results.overall.percentage}% Grade ${results.overall.grade}`]);
  }
  downloadCSV(`result_${st.admission_no}_${st.full_name.replace(/\s+/g, '_')}.csv`,
    ['Admission #', 'Student Name', 'Class', 'Semester', 'Subject', 'Obtained', 'Max Marks', 'Remarks'], rows);
};

window.shareStudentResultLink = async function (studentId, studentName, parentPhone) {
  try {
    const res = await api(`/api/school/students/${studentId}/share-result`, { method: 'POST' });
    const fullUrl = `${window.location.origin}/result/${res.share_token}`;
    openModal(`Share Result Link — ${studentName}`, `
      <div class="form-group">
        <label>Shareable Parent Result Link</label>
        <input id="share-url-inp" value="${esc(fullUrl)}" readonly onclick="this.select()" />
      </div>
      <div style="display:flex;gap:10px;flex-wrap:wrap;">
        <button class="btn btn-secondary" onclick="navigator.clipboard?.writeText('${esc(fullUrl)}');toast('Link copied to clipboard')">Copy Link</button>
        <a href="${esc(fullUrl)}" target="_blank" class="btn btn-primary" style="text-decoration:none;">Open Report Card</a>
        ${parentPhone ? `<a href="${waLink(parentPhone, `Dear Parent, view ${studentName}'s official report card on edu.just-say.in: ${fullUrl}`)}" target="_blank" class="btn btn-primary" style="text-decoration:none;background:#059669;">Share on WhatsApp</a>` : ''}
      </div>
    `);
  } catch (err) { toast(err.message, 'error'); }
};

window.openFinalizeBudgetModal = function (ticketId, title, estCost, currentApproved, currentBudgetStatus) {
  openModal(`Finalize Budget — ${title}`, `
    <form id="budget-form">
      <div class="form-row">
        <div class="form-group"><label>Teacher Estimated Cost</label><input value="${formatINR(estCost)}" disabled /></div>
        <div class="form-group"><label>Approved Budget (INR ₹) *</label><input id="bf-app" type="number" value="${Number(currentApproved || estCost || 0)}" min="0" required /></div>
      </div>
      <div class="form-group">
        <label>Budget Decision</label>
        <select id="bf-status">
          ${['Pending Budget', 'Budget Finalized', 'Rejected', 'Completed'].map(s => `<option ${currentBudgetStatus === s ? 'selected' : ''}>${s}</option>`).join('')}
        </select>
      </div>
      <div class="modal-actions">
        <button type="button" class="btn btn-secondary" onclick="closeModal()">Cancel</button>
        <button type="submit" class="btn btn-primary">Save Budget Decision</button>
      </div>
    </form>
  `);
  document.getElementById('budget-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api(`/api/school/tickets/${ticketId}`, {
        method: 'PATCH',
        body: JSON.stringify({
          approved_budget_inr: Number(document.getElementById('bf-app').value),
          budget_status: document.getElementById('bf-status').value
        })
      });
      closeModal();
      toast('Ticket budget finalized');
      renderTickets();
    } catch (err) { toast(err.message, 'error'); }
  });
};

// ==================== PRINCIPAL ATTENDANCE & FULL TEACHER REPORTS ====================
window.renderPrincipalReports = async function (selectedDate = null) {
  setHeader('Principal Attendance & Teacher Reports', 'Live teacher self-attendance, teacher profiles, performance & class-wise student attendance');
  const today = selectedDate || new Date().toISOString().slice(0, 10);
  const data = await api(`/api/school/principal-reports?date=${encodeURIComponent(today)}`);
  window._lastPrincipalReport = data;

  const teachers = data.teachers || [];
  const classAtt = data.class_attendance || [];

  const totalPresentTeachers = teachers.filter(t => t.today_status === 'Present').length;
  const totalStudents = classAtt.reduce((a, c) => a + Number(c.total_students || 0), 0);
  const totalPresentStudents = classAtt.reduce((a, c) => a + Number(c.present_count || 0), 0);
  const totalAbsentStudents = classAtt.reduce((a, c) => a + Number(c.absent_count || 0), 0);

  document.getElementById('page-body').innerHTML = `
    <div id="live-flow-slot"></div>
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px;flex-wrap:wrap;gap:10px;" class="no-print">
      <div style="display:flex;align-items:center;gap:10px;">
        <label style="font-weight:600;font-size:0.9rem;">Report Date:</label>
        <input type="date" value="${esc(data.date)}" style="width:auto;" onchange="renderPrincipalReports(this.value)" />
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;">
        <button class="btn btn-secondary btn-sm" onclick="exportPrincipalTeachersExcel()">Export Teachers Excel</button>
        <button class="btn btn-secondary btn-sm" onclick="exportPrincipalClassAttExcel()">Export Class Attendance Excel</button>
        <button class="btn btn-primary btn-sm" onclick="window.print()">Download PDF Report</button>
      </div>
    </div>

    <div class="kpi-grid">
      <div class="kpi-card">
        <div class="kpi-label">Teachers Present (${esc(data.date)})</div>
        <div class="kpi-value">${esc(totalPresentTeachers)} / ${esc(teachers.length)}</div>
        <div class="kpi-sub">Self-marked attendance</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Students Present</div>
        <div class="kpi-value">${esc(totalPresentStudents)} / ${esc(totalStudents)}</div>
        <div class="kpi-sub">${totalStudents > 0 ? ((totalPresentStudents / totalStudents) * 100).toFixed(1) : 0}% campus attendance</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Students Absent</div>
        <div class="kpi-value" style="color:var(--red);">${esc(totalAbsentStudents)}</div>
        <div class="kpi-sub">Across ${esc(classAtt.length)} classes</div>
      </div>
    </div>

    <div class="card">
      <div class="card-header">
        <h3>1. Teacher Profiles, Self-Attendance &amp; Performance Reports (${teachers.length})</h3>
      </div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Teacher Profile</th>
              <th>Role &amp; Assignment</th>
              <th>Qualification &amp; Contact</th>
              <th>Today (${esc(data.date)})</th>
              <th>Attendance Summary</th>
              <th>Result Score</th>
            </tr>
          </thead>
          <tbody>
            ${teachers.map(t => `
              <tr>
                <td>
                  <strong>${esc(t.full_name)}</strong>
                  <div class="muted"><code>${esc(t.username)}</code> • ${t.is_active ? 'Active' : 'Disabled'}</div>
                </td>
                <td>
                  <span class="badge badge-blue">${esc(t.role.replace('_', ' '))}</span>
                  <div class="muted">${esc(t.assigned_class_label)} ${t.subject_specialty ? `• ${esc(t.subject_specialty)}` : ''}</div>
                </td>
                <td>
                  <div>${esc(t.qualification || '-')} ${t.experience_years ? `(${esc(t.experience_years)} yrs)` : ''}</div>
                  <div class="muted">${esc(t.phone || '-')} • ${esc(t.email || '')}</div>
                </td>
                <td>
                  ${badgeForStatus(t.today_status === 'Present' ? 'Good' : (t.today_status === 'Not Marked' ? 'Pending' : 'Fair'))}
                  <div style="font-weight:700;margin-top:2px;">${esc(t.today_status)}</div>
                  ${t.marked_at ? `<div class="muted" style="font-size:0.78rem;">Time: <strong>${esc(formatMarkingTime(t.marked_at))}</strong></div>` : ''}
                  ${t.today_note ? `<div class="muted">${esc(t.today_note)}</div>` : ''}
                </td>
                <td>
                  <div>Present: <strong>${esc(t.present_days)}</strong></div>
                  <div class="muted">Half: ${esc(t.half_days)} • Leave: ${esc(t.leave_days)}</div>
                </td>
                <td>
                  ${t.performance_score > 0 ? `<strong>${esc(t.performance_score)}%</strong> <span class="badge badge-green">${esc(t.grade)}</span>` : '<span class="muted">-</span>'}
                </td>
              </tr>
            `).join('') || '<tr><td colspan="6" class="muted">No teachers found.</td></tr>'}
          </tbody>
        </table>
      </div>
    </div>

    <div class="card">
      <div class="card-header">
        <h3>2. Class-Wise Student Attendance Report (${esc(data.date)})</h3>
      </div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Class / Section</th>
              <th>Class Teacher</th>
              <th>Total</th>
              <th>Present</th>
              <th>Absent</th>
              <th>Late</th>
              <th>Unmarked</th>
              <th>Attendance %</th>
              <th>Absentee / Late Details</th>
              <th class="no-print">Action</th>
            </tr>
          </thead>
          <tbody>
            ${classAtt.map(c => `
              <tr>
                <td><strong>${esc(c.class_name)} - ${esc(c.section)}</strong></td>
                <td>${esc(c.class_teacher_name)}</td>
                <td>${esc(c.total_students)}</td>
                <td><span class="badge badge-green">${esc(c.present_count)}</span></td>
                <td><span class="badge ${c.absent_count > 0 ? 'badge-red' : 'badge-slate'}">${esc(c.absent_count)}</span></td>
                <td>${esc(c.late_count)}</td>
                <td>${esc(c.unmarked_count)}</td>
                <td><strong>${esc(c.attendance_pct)}%</strong></td>
                <td>
                  ${c.absentees.length ? c.absentees.map(a => `
                    <div style="font-size:0.8rem;margin-bottom:3px;">
                      <strong>${esc(a.full_name)}</strong> (${esc(a.status)})${a.absent_note ? `: ${esc(a.absent_note)}` : ''}
                    </div>
                  `).join('') : '<span class="muted">No absentees</span>'}
                </td>
                <td class="no-print">
                  <button class="btn btn-secondary btn-sm" onclick="renderTeacherAttendance(${c.class_id}, '${esc(data.date)}')">Open</button>
                </td>
              </tr>
            `).join('') || '<tr><td colspan="10" class="muted">No classes found.</td></tr>'}
          </tbody>
        </table>
      </div>
    </div>
  `;
  loadLiveFlowBanner();
};

window.formatMarkingTime = function (ts) {
  if (!ts) return '';
  const iso = ts.includes('T') ? ts : ts.replace(' ', 'T') + 'Z';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(ts);
  return d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true });
};

window.exportPrincipalTeachersExcel = function () {
  const d = window._lastPrincipalReport;
  if (!d) return;
  const rows = (d.teachers || []).map(t => [
    d.date, t.full_name, t.username, t.role, t.assigned_class_label, t.subject_specialty || '',
    t.qualification || '', t.phone || '', t.today_status, formatMarkingTime(t.marked_at), t.today_note || '',
    t.present_days, t.half_days, t.leave_days, t.performance_score, t.grade
  ]);
  downloadCSV(`principal_teacher_report_${d.date}.csv`,
    ['Date', 'Teacher Name', 'Username', 'Role', 'Assigned Class', 'Subject', 'Qualification', 'Phone', 'Today Status', 'Marked Time', 'Note', 'Total Present Days', 'Half Days', 'Leaves', 'Perf Score %', 'Grade'], rows);
};

window.exportPrincipalClassAttExcel = function () {
  const d = window._lastPrincipalReport;
  if (!d) return;
  const rows = (d.class_attendance || []).map(c => [
    d.date, `${c.class_name}-${c.section}`, c.class_teacher_name, c.total_students,
    c.present_count, c.absent_count, c.late_count, c.unmarked_count, `${c.attendance_pct}%`,
    c.absentees.map(a => `${a.full_name} (${a.status}${a.absent_note ? ': ' + a.absent_note : ''})`).join('; ')
  ]);
  downloadCSV(`principal_class_attendance_${d.date}.csv`,
    ['Date', 'Class', 'Class Teacher', 'Total', 'Present', 'Absent', 'Late', 'Unmarked', 'Attendance %', 'Absentees'], rows);
};

// ==================== NEW ADMISSION & TEACHER PICK STUDENT BY ID ====================
window.renderAdmissions = async function () {
  setHeader('New Student Admission', 'Take new admissions, collect admission cash/fees, auto-generate Student IDs & parent receipts');
  const [{ students }, { classes }] = await Promise.all([api('/api/school/students?lite=1'), apiCached('/api/school/classes', 45000)]);
  window._admissionsCache = students;

  document.getElementById('page-body').innerHTML = `
    <div id="live-flow-slot"></div>
    <div class="card">
      <div class="card-header">
        <h3>Take New Admission (Auto-Generates Individual Student ID)</h3>
      </div>
      <form id="new-admission-form">
        <div class="form-row">
          <div class="form-group">
            <label>Student Full Name *</label>
            <input id="na-fname" required placeholder="e.g. Aarohi Tiwari" />
          </div>
          <div class="form-group">
            <label>Individual Student ID (leave blank to auto-generate)</label>
            <input id="na-adm" placeholder="Auto-generated e.g. GVS-2026-105" />
          </div>
        </div>
        <div class="form-row">
          <div class="form-group">
            <label>Assign Class (or leave in Admission Pool for Teacher to pick by ID)</label>
            <select id="na-class">
              <option value="Admission Pool|A">Admission Pool (Teacher picks by Student ID)</option>
              ${classes.map(c => `<option value="${esc(c.class_name)}|${esc(c.section)}">${esc(c.class_name)} - Section ${esc(c.section)}</option>`).join('')}
            </select>
          </div>
          <div class="form-group">
            <label>Roll Number (optional)</label>
            <input id="na-roll" placeholder="e.g. 112" />
          </div>
        </div>
        <div class="form-row">
          <div class="form-group"><label>Date of Birth</label><input id="na-dob" type="date" /></div>
          <div class="form-group">
            <label>Gender &amp; Blood Group</label>
            <div style="display:flex;gap:8px;">
              <select id="na-gen"><option>Male</option><option>Female</option><option>Other</option></select>
              <input id="na-bg" placeholder="Blood (e.g. B+)" style="max-width:130px;" />
            </div>
          </div>
        </div>
        <div class="form-group"><label>Residential Address</label><input id="na-addr" placeholder="House No, Area, Kanpur / UP" /></div>

        <hr style="border:none;border-top:1px solid var(--border);margin:14px 0;" />
        <div style="font-weight:700;margin-bottom:10px;font-size:0.9rem;">Family &amp; Guardian Details</div>
        <div class="form-row">
          <div class="form-group"><label>Father Name *</label><input id="na-fn" required placeholder="Father's full name" /></div>
          <div class="form-group"><label>Father Phone *</label><input id="na-fp" required placeholder="+91-98390-XXXXX" /></div>
        </div>
        <div class="form-row">
          <div class="form-group"><label>Father Occupation</label><input id="na-fo" placeholder="Occupation" /></div>
          <div class="form-group"><label>Mother Name</label><input id="na-mn" placeholder="Mother's full name" /></div>
        </div>
        <div class="form-row">
          <div class="form-group"><label>Mother Phone</label><input id="na-mp" placeholder="+91-..." /></div>
          <div class="form-group"><label>Family Email</label><input id="na-em" type="email" placeholder="parent@email.com" /></div>
        </div>

        <hr style="border:none;border-top:1px solid var(--border);margin:14px 0;" />
        <div style="font-weight:700;margin-bottom:10px;font-size:0.9rem;">Cash &amp; Admission Fee Collection (For Parent Receipt)</div>
        <div class="form-row">
          <div class="form-group"><label>Admission Fee (&#8377;)</label><input id="na-adm-fee" type="number" min="0" step="1" value="0" oninput="recalcAdmissionFee()" /></div>
          <div class="form-group"><label>Tuition / Term Fee (&#8377;)</label><input id="na-tui-fee" type="number" min="0" step="1" value="0" oninput="recalcAdmissionFee()" /></div>
        </div>
        <div class="form-row">
          <div class="form-group"><label>Books / Uniform / Other Charges (&#8377;)</label><input id="na-oth-fee" type="number" min="0" step="1" value="0" oninput="recalcAdmissionFee()" /></div>
          <div class="form-group"><label>Discount / Concession (&#8377;)</label><input id="na-disc" type="number" min="0" step="1" value="0" oninput="recalcAdmissionFee()" /></div>
        </div>
        <div class="form-row">
          <div class="form-group">
            <label>Total Cash / Amount Received (&#8377;) *</label>
            <input id="na-total-paid" type="number" min="0" step="1" value="0" style="font-weight:700;" />
          </div>
          <div class="form-group">
            <label>Payment Mode</label>
            <select id="na-pay-mode">
              <option value="Cash">Cash</option>
              <option value="UPI">UPI</option>
              <option value="Card">Card</option>
              <option value="Bank Transfer">Bank Transfer</option>
              <option value="Cheque">Cheque</option>
            </select>
          </div>
        </div>
        <div class="form-group"><label>Fee / Receipt Remarks</label><input id="na-fee-notes" placeholder="e.g. Received at admission counter in cash" /></div>
        <button type="submit" class="btn btn-primary" id="na-submit">Complete Admission &amp; Generate Receipt</button>
      </form>
      <div id="na-created-banner" class="hidden" style="margin-top:14px;padding:12px 16px;background:var(--emerald-soft);border:1px solid #a7f3d0;border-radius:10px;"></div>
    </div>

    <div class="card">
      <div class="card-header">
        <h3>Admissions Register (${students.length})</h3>
      </div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Student ID</th><th>Student Name</th><th>Class / Pool</th><th>Father &amp; Phone</th><th>Cash / Fee Paid</th><th>Status</th><th>Actions</th></tr></thead>
          <tbody>
            ${students.map(s => `
              <tr>
                <td><code><strong>${esc(s.admission_no)}</strong></code></td>
                <td><strong>${esc(s.full_name)}</strong><div class="muted">${esc(s.gender)} • Roll: ${esc(s.roll_number || '-')}</div></td>
                <td>${s.class_name === 'Admission Pool' ? '<span class="badge badge-amber">Admission Pool</span>' : `<span class="badge badge-blue">${esc(s.class_name)} - ${esc(s.section)}</span>`}</td>
                <td>${esc(s.father_name || '-')}<div class="muted">${esc(s.father_phone || '')}</div></td>
                <td>
                  <strong>&#8377;${Number(s.total_paid || 0).toLocaleString('en-IN')}</strong>
                  <div class="muted">${esc(s.payment_mode || 'Cash')}${s.receipt_no ? ` • ${esc(s.receipt_no)}` : ''}</div>
                </td>
                <td>${badgeForStatus(s.status)}</td>
                <td>
                  <div style="display:flex;gap:6px;flex-wrap:wrap;">
                    <button class="btn btn-primary btn-sm" onclick="openAdmissionReceipt(${s.id})">Receipt</button>
                    <button class="btn btn-secondary btn-sm" onclick="viewStudentProfile(${s.id})">Profile</button>
                    <button class="btn btn-secondary btn-sm" onclick="openStudentModal(${s.id})">Edit</button>
                  </div>
                </td>
              </tr>
            `).join('') || '<tr><td colspan="7" class="muted">No admissions yet.</td></tr>'}
          </tbody>
        </table>
      </div>
    </div>
  `;

  document.getElementById('new-admission-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = document.getElementById('na-submit');
    btn.disabled = true;
    try {
      const [clsName, secName] = document.getElementById('na-class').value.split('|');
      const res = await api('/api/school/students', {
        method: 'POST',
        body: JSON.stringify({
          admission_no: document.getElementById('na-adm').value.trim(),
          full_name: document.getElementById('na-fname').value.trim(),
          class_name: clsName,
          section: secName,
          roll_number: document.getElementById('na-roll').value.trim(),
          dob: document.getElementById('na-dob').value,
          gender: document.getElementById('na-gen').value,
          blood_group: document.getElementById('na-bg').value.trim(),
          address: document.getElementById('na-addr').value.trim(),
          father_name: document.getElementById('na-fn').value.trim(),
          father_phone: document.getElementById('na-fp').value.trim(),
          father_occupation: document.getElementById('na-fo').value.trim(),
          mother_name: document.getElementById('na-mn').value.trim(),
          mother_phone: document.getElementById('na-mp').value.trim(),
          family_email: document.getElementById('na-em').value.trim(),
          emergency_contact: document.getElementById('na-fp').value.trim(),
          admission_fee: Number(document.getElementById('na-adm-fee').value || 0),
          tuition_fee: Number(document.getElementById('na-tui-fee').value || 0),
          other_fee: Number(document.getElementById('na-oth-fee').value || 0),
          discount_amount: Number(document.getElementById('na-disc').value || 0),
          total_paid: Number(document.getElementById('na-total-paid').value || 0),
          payment_mode: document.getElementById('na-pay-mode').value,
          fee_notes: document.getElementById('na-fee-notes').value.trim()
        })
      });
      toast(`Admission completed! Student ID: ${res.admission_no} • Receipt: ${res.receipt_no || ''}`);
      await renderAdmissions();
      const banner = document.getElementById('na-created-banner');
      if (banner) {
        banner.classList.remove('hidden');
        banner.innerHTML = `
          <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;">
            <div>
              <strong>Admission Confirmed!</strong> Student ID: <code style="font-size:1rem;">${esc(res.admission_no)}</code> • Receipt: <code>${esc(res.receipt_no || '')}</code> • Paid: <strong>&#8377;${Number(res.student?.total_paid || 0).toLocaleString('en-IN')}</strong> (${esc(res.student?.payment_mode || 'Cash')})
            </div>
            <button type="button" class="btn btn-primary btn-sm" onclick="openAdmissionReceipt(${res.student?.id})">Print / Download Parent Receipt</button>
          </div>
        `;
      }
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      btn.disabled = false;
    }
  });
  loadLiveFlowBanner();
};

window.recalcAdmissionFee = function () {
  const adm = Number(document.getElementById('na-adm-fee')?.value || 0);
  const tui = Number(document.getElementById('na-tui-fee')?.value || 0);
  const oth = Number(document.getElementById('na-oth-fee')?.value || 0);
  const disc = Number(document.getElementById('na-disc')?.value || 0);
  const totalEl = document.getElementById('na-total-paid');
  if (totalEl) totalEl.value = Math.max(0, adm + tui + oth - disc);
};

window.openAdmissionReceipt = async function (studentId) {
  let s = (window._admissionsCache || []).find(x => Number(x.id) === Number(studentId));
  if (!s) {
    const { students } = await api('/api/school/students');
    window._admissionsCache = students;
    s = students.find(x => Number(x.id) === Number(studentId));
  }
  if (!s) return toast('Student record not found', 'error');

  const u = state.user || {};
  const admFee = Number(s.admission_fee || 0);
  const tuiFee = Number(s.tuition_fee || 0);
  const othFee = Number(s.other_fee || 0);
  const disc = Number(s.discount_amount || 0);
  const gross = admFee + tuiFee + othFee;
  const net = Math.max(0, gross - disc);
  const paid = Number(s.total_paid || 0);
  const balance = Math.max(0, net - paid);
  const receiptNo = s.receipt_no || `RCPT-${new Date().getFullYear()}-${String(1000 + Number(s.id))}`;
  const payDate = s.payment_date || s.created_at || new Date().toISOString();
  const dateStr = new Date(payDate).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });

  openModal(`Parent Admission Receipt — ${receiptNo}`, `
    <div id="printable-admission-receipt" style="background:#fff;color:#111827;padding:20px;border:1px solid #cbd5e1;border-radius:10px;">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;border-bottom:2px solid #0f172a;padding-bottom:12px;margin-bottom:14px;">
        <div>
          <div style="font-size:1.2rem;font-weight:800;color:#0f172a;">${esc(u.school_name || 'edu.just-say.in School')}</div>
          <div style="font-size:0.82rem;color:#475569;">${esc(u.school_city || '')}${u.school_district ? `, ${esc(u.school_district)}` : ''} • ${esc(u.school_board || '')} • School ID: ${esc(u.school_code || '')}</div>
        </div>
        <div style="text-align:right;">
          <div style="font-size:0.85rem;font-weight:800;color:#1d4ed8;text-transform:uppercase;">Admission Fee Receipt</div>
          <div style="font-size:0.85rem;"><strong>Receipt #:</strong> ${esc(receiptNo)}</div>
          <div style="font-size:0.82rem;color:#475569;">Date: ${esc(dateStr)}</div>
        </div>
      </div>

      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px 16px;font-size:0.88rem;margin-bottom:14px;background:#f8fafc;padding:10px 12px;border-radius:8px;">
        <div><strong>Student Name:</strong> ${esc(s.full_name)}</div>
        <div><strong>Student ID:</strong> ${esc(s.admission_no)}</div>
        <div><strong>Father / Guardian:</strong> ${esc(s.father_name || '-')}</div>
        <div><strong>Parent Phone:</strong> ${esc(s.father_phone || s.guardian_phone || '-')}</div>
        <div><strong>Class / Pool:</strong> ${esc(s.class_name)}${s.section ? ` - ${esc(s.section)}` : ''}</div>
        <div><strong>Payment Mode:</strong> ${esc(s.payment_mode || 'Cash')}</div>
      </div>

      <table style="width:100%;border-collapse:collapse;font-size:0.88rem;margin-bottom:14px;">
        <thead>
          <tr style="background:#f1f5f9;">
            <th style="text-align:left;padding:8px;border:1px solid #cbd5e1;">Fee Particulars</th>
            <th style="text-align:right;padding:8px;border:1px solid #cbd5e1;">Amount (&#8377;)</th>
          </tr>
        </thead>
        <tbody>
          <tr><td style="padding:8px;border:1px solid #cbd5e1;">Admission Fee</td><td style="text-align:right;padding:8px;border:1px solid #cbd5e1;">&#8377;${admFee.toLocaleString('en-IN')}</td></tr>
          <tr><td style="padding:8px;border:1px solid #cbd5e1;">Tuition / Term Fee</td><td style="text-align:right;padding:8px;border:1px solid #cbd5e1;">&#8377;${tuiFee.toLocaleString('en-IN')}</td></tr>
          <tr><td style="padding:8px;border:1px solid #cbd5e1;">Books / Uniform / Other Charges</td><td style="text-align:right;padding:8px;border:1px solid #cbd5e1;">&#8377;${othFee.toLocaleString('en-IN')}</td></tr>
          ${disc > 0 ? `<tr><td style="padding:8px;border:1px solid #cbd5e1;color:#15803d;">Discount / Concession</td><td style="text-align:right;padding:8px;border:1px solid #cbd5e1;color:#15803d;">- &#8377;${disc.toLocaleString('en-IN')}</td></tr>` : ''}
          <tr style="background:#ecfdf5;font-weight:800;">
            <td style="padding:9px;border:1px solid #cbd5e1;">Total Cash / Amount Paid (${esc(s.payment_mode || 'Cash')})</td>
            <td style="text-align:right;padding:9px;border:1px solid #cbd5e1;">&#8377;${paid.toLocaleString('en-IN')}</td>
          </tr>
          ${balance > 0 ? `<tr><td style="padding:8px;border:1px solid #cbd5e1;color:#b45309;">Balance Due</td><td style="text-align:right;padding:8px;border:1px solid #cbd5e1;color:#b45309;">&#8377;${balance.toLocaleString('en-IN')}</td></tr>` : ''}
        </tbody>
      </table>

      ${s.fee_notes ? `<div style="font-size:0.82rem;color:#475569;margin-bottom:14px;"><strong>Remarks:</strong> ${esc(s.fee_notes)}</div>` : ''}

      <div style="display:flex;justify-content:space-between;align-items:flex-end;margin-top:24px;padding-top:10px;border-top:1px dashed #cbd5e1;font-size:0.8rem;color:#475569;">
        <div>Parent Copy • Generated via edu.just-say.in</div>
        <div style="text-align:right;">
          <div style="height:26px;"></div>
          <div style="border-top:1px solid #475569;padding-top:4px;">Authorized Signatory / Cashier</div>
        </div>
      </div>
    </div>
    <div class="modal-actions" style="margin-top:14px;">
      <button type="button" class="btn btn-secondary" onclick="closeModal()">Close</button>
      <button type="button" class="btn btn-primary" onclick="printAdmissionReceipt('${esc(receiptNo)}')">Print / Save PDF</button>
    </div>
  `);
};

window.printAdmissionReceipt = function (receiptNo) {
  const el = document.getElementById('printable-admission-receipt');
  if (!el) return;
  const w = window.open('', '_blank', 'width=820,height=680');
  if (!w) return window.print();
  w.document.write(`<!DOCTYPE html><html><head><title>Admission Receipt ${esc(receiptNo || '')}</title><style>body{font-family:system-ui,-apple-system,sans-serif;padding:24px;color:#111827;}@media print{body{padding:0;}}</style></head><body>${el.outerHTML}<script>window.onload=function(){window.print();};</script></body></html>`);
  w.document.close();
};

window.openPickStudentByIdModal = function (classId, cname, sec) {
  openModal(`Pick Student by ID — ${cname} (${sec})`, `
    <p class="muted" style="margin-top:0;">Enter the Student ID issued during admission to load the full student &amp; family profile and add them to <strong>${esc(cname)} - ${esc(sec)}</strong>.</p>
    <div style="display:flex;gap:8px;margin-bottom:14px;">
      <input id="pick-adm-inp" placeholder="Enter Student ID (e.g. GVS-2026-104)" />
      <button type="button" class="btn btn-primary" onclick="lookupStudentForClass(${classId}, '${esc(cname)}', '${esc(sec)}')">Fetch Profile</button>
    </div>
    <div id="pick-preview"></div>
  `);
};

window.lookupStudentForClass = async function (classId, cname, sec) {
  const adm = document.getElementById('pick-adm-inp').value.trim();
  const prev = document.getElementById('pick-preview');
  if (!adm) { toast('Enter a Student ID', 'error'); return; }
  prev.innerHTML = '<div class="muted">Fetching student profile...</div>';
  try {
    const { student: s } = await api(`/api/school/students/lookup?admission_no=${encodeURIComponent(adm)}`);
    prev.innerHTML = `
      <div style="border:1px solid var(--border);border-radius:10px;padding:12px;background:var(--surface-2);">
        <div style="display:flex;align-items:center;gap:12px;margin-bottom:10px;">
          ${avatarHTML(s.photo_data, s.full_name)}
          <div>
            <strong>${esc(s.full_name)}</strong> (<code>${esc(s.admission_no)}</code>)
            <div class="muted">Current: ${esc(s.class_name)} - ${esc(s.section)} • ${esc(s.gender)} • DOB: ${esc(s.dob || '-')}</div>
          </div>
        </div>
        <div class="muted" style="margin-bottom:10px;">
          <strong>Father:</strong> ${esc(s.father_name || '-')} (${esc(s.father_phone || '-')})<br/>
          <strong>Mother:</strong> ${esc(s.mother_name || '-')} (${esc(s.mother_phone || '-')})<br/>
          <strong>Address:</strong> ${esc(s.address || '-')}
        </div>
        <div class="form-group">
          <label>Assign Roll Number in ${esc(cname)}-${esc(sec)} (optional)</label>
          <input id="pick-roll-inp" value="${esc(s.roll_number || '')}" placeholder="e.g. 105" />
        </div>
        <div class="modal-actions">
          <button type="button" class="btn btn-secondary" onclick="closeModal()">Cancel</button>
          <button type="button" class="btn btn-primary" onclick="confirmEnrollById(${classId}, '${esc(s.admission_no)}')">Add to ${esc(cname)}-${esc(sec)}</button>
        </div>
      </div>
    `;
  } catch (err) {
    prev.innerHTML = `<div class="alert-error">${esc(err.message)}</div>`;
  }
};

window.confirmEnrollById = async function (classId, adm) {
  try {
    const roll = document.getElementById('pick-roll-inp')?.value.trim() || '';
    const res = await api(`/api/school/classes/${classId}/enroll-by-id`, {
      method: 'POST',
      body: JSON.stringify({ admission_no: adm, roll_number: roll })
    });
    closeModal();
    toast(`Added ${res.student.full_name} (${adm}) to your class`);
    viewClassDetail(classId);
  } catch (err) { toast(err.message, 'error'); }
};
