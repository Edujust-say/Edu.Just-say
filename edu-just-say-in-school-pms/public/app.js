const state = {
  user: null,
  loginMode: 'school',
  activeTab: null
};

const UP_DISTRICTS = [
  'Kanpur Nagar',
  'Kanpur Dehat',
  'Unnao',
  'Lucknow',
  'Fatehpur',
  'Kannauj',
  'Etawah',
  'Auraiya',
  'Rae Bareli',
  'Jhansi',
  'Prayagraj'
];

function esc(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatINR(num) {
  const n = Number(num || 0);
  return '₹' + n.toLocaleString('en-IN', { maximumFractionDigits: 0 });
}

function toast(msg, type = 'success') {
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = msg;
  document.getElementById('toast-container').appendChild(el);
  setTimeout(() => el.remove(), 3500);
}

const _apiGetCache = new Map();
const _apiInflight = new Map();

async function api(url, options = {}) {
  const method = String(options.method || 'GET').toUpperCase();
  if (method !== 'GET') _apiGetCache.clear();
  const res = await fetch(url, {
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

window.apiCached = function (url, ttlMs = 30000) {
  const hit = _apiGetCache.get(url);
  if (hit && Date.now() < hit.exp) return Promise.resolve(hit.data);
  if (_apiInflight.has(url)) return _apiInflight.get(url);
  const p = api(url).then((data) => {
    _apiGetCache.set(url, { data, exp: Date.now() + ttlMs });
    _apiInflight.delete(url);
    return data;
  }).catch((err) => {
    _apiInflight.delete(url);
    throw err;
  });
  _apiInflight.set(url, p);
  return p;
};

function badgeForStatus(status) {
  const map = {
    'active': 'badge-green',
    'Active': 'badge-green',
    'Compliant': 'badge-green',
    'Good': 'badge-green',
    'Resolved': 'badge-green',
    'Completed': 'badge-green',
    'Allocated': 'badge-blue',
    'Available': 'badge-green',
    'Scheduled': 'badge-blue',
    'PTM': 'badge-blue',
    'School Event': 'badge-green',
    'Complaint': 'badge-red',
    'Task': 'badge-amber',
    'Notice': 'badge-slate',
    'In Progress': 'badge-blue',
    'Open': 'badge-amber',
    'Fair': 'badge-amber',
    'Renewal Due': 'badge-amber',
    'Needs Repair': 'badge-amber',
    'Reserved': 'badge-slate',
    'Alumni': 'badge-slate',
    'Transferred': 'badge-amber',
    'Closed': 'badge-slate',
    'Pending': 'badge-amber',
    'Under Maintenance': 'badge-red',
    'Condemned': 'badge-red',
    'suspended': 'badge-red',
    'Urgent': 'badge-red',
    'High': 'badge-amber',
    'Medium': 'badge-blue',
    'Low': 'badge-slate'
  };
  return `<span class="badge ${map[status] || 'badge-slate'}">${esc(status)}</span>`;
}

// ==================== LOGIN & AUTH ====================
function setLoginMode(mode) {
  state.loginMode = mode;
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.mode === mode);
  });
  const schoolGroup = document.getElementById('school-code-group');
  const schoolInput = document.getElementById('login-school-code');
  const heading = document.getElementById('login-heading');
  const sub = document.getElementById('login-sub');

  if (mode === 'super_admin') {
    schoolGroup.classList.add('hidden');
    schoolInput.required = false;
    heading.textContent = 'edu.just-say.in Super Admin';
    sub.textContent = 'Sign in with your Super Admin email or username to manage School IDs and logins.';
  } else {
    schoolGroup.classList.remove('hidden');
    schoolInput.required = true;
    heading.textContent = 'Sign in to School Portal';
    sub.textContent = 'Enter your School ID issued by edu.just-say.in and your credentials.';
  }
  document.getElementById('login-error').classList.add('hidden');
}

window.fillDemo = function (preset) {
  if (preset === 'super_admin') {
    setLoginMode('super_admin');
    document.getElementById('login-username').value = 'superadmin';
    document.getElementById('login-password').value = 'JustSay@2026';
  } else if (preset === 'kanpur_school') {
    setLoginMode('school');
    document.getElementById('login-school-code').value = 'KAN-GVS-001';
    document.getElementById('login-username').value = 'principal';
    document.getElementById('login-password').value = 'Kanpur@123';
  } else if (preset === 'teacher_10a') {
    setLoginMode('school');
    document.getElementById('login-school-code').value = 'KAN-GVS-001';
    document.getElementById('login-username').value = 'teacher_10a';
    document.getElementById('login-password').value = 'Teacher@123';
  } else if (preset === 'subject_math') {
    setLoginMode('school');
    document.getElementById('login-school-code').value = 'KAN-GVS-001';
    document.getElementById('login-username').value = 'math_sir';
    document.getElementById('login-password').value = 'Subject@123';
  } else if (preset === 'branch_head') {
    setLoginMode('school');
    document.getElementById('login-school-code').value = 'KAN-GVS-001';
    document.getElementById('login-username').value = 'kalyanpur_head';
    document.getElementById('login-password').value = 'Branch@123';
  } else if (preset === 'unnao_school') {
    setLoginMode('school');
    document.getElementById('login-school-code').value = 'UNN-SVM-002';
    document.getElementById('login-username').value = 'admin';
    document.getElementById('login-password').value = 'Unnao@123';
  }
};

document.querySelectorAll('.tab-btn').forEach((btn) => {
  btn.addEventListener('click', () => setLoginMode(btn.dataset.mode));
});

document.getElementById('login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const errEl = document.getElementById('login-error');
  errEl.classList.add('hidden');
  const btn = document.getElementById('login-submit-btn');
  btn.disabled = true;
  btn.textContent = 'Signing in...';

  try {
    const payload = {
      mode: state.loginMode,
      school_code: document.getElementById('login-school-code').value.trim(),
      username: document.getElementById('login-username').value.trim(),
      password: document.getElementById('login-password').value
    };
    const data = await api('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload)
    });
    state.user = data.user;
    enterApp();
  } catch (err) {
    errEl.textContent = err.message;
    errEl.classList.remove('hidden');
  } finally {
    btn.disabled = false;
    btn.textContent = 'Sign In';
  }
});

window.openForgotPasswordModal = function () {
  const isSchool = state.loginMode !== 'super_admin';
  openModal('Forgot Password — Reset via Email', `
    <p class="muted" style="margin-top:0;">Enter your registered email address${isSchool ? ' and School ID' : ''}. We will send a password reset link (valid for 15 minutes).</p>
    <form id="forgot-pw-form">
      ${isSchool ? `
        <div class="form-group">
          <label>School ID *</label>
          <input id="fp-school" value="${esc(document.getElementById('login-school-code')?.value || '')}" placeholder="e.g. KAN-GVS-001" required />
        </div>
      ` : ''}
      <div class="form-group">
        <label>Registered Email Address *</label>
        <input id="fp-email" type="email" placeholder="e.g. principal@gangavalley.edu.in" required />
      </div>
      <div id="fp-msg" class="muted" style="margin-bottom:10px;"></div>
      <div class="modal-actions">
        <button type="button" class="btn btn-secondary" onclick="closeModal()">Cancel</button>
        <button type="submit" class="btn btn-primary" id="fp-submit">Send Reset Link</button>
      </div>
    </form>
  `);
  document.getElementById('forgot-pw-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = document.getElementById('fp-submit');
    btn.disabled = true;
    btn.textContent = 'Sending...';
    try {
      const res = await api('/api/auth/forgot-password', {
        method: 'POST',
        body: JSON.stringify({
          mode: state.loginMode,
          school_code: isSchool ? document.getElementById('fp-school').value.trim() : '',
          email: document.getElementById('fp-email').value.trim()
        })
      });
      closeModal();
      toast(res.message || 'Reset link sent to your email.');
    } catch (err) {
      document.getElementById('fp-msg').innerHTML = `<span style="color:var(--red);">${esc(err.message)}</span>`;
    } finally {
      btn.disabled = false;
      btn.textContent = 'Send Reset Link';
    }
  });
};

window.openResetPasswordModal = function (token) {
  openModal('Set New Password', `
    <form id="reset-pw-token-form">
      <div class="form-group">
        <label>New Password (min 8 characters) *</label>
        <input id="rp-new-pw" type="password" minlength="8" required placeholder="Enter new password" />
      </div>
      <div class="form-group">
        <label>Confirm New Password *</label>
        <input id="rp-confirm-pw" type="password" minlength="8" required placeholder="Re-enter new password" />
      </div>
      <div id="rp-msg" class="muted" style="margin-bottom:10px;"></div>
      <div class="modal-actions">
        <button type="button" class="btn btn-secondary" onclick="closeModal()">Cancel</button>
        <button type="submit" class="btn btn-primary">Reset Password</button>
      </div>
    </form>
  `);
  document.getElementById('reset-pw-token-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const p1 = document.getElementById('rp-new-pw').value;
    const p2 = document.getElementById('rp-confirm-pw').value;
    if (p1 !== p2) {
      document.getElementById('rp-msg').innerHTML = '<span style="color:var(--red);">Passwords do not match.</span>';
      return;
    }
    try {
      const res = await api('/api/auth/reset-password', {
        method: 'POST',
        body: JSON.stringify({ token, new_password: p1 })
      });
      window.history.replaceState({}, document.title, window.location.pathname);
      closeModal();
      toast(res.message || 'Password reset successfully!');
    } catch (err) {
      document.getElementById('rp-msg').innerHTML = `<span style="color:var(--red);">${esc(err.message)}</span>`;
    }
  });
};

window.logout = async function () {
  await api('/api/auth/logout', { method: 'POST' }).catch(() => {});
  state.user = null;
  state.activeTab = null;
  document.getElementById('app-view').classList.add('hidden');
  document.getElementById('login-view').classList.remove('hidden');
  toast('Signed out securely');
};

// ==================== MODAL HELPERS ====================
function openModal(title, html) {
  document.getElementById('modal-title').textContent = title;
  document.getElementById('modal-body').innerHTML = html;
  document.getElementById('modal-backdrop').classList.remove('hidden');
}

window.closeModal = function () {
  document.getElementById('modal-backdrop').classList.add('hidden');
  document.getElementById('modal-body').innerHTML = '';
};

window.openChangePasswordModal = function () {
  openModal('Change Account Password', `
    <form id="change-pw-form">
      <div class="form-group">
        <label>Current Password</label>
        <input type="password" id="cp-current" required />
      </div>
      <div class="form-group">
        <label>New Password (min 8 chars)</label>
        <input type="password" id="cp-new" minlength="8" required />
      </div>
      <div class="modal-actions">
        <button type="button" class="btn btn-secondary" onclick="closeModal()">Cancel</button>
        <button type="submit" class="btn btn-primary">Update Password</button>
      </div>
    </form>
  `);
  document.getElementById('change-pw-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({
          current_password: document.getElementById('cp-current').value,
          new_password: document.getElementById('cp-new').value
        })
      });
      closeModal();
      toast('Password updated successfully');
    } catch (err) {
      toast(err.message, 'error');
    }
  });
};

// ==================== APP NAVIGATION ====================
window.applySchoolWallpaper = function (dataUrl) {
  const main = document.querySelector('.main-content');
  if (!main) return;
  if (dataUrl && dataUrl.startsWith('data:image/')) {
    main.style.backgroundImage = `linear-gradient(rgba(244, 246, 251, 0.86), rgba(244, 246, 251, 0.86)), url("${dataUrl}")`;
    main.style.backgroundSize = 'cover';
    main.style.backgroundPosition = 'center';
    main.style.backgroundAttachment = 'fixed';
  } else {
    main.style.backgroundImage = '';
    main.style.backgroundSize = '';
    main.style.backgroundPosition = '';
    main.style.backgroundAttachment = '';
  }
};

function enterApp() {
  document.getElementById('login-view').classList.add('hidden');
  document.getElementById('app-view').classList.remove('hidden');

  const u = state.user;
  applySchoolWallpaper(u.school_wallpaper || '');
  document.getElementById('user-display-name').textContent = u.full_name;
  document.getElementById('user-display-role').textContent =
    u.role === 'super_admin' ? 'Super Admin • edu.just-say.in' : `${u.role.replace('_', ' ')} • ${u.school_code}`;

  const badges = document.getElementById('topbar-badges');
  if (u.role === 'super_admin') {
    document.getElementById('sidebar-subtitle').textContent = 'Platform Super Admin';
    badges.innerHTML = `<span class="badge badge-blue">edu.just-say.in Network</span><span class="badge badge-green">Kanpur &amp; UP Region</span>`;
    buildNav([
      { id: 'admin_overview', label: 'Platform Overview' },
      { id: 'admin_schools', label: 'Schools & School IDs' },
      { id: 'admin_logs', label: 'Security Audit Logs' }
    ]);
    navigate('admin_overview');
  } else if (u.role === 'class_teacher') {
    document.getElementById('sidebar-subtitle').textContent = u.school_name || 'Class Teacher Portal';
    badges.innerHTML = `<span class="badge badge-blue">School ID: ${esc(u.school_code)}</span><span class="badge badge-green">Class Teacher</span>`;
    buildNav([
      { id: 'teacher_my_class', label: 'My Class, Papers & Results' },
      { id: 'teacher_attendance', label: 'Daily Live Attendance' },
      { id: 'top_performers', label: 'Top Performers & Score' },
      { id: 'subject_reports', label: 'Subject Reports' },
      { id: 'teacher_tickets', label: 'Classroom Tickets' },
      { id: 'live_notifications', label: 'Live Notifications' }
    ]);
    navigate('teacher_my_class');
  } else if (u.role === 'subject_teacher') {
    document.getElementById('sidebar-subtitle').textContent = u.school_name || 'Subject Teacher Portal';
    badges.innerHTML = `<span class="badge badge-blue">School ID: ${esc(u.school_code)}</span><span class="badge badge-green">${esc(u.subject_specialty || 'Subject Teacher')}</span>`;
    buildNav([
      { id: 'subject_reports', label: 'Share Subject Reports' },
      { id: 'school_students', label: 'Classes & Students' },
      { id: 'teacher_attendance', label: 'Daily Live Attendance' },
      { id: 'top_performers', label: 'Top Performers & Score' },
      { id: 'teacher_tickets', label: 'Classroom Tickets' },
      { id: 'live_notifications', label: 'Live Notifications' }
    ]);
    navigate('subject_reports');
  } else {
    document.getElementById('sidebar-subtitle').textContent = u.branch_name || u.school_name || 'School PMS';
    badges.innerHTML = `<span class="badge badge-blue">School ID: ${esc(u.school_code)}</span><span class="badge badge-green">${esc(u.branch_name || u.school_city)} (${esc(u.school_board)})</span>`;
    const items = [
      { id: 'school_dashboard', label: 'Campus Dashboard' },
      { id: 'school_admissions', label: 'New Admission' },
      { id: 'principal_reports', label: 'Attendance & Teacher Reports' },
      { id: 'school_students', label: 'Classes & Students' },
      { id: 'school_timetable', label: 'Timetable (Train Coach)' },
      { id: 'top_performers', label: 'Top Performers & Teachers' },
      { id: 'school_branches', label: 'Properties / Branches' },
      { id: 'live_notifications', label: 'Live Flow Notifications' },
      { id: 'school_buildings', label: 'Buildings & Blocks' },
      { id: 'school_rooms', label: 'Rooms & Spaces' },
      { id: 'school_assets', label: 'Property Assets' },
      { id: 'school_tickets', label: 'Maintenance & Budgets' },
      { id: 'school_vendors', label: 'Local Vendors' },
      { id: 'school_staff', label: 'Staff, Teachers & Profile' }
    ];
    buildNav(items);
    navigate('school_dashboard');
  }
}

function buildNav(items) {
  const nav = document.getElementById('sidebar-nav');
  nav.innerHTML = items.map((item) => `
    <button type="button" class="nav-item" data-tab="${item.id}">${esc(item.label)}</button>
  `).join('');
  nav.querySelectorAll('.nav-item').forEach((btn) => {
    btn.addEventListener('click', () => navigate(btn.dataset.tab));
  });
}

async function navigate(tab) {
  state.activeTab = tab;
  document.querySelectorAll('.nav-item').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === tab);
  });

  const body = document.getElementById('page-body');
  body.innerHTML = '<div class="card"><div class="muted">Loading...</div></div>';

  try {
    switch (tab) {
      case 'admin_overview': return await renderAdminOverview();
      case 'admin_schools': return await renderAdminSchools();
      case 'admin_logs': return await renderAdminLogs();
      case 'school_dashboard': return await renderSchoolDashboard();
      case 'school_admissions': return await renderAdmissions();
      case 'principal_reports': return await renderPrincipalReports();
      case 'teacher_my_class': return await viewClassDetail(state.user.assigned_class_id);
      case 'teacher_attendance': return await renderTeacherAttendance();
      case 'teacher_tickets': return await renderTeacherTickets();
      case 'subject_reports': return await renderSubjectReports();
      case 'top_performers': return await renderTopPerformersAndTeacherProfile();
      case 'school_timetable': return await renderTimetableCoaches();
      case 'school_branches': return await renderBranches();
      case 'live_notifications': return await renderNotificationsCenter();
      case 'school_students': return await renderClassesDirectory();
      case 'school_buildings': return await renderBuildings();
      case 'school_rooms': return await renderRooms();
      case 'school_assets': return await renderAssets();
      case 'school_tickets': return await renderTickets();
      case 'school_vendors': return await renderVendors();
      case 'school_staff': return await renderStaffAndProfile();
    }
  } catch (err) {
    body.innerHTML = `<div class="alert-error">${esc(err.message)}</div>`;
  }
}

function setHeader(title, subtitle) {
  document.getElementById('page-title').textContent = title;
  document.getElementById('page-subtitle').textContent = subtitle;
}

// ==================== SUPER ADMIN VIEWS ====================
async function renderAdminOverview() {
  setHeader('Platform Overview', 'edu.just-say.in School Property Management across Kanpur & nearby UP');
  const [data, plansRes] = await Promise.all([api('/api/admin/overview'), api('/api/admin/plans')]);
  const plans = plansRes.plans || [];
  window._adminPlansCache = plans;
  document.getElementById('page-body').innerHTML = `
    <div id="live-flow-slot"></div>
    <div id="live-top3-corner-slot"></div>
    <div class="kpi-grid">
      <div class="kpi-card">
        <div class="kpi-label">Total Schools Onboarded</div>
        <div class="kpi-value">${esc(data.total_schools)}</div>
        <div class="kpi-sub">${esc(data.active_schools)} active campuses</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Campus Buildings</div>
        <div class="kpi-value">${esc(data.total_buildings)}</div>
        <div class="kpi-sub">Across all registered schools</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Rooms &amp; Labs</div>
        <div class="kpi-value">${esc(data.total_rooms)}</div>
        <div class="kpi-sub">Tracked spaces</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Open Maintenance Tickets</div>
        <div class="kpi-value">${esc(data.open_tickets)}</div>
        <div class="kpi-sub">${esc(data.total_assets)} total asset units</div>
      </div>
    </div>

    <div class="grid-2">
      <div class="card">
        <div class="card-header">
          <h3>Regional Coverage (Kanpur &amp; Nearby Districts)</h3>
          <button class="btn btn-primary btn-sm" onclick="navigate('admin_schools')">Manage Schools</button>
        </div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>District</th><th>Schools</th></tr></thead>
            <tbody>
              ${data.districts.map(d => `<tr><td>${esc(d.district)}</td><td><strong>${esc(d.school_count)}</strong></td></tr>`).join('')}
            </tbody>
          </table>
        </div>
      </div>

      <div class="card">
        <div class="card-header"><h3>Quick Onboarding &amp; Security</h3></div>
        <p class="muted">Create a dedicated School ID (e.g., <code>KAN-DPS-003</code>) and School Admin login, or update your Super Admin email &amp; password.</p>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button class="btn btn-primary" onclick="openCreateSchoolModal()">+ Create New School ID &amp; Login</button>
          <button class="btn btn-secondary" onclick="openAdminSecurityModal()">Account Security (${esc(state.user.email || state.user.username)})</button>
        </div>
      </div>
    </div>

    <div class="card">
      <div class="card-header">
        <h3>Subscription Plans &amp; Costing (Visible to Schools)</h3>
      </div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Plan Name</th><th>Total Cost (&#8377;)</th><th>Billing Cycle</th><th>Limits</th><th>Included Features</th><th>Action</th></tr></thead>
          <tbody>
            ${plans.map(p => `
              <tr>
                <td><strong>${esc(p.plan_name)}</strong></td>
                <td><strong>&#8377;${Number(p.price_inr || 0).toLocaleString('en-IN')}</strong></td>
                <td>${esc(p.billing_cycle)}</td>
                <td>${esc(p.max_branches)} branch(es) • ${esc(p.max_students)} students</td>
                <td class="muted">${esc(p.description)}</td>
                <td><button class="btn btn-secondary btn-sm" onclick="openEditPlanModal(${p.id})">Edit Cost</button></td>
              </tr>
            `).join('') || '<tr><td colspan="6" class="muted">No plans configured.</td></tr>'}
          </tbody>
        </table>
      </div>
    </div>
  `;
  loadLiveFlowBanner();
  mountLiveTop3CornerWidget();
}

async function renderAdminSchools() {
  setHeader('Schools & School IDs', 'Create school accounts, issue login credentials, set plan pricing, or suspend access');
  const { schools } = await api('/api/admin/schools');
  window._adminSchoolsCache = schools;
  document.getElementById('page-body').innerHTML = `
    <div class="card">
      <div class="card-header">
        <h3>Registered Schools (${schools.length})</h3>
        <button class="btn btn-primary" onclick="openCreateSchoolModal()">+ Create School ID &amp; Login</button>
      </div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>School ID</th>
              <th>School Name &amp; Board</th>
              <th>City / District</th>
              <th>Primary Login</th>
              <th>Campus Stats</th>
              <th>Status</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            ${schools.map(s => `
              <tr>
                <td>
                  <strong>${esc(s.school_code)}</strong>
                  <div class="muted">${esc(s.subscription_plan)} • <strong>&#8377;${Number(s.effective_price_inr || 0).toLocaleString('en-IN')}</strong>/${esc(s.plan_billing_cycle || 'Yearly')}</div>
                  ${s.subscription_expires_at ? `<div class="muted">Valid till: ${new Date(s.subscription_expires_at).toLocaleDateString('en-IN')}</div>` : ''}
                </td>
                <td><strong>${esc(s.name)}</strong><div class="muted">${esc(s.board)} • ${esc(s.principal_name)}</div></td>
                <td>${esc(s.city)}<div class="muted">${esc(s.district)}</div></td>
                <td><code>${esc(s.primary_username || 'N/A')}</code></td>
                <td>${esc(s.buildings_count)} bldgs • ${esc(s.rooms_count)} rooms • ${esc(s.open_tickets_count)} tickets</td>
                <td>${badgeForStatus(s.status)}</td>
                <td>
                  <div style="display:flex;gap:6px;flex-wrap:wrap;">
                    <button class="btn btn-secondary btn-sm" onclick="openEditSchoolPlanModal(${s.id})">
                      Plan / Cost
                    </button>
                    <button class="btn btn-secondary btn-sm" onclick="toggleSchoolStatus(${s.id}, '${s.status}')">
                      ${s.status === 'active' ? 'Suspend' : 'Activate'}
                    </button>
                    <button class="btn btn-secondary btn-sm" onclick="openResetSchoolPwModal(${s.id}, '${esc(s.school_code)}')">
                      Reset PW
                    </button>
                  </div>
                </td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;
  loadLiveFlowBanner();
  mountLiveTop3CornerWidget();
}

window.openAdminSecurityModal = function () {
  const u = state.user || {};
  openModal('Super Admin Account Security', `
    <form id="admin-security-form">
      <p class="muted" style="margin-bottom:12px;">Update your Super Admin login email, username, or password. Current password is required to save changes.</p>
      <div class="form-row">
        <div class="form-group">
          <label>Login Username</label>
          <input id="sa-username" required value="${esc(u.username || '')}" />
        </div>
        <div class="form-group">
          <label>Recovery &amp; Login Email</label>
          <input id="sa-email" type="email" required value="${esc(u.email || '')}" />
        </div>
      </div>
      <div class="form-group">
        <label>Full Name</label>
        <input id="sa-fullname" value="${esc(u.full_name || '')}" />
      </div>
      <div class="form-row">
        <div class="form-group">
          <label>Current Password (Required)</label>
          <input id="sa-current-pw" type="password" required placeholder="Enter current password" />
        </div>
        <div class="form-group">
          <label>New Password (Optional, min 8 chars)</label>
          <input id="sa-new-pw" type="password" minlength="8" placeholder="Leave blank to keep current" />
        </div>
      </div>
      <div id="sa-err" class="alert alert-error hidden"></div>
      <div class="modal-actions">
        <button type="button" class="btn btn-secondary" onclick="closeModal()">Cancel</button>
        <button type="submit" class="btn btn-primary">Save Security Settings</button>
      </div>
    </form>
  `);
  document.getElementById('admin-security-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const errEl = document.getElementById('sa-err');
    errEl.classList.add('hidden');
    try {
      const res = await api('/api/admin/account', {
        method: 'PATCH',
        body: {
          username: document.getElementById('sa-username').value.trim(),
          email: document.getElementById('sa-email').value.trim(),
          full_name: document.getElementById('sa-fullname').value.trim(),
          current_password: document.getElementById('sa-current-pw').value,
          new_password: document.getElementById('sa-new-pw').value
        }
      });
      state.user = res.user;
      closeModal();
      alert('Super Admin security settings updated!');
      renderSuperAdminDashboard();
    } catch (err) {
      errEl.textContent = err.message;
      errEl.classList.remove('hidden');
    }
  });
};

window.openCreateSchoolModal = function () {
  openModal('Create New School ID & Admin Login', `
    <form id="create-school-form">
      <div class="form-row">
        <div class="form-group">
          <label>School Name *</label>
          <input id="cs-name" placeholder="e.g. Kanpur Modern Academy" required />
        </div>
        <div class="form-group">
          <label>School ID (leave blank to auto-generate)</label>
          <input id="cs-code" placeholder="e.g. KAN-KMA-003" />
        </div>
      </div>
      <div class="form-row">
        <div class="form-group">
          <label>City *</label>
          <input id="cs-city" value="Kanpur" required />
        </div>
        <div class="form-group">
          <label>District</label>
          <select id="cs-district">
            ${UP_DISTRICTS.map(d => `<option value="${esc(d)}">${esc(d)}</option>`).join('')}
          </select>
        </div>
      </div>
      <div class="form-row">
        <div class="form-group">
          <label>Board Affiliation</label>
          <select id="cs-board">
            <option>CBSE</option>
            <option>ICSE / ISC</option>
            <option>UP Board</option>
            <option>IB / Cambridge</option>
          </select>
        </div>
        <div class="form-group">
          <label>Subscription Plan</label>
          <select id="cs-plan">
            <option>Campus Pro</option>
            <option>Standard</option>
            <option>Enterprise Multi-Campus</option>
          </select>
        </div>
      </div>
      <div class="form-row">
        <div class="form-group">
          <label>Principal / Admin Full Name</label>
          <input id="cs-admin-name" placeholder="e.g. Dr. R.K. Verma" />
        </div>
        <div class="form-group">
          <label>Contact Phone</label>
          <input id="cs-phone" placeholder="+91-98390-XXXXX" />
        </div>
      </div>
      <div class="form-row">
        <div class="form-group">
          <label>Contact Email</label>
          <input id="cs-email" type="email" placeholder="office@school.edu.in" />
        </div>
        <div class="form-group">
          <label>Pincode</label>
          <input id="cs-pincode" placeholder="208001" />
        </div>
      </div>
      <div class="form-group">
        <label>Campus Address</label>
        <input id="cs-address" placeholder="Street, Area, Kanpur" />
      </div>
      <hr style="border:none;border-top:1px solid var(--border);margin:14px 0;" />
      <div class="form-row">
        <div class="form-group">
          <label>School Admin Username *</label>
          <input id="cs-username" value="principal" required />
        </div>
        <div class="form-group">
          <label>Initial Password (min 6 chars) *</label>
          <input id="cs-password" type="text" value="School@2026" minlength="6" required />
        </div>
      </div>
      <div class="modal-actions">
        <button type="button" class="btn btn-secondary" onclick="closeModal()">Cancel</button>
        <button type="submit" class="btn btn-primary">Create School &amp; Login</button>
      </div>
    </form>
  `);

  document.getElementById('create-school-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const res = await api('/api/admin/schools', {
        method: 'POST',
        body: JSON.stringify({
          name: document.getElementById('cs-name').value.trim(),
          school_code: document.getElementById('cs-code').value.trim(),
          city: document.getElementById('cs-city').value.trim(),
          district: document.getElementById('cs-district').value,
          board: document.getElementById('cs-board').value,
          subscription_plan: document.getElementById('cs-plan').value,
          admin_name: document.getElementById('cs-admin-name').value.trim(),
          contact_phone: document.getElementById('cs-phone').value.trim(),
          contact_email: document.getElementById('cs-email').value.trim(),
          pincode: document.getElementById('cs-pincode').value.trim(),
          address: document.getElementById('cs-address').value.trim(),
          admin_username: document.getElementById('cs-username').value.trim(),
          admin_password: document.getElementById('cs-password').value
        })
      });
      closeModal();
      toast(`Created School ID: ${res.credentials.school_code}`);
      renderAdminSchools();
    } catch (err) {
      toast(err.message, 'error');
    }
  });
};

window.openEditPlanModal = function (planId) {
  const p = (window._adminPlansCache || []).find(x => Number(x.id) === Number(planId));
  if (!p) return;
  openModal(`Edit Plan Costing — ${p.plan_name}`, `
    <form id="edit-plan-form">
      <div class="form-row">
        <div class="form-group">
          <label>Total Plan Cost (&#8377;)</label>
          <input id="ep-price" type="number" min="0" step="1" required value="${Number(p.price_inr || 0)}" />
        </div>
        <div class="form-group">
          <label>Billing Cycle</label>
          <select id="ep-cycle">
            <option value="Yearly" ${p.billing_cycle === 'Yearly' ? 'selected' : ''}>Yearly</option>
            <option value="Monthly" ${p.billing_cycle === 'Monthly' ? 'selected' : ''}>Monthly</option>
            <option value="One-Time" ${p.billing_cycle === 'One-Time' ? 'selected' : ''}>One-Time</option>
          </select>
        </div>
      </div>
      <div class="form-row">
        <div class="form-group"><label>Max Branches / Properties</label><input id="ep-branches" type="number" min="1" required value="${Number(p.max_branches || 1)}" /></div>
        <div class="form-group"><label>Max Students</label><input id="ep-students" type="number" min="1" required value="${Number(p.max_students || 500)}" /></div>
      </div>
      <div class="form-group"><label>Plan Features Description</label><textarea id="ep-desc" rows="3">${esc(p.description || '')}</textarea></div>
      <div class="modal-actions">
        <button type="button" class="btn btn-secondary" onclick="closeModal()">Cancel</button>
        <button type="submit" class="btn btn-primary">Save Plan Costing</button>
      </div>
    </form>
  `);
  document.getElementById('edit-plan-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api(`/api/admin/plans/${planId}`, {
        method: 'PATCH',
        body: JSON.stringify({
          price_inr: Number(document.getElementById('ep-price').value || 0),
          billing_cycle: document.getElementById('ep-cycle').value,
          max_branches: Number(document.getElementById('ep-branches').value || 1),
          max_students: Number(document.getElementById('ep-students').value || 500),
          description: document.getElementById('ep-desc').value.trim()
        })
      });
      closeModal();
      toast('Plan pricing updated!');
      renderAdminOverview();
    } catch (err) {
      toast(err.message, 'error');
    }
  });
};

window.openEditSchoolPlanModal = function (schoolId) {
  const s = (window._adminSchoolsCache || []).find(x => Number(x.id) === Number(schoolId));
  if (!s) return;
  const expVal = s.subscription_expires_at ? String(s.subscription_expires_at).slice(0, 10) : '';
  openModal(`Plan & Custom Costing — ${s.school_code}`, `
    <form id="edit-school-plan-form">
      <div class="form-row">
        <div class="form-group">
          <label>Subscription Plan</label>
          <select id="esp-plan">
            <option value="Standard" ${s.subscription_plan === 'Standard' ? 'selected' : ''}>Standard</option>
            <option value="Campus Pro" ${s.subscription_plan === 'Campus Pro' ? 'selected' : ''}>Campus Pro</option>
            <option value="Enterprise Multi-Campus" ${s.subscription_plan === 'Enterprise Multi-Campus' ? 'selected' : ''}>Enterprise Multi-Campus</option>
          </select>
        </div>
        <div class="form-group">
          <label>Billing Cycle</label>
          <select id="esp-cycle">
            <option value="Yearly" ${(s.billing_cycle || 'Yearly') === 'Yearly' ? 'selected' : ''}>Yearly</option>
            <option value="Monthly" ${s.billing_cycle === 'Monthly' ? 'selected' : ''}>Monthly</option>
          </select>
        </div>
      </div>
      <div class="form-row">
        <div class="form-group">
          <label>Custom Agreed Price (&#8377;) (leave blank for plan default)</label>
          <input id="esp-price" type="number" min="0" step="1" value="${s.custom_price_inr !== null && s.custom_price_inr !== undefined ? Number(s.custom_price_inr) : ''}" placeholder="Default plan price" />
        </div>
        <div class="form-group">
          <label>Valid Until / Expiry Date</label>
          <input id="esp-exp" type="date" value="${esc(expVal)}" />
        </div>
      </div>
      <div class="modal-actions">
        <button type="button" class="btn btn-secondary" onclick="closeModal()">Cancel</button>
        <button type="submit" class="btn btn-primary">Save School Subscription</button>
      </div>
    </form>
  `);
  document.getElementById('edit-school-plan-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const priceStr = document.getElementById('esp-price').value.trim();
      const expStr = document.getElementById('esp-exp').value;
      await api(`/api/admin/schools/${schoolId}`, {
        method: 'PATCH',
        body: JSON.stringify({
          subscription_plan: document.getElementById('esp-plan').value,
          billing_cycle: document.getElementById('esp-cycle').value,
          custom_price_inr: priceStr === '' ? null : Number(priceStr),
          subscription_expires_at: expStr ? new Date(expStr).toISOString() : null
        })
      });
      closeModal();
      toast('School subscription updated!');
      renderAdminSchools();
    } catch (err) {
      toast(err.message, 'error');
    }
  });
};

window.toggleSchoolStatus = async function (id, current) {
  const next = current === 'active' ? 'suspended' : 'active';
  try {
    await api(`/api/admin/schools/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status: next })
    });
    toast(`School status set to ${next}`);
    renderAdminSchools();
  } catch (err) {
    toast(err.message, 'error');
  }
};

window.openResetSchoolPwModal = function (id, code) {
  openModal(`Reset Password for ${code}`, `
    <form id="reset-pw-form">
      <div class="form-group">
        <label>New Temporary Password (min 6 chars)</label>
        <input id="rp-pw" type="text" value="Reset@2026" minlength="6" required />
      </div>
      <div class="modal-actions">
        <button type="button" class="btn btn-secondary" onclick="closeModal()">Cancel</button>
        <button type="submit" class="btn btn-primary">Reset Password</button>
      </div>
    </form>
  `);
  document.getElementById('reset-pw-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const res = await api(`/api/admin/schools/${id}/reset-password`, {
        method: 'POST',
        body: JSON.stringify({ new_password: document.getElementById('rp-pw').value })
      });
      closeModal();
      toast(res.message);
    } catch (err) {
      toast(err.message, 'error');
    }
  });
};

async function renderAdminLogs() {
  setHeader('Security Audit Logs', 'Platform-wide authentication & administrative activity');
  const { logs } = await api('/api/admin/audit-logs');
  document.getElementById('page-body').innerHTML = `
    <div class="card">
      <div class="table-wrap">
        <table>
          <thead><tr><th>Timestamp</th><th>School ID</th><th>Actor</th><th>Action</th><th>Details</th></tr></thead>
          <tbody>
            ${logs.map(l => `
              <tr>
                <td class="muted">${esc(l.created_at)}</td>
                <td>${l.school_code ? `<strong>${esc(l.school_code)}</strong>` : '<span class="muted">Platform</span>'}</td>
                <td>${esc(l.actor_label)}</td>
                <td><span class="badge badge-blue">${esc(l.action)}</span></td>
                <td>${esc(l.details)}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;
  loadLiveFlowBanner();
  mountLiveTop3CornerWidget();
}

window.openSchoolSubscriptionModal = async function () {
  const { subscription: sub, plans } = await api('/api/school/subscription');
  openModal('My School Subscription & Plan Pricing', `
    <div style="padding:12px 14px;border-radius:10px;background:#f8fafc;border:1px solid #cbd5e1;margin-bottom:14px;">
      <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
        <div>
          <div style="font-size:1.05rem;font-weight:800;">${esc(sub.plan_name)} <span class="badge badge-green">${esc(sub.status)}</span></div>
          <div class="muted">${esc(sub.school_name)} (${esc(sub.school_code)})</div>
        </div>
        <div style="text-align:right;">
          <div style="font-size:1.2rem;font-weight:800;color:#1d4ed8;">&#8377;${Number(sub.price_inr || 0).toLocaleString('en-IN')} <span style="font-size:0.82rem;font-weight:500;">/ ${esc(sub.billing_cycle)}</span></div>
          <div class="muted">${sub.expires_at ? `Valid till: ${new Date(sub.expires_at).toLocaleDateString('en-IN')}` : 'Active Plan'}</div>
        </div>
      </div>
      <div class="muted" style="margin-top:8px;">${esc(sub.description || '')}</div>
    </div>
    <h4 style="margin:0 0 8px;">All Available edu.just-say.in Plans</h4>
    <div class="table-wrap">
      <table>
        <thead><tr><th>Plan</th><th>Cost (&#8377;)</th><th>Limits</th><th>Features</th></tr></thead>
        <tbody>
          ${(plans || []).map(p => `
            <tr style="${p.plan_name === sub.plan_name ? 'background:rgba(37,99,235,0.06);' : ''}">
              <td><strong>${esc(p.plan_name)}</strong>${p.plan_name === sub.plan_name ? ' <span class="badge badge-blue">Current</span>' : ''}</td>
              <td><strong>&#8377;${Number(p.price_inr || 0).toLocaleString('en-IN')}</strong>/${esc(p.billing_cycle)}</td>
              <td>${esc(p.max_branches)} branch(es), ${esc(p.max_students)} students</td>
              <td class="muted">${esc(p.description)}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>
    <p class="muted" style="margin-top:10px;">To upgrade or customize your school's plan, contact Platform Admin at <strong>anilsharma.kanpur25@gmail.com</strong>.</p>
    <div class="modal-actions"><button type="button" class="btn btn-primary" onclick="closeModal()">Close</button></div>
  `);
};

// ==================== SCHOOL MANAGEMENT VIEWS ====================
async function renderSchoolDashboard() {
  const [data, subRes] = await Promise.all([api('/api/school/dashboard'), apiCached('/api/school/subscription', 60000).catch(() => null)]);
  const s = data.school;
  const k = data.kpis;
  const sub = subRes?.subscription;
  setHeader(s.name, `${s.address || s.city}, ${s.district} • School ID: ${s.school_code}`);

  document.getElementById('page-body').innerHTML = `
    <div id="live-flow-slot"></div>
    <div id="live-top3-corner-slot"></div>
    ${sub ? `
      <div class="card" style="padding:12px 16px;margin-bottom:16px;display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;background:linear-gradient(90deg,rgba(37,99,235,0.08),rgba(16,185,129,0.08));">
        <div>
          <span class="badge badge-blue">${esc(sub.plan_name)}</span>
          <strong style="margin-left:8px;">&#8377;${Number(sub.price_inr || 0).toLocaleString('en-IN')} / ${esc(sub.billing_cycle)}</strong>
          <span class="muted" style="margin-left:8px;">${sub.expires_at ? `Valid till ${new Date(sub.expires_at).toLocaleDateString('en-IN')}` : 'Active Subscription'} • ${esc(sub.description || '')}</span>
        </div>
        <button class="btn btn-secondary btn-sm" onclick="openSchoolSubscriptionModal()">View Plan &amp; Pricing</button>
      </div>
    ` : ''}
    <div class="kpi-grid">
      <div class="kpi-card">
        <div class="kpi-label">Buildings &amp; Blocks</div>
        <div class="kpi-value">${esc(k.buildings)}</div>
        <div class="kpi-sub">${k.fire_alerts > 0 ? `<span style="color:var(--amber)">${esc(k.fire_alerts)} fire safety alert(s)</span>` : 'All fire safety compliant'}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Rooms &amp; Labs</div>
        <div class="kpi-value">${esc(k.rooms)}</div>
        <div class="kpi-sub">${esc(k.total_capacity)} total seating capacity</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Tracked Property Assets</div>
        <div class="kpi-value">${esc(k.assets_qty)}</div>
        <div class="kpi-sub">Valuation: ${formatINR(k.assets_value_inr)}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Open Maintenance</div>
        <div class="kpi-value">${esc(k.open_tickets)}</div>
        <div class="kpi-sub">${esc(k.urgent_tickets)} high/urgent priority</div>
      </div>
      <div class="kpi-card" style="cursor:pointer" onclick="navigate('school_students')">
        <div class="kpi-label">Students &amp; Family</div>
        <div class="kpi-value">${esc(k.students ?? 0)}</div>
        <div class="kpi-sub">${esc(k.pending_student_tasks ?? 0)} active PTM / events / tasks</div>
      </div>
    </div>

    <div class="grid-2">
      <div class="card">
        <div class="card-header">
          <h3>Recent Maintenance Tickets</h3>
          <button class="btn btn-primary btn-sm" onclick="navigate('school_tickets')">View All</button>
        </div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Issue</th><th>Location</th><th>Priority</th><th>Status</th></tr></thead>
            <tbody>
              ${data.recent_tickets.length ? data.recent_tickets.map(t => `
                <tr>
                  <td><strong>${esc(t.title)}</strong><div class="muted">${esc(t.category)}</div></td>
                  <td>${esc(t.building_name || '-')} ${t.room_number ? `(${esc(t.room_number)})` : ''}</td>
                  <td>${badgeForStatus(t.priority)}</td>
                  <td>${badgeForStatus(t.status)}</td>
                </tr>
              `).join('') : '<tr><td colspan="4" class="muted">No maintenance tickets logged yet.</td></tr>'}
            </tbody>
          </table>
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <h3>Room Condition Summary</h3>
          <button class="btn btn-secondary btn-sm" onclick="navigate('school_rooms')">Manage Rooms</button>
        </div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Condition</th><th>Room Count</th></tr></thead>
            <tbody>
              ${data.room_conditions.length ? data.room_conditions.map(c => `
                <tr><td>${badgeForStatus(c.condition)}</td><td><strong>${esc(c.count)}</strong></td></tr>
              `).join('') : '<tr><td colspan="2" class="muted">No rooms added yet.</td></tr>'}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  `;
  loadLiveFlowBanner();
  mountLiveTop3CornerWidget();
}

async function renderBuildings() {
  setHeader('Buildings & Campus Blocks', 'Manage academic blocks, labs, hostels, and fire-safety compliance');
  const { buildings } = await api('/api/school/buildings');
  document.getElementById('page-body').innerHTML = `
    <div class="card">
      <div class="card-header">
        <h3>Campus Buildings (${buildings.length})</h3>
        <button class="btn btn-primary" onclick="openAddBuildingModal()">+ Add Building</button>
      </div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Code</th><th>Name</th><th>Floors</th><th>Area (sq ft)</th><th>Rooms</th><th>Fire Safety</th><th>Actions</th></tr></thead>
          <tbody>
            ${buildings.map(b => `
              <tr>
                <td><strong>${esc(b.code || '-')}</strong></td>
                <td><strong>${esc(b.name)}</strong><div class="muted">${esc(b.notes)}</div></td>
                <td>${esc(b.floors)}</td>
                <td>${Number(b.area_sqft || 0).toLocaleString('en-IN')}</td>
                <td>${esc(b.room_count)}</td>
                <td>${badgeForStatus(b.fire_safety_status)}</td>
                <td><button class="btn btn-danger btn-sm" onclick="deleteItem('/api/school/buildings/${b.id}', renderBuildings)">Delete</button></td>
              </tr>
            `).join('') || '<tr><td colspan="7" class="muted">No buildings yet. Add your first campus block.</td></tr>'}
          </tbody>
        </table>
      </div>
    </div>
  `;
  loadLiveFlowBanner();
  mountLiveTop3CornerWidget();
}

window.openAddBuildingModal = function () {
  openModal('Add Campus Building / Block', `
    <form id="add-building-form">
      <div class="form-row">
        <div class="form-group"><label>Building Name *</label><input id="b-name" required placeholder="e.g. Junior Wing" /></div>
        <div class="form-group"><label>Block Code</label><input id="b-code" placeholder="e.g. BLK-J" /></div>
      </div>
      <div class="form-row">
        <div class="form-group"><label>Floors</label><input id="b-floors" type="number" value="2" min="1" /></div>
        <div class="form-group"><label>Area (sq ft)</label><input id="b-area" type="number" value="12000" min="0" /></div>
      </div>
      <div class="form-row">
        <div class="form-group"><label>Built Year</label><input id="b-year" type="number" value="2020" /></div>
        <div class="form-group">
          <label>Fire Safety Status</label>
          <select id="b-fire"><option>Compliant</option><option>Renewal Due</option><option>Pending</option></select>
        </div>
      </div>
      <div class="form-group"><label>Notes</label><input id="b-notes" placeholder="Departments or wings inside" /></div>
      <div class="modal-actions">
        <button type="button" class="btn btn-secondary" onclick="closeModal()">Cancel</button>
        <button type="submit" class="btn btn-primary">Save Building</button>
      </div>
    </form>
  `);
  document.getElementById('add-building-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api('/api/school/buildings', {
        method: 'POST',
        body: JSON.stringify({
          name: document.getElementById('b-name').value.trim(),
          code: document.getElementById('b-code').value.trim(),
          floors: Number(document.getElementById('b-floors').value),
          area_sqft: Number(document.getElementById('b-area').value),
          built_year: Number(document.getElementById('b-year').value),
          fire_safety_status: document.getElementById('b-fire').value,
          notes: document.getElementById('b-notes').value.trim()
        })
      });
      closeModal();
      toast('Building added');
      renderBuildings();
    } catch (err) { toast(err.message, 'error'); }
  });
};

async function renderRooms() {
  setHeader('Rooms & Spaces', 'Classrooms, labs, libraries, auditoriums, and condition tracking');
  const [{ rooms }, { buildings }] = await Promise.all([api('/api/school/rooms'), api('/api/school/buildings')]);
  window._cachedBuildings = buildings;

  document.getElementById('page-body').innerHTML = `
    <div class="card">
      <div class="card-header">
        <h3>Campus Rooms (${rooms.length})</h3>
        <button class="btn btn-primary" onclick="openAddRoomModal()">+ Add Room</button>
      </div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Room #</th><th>Name &amp; Type</th><th>Building</th><th>Capacity</th><th>Occupancy</th><th>Condition</th><th>Actions</th></tr></thead>
          <tbody>
            ${rooms.map(r => `
              <tr>
                <td><strong>${esc(r.room_number)}</strong></td>
                <td><strong>${esc(r.name)}</strong><div class="muted">${esc(r.room_type)} • Floor ${esc(r.floor)}</div></td>
                <td>${esc(r.building_name)}</td>
                <td>${esc(r.capacity)}</td>
                <td>${badgeForStatus(r.occupancy_status)}</td>
                <td>
                  <select onchange="updateRoomCondition(${r.id}, this.value)" style="width:auto;padding:4px 8px;font-size:0.8rem;">
                    ${['Good', 'Needs Repair', 'Under Maintenance'].map(c => `<option ${r.condition === c ? 'selected' : ''}>${c}</option>`).join('')}
                  </select>
                </td>
                <td><button class="btn btn-danger btn-sm" onclick="deleteItem('/api/school/rooms/${r.id}', renderRooms)">Delete</button></td>
              </tr>
            `).join('') || '<tr><td colspan="7" class="muted">No rooms added yet.</td></tr>'}
          </tbody>
        </table>
      </div>
    </div>
  `;
  loadLiveFlowBanner();
  mountLiveTop3CornerWidget();
}

window.updateRoomCondition = async function (id, condition) {
  try {
    await api(`/api/school/rooms/${id}`, { method: 'PATCH', body: JSON.stringify({ condition }) });
    toast('Room condition updated');
  } catch (err) { toast(err.message, 'error'); }
};

window.openAddRoomModal = function () {
  const bldgs = window._cachedBuildings || [];
  if (!bldgs.length) {
    toast('Please add a building first.', 'error');
    return;
  }
  openModal('Add Room / Space', `
    <form id="add-room-form">
      <div class="form-row">
        <div class="form-group">
          <label>Building *</label>
          <select id="r-bldg">${bldgs.map(b => `<option value="${b.id}">${esc(b.name)}</option>`).join('')}</select>
        </div>
        <div class="form-group"><label>Room Number *</label><input id="r-num" required placeholder="e.g. A-204" /></div>
      </div>
      <div class="form-row">
        <div class="form-group"><label>Room Name *</label><input id="r-name" required placeholder="e.g. Class IX-A" /></div>
        <div class="form-group">
          <label>Room Type</label>
          <select id="r-type"><option>Classroom</option><option>Science Lab</option><option>Computer Lab</option><option>Library</option><option>Auditorium</option><option>Staff Room</option><option>Hostel Room</option><option>Medical Room</option></select>
        </div>
      </div>
      <div class="form-row">
        <div class="form-group"><label>Floor</label><input id="r-floor" type="number" value="1" min="0" /></div>
        <div class="form-group"><label>Capacity</label><input id="r-cap" type="number" value="40" min="1" /></div>
      </div>
      <div class="modal-actions">
        <button type="button" class="btn btn-secondary" onclick="closeModal()">Cancel</button>
        <button type="submit" class="btn btn-primary">Save Room</button>
      </div>
    </form>
  `);
  document.getElementById('add-room-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api('/api/school/rooms', {
        method: 'POST',
        body: JSON.stringify({
          building_id: Number(document.getElementById('r-bldg').value),
          room_number: document.getElementById('r-num').value.trim(),
          name: document.getElementById('r-name').value.trim(),
          room_type: document.getElementById('r-type').value,
          floor: Number(document.getElementById('r-floor').value),
          capacity: Number(document.getElementById('r-cap').value)
        })
      });
      closeModal();
      toast('Room added');
      renderRooms();
    } catch (err) { toast(err.message, 'error'); }
  });
};

async function renderAssets() {
  setHeader('Property Assets & Inventory', 'Smart boards, furniture, lab equipment, CCTV, buses & INR valuation');
  const [{ assets }, { rooms }] = await Promise.all([api('/api/school/assets'), api('/api/school/rooms')]);
  window._cachedRooms = rooms;

  document.getElementById('page-body').innerHTML = `
    <div class="card">
      <div class="card-header">
        <h3>School Assets (${assets.length})</h3>
        <button class="btn btn-primary" onclick="openAddAssetModal()">+ Add Asset</button>
      </div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Asset Tag</th><th>Item &amp; Category</th><th>Room</th><th>Qty</th><th>Value (INR)</th><th>Condition</th><th>Actions</th></tr></thead>
          <tbody>
            ${assets.map(a => `
              <tr>
                <td><code>${esc(a.asset_tag)}</code></td>
                <td><strong>${esc(a.name)}</strong><div class="muted">${esc(a.category)}</div></td>
                <td>${a.room_number ? esc(a.room_number) : '<span class="muted">Campus-wide</span>'}</td>
                <td>${esc(a.quantity)}</td>
                <td>${formatINR(a.value_inr)}</td>
                <td>${badgeForStatus(a.condition)}</td>
                <td><button class="btn btn-danger btn-sm" onclick="deleteItem('/api/school/assets/${a.id}', renderAssets)">Delete</button></td>
              </tr>
            `).join('') || '<tr><td colspan="7" class="muted">No assets logged yet.</td></tr>'}
          </tbody>
        </table>
      </div>
    </div>
  `;
  loadLiveFlowBanner();
  mountLiveTop3CornerWidget();
}

window.openAddAssetModal = function () {
  const rooms = window._cachedRooms || [];
  openModal('Add School Asset', `
    <form id="add-asset-form">
      <div class="form-row">
        <div class="form-group"><label>Asset Tag *</label><input id="a-tag" required placeholder="e.g. GVS-IT-022" /></div>
        <div class="form-group"><label>Asset Name *</label><input id="a-name" required placeholder="e.g. CCTV Camera Kit" /></div>
      </div>
      <div class="form-row">
        <div class="form-group">
          <label>Category</label>
          <select id="a-cat"><option>IT &amp; AV</option><option>Furniture</option><option>Lab Equipment</option><option>HVAC &amp; Electrical</option><option>Security &amp; Fire</option><option>Transport / Bus</option></select>
        </div>
        <div class="form-group">
          <label>Assigned Room</label>
          <select id="a-room"><option value="">Campus-wide</option>${rooms.map(r => `<option value="${r.id}">${esc(r.room_number)} - ${esc(r.name)}</option>`).join('')}</select>
        </div>
      </div>
      <div class="form-row">
        <div class="form-group"><label>Quantity</label><input id="a-qty" type="number" value="1" min="1" /></div>
        <div class="form-group"><label>Total Value (INR ₹)</label><input id="a-val" type="number" value="25000" min="0" /></div>
      </div>
      <div class="form-row">
        <div class="form-group"><label>Purchase Date</label><input id="a-pdate" type="date" /></div>
        <div class="form-group"><label>Warranty Until</label><input id="a-wdate" type="date" /></div>
      </div>
      <div class="modal-actions">
        <button type="button" class="btn btn-secondary" onclick="closeModal()">Cancel</button>
        <button type="submit" class="btn btn-primary">Save Asset</button>
      </div>
    </form>
  `);
  document.getElementById('add-asset-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api('/api/school/assets', {
        method: 'POST',
        body: JSON.stringify({
          asset_tag: document.getElementById('a-tag').value.trim(),
          name: document.getElementById('a-name').value.trim(),
          category: document.getElementById('a-cat').value,
          room_id: document.getElementById('a-room').value || null,
          quantity: Number(document.getElementById('a-qty').value),
          value_inr: Number(document.getElementById('a-val').value),
          purchase_date: document.getElementById('a-pdate').value,
          warranty_until: document.getElementById('a-wdate').value
        })
      });
      closeModal();
      toast('Asset added');
      renderAssets();
    } catch (err) { toast(err.message, 'error'); }
  });
};

async function renderTickets() {
  setHeader('Maintenance & Work Orders', 'Log repair requests, assign Kanpur vendors, and track costs');
  const [{ tickets }, { buildings }, { rooms }, { vendors }] = await Promise.all([
    api('/api/school/tickets'),
    api('/api/school/buildings'),
    api('/api/school/rooms'),
    api('/api/school/vendors')
  ]);
  window._cachedBuildings = buildings;
  window._cachedRooms = rooms;
  window._cachedVendors = vendors;

  document.getElementById('page-body').innerHTML = `
    <div class="card">
      <div class="card-header">
        <h3>Work Orders (${tickets.length})</h3>
        <button class="btn btn-primary" onclick="openAddTicketModal()">+ Log Maintenance Ticket</button>
      </div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Issue</th><th>Location</th><th>Vendor</th><th>Priority</th><th>Est. / Approved Budget</th><th>Status</th><th>Actions</th></tr></thead>
          <tbody>
            ${tickets.map(t => `
              <tr>
                <td><strong>${esc(t.title)}</strong><div class="muted">${esc(t.category)} • By ${esc(t.reported_by)}</div></td>
                <td>${esc(t.building_name || '-')} ${t.room_number ? `(${esc(t.room_number)})` : ''} ${t.class_name ? `<div class="muted">${esc(t.class_name)}-${esc(t.section)}</div>` : ''}</td>
                <td>${esc(t.vendor_name || 'Unassigned')}</td>
                <td>${badgeForStatus(t.priority)}</td>
                <td>
                  <div>Est: ${formatINR(t.estimated_cost_inr)}</div>
                  <div class="muted">Approved: <strong>${t.approved_budget_inr > 0 ? formatINR(t.approved_budget_inr) : '-'}</strong></div>
                  <div>${badgeForStatus(t.budget_status || 'Pending Budget')}</div>
                </td>
                <td>
                  <select onchange="updateTicketStatus(${t.id}, this.value)" style="width:auto;padding:4px 8px;font-size:0.8rem;">
                    ${['Open', 'In Progress', 'Resolved', 'Closed'].map(s => `<option ${t.status === s ? 'selected' : ''}>${s}</option>`).join('')}
                  </select>
                </td>
                <td>
                  <div style="display:flex;gap:6px;flex-wrap:wrap;">
                    <button class="btn btn-secondary btn-sm" onclick="openFinalizeBudgetModal(${t.id}, '${esc(t.title)}', ${Number(t.estimated_cost_inr || 0)}, ${Number(t.approved_budget_inr || 0)}, '${esc(t.budget_status || 'Pending Budget')}')">Finalize Budget</button>
                    <button class="btn btn-danger btn-sm" onclick="deleteItem('/api/school/tickets/${t.id}', renderTickets)">Delete</button>
                  </div>
                </td>
              </tr>
            `).join('') || '<tr><td colspan="7" class="muted">No maintenance tickets logged.</td></tr>'}
          </tbody>
        </table>
      </div>
    </div>
  `;
  loadLiveFlowBanner();
  mountLiveTop3CornerWidget();
}

window.updateTicketStatus = async function (id, status) {
  try {
    await api(`/api/school/tickets/${id}`, { method: 'PATCH', body: JSON.stringify({ status }) });
    toast(`Ticket marked ${status}`);
  } catch (err) { toast(err.message, 'error'); }
};

window.openAddTicketModal = function () {
  const bldgs = window._cachedBuildings || [];
  const rooms = window._cachedRooms || [];
  const vendors = window._cachedVendors || [];
  openModal('Log Maintenance Ticket', `
    <form id="add-ticket-form">
      <div class="form-group"><label>Issue Title *</label><input id="t-title" required placeholder="e.g. RO Water Cooler Leakage" /></div>
      <div class="form-row">
        <div class="form-group">
          <label>Category</label>
          <select id="t-cat"><option>Electrical</option><option>Plumbing</option><option>HVAC</option><option>Civil &amp; Roofing</option><option>Furniture</option><option>IT &amp; AV</option><option>Sanitation</option></select>
        </div>
        <div class="form-group">
          <label>Priority</label>
          <select id="t-prio"><option>Low</option><option selected>Medium</option><option>High</option><option>Urgent</option></select>
        </div>
      </div>
      <div class="form-row">
        <div class="form-group">
          <label>Building</label>
          <select id="t-bldg"><option value="">Campus-wide</option>${bldgs.map(b => `<option value="${b.id}">${esc(b.name)}</option>`).join('')}</select>
        </div>
        <div class="form-group">
          <label>Room</label>
          <select id="t-room"><option value="">N/A</option>${rooms.map(r => `<option value="${r.id}">${esc(r.room_number)} - ${esc(r.name)}</option>`).join('')}</select>
        </div>
      </div>
      <div class="form-row">
        <div class="form-group">
          <label>Assign Vendor</label>
          <select id="t-vendor"><option value="">Unassigned</option>${vendors.map(v => `<option value="${v.id}">${esc(v.name)}</option>`).join('')}</select>
        </div>
        <div class="form-group"><label>Estimated Cost (INR ₹)</label><input id="t-cost" type="number" value="2500" min="0" /></div>
      </div>
      <div class="form-group"><label>Description</label><textarea id="t-desc" rows="2" placeholder="Details for technician"></textarea></div>
      <div class="modal-actions">
        <button type="button" class="btn btn-secondary" onclick="closeModal()">Cancel</button>
        <button type="submit" class="btn btn-primary">Submit Ticket</button>
      </div>
    </form>
  `);
  document.getElementById('add-ticket-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api('/api/school/tickets', {
        method: 'POST',
        body: JSON.stringify({
          title: document.getElementById('t-title').value.trim(),
          category: document.getElementById('t-cat').value,
          priority: document.getElementById('t-prio').value,
          building_id: document.getElementById('t-bldg').value || null,
          room_id: document.getElementById('t-room').value || null,
          vendor_id: document.getElementById('t-vendor').value || null,
          estimated_cost_inr: Number(document.getElementById('t-cost').value),
          description: document.getElementById('t-desc').value.trim()
        })
      });
      closeModal();
      toast('Maintenance ticket logged');
      renderTickets();
    } catch (err) { toast(err.message, 'error'); }
  });
};

async function renderVendors() {
  setHeader('Local Vendors & Contractors', 'Trusted Kanpur & nearby service providers for campus upkeep');
  const { vendors } = await api('/api/school/vendors');
  document.getElementById('page-body').innerHTML = `
    <div class="card">
      <div class="card-header">
        <h3>Approved Vendors (${vendors.length})</h3>
        <button class="btn btn-primary" onclick="openAddVendorModal()">+ Add Vendor</button>
      </div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Vendor Name</th><th>Specialty</th><th>City</th><th>Phone</th><th>Rating</th><th>Actions</th></tr></thead>
          <tbody>
            ${vendors.map(v => `
              <tr>
                <td><strong>${esc(v.name)}</strong><div class="muted">${esc(v.notes)}</div></td>
                <td>${esc(v.specialty)}</td>
                <td>${esc(v.city)}</td>
                <td>${esc(v.phone)}</td>
                <td>${'★'.repeat(Number(v.rating || 5))}</td>
                <td><button class="btn btn-danger btn-sm" onclick="deleteItem('/api/school/vendors/${v.id}', renderVendors)">Delete</button></td>
              </tr>
            `).join('') || '<tr><td colspan="6" class="muted">No vendors added yet.</td></tr>'}
          </tbody>
        </table>
      </div>
    </div>
  `;
  loadLiveFlowBanner();
  mountLiveTop3CornerWidget();
}

window.openAddVendorModal = function () {
  openModal('Add Local Vendor', `
    <form id="add-vendor-form">
      <div class="form-row">
        <div class="form-group"><label>Vendor / Firm Name *</label><input id="v-name" required placeholder="e.g. Kanpur Solar & Power" /></div>
        <div class="form-group"><label>Specialty</label><input id="v-spec" value="Electrical & Plumbing" /></div>
      </div>
      <div class="form-row">
        <div class="form-group"><label>Phone</label><input id="v-phone" placeholder="+91-98390-XXXXX" /></div>
        <div class="form-group"><label>City</label><input id="v-city" value="Kanpur" /></div>
      </div>
      <div class="form-group"><label>Notes</label><input id="v-notes" placeholder="AMC or rate details" /></div>
      <div class="modal-actions">
        <button type="button" class="btn btn-secondary" onclick="closeModal()">Cancel</button>
        <button type="submit" class="btn btn-primary">Save Vendor</button>
      </div>
    </form>
  `);
  document.getElementById('add-vendor-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api('/api/school/vendors', {
        method: 'POST',
        body: JSON.stringify({
          name: document.getElementById('v-name').value.trim(),
          specialty: document.getElementById('v-spec').value.trim(),
          phone: document.getElementById('v-phone').value.trim(),
          city: document.getElementById('v-city').value.trim(),
          notes: document.getElementById('v-notes').value.trim()
        })
      });
      closeModal();
      toast('Vendor added');
      renderVendors();
    } catch (err) { toast(err.message, 'error'); }
  });
};

async function renderStaffAndProfile() {
  setHeader('Staff & School Profile', 'Manage campus facility users and school contact details');
  const [{ school }, { staff }] = await Promise.all([api('/api/school/profile'), api('/api/school/staff')]);
  const isAdmin = state.user.role === 'school_admin';

  document.getElementById('page-body').innerHTML = `
    <div class="grid-2">
      <div class="card">
        <div class="card-header"><h3>School Profile (${esc(school.school_code)})</h3></div>
        <form id="profile-form">
          <div class="form-group"><label>School Name</label><input value="${esc(school.name)}" disabled /></div>
          <div class="form-row">
            <div class="form-group"><label>Principal Name</label><input id="sp-prin" value="${esc(school.principal_name)}" ${isAdmin ? '' : 'disabled'} /></div>
            <div class="form-group"><label>Phone</label><input id="sp-phone" value="${esc(school.contact_phone)}" ${isAdmin ? '' : 'disabled'} /></div>
          </div>
          <div class="form-row">
            <div class="form-group"><label>Email</label><input id="sp-email" value="${esc(school.contact_email)}" ${isAdmin ? '' : 'disabled'} /></div>
            <div class="form-group"><label>Pincode</label><input id="sp-pin" value="${esc(school.pincode)}" ${isAdmin ? '' : 'disabled'} /></div>
          </div>
          <div class="form-group"><label>Address</label><input id="sp-addr" value="${esc(school.address)}" ${isAdmin ? '' : 'disabled'} /></div>
          ${isAdmin ? '<button type="submit" class="btn btn-primary">Save Profile</button>' : '<div class="muted">Only School Admin can edit profile details.</div>'}
        </form>

        ${isAdmin ? `
          <hr style="border:none;border-top:1px solid var(--border);margin:18px 0;" />
          <div>
            <h4 style="margin:0 0 8px;">School Background Wallpaper</h4>
            <p class="muted" style="margin-top:0;">Upload your school campus photo to display as the background wallpaper across your school's portal.</p>
            ${school.wallpaper_data ? `
              <div style="margin-bottom:10px;border:1px solid var(--border);border-radius:10px;overflow:hidden;max-height:150px;">
                <img src="${school.wallpaper_data}" alt="School Wallpaper" style="width:100%;height:150px;object-fit:cover;display:block;" />
              </div>
            ` : '<div class="muted" style="margin-bottom:10px;">No custom wallpaper set (using default background).</div>'}
            <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
              <label class="btn btn-primary btn-sm" style="cursor:pointer;">
                Upload School Wallpaper
                <input type="file" accept="image/*" style="display:none;" onchange="uploadSchoolWallpaper(this)" />
              </label>
              ${school.wallpaper_data ? '<button type="button" class="btn btn-danger btn-sm" onclick="removeSchoolWallpaper()">Reset Wallpaper</button>' : ''}
            </div>
          </div>
        ` : ''}
      </div>

      <div class="card">
        <div class="card-header">
          <h3>Campus Staff Logins (${staff.length})</h3>
          ${isAdmin ? '<button class="btn btn-primary btn-sm" onclick="openAddStaffModal()">+ Add Staff</button>' : ''}
        </div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Username</th><th>Name &amp; Role</th><th>Status</th><th>Action</th></tr></thead>
            <tbody>
              ${staff.map(st => `
                <tr>
                  <td><code>${esc(st.username)}</code></td>
                  <td><strong>${esc(st.full_name)}</strong><div class="muted">${esc(st.role)}${st.assigned_class_name ? ` (${esc(st.assigned_class_name)}-${esc(st.assigned_section)})` : ''}</div></td>
                  <td>${badgeForStatus(st.is_active ? 'active' : 'suspended')}</td>
                  <td>
                    ${isAdmin && st.id !== state.user.id ? `<button class="btn btn-secondary btn-sm" onclick="toggleStaff(${st.id}, ${st.is_active ? 0 : 1})">${st.is_active ? 'Disable' : 'Enable'}</button>` : '<span class="muted">-</span>'}
                  </td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  `;

  if (isAdmin) {
    document.getElementById('profile-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await api('/api/school/profile', {
          method: 'PATCH',
          body: JSON.stringify({
            principal_name: document.getElementById('sp-prin').value.trim(),
            contact_phone: document.getElementById('sp-phone').value.trim(),
            contact_email: document.getElementById('sp-email').value.trim(),
            pincode: document.getElementById('sp-pin').value.trim(),
            address: document.getElementById('sp-addr').value.trim()
          })
        });
        toast('School profile updated');
      } catch (err) { toast(err.message, 'error'); }
    });
  }
}

window.uploadSchoolWallpaper = function (inputEl) {
  const file = inputEl.files && inputEl.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    const img = new Image();
    img.onload = async () => {
      const canvas = document.createElement('canvas');
      const maxDim = 1400;
      const scale = Math.min(maxDim / img.width, maxDim / img.height, 1);
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
      const dataUrl = canvas.toDataURL('image/jpeg', 0.78);
      try {
        await api('/api/school/profile', {
          method: 'PATCH',
          body: JSON.stringify({ wallpaper_data: dataUrl })
        });
        state.user.school_wallpaper = dataUrl;
        applySchoolWallpaper(dataUrl);
        toast('School background wallpaper updated!');
        renderStaffAndProfile();
      } catch (err) { toast(err.message, 'error'); }
    };
    img.src = reader.result;
  };
  reader.readAsDataURL(file);
};

window.removeSchoolWallpaper = async function () {
  try {
    await api('/api/school/profile', {
      method: 'PATCH',
      body: JSON.stringify({ wallpaper_data: '' })
    });
    state.user.school_wallpaper = '';
    applySchoolWallpaper('');
    toast('Wallpaper reset to default');
    renderStaffAndProfile();
  } catch (err) { toast(err.message, 'error'); }
};

window.openAddStaffModal = async function () {
  const [{ classes }, { branches }] = await Promise.all([api('/api/school/classes'), api('/api/school/branches')]);
  openModal('Add Teacher / Staff / Property Head Login', `
    <form id="add-staff-form">
      <div class="form-row">
        <div class="form-group"><label>Username *</label><input id="st-user" required placeholder="e.g. physics_sir" /></div>
        <div class="form-group"><label>Full Name *</label><input id="st-name" required placeholder="e.g. Mr. Amit Tiwari" /></div>
      </div>
      <div class="form-row">
        <div class="form-group">
          <label>Role</label>
          <select id="st-role" onchange="const r=this.value; document.getElementById('st-class-wrap').classList.toggle('hidden', r!=='class_teacher'); document.getElementById('st-subj-wrap').classList.toggle('hidden', r!=='subject_teacher' && r!=='class_teacher'); document.getElementById('st-branch-wrap').classList.toggle('hidden', r!=='property_head');">
            <option value="class_teacher">Class Teacher (Assigned Class)</option>
            <option value="subject_teacher">Subject Teacher (Subject-Wise)</option>
            <option value="property_head">Property / Branch Head Lead</option>
            <option value="facility_manager">Facility Manager</option>
            <option value="school_admin">School Admin</option>
          </select>
        </div>
        <div class="form-group"><label>Initial Password (min 6 chars) *</label><input id="st-pw" type="text" value="Teacher@123" minlength="6" required /></div>
      </div>
      <div id="st-class-wrap" class="form-group">
        <label>Assigned Class *</label>
        <select id="st-class-id">
          ${classes.map(c => `<option value="${c.id}">${esc(c.class_name)} - Section ${esc(c.section)}</option>`).join('')}
        </select>
      </div>
      <div id="st-branch-wrap" class="form-group hidden">
        <label>Assigned Property / Branch</label>
        <select id="st-branch-id">
          ${branches.map(b => `<option value="${b.id}">${esc(b.name)} (${esc(b.branch_code)})</option>`).join('')}
        </select>
      </div>
      <div id="st-subj-wrap" class="form-row">
        <div class="form-group"><label>Subject Specialty</label><input id="st-subj" placeholder="e.g. Mathematics / Science" /></div>
        <div class="form-group"><label>Qualification</label><input id="st-qual" placeholder="e.g. M.Sc., B.Ed." /></div>
      </div>
      <div class="form-row">
        <div class="form-group"><label>Phone</label><input id="st-phone" placeholder="+91-98390-XXXXX" /></div>
        <div class="form-group"><label>Email</label><input id="st-email" type="email" placeholder="teacher@school.edu.in" /></div>
      </div>
      <div class="modal-actions">
        <button type="button" class="btn btn-secondary" onclick="closeModal()">Cancel</button>
        <button type="submit" class="btn btn-primary">Create Login</button>
      </div>
    </form>
  `);
  document.getElementById('add-staff-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const role = document.getElementById('st-role').value;
      await api('/api/school/staff', {
        method: 'POST',
        body: JSON.stringify({
          username: document.getElementById('st-user').value.trim(),
          full_name: document.getElementById('st-name').value.trim(),
          role: role,
          assigned_class_id: role === 'class_teacher' ? Number(document.getElementById('st-class-id').value) : null,
          branch_id: role === 'property_head' ? Number(document.getElementById('st-branch-id').value) : null,
          subject_specialty: document.getElementById('st-subj').value.trim(),
          qualification: document.getElementById('st-qual').value.trim(),
          phone: document.getElementById('st-phone').value.trim(),
          email: document.getElementById('st-email').value.trim(),
          password: document.getElementById('st-pw').value
        })
      });
      closeModal();
      toast('Login created successfully');
      renderStaffAndProfile();
    } catch (err) { toast(err.message, 'error'); }
  });
};

window.toggleStaff = async function (id, nextState) {
  try {
    await api(`/api/school/staff/${id}`, { method: 'PATCH', body: JSON.stringify({ is_active: nextState }) });
    toast('Staff status updated');
    renderStaffAndProfile();
  } catch (err) { toast(err.message, 'error'); }
};

window.deleteItem = async function (url, refreshFn) {
  if (!confirm('Are you sure you want to delete this record?')) return;
  try {
    await api(url, { method: 'DELETE' });
    toast('Record deleted');
    refreshFn();
  } catch (err) { toast(err.message, 'error'); }
};

// ==================== CLASSES, CLASS TEACHERS & 1-CLICK NOTIFY ====================
window.renderClassesDirectory = async function () {
  setHeader('Classes, Main Teachers & Students', 'Open any class to view all students or notify all parents in one click');
  const { classes } = await api('/api/school/classes');

  document.getElementById('page-body').innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:18px;flex-wrap:wrap;gap:10px;">
      <div class="muted">Select a class below to view its students, manage the Class Main Teacher, or send a 1-click notification to all parents.</div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;">
        <button class="btn btn-secondary" onclick="renderStudents()">View All Students</button>
        <button class="btn btn-primary" onclick="openClassModal()">+ Add Class &amp; Teacher</button>
      </div>
    </div>

    <div class="kpi-grid" style="grid-template-columns:repeat(auto-fill, minmax(290px, 1fr));">
      ${classes.map(c => `
        <div class="card" style="margin-bottom:0;display:flex;flex-direction:column;justify-content:space-between;gap:14px;">
          <div>
            <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;">
              <div>
                <h3 style="margin:0;font-size:1.15rem;">${esc(c.class_name)} - Section ${esc(c.section)}</h3>
                <div class="muted">${c.room_number ? `Room: ${esc(c.room_number)}` : 'Room not assigned'}</div>
              </div>
              <span class="badge badge-blue">${esc(c.student_count)} Students</span>
            </div>
            <div style="margin-top:12px;padding:10px 12px;background:var(--surface-2);border:1px solid var(--border);border-radius:8px;">
              <div style="font-size:0.75rem;font-weight:700;color:var(--muted);text-transform:uppercase;">Class Main Teacher</div>
              <div style="font-weight:600;margin-top:2px;">${esc(c.class_teacher_name || 'Unassigned')}</div>
              <div class="muted" style="font-size:0.8rem;">${esc(c.class_teacher_phone || 'No phone')}</div>
            </div>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button class="btn btn-primary btn-sm" style="flex:1;" onclick="viewClassDetail(${c.id})">Open Class</button>
            <button class="btn btn-secondary btn-sm" onclick="openBulkNotifyModal(${c.id}, '${esc(c.class_name)}', '${esc(c.section)}', '${esc(c.class_teacher_name || '')}', ${c.student_count})">1-Click Notify</button>
          </div>
        </div>
      `).join('') || '<div class="card"><div class="muted">No classes created yet. Click "+ Add Class & Teacher" to begin.</div></div>'}
    </div>
  `;
};

window.viewClassDetail = async function (classId) {
  const { school_class: c, students, papers = [] } = await api(`/api/school/classes/${classId}`);
  const isTeacher = state.user.role === 'class_teacher';
  setHeader(`${c.class_name} - Section ${c.section}`, `Class Main Teacher: ${c.class_teacher_name || 'Unassigned'} • ${students.length} Student(s)`);

  document.getElementById('page-body').innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px;flex-wrap:wrap;gap:10px;">
      ${isTeacher ? '<span></span>' : '<button class="btn btn-secondary" onclick="renderClassesDirectory()">&larr; All Classes</button>'}
      <div style="display:flex;gap:8px;flex-wrap:wrap;">
        ${isTeacher ? '' : `<button class="btn btn-secondary" onclick="openClassModal(${c.id}, '${esc(c.class_name)}', '${esc(c.section)}', '${esc(c.class_teacher_name || '')}', '${esc(c.class_teacher_phone || '')}', '${esc(c.class_teacher_email || '')}', '${esc(c.room_number || '')}')">Edit Class Teacher</button>`}
        <button class="btn btn-secondary" onclick="openAssignPaperModal(${c.id}, '${esc(c.class_name)}', '${esc(c.section)}')">+ Assign Paper / Exam</button>
        <button class="btn btn-secondary" onclick="openPickStudentByIdModal(${c.id}, '${esc(c.class_name)}', '${esc(c.section)}')">+ Pick Student by ID</button>
        <button class="btn btn-secondary" onclick="openStudentModal(null, '${esc(c.class_name)}', '${esc(c.section)}', ${c.id})">+ Add Student to ${esc(c.class_name)}-${esc(c.section)}</button>
        <button class="btn btn-primary" onclick="openBulkNotifyModal(${c.id}, '${esc(c.class_name)}', '${esc(c.section)}', '${esc(c.class_teacher_name || '')}', ${students.length})">1-Click Notify All Parents (${students.length})</button>
      </div>
    </div>

    <div class="card" style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:12px;">
      <div>
        <div class="muted" style="font-size:0.78rem;text-transform:uppercase;font-weight:700;">Class Main Teacher</div>
        <div style="font-size:1.05rem;font-weight:700;">${esc(c.class_teacher_name || 'Not Assigned')}</div>
        <div class="muted">${esc(c.class_teacher_phone || '-')} ${c.class_teacher_email ? `• ${esc(c.class_teacher_email)}` : ''} ${c.room_number ? `• Room ${esc(c.room_number)}` : ''}</div>
      </div>
      <div style="display:flex;gap:10px;align-items:center;">
        <span class="badge badge-blue">${students.length} Students Enrolled</span>
      </div>
    </div>

    <div class="card">
      <div class="card-header">
        <h3>Students in ${esc(c.class_name)} - ${esc(c.section)} (${students.length})</h3>
      </div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Roll #</th>
              <th>Adm #</th>
              <th>Student Name</th>
              <th>Father &amp; Mother</th>
              <th>Parent Contact</th>
              <th>PTMs / Tasks</th>
              <th>Status</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            ${students.map(s => `
              <tr>
                <td><strong>${esc(s.roll_number || '-')}</strong></td>
                <td><code>${esc(s.admission_no)}</code></td>
                <td><strong>${esc(s.full_name)}</strong><div class="muted">${esc(s.gender)}</div></td>
                <td><div><strong>F:</strong> ${esc(s.father_name || '-')}</div><div class="muted"><strong>M:</strong> ${esc(s.mother_name || '-')}</div></td>
                <td><div>${esc(s.father_phone || s.guardian_phone || '-')}</div><div class="muted">${esc(s.family_email || '')}</div></td>
                <td>${s.open_items_count > 0 ? `<span class="badge badge-amber">${esc(s.open_items_count)} active</span>` : `<span class="badge badge-slate">${esc(s.total_items_count)} total</span>`}</td>
                <td>${badgeForStatus(s.status)}</td>
                <td>
                  <div style="display:flex;gap:6px;">
                    <button class="btn btn-primary btn-sm" onclick="viewStudentProfile(${s.id}, 'All', ${c.id})">View Profile</button>
                    <button class="btn btn-secondary btn-sm" onclick="openStudentModal(${s.id}, '${esc(c.class_name)}', '${esc(c.section)}', ${c.id})">Edit</button>
                  </div>
                </td>
              </tr>
            `).join('') || '<tr><td colspan="8" class="muted">No students in this class yet. Click "+ Add Student" above to enroll students.</td></tr>'}
          </tbody>
        </table>
      </div>
    </div>

    <div class="card">
      <div class="card-header">
        <h3>Assigned Papers &amp; Exams (${papers.length})</h3>
        <button class="btn btn-primary btn-sm" onclick="openAssignPaperModal(${c.id}, '${esc(c.class_name)}', '${esc(c.section)}')">+ Assign Paper</button>
      </div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Semester</th><th>Subject</th><th>Paper Title &amp; Type</th><th>Exam Date</th><th>Max Marks</th><th>Assigned By</th><th>Actions</th></tr></thead>
          <tbody>
            ${papers.map(p => `
              <tr>
                <td><span class="badge badge-blue">${esc(p.semester)}</span></td>
                <td><strong>${esc(p.subject)}</strong></td>
                <td><strong>${esc(p.title)}</strong><div class="muted">${esc(p.paper_type)}${p.instructions ? ` • ${esc(p.instructions)}` : ''}</div></td>
                <td>${esc(p.exam_date || '-')}</td>
                <td>${esc(p.max_marks)}</td>
                <td>${esc(p.created_by)}</td>
                <td><button class="btn btn-danger btn-sm" onclick="deleteItem('/api/school/papers/${p.id}', () => viewClassDetail(${c.id}))">Delete</button></td>
              </tr>
            `).join('') || '<tr><td colspan="7" class="muted">No papers or exams assigned to this class yet.</td></tr>'}
          </tbody>
        </table>
      </div>
    </div>
  `;
  loadLiveFlowBanner();
  mountLiveTop3CornerWidget();
};

window.openAssignPaperModal = function (classId, cname, sec) {
  openModal(`Assign Paper / Exam — ${cname} (${sec})`, `
    <form id="assign-paper-form">
      <div class="form-row">
        <div class="form-group">
          <label>Semester *</label>
          <select id="pp-sem">
            <option>Semester 1 (Half-Yearly)</option>
            <option>Semester 2 (Annual)</option>
            <option>Term 1</option>
            <option>Term 2</option>
          </select>
        </div>
        <div class="form-group"><label>Subject *</label><input id="pp-subj" required placeholder="e.g. Mathematics" /></div>
      </div>
      <div class="form-row">
        <div class="form-group">
          <label>Paper Type</label>
          <select id="pp-type"><option>Unit Test</option><option>Half-Yearly Exam</option><option>Annual Exam</option><option>Practice Paper</option><option>Assignment</option></select>
        </div>
        <div class="form-group"><label>Max Marks</label><input id="pp-max" type="number" value="100" min="1" /></div>
      </div>
      <div class="form-row">
        <div class="form-group"><label>Paper Title *</label><input id="pp-title" required placeholder="e.g. Pre-Board Maths Paper Set A" /></div>
        <div class="form-group"><label>Exam / Due Date</label><input id="pp-date" type="date" /></div>
      </div>
      <div class="form-group"><label>Instructions / Syllabus</label><textarea id="pp-inst" rows="2" placeholder="Chapters covered, duration, notes..."></textarea></div>
      <div class="modal-actions">
        <button type="button" class="btn btn-secondary" onclick="closeModal()">Cancel</button>
        <button type="submit" class="btn btn-primary">Assign Paper to Class</button>
      </div>
    </form>
  `);
  document.getElementById('assign-paper-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api(`/api/school/classes/${classId}/papers`, {
        method: 'POST',
        body: JSON.stringify({
          semester: document.getElementById('pp-sem').value,
          subject: document.getElementById('pp-subj').value.trim(),
          paper_type: document.getElementById('pp-type').value,
          max_marks: Number(document.getElementById('pp-max').value),
          title: document.getElementById('pp-title').value.trim(),
          exam_date: document.getElementById('pp-date').value,
          instructions: document.getElementById('pp-inst').value.trim()
        })
      });
      closeModal();
      toast('Paper assigned to class');
      viewClassDetail(classId);
    } catch (err) { toast(err.message, 'error'); }
  });
};

window.openClassModal = function (editId = null, cname = '', sec = 'A', tname = '', tphone = '', temail = '', rnum = '') {
  openModal(editId ? `Edit Class Teacher — ${cname} ${sec}` : 'Add Class & Assign Main Teacher', `
    <form id="class-form">
      <div class="form-row">
        <div class="form-group"><label>Class Name *</label><input id="cl-name" value="${esc(cname)}" ${editId ? 'disabled' : 'required'} placeholder="e.g. Class 1" /></div>
        <div class="form-group"><label>Section *</label><input id="cl-sec" value="${esc(sec)}" ${editId ? 'disabled' : 'required'} placeholder="e.g. A" /></div>
      </div>
      <div class="form-row">
        <div class="form-group"><label>Class Main Teacher Name *</label><input id="cl-tname" value="${esc(tname)}" required placeholder="e.g. Mrs. Neha Saxena" /></div>
        <div class="form-group"><label>Teacher Phone</label><input id="cl-tphone" value="${esc(tphone)}" placeholder="+91-98390-XXXXX" /></div>
      </div>
      <div class="form-row">
        <div class="form-group"><label>Teacher Email</label><input id="cl-temail" type="email" value="${esc(temail)}" placeholder="teacher@school.edu.in" /></div>
        <div class="form-group"><label>Room Number</label><input id="cl-room" value="${esc(rnum)}" placeholder="e.g. A-101" /></div>
      </div>
      <div class="modal-actions">
        <button type="button" class="btn btn-secondary" onclick="closeModal()">Cancel</button>
        <button type="submit" class="btn btn-primary">${editId ? 'Save Class Teacher' : 'Create Class'}</button>
      </div>
    </form>
  `);
  document.getElementById('class-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const payload = {
        class_name: document.getElementById('cl-name').value.trim(),
        section: document.getElementById('cl-sec').value.trim(),
        class_teacher_name: document.getElementById('cl-tname').value.trim(),
        class_teacher_phone: document.getElementById('cl-tphone').value.trim(),
        class_teacher_email: document.getElementById('cl-temail').value.trim(),
        room_number: document.getElementById('cl-room').value.trim()
      };
      if (editId) {
        await api(`/api/school/classes/${editId}`, { method: 'PATCH', body: JSON.stringify(payload) });
        closeModal();
        toast('Class Main Teacher updated');
        viewClassDetail(editId);
      } else {
        await api('/api/school/classes', { method: 'POST', body: JSON.stringify(payload) });
        closeModal();
        toast('Class & teacher created');
        renderClassesDirectory();
      }
    } catch (err) { toast(err.message, 'error'); }
  });
};

window.openBulkNotifyModal = function (classId, cname, sec, teacherName, studentCount) {
  openModal(`1-Click Notify All Parents — ${cname} (${sec})`, `
    <div style="background:var(--primary-soft);border:1px solid #bfdbfe;padding:10px 12px;border-radius:8px;margin-bottom:14px;font-size:0.86rem;">
      Sending as <strong>${esc(teacherName || 'School Admin')}</strong> to <strong>${esc(studentCount)} student(s)</strong> in <strong>${esc(cname)} - ${esc(sec)}</strong>.
    </div>
    <form id="bulk-notify-form">
      <div class="form-row">
        <div class="form-group">
          <label>Notification Type *</label>
          <select id="bn-type">
            <option value="Notice">Class Notice / Circular</option>
            <option value="PTM">Parents Teacher Meeting (PTM)</option>
            <option value="School Event">School Event Invitation</option>
            <option value="Task">Homework / Parent Task</option>
            <option value="Complaint">Class Alert / Conduct</option>
          </select>
        </div>
        <div class="form-group">
          <label>Priority</label>
          <select id="bn-prio"><option>Low</option><option selected>Medium</option><option>High</option><option>Urgent</option></select>
        </div>
      </div>
      <div class="form-row">
        <div class="form-group"><label>Title / Subject *</label><input id="bn-title" required placeholder="e.g. Saturday PTM at 10:00 AM" /></div>
        <div class="form-group"><label>Scheduled / Event Date</label><input id="bn-date" type="date" /></div>
      </div>
      <div class="form-group"><label>Message for All Parents *</label><textarea id="bn-desc" rows="3" required placeholder="Dear Parents, please note..."></textarea></div>
      <div class="modal-actions">
        <button type="button" class="btn btn-secondary" onclick="closeModal()">Cancel</button>
        <button type="submit" class="btn btn-primary">Send to All Parents Now</button>
      </div>
    </form>
  `);
  document.getElementById('bulk-notify-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const res = await api(`/api/school/classes/${classId}/notify-parents`, {
        method: 'POST',
        body: JSON.stringify({
          item_type: document.getElementById('bn-type').value,
          priority: document.getElementById('bn-prio').value,
          title: document.getElementById('bn-title').value.trim(),
          scheduled_date: document.getElementById('bn-date').value,
          description: document.getElementById('bn-desc').value.trim()
        })
      });
      closeModal();
      toast(`Notification sent to ${res.notified_count} parent(s) in ${cname}-${sec}`);
      if (state.activeTab === 'school_students') {
        renderClassesDirectory();
      }
    } catch (err) { toast(err.message, 'error'); }
  });
};

// ==================== STUDENTS, FAMILY & COMMUNICATIONS ====================
let cachedStudents = [];

window.renderStudents = async function () {
  setHeader('All Students & Family Directory', 'Search across all classes or switch back to Class view');
  const { students } = await api('/api/school/students');
  cachedStudents = students;

  const classes = [...new Set(students.map(s => s.class_name))].sort();
  document.getElementById('page-body').innerHTML = `
    <div class="card">
      <div class="card-header">
        <h3>All Student Records (${students.length})</h3>
        <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center;">
          <button class="btn btn-secondary btn-sm" onclick="renderClassesDirectory()">&larr; By Class View</button>
          <input id="student-search" type="search" placeholder="Search name, Adm #, parent, phone..." style="width:220px;" oninput="filterStudentsTable()" />
          <select id="student-class-filter" style="width:auto;" onchange="filterStudentsTable()">
            <option value="">All Classes</option>
            ${classes.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join('')}
          </select>
          <button class="btn btn-primary" onclick="openStudentModal()">+ Add Student &amp; Family</button>
        </div>
      </div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Adm #</th>
              <th>Student Name</th>
              <th>Class / Sec</th>
              <th>Father &amp; Mother</th>
              <th>Family Contact</th>
              <th>PTM / Tasks</th>
              <th>Status</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody id="students-tbody"></tbody>
        </table>
      </div>
    </div>
  `;
  filterStudentsTable();
}

window.filterStudentsTable = function () {
  const q = (document.getElementById('student-search')?.value || '').toLowerCase().trim();
  const cls = document.getElementById('student-class-filter')?.value || '';
  const filtered = cachedStudents.filter(s => {
    if (cls && s.class_name !== cls) return false;
    if (!q) return true;
    const hay = [s.admission_no, s.full_name, s.father_name, s.mother_name, s.father_phone, s.mother_phone, s.guardian_phone].join(' ').toLowerCase();
    return hay.includes(q);
  });

  const tbody = document.getElementById('students-tbody');
  if (!tbody) return;
  tbody.innerHTML = filtered.map(s => `
    <tr>
      <td><code>${esc(s.admission_no)}</code></td>
      <td>
        <strong>${esc(s.full_name)}</strong>
        <div class="muted">Roll: ${esc(s.roll_number || '-')} • ${esc(s.gender)}</div>
      </td>
      <td>${esc(s.class_name)} - ${esc(s.section)}</td>
      <td>
        <div><strong>F:</strong> ${esc(s.father_name || '-')}</div>
        <div class="muted"><strong>M:</strong> ${esc(s.mother_name || '-')}</div>
      </td>
      <td>
        <div>${esc(s.father_phone || s.guardian_phone || '-')}</div>
        <div class="muted">${esc(s.family_email || '')}</div>
      </td>
      <td>
        ${s.open_items_count > 0 ? `<span class="badge badge-amber">${esc(s.open_items_count)} active</span>` : `<span class="badge badge-slate">${esc(s.total_items_count)} total</span>`}
      </td>
      <td>${badgeForStatus(s.status)}</td>
      <td>
        <div style="display:flex;gap:6px;">
          <button class="btn btn-primary btn-sm" onclick="viewStudentProfile(${s.id})">View Profile</button>
          <button class="btn btn-danger btn-sm" onclick="deleteItem('/api/school/students/${s.id}', renderStudents)">Delete</button>
        </div>
      </td>
    </tr>
  `).join('') || '<tr><td colspan="8" class="muted">No matching student records found.</td></tr>';
};

window.viewStudentProfile = async function (studentId, typeFilter = 'All', fromClassId = null) {
  const { student: st, communications, feedback = [], marks = [], activities = [], results = null, performance_score = 0, activity_points = 0 } = await api(`/api/school/students/${studentId}`);
  window._lastViewedStudent = { st, marks, results };
  setHeader(`${st.full_name} (${st.admission_no})`, `${st.class_name} - Section ${st.section} • Roll #${st.roll_number || '-'} • Performance Score: ${performance_score}`);

  const visibleComms = typeFilter === 'All' ? communications : communications.filter(c => c.item_type === typeFilter);
  const types = ['All', 'PTM', 'School Event', 'Complaint', 'Task', 'Notice'];

  document.getElementById('page-body').innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px;flex-wrap:wrap;gap:10px;" class="no-print">
      ${fromClassId
        ? `<button class="btn btn-secondary" onclick="viewClassDetail(${fromClassId})">&larr; Back to ${esc(st.class_name)}-${esc(st.section)}</button>`
        : `<button class="btn btn-secondary" onclick="renderClassesDirectory()">&larr; Back to Classes</button>`}
      <div style="display:flex;gap:8px;flex-wrap:wrap;">
        <button class="btn btn-secondary" onclick="openStudentModal(${st.id})">Edit Student &amp; Family</button>
        <button class="btn btn-primary" onclick="openAssignCommModal(${st.id}, '${esc(st.full_name)}')">+ Assign PTM / Event / Complaint / Task</button>
      </div>
    </div>

    <div class="grid-2">
      <div class="card">
        <div class="card-header">
          <div style="display:flex;align-items:center;gap:14px;">
            ${avatarHTML(st.photo_data, st.full_name, true)}
            <div>
              <h3 style="margin:0;">${esc(st.full_name)}</h3>
              <div class="muted">Perf. Score: <strong>${esc(performance_score)}</strong> (Sports/Act: ${esc(activity_points)} pts)</div>
              <label class="btn btn-secondary btn-sm no-print" style="margin-top:6px;cursor:pointer;">
                Upload Photo
                <input type="file" accept="image/*" style="display:none;" onchange="uploadStudentPhoto(${st.id}, this, ${fromClassId || 'null'})" />
              </label>
            </div>
          </div>
          ${badgeForStatus(st.status)}
        </div>
        <table>
          <tbody>
            <tr><td class="muted">Admission No</td><td><strong>${esc(st.admission_no)}</strong></td></tr>
            <tr><td class="muted">Class &amp; Section</td><td>${esc(st.class_name)} - ${esc(st.section)} (Roll: ${esc(st.roll_number || '-')})</td></tr>
            <tr><td class="muted">Date of Birth</td><td>${esc(st.dob || '-')} • ${esc(st.gender)}</td></tr>
            <tr><td class="muted">Blood Group</td><td>${esc(st.blood_group || '-')}</td></tr>
            <tr><td class="muted">Residential Address</td><td>${esc(st.address || '-')}</td></tr>
          </tbody>
        </table>
      </div>

      <div class="card">
        <div class="card-header">
          <h3>Family &amp; Guardian Details</h3>
          <span class="badge badge-blue">Emergency: ${esc(st.emergency_contact || st.father_phone || '-')}</span>
        </div>
        <table>
          <tbody>
            <tr><td class="muted">Father</td><td><strong>${esc(st.father_name || '-')}</strong> • ${esc(st.father_phone || '-')} <div class="muted">${esc(st.father_occupation || '')}</div></td></tr>
            <tr><td class="muted">Mother</td><td><strong>${esc(st.mother_name || '-')}</strong> • ${esc(st.mother_phone || '-')} <div class="muted">${esc(st.mother_occupation || '')}</div></td></tr>
            <tr><td class="muted">Guardian</td><td>${esc(st.guardian_name || '-')} ${st.guardian_relation ? `(${esc(st.guardian_relation)})` : ''} • ${esc(st.guardian_phone || '-')}</td></tr>
            <tr><td class="muted">Family Email</td><td>${esc(st.family_email || '-')}</td></tr>
          </tbody>
        </table>
      </div>
    </div>

    <div class="card">
      <div class="card-header">
        <h3>PTMs, School Events, Complaints &amp; Tasks (${visibleComms.length})</h3>
        <div style="display:flex;gap:6px;flex-wrap:wrap;">
          ${types.map(t => `<button class="btn-chip" style="${typeFilter === t ? 'background:var(--primary);color:#fff;border-color:var(--primary);' : ''}" onclick="viewStudentProfile(${st.id}, '${t}')">${t}</button>`).join('')}
        </div>
      </div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Type</th>
              <th>Title &amp; Details</th>
              <th>Date</th>
              <th>Priority</th>
              <th>Parent Communication / Response</th>
              <th>Status</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            ${visibleComms.map(c => `
              <tr>
                <td>${badgeForStatus(c.item_type)}</td>
                <td>
                  <strong>${esc(c.title)}</strong>
                  <div class="muted">${esc(c.description)}</div>
                  <div class="muted" style="font-size:0.75rem;">Assigned by ${esc(c.assigned_by)}</div>
                </td>
                <td>${esc(c.scheduled_date || '-')}</td>
                <td>${badgeForStatus(c.priority)}</td>
                <td>
                  <div>${esc(c.parent_response || 'No response recorded yet')}</div>
                  <button class="btn btn-secondary btn-sm" style="margin-top:4px;" onclick="openParentResponseModal(${c.id}, ${st.id}, '${esc(c.parent_response || '')}')">Update Note</button>
                </td>
                <td>
                  <select onchange="updateCommStatus(${c.id}, this.value, ${st.id})" style="width:auto;padding:4px 8px;font-size:0.8rem;">
                    ${['Pending', 'Scheduled', 'In Progress', 'Completed', 'Resolved'].map(s => `<option ${c.status === s ? 'selected' : ''}>${s}</option>`).join('')}
                  </select>
                </td>
                <td><button class="btn btn-danger btn-sm" onclick="deleteItem('/api/school/communications/${c.id}', () => viewStudentProfile(${st.id}, 'All', ${fromClassId || 'null'}))">Delete</button></td>
              </tr>
            `).join('') || '<tr><td colspan="7" class="muted">No PTMs, events, complaints, or tasks assigned to this student yet.</td></tr>'}
          </tbody>
        </table>
      </div>
    </div>

    <div class="card">
      <div class="card-header">
        <h3>Class Teacher Feedback (Principal Transparency)</h3>
        <button class="btn btn-primary btn-sm" onclick="openAddFeedbackModal(${st.id}, '${esc(st.full_name)}', ${fromClassId || 'null'})">+ Add Teacher Feedback</button>
      </div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Semester</th><th>Academic Remark</th><th>Behavior &amp; Discipline</th><th>Attendance</th><th>Rating</th><th>Teacher</th><th>Actions</th></tr></thead>
          <tbody>
            ${feedback.map(f => `
              <tr>
                <td><span class="badge badge-blue">${esc(f.semester)}</span></td>
                <td>${esc(f.academic_remark || '-')}</td>
                <td>${esc(f.behavior_remark || '-')}</td>
                <td><strong>${esc(f.attendance_pct)}%</strong></td>
                <td>${'★'.repeat(Number(f.rating || 4))}</td>
                <td>${esc(f.teacher_name)}</td>
                <td><button class="btn btn-danger btn-sm" onclick="deleteItem('/api/school/feedback/${f.id}', () => viewStudentProfile(${st.id}, 'All', ${fromClassId || 'null'}))">Delete</button></td>
              </tr>
            `).join('') || '<tr><td colspan="7" class="muted">No class teacher feedback recorded yet.</td></tr>'}
          </tbody>
        </table>
      </div>
    </div>

    <div class="card">
      <div class="card-header">
        <h3>Extracurricular &amp; Sports Activities (${activities.length})</h3>
        <button class="btn btn-primary btn-sm no-print" onclick="openAddActivityModal(${st.id}, '${esc(st.full_name)}', ${fromClassId || 'null'})">+ Add Sports / Activity</button>
      </div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Category</th><th>Activity</th><th>Achievement</th><th>Points</th><th>Date</th><th class="no-print">Action</th></tr></thead>
          <tbody>
            ${activities.map(a => `
              <tr>
                <td><span class="badge badge-blue">${esc(a.category)}</span></td>
                <td><strong>${esc(a.activity_name)}</strong></td>
                <td>${esc(a.achievement || '-')}</td>
                <td><strong>+${esc(a.score_points)} pts</strong></td>
                <td>${esc(a.activity_date || '-')}</td>
                <td class="no-print"><button class="btn btn-danger btn-sm" onclick="deleteItem('/api/school/activities/${a.id}', () => viewStudentProfile(${st.id}, 'All', ${fromClassId || 'null'}))">Delete</button></td>
              </tr>
            `).join('') || '<tr><td colspan="6" class="muted">No sports or extracurricular activities recorded yet.</td></tr>'}
          </tbody>
        </table>
      </div>
    </div>

    <div class="card">
      <div class="card-header">
        <h3>Semester Marks &amp; Premade Report Card</h3>
        <div style="display:flex;gap:8px;flex-wrap:wrap;" class="no-print">
          <button class="btn btn-secondary btn-sm" onclick="exportStudentResultExcel(window._lastViewedStudent.st, window._lastViewedStudent.marks, window._lastViewedStudent.results)">Export Excel</button>
          <button class="btn btn-secondary btn-sm" onclick="window.print()">Download PDF</button>
          <button class="btn btn-secondary btn-sm" onclick="shareStudentResultLink(${st.id}, '${esc(st.full_name)}', '${esc(st.father_phone || st.mother_phone || '')}')">Share Link to Parents</button>
          <button class="btn btn-primary btn-sm" onclick="openEnterMarksModal(${st.id}, '${esc(st.full_name)}', ${fromClassId || 'null'})">+ Enter / Update Semester Marks</button>
        </div>
      </div>
      ${results && results.overall && results.overall.max_marks > 0 ? `
        <div style="background:var(--emerald-soft);border:1px solid #a7f3d0;border-radius:10px;padding:14px 18px;margin-bottom:16px;display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:12px;">
          <div>
            <div style="font-size:0.78rem;font-weight:700;color:var(--emerald);text-transform:uppercase;">Full Consolidated Result (All Semesters)</div>
            <div style="font-size:1.25rem;font-weight:800;">${esc(results.overall.obtained)} / ${esc(results.overall.max_marks)} (${esc(results.overall.percentage)}%) — Grade ${esc(results.overall.grade)}</div>
          </div>
          <span class="badge badge-green" style="font-size:0.85rem;padding:6px 14px;">${esc(results.overall.result_status)}</span>
        </div>
        ${results.semesters.map(sem => `
          <div style="margin-bottom:18px;border:1px solid var(--border);border-radius:10px;padding:14px;">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;flex-wrap:wrap;gap:8px;">
              <strong>${esc(sem.semester)}</strong>
              <div>
                <span class="badge badge-blue">Total: ${esc(sem.obtained)} / ${esc(sem.max_marks)} (${esc(sem.percentage)}%)</span>
                <span class="badge badge-green">Grade ${esc(sem.grade)} • ${esc(sem.result_status)}</span>
              </div>
            </div>
            <div class="table-wrap">
              <table>
                <thead><tr><th>Subject</th><th>Marks Obtained</th><th>Max Marks</th><th>Remarks</th><th>Entered By</th><th>Action</th></tr></thead>
                <tbody>
                  ${sem.subjects.map(m => `
                    <tr>
                      <td><strong>${esc(m.subject)}</strong></td>
                      <td><strong>${esc(m.marks_obtained)}</strong></td>
                      <td>${esc(m.max_marks)}</td>
                      <td>${esc(m.remarks || '-')}</td>
                      <td>${esc(m.entered_by)}</td>
                      <td><button class="btn btn-danger btn-sm" onclick="deleteItem('/api/school/marks/${m.id}', () => viewStudentProfile(${st.id}, 'All', ${fromClassId || 'null'}))">Delete</button></td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>
          </div>
        `).join('')}
      ` : '<div class="muted">No semester marks entered yet. Click "+ Enter / Update Semester Marks" to generate per-semester and full results.</div>'}
    </div>
  `;
};

window.openAddFeedbackModal = function (studentId, studentName, fromClassId = null) {
  openModal(`Class Teacher Feedback — ${studentName}`, `
    <form id="feedback-form">
      <div class="form-row">
        <div class="form-group">
          <label>Semester *</label>
          <select id="fb-sem">
            <option>Semester 1 (Half-Yearly)</option>
            <option>Semester 2 (Annual)</option>
            <option>Term 1</option>
            <option>Term 2</option>
          </select>
        </div>
        <div class="form-group"><label>Attendance (%)</label><input id="fb-att" type="number" step="0.1" value="92" min="0" max="100" /></div>
      </div>
      <div class="form-group">
        <label>Overall Rating (1 to 5)</label>
        <select id="fb-rate"><option value="5">5 - Excellent</option><option value="4" selected>4 - Very Good</option><option value="3">3 - Satisfactory</option><option value="2">2 - Needs Attention</option><option value="1">1 - Critical</option></select>
      </div>
      <div class="form-group"><label>Academic Performance Remark *</label><textarea id="fb-acad" rows="2" required placeholder="Strengths, weak areas, exam readiness..."></textarea></div>
      <div class="form-group"><label>Behavior &amp; Discipline Remark</label><textarea id="fb-behav" rows="2" placeholder="Classroom conduct, teamwork, punctuality..."></textarea></div>
      <div class="modal-actions">
        <button type="button" class="btn btn-secondary" onclick="closeModal()">Cancel</button>
        <button type="submit" class="btn btn-primary">Save Feedback</button>
      </div>
    </form>
  `);
  document.getElementById('feedback-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api(`/api/school/students/${studentId}/feedback`, {
        method: 'POST',
        body: JSON.stringify({
          semester: document.getElementById('fb-sem').value,
          attendance_pct: Number(document.getElementById('fb-att').value),
          rating: Number(document.getElementById('fb-rate').value),
          academic_remark: document.getElementById('fb-acad').value.trim(),
          behavior_remark: document.getElementById('fb-behav').value.trim()
        })
      });
      closeModal();
      toast('Class Teacher feedback saved');
      viewStudentProfile(studentId, 'All', fromClassId);
    } catch (err) { toast(err.message, 'error'); }
  });
};

window.openEnterMarksModal = function (studentId, studentName, fromClassId = null) {
  openModal(`Enter Semester Marks — ${studentName}`, `
    <form id="marks-form">
      <div class="form-row">
        <div class="form-group">
          <label>Semester *</label>
          <select id="mk-sem">
            <option>Semester 1 (Half-Yearly)</option>
            <option>Semester 2 (Annual)</option>
            <option>Term 1</option>
            <option>Term 2</option>
          </select>
        </div>
        <div class="form-group"><label>Subject *</label><input id="mk-subj" required placeholder="e.g. Mathematics" /></div>
      </div>
      <div class="form-row">
        <div class="form-group"><label>Marks Obtained *</label><input id="mk-obt" type="number" step="0.5" min="0" required placeholder="e.g. 88" /></div>
        <div class="form-group"><label>Max Marks *</label><input id="mk-max" type="number" step="0.5" min="1" value="100" required /></div>
      </div>
      <div class="form-group"><label>Teacher Remarks</label><input id="mk-rem" placeholder="e.g. Very good conceptual clarity" /></div>
      <div class="modal-actions">
        <button type="button" class="btn btn-secondary" onclick="closeModal()">Cancel</button>
        <button type="submit" class="btn btn-primary">Save Marks &amp; Update Result</button>
      </div>
    </form>
  `);
  document.getElementById('marks-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api(`/api/school/students/${studentId}/marks`, {
        method: 'POST',
        body: JSON.stringify({
          semester: document.getElementById('mk-sem').value,
          subject: document.getElementById('mk-subj').value.trim(),
          marks_obtained: Number(document.getElementById('mk-obt').value),
          max_marks: Number(document.getElementById('mk-max').value),
          remarks: document.getElementById('mk-rem').value.trim()
        })
      });
      closeModal();
      toast('Marks saved & result updated');
      viewStudentProfile(studentId, 'All', fromClassId);
    } catch (err) { toast(err.message, 'error'); }
  });
};

window.openStudentModal = async function (editId = null, prefillClass = null, prefillSection = null, returnClassId = null) {
  let st = {};
  if (editId) {
    const data = await api(`/api/school/students/${editId}`);
    st = data.student;
  }
  const defaultClass = st.class_name || prefillClass || 'Class X';
  const defaultSec = st.section || prefillSection || 'A';
  openModal(editId ? `Edit Student: ${st.full_name}` : 'Add Student & Family Record', `
    <form id="student-form">
      <div class="form-row">
        <div class="form-group"><label>Admission No *</label><input id="st-adm" value="${esc(st.admission_no || '')}" ${editId ? 'disabled' : 'required'} placeholder="e.g. GVS-2026-104" /></div>
        <div class="form-group"><label>Student Full Name *</label><input id="st-fname" value="${esc(st.full_name || '')}" required placeholder="e.g. Priya Verma" /></div>
      </div>
      <div class="form-row">
        <div class="form-group"><label>Class *</label><input id="st-cls" value="${esc(defaultClass)}" required /></div>
        <div class="form-group"><label>Section</label><input id="st-sec" value="${esc(defaultSec)}" /></div>
      </div>
      <div class="form-row">
        <div class="form-group"><label>Roll Number</label><input id="st-roll" value="${esc(st.roll_number || '')}" /></div>
        <div class="form-group"><label>Date of Birth</label><input id="st-dob" type="date" value="${esc(st.dob || '')}" /></div>
      </div>
      <div class="form-row">
        <div class="form-group">
          <label>Gender</label>
          <select id="st-gen">${['Male', 'Female', 'Other'].map(g => `<option ${st.gender === g ? 'selected' : ''}>${g}</option>`).join('')}</select>
        </div>
        <div class="form-group"><label>Blood Group</label><input id="st-bg" value="${esc(st.blood_group || '')}" placeholder="e.g. O+" /></div>
      </div>
      <div class="form-group"><label>Residential Address</label><input id="st-addr" value="${esc(st.address || '')}" placeholder="Area, Kanpur / District" /></div>

      <hr style="border:none;border-top:1px solid var(--border);margin:14px 0;" />
      <div style="font-weight:700;margin-bottom:10px;font-size:0.9rem;">Family &amp; Guardian Details</div>

      <div class="form-row">
        <div class="form-group"><label>Father Name</label><input id="st-fn" value="${esc(st.father_name || '')}" /></div>
        <div class="form-group"><label>Father Phone</label><input id="st-fp" value="${esc(st.father_phone || '')}" placeholder="+91-..." /></div>
      </div>
      <div class="form-row">
        <div class="form-group"><label>Father Occupation</label><input id="st-fo" value="${esc(st.father_occupation || '')}" /></div>
        <div class="form-group"><label>Mother Name</label><input id="st-mn" value="${esc(st.mother_name || '')}" /></div>
      </div>
      <div class="form-row">
        <div class="form-group"><label>Mother Phone</label><input id="st-mp" value="${esc(st.mother_phone || '')}" placeholder="+91-..." /></div>
        <div class="form-group"><label>Mother Occupation</label><input id="st-mo" value="${esc(st.mother_occupation || '')}" /></div>
      </div>
      <div class="form-row">
        <div class="form-group"><label>Guardian Name (if different)</label><input id="st-gn" value="${esc(st.guardian_name || '')}" /></div>
        <div class="form-group"><label>Guardian Phone</label><input id="st-gp" value="${esc(st.guardian_phone || '')}" /></div>
      </div>
      <div class="form-row">
        <div class="form-group"><label>Family Email</label><input id="st-em" type="email" value="${esc(st.family_email || '')}" /></div>
        <div class="form-group"><label>Emergency Contact</label><input id="st-ec" value="${esc(st.emergency_contact || '')}" /></div>
      </div>
      <div class="modal-actions">
        <button type="button" class="btn btn-secondary" onclick="closeModal()">Cancel</button>
        <button type="submit" class="btn btn-primary">${editId ? 'Save Changes' : 'Save Student &amp; Family'}</button>
      </div>
    </form>
  `);

  document.getElementById('student-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const payload = {
      admission_no: document.getElementById('st-adm').value.trim(),
      full_name: document.getElementById('st-fname').value.trim(),
      class_name: document.getElementById('st-cls').value.trim(),
      section: document.getElementById('st-sec').value.trim(),
      roll_number: document.getElementById('st-roll').value.trim(),
      dob: document.getElementById('st-dob').value,
      gender: document.getElementById('st-gen').value,
      blood_group: document.getElementById('st-bg').value.trim(),
      address: document.getElementById('st-addr').value.trim(),
      father_name: document.getElementById('st-fn').value.trim(),
      father_phone: document.getElementById('st-fp').value.trim(),
      father_occupation: document.getElementById('st-fo').value.trim(),
      mother_name: document.getElementById('st-mn').value.trim(),
      mother_phone: document.getElementById('st-mp').value.trim(),
      mother_occupation: document.getElementById('st-mo').value.trim(),
      guardian_name: document.getElementById('st-gn').value.trim(),
      guardian_phone: document.getElementById('st-gp').value.trim(),
      family_email: document.getElementById('st-em').value.trim(),
      emergency_contact: document.getElementById('st-ec').value.trim()
    };
    try {
      if (editId) {
        await api(`/api/school/students/${editId}`, { method: 'PATCH', body: JSON.stringify(payload) });
        closeModal();
        toast('Student & family profile updated');
        viewStudentProfile(editId);
      } else {
        await api('/api/school/students', { method: 'POST', body: JSON.stringify(payload) });
        closeModal();
        toast('Student & family record added');
        if (returnClassId) {
          viewClassDetail(returnClassId);
        } else {
          renderClassesDirectory();
        }
      }
    } catch (err) { toast(err.message, 'error'); }
  });
};

window.openAssignCommModal = function (studentId, studentName) {
  openModal(`Assign Task / PTM / Event / Complaint — ${studentName}`, `
    <form id="assign-comm-form">
      <div class="form-row">
        <div class="form-group">
          <label>Type *</label>
          <select id="cm-type">
            <option value="PTM">Parents Teacher Meeting (PTM)</option>
            <option value="School Event">School Event</option>
            <option value="Complaint">Complaint / Issue</option>
            <option value="Task">Student / Parent Task</option>
            <option value="Notice">Official Notice</option>
          </select>
        </div>
        <div class="form-group">
          <label>Priority</label>
          <select id="cm-prio"><option>Low</option><option selected>Medium</option><option>High</option><option>Urgent</option></select>
        </div>
      </div>
      <div class="form-row">
        <div class="form-group"><label>Title / Subject *</label><input id="cm-title" required placeholder="e.g. Term-2 PTM Invitation" /></div>
        <div class="form-group"><label>Scheduled / Due Date</label><input id="cm-date" type="date" /></div>
      </div>
      <div class="form-group"><label>Description / Instructions for Family</label><textarea id="cm-desc" rows="3" placeholder="Clear details for parents &amp; student..."></textarea></div>
      <div class="form-group"><label>Initial Parent Response / Note (optional)</label><input id="cm-resp" placeholder="e.g. Father called to confirm" /></div>
      <div class="modal-actions">
        <button type="button" class="btn btn-secondary" onclick="closeModal()">Cancel</button>
        <button type="submit" class="btn btn-primary">Assign to Profile</button>
      </div>
    </form>
  `);
  document.getElementById('assign-comm-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api(`/api/school/students/${studentId}/communications`, {
        method: 'POST',
        body: JSON.stringify({
          item_type: document.getElementById('cm-type').value,
          priority: document.getElementById('cm-prio').value,
          title: document.getElementById('cm-title').value.trim(),
          scheduled_date: document.getElementById('cm-date').value,
          description: document.getElementById('cm-desc').value.trim(),
          parent_response: document.getElementById('cm-resp').value.trim()
        })
      });
      closeModal();
      toast('Assigned to student profile');
      viewStudentProfile(studentId);
    } catch (err) { toast(err.message, 'error'); }
  });
};

window.updateCommStatus = async function (commId, status, studentId) {
  try {
    await api(`/api/school/communications/${commId}`, { method: 'PATCH', body: JSON.stringify({ status }) });
    toast(`Status updated to ${status}`);
  } catch (err) { toast(err.message, 'error'); }
};

window.openParentResponseModal = function (commId, studentId, currentResp) {
  openModal('Update Parent Communication / Response', `
    <form id="parent-resp-form">
      <div class="form-group">
        <label>Parent / Family Response Notes</label>
        <textarea id="pr-text" rows="3" placeholder="Record phone call, PTM attendance, or parent feedback...">${esc(currentResp)}</textarea>
      </div>
      <div class="modal-actions">
        <button type="button" class="btn btn-secondary" onclick="closeModal()">Cancel</button>
        <button type="submit" class="btn btn-primary">Save Note</button>
      </div>
    </form>
  `);
  document.getElementById('parent-resp-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api(`/api/school/communications/${commId}`, {
        method: 'PATCH',
        body: JSON.stringify({ parent_response: document.getElementById('pr-text').value.trim() })
      });
      closeModal();
      toast('Parent response saved');
      viewStudentProfile(studentId);
    } catch (err) { toast(err.message, 'error'); }
  });
};

// ==================== BOOTSTRAP ====================
(async function init() {
  if (typeof window.checkPublicResultRoute === 'function') {
    const handled = await window.checkPublicResultRoute();
    if (handled) return;
  }
  const urlParams = new URLSearchParams(window.location.search);
  const resetToken = urlParams.get('reset_token');
  if (resetToken) {
    setLoginMode('school');
    openResetPasswordModal(resetToken);
    return;
  }
  try {
    const data = await api('/api/auth/me');
    state.user = data.user;
    enterApp();
  } catch {
    setLoginMode('school');
  }
})();
