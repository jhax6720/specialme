const state = {
  user: null,
  hasDeviceAccount: false,
  activeTab: 'official',
  selectedSubject: '',
  exams: [],
  currentExam: null,
  currentMode: 'exam',
  answers: {},
  canvases: {},
  parsedQuestions: [],
  timerInterval: null,
  elapsedSec: 0
};

const SUBJECTS = ['수학', '영어', '국어', '과학', '사회', '정보'];
const ADVANCE_LEVELS = ['현행 진도', '1학기 선행', '1년 선행', '2년 이상 선행', '심화·경시 준비'];
const WORKPLACES = ['중·고등학교', '초등학교', '입시·보습 학원', '공부방·교습소', '개인 지도'];

function getDeviceFingerprint() {
  const parts = [
    navigator.userAgent,
    navigator.language,
    `${screen.width}x${screen.height}x${screen.colorDepth}`,
    Intl.DateTimeFormat().resolvedOptions().timeZone,
    navigator.hardwareConcurrency || 0
  ];
  return parts.join('|');
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderMath(el) {
  if (window.renderMathInElement && el) {
    window.renderMathInElement(el, {
      delimiters: [
        { left: '$$', right: '$$', display: true },
        { left: '$', right: '$', display: false }
      ],
      throwOnError: false
    });
  }
}

async function api(url, options = {}) {
  const headers = {
    'Content-Type': 'application/json',
    'x-device-fp': getDeviceFingerprint(),
    ...(options.headers || {})
  };
  const res = await fetch(url, { ...options, headers, credentials: 'same-origin' });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || '요청 처리 중 오류가 발생했어요.');
  }
  return data;
}

function showModal(html) {
  const backdrop = document.getElementById('modalBackdrop');
  const content = document.getElementById('modalContent');
  content.innerHTML = html;
  backdrop.classList.remove('hidden');
}

function closeModal() {
  document.getElementById('modalBackdrop').classList.add('hidden');
}

function renderNav() {
  const nav = document.getElementById('navActions');
  if (!state.user) {
    nav.innerHTML = `<button class="btn btn-secondary btn-sm" id="navLoginBtn">로그인</button>`;
    document.getElementById('navLoginBtn').onclick = renderLoginView;
    return;
  }

  const roleLabel = state.user.role === 'official'
    ? '공식 관리자'
    : state.user.role === 'teacher'
      ? '선생님'
      : '학생';

  nav.innerHTML = `
    <span class="badge">${escapeHtml(roleLabel)} · ${escapeHtml(state.user.nickname)}</span>
    <button class="btn btn-secondary btn-sm" id="navHistoryBtn">성적표 기록</button>
    ${['teacher', 'official'].includes(state.user.role)
      ? `<button class="btn btn-primary btn-sm" id="navUploadBtn">PDF 문제지 등록</button>`
      : ''}
    <button class="btn btn-outline btn-sm" id="navLogoutBtn">로그아웃</button>
  `;

  document.getElementById('navHistoryBtn').onclick = renderHistoryView;
  if (document.getElementById('navUploadBtn')) {
    document.getElementById('navUploadBtn').onclick = renderUploadView;
  }
  document.getElementById('navLogoutBtn').onclick = async () => {
    await api('/api/auth', { method: 'POST', body: JSON.stringify({ action: 'logout' }) });
    state.user = null;
    renderNav();
    renderLoginView();
  };
}

function renderFirstVisitView() {
  const root = document.getElementById('appRoot');
  root.innerHTML = `
    <div class="card center-card">
      <div class="badge" style="margin-bottom:14px;">SpecialME 과목 학습</div>
      <h1 class="title-lg">처음이시네요! 회원가입 하시겠어요?</h1>
      <p class="subtitle">실제 개인정보 없이 1분 만에 시작할 수 있어요.<br>SpecialME는 공정한 학습을 위해 1PC 1계정 정책을 운영하고 있어요.</p>
      <div class="btn-group">
        <button class="btn btn-primary" id="startSignupBtn">네, 회원가입 할게요!</button>
        <button class="btn btn-secondary" id="goLoginBtn">이미 계정이 있어요</button>
      </div>
    </div>
  `;
  document.getElementById('startSignupBtn').onclick = () => renderSignupWizard();
  document.getElementById('goLoginBtn').onclick = renderLoginView;
}

function renderLoginView() {
  const root = document.getElementById('appRoot');
  root.innerHTML = `
    <div class="card center-card">
      <h1 class="title-lg">다시 오셨군요! 로그인해 볼까요?</h1>
      <p class="subtitle">가입하신 아이디와 비밀번호를 입력해 주세요.</p>
      <div id="loginError" class="alert alert-error hidden"></div>
      <div class="field">
        <label>아이디</label>
        <input class="input" id="loginId" autocomplete="username" placeholder="아이디를 입력해 주세요">
      </div>
      <div class="field">
        <label>비밀번호</label>
        <input class="input" id="loginPw" type="password" autocomplete="current-password" placeholder="비밀번호를 입력해 주세요">
      </div>
      <div class="btn-group">
        <button class="btn btn-primary" id="loginSubmitBtn" style="width:100%">로그인하기</button>
        ${!state.hasDeviceAccount
          ? `<button class="btn btn-secondary" id="backSignupBtn" style="width:100%">아직 계정이 없으신가요? 회원가입</button>`
          : ''}
      </div>
    </div>
  `;

  if (document.getElementById('backSignupBtn')) {
    document.getElementById('backSignupBtn').onclick = () => renderSignupWizard();
  }

  const doLogin = async () => {
    const errBox = document.getElementById('loginError');
    errBox.classList.add('hidden');
    try {
      const data = await api('/api/auth', {
        method: 'POST',
        body: JSON.stringify({
          action: 'login',
          username: document.getElementById('loginId').value,
          password: document.getElementById('loginPw').value
        })
      });
      state.user = data.user;
      renderNav();
      loadDashboard();
    } catch (e) {
      errBox.textContent = e.message;
      errBox.classList.remove('hidden');
    }
  };

  document.getElementById('loginSubmitBtn').onclick = doLogin;
  document.getElementById('loginPw').onkeydown = (e) => {
    if (e.key === 'Enter') doLogin();
  };
}

function renderSignupWizard() {
  const form = {
    step: 1,
    role: 'student',
    subjects: ['수학'],
    advanceLevel: '현행 진도',
    goal: '',
    workplaceType: '입시·보습 학원',
    mainSubject: '수학',
    gradeGroup: '중학생'
  };

  function draw() {
    const root = document.getElementById('appRoot');
    if (form.step === 1) {
      root.innerHTML = `
        <div class="card center-card">
          <div class="badge">1 / 3 단계</div>
          <h1 class="title-lg" style="margin-top:10px;">어떤 분으로 이용하실 건가요?</h1>
          <p class="subtitle">유형에 맞춰 꼭 필요한 학습 환경을 준비해 드릴게요.</p>
          <div class="role-grid">
            <div class="role-option ${form.role === 'student' ? 'active' : ''}" data-role="student">
              <div style="font-size:20px;font-weight:800;margin-bottom:6px;">학생</div>
              <div style="font-size:13px;color:var(--muted);">문제 풀이·AI 성적표 분석</div>
            </div>
            <div class="role-option ${form.role === 'teacher' ? 'active' : ''}" data-role="teacher">
              <div style="font-size:20px;font-weight:800;margin-bottom:6px;">선생님</div>
              <div style="font-size:13px;color:var(--muted);">PDF 문제지 등록·관리</div>
            </div>
          </div>
          <button class="btn btn-primary" id="step1Next" style="width:100%">다음으로 넘어갈까요?</button>
        </div>
      `;
      root.querySelectorAll('.role-option').forEach((el) => {
        el.onclick = () => {
          form.role = el.dataset.role;
          draw();
        };
      });
      document.getElementById('step1Next').onclick = () => {
        form.step = 2;
        draw();
      };
      return;
    }

    if (form.step === 2) {
      if (form.role === 'student') {
        root.innerHTML = `
          <div class="card center-card">
            <div class="badge">2 / 3 단계 · 학생 맞춤 설정</div>
            <h1 class="title-lg" style="margin-top:10px;">학습 스타일을 알려주실 수 있나요?</h1>
            <p class="subtitle">실명이나 학교명 같은 개인정보는 전혀 필요하지 않아요.</p>
            <div class="field">
              <label>어떤 과목을 주로 공부하고 싶으신가요? (복수 선택)</label>
              <div class="chip-wrap" id="subjectChips">
                ${SUBJECTS.map((s) => `<button type="button" class="chip ${form.subjects.includes(s) ? 'selected' : ''}" data-val="${s}">${s}</button>`).join('')}
              </div>
            </div>
            <div class="field">
              <label>현재 선행 진도는 어느 정도까지 나가셨나요?</label>
              <select class="select" id="advanceSelect">
                ${ADVANCE_LEVELS.map((lv) => `<option ${form.advanceLevel === lv ? 'selected' : ''}>${lv}</option>`).join('')}
              </select>
            </div>
            <div class="field">
              <label>이번 학기 목표가 있다면 살짝 알려주실래요? (선택)</label>
              <input class="input" id="goalInput" value="${escapeHtml(form.goal)}" placeholder="예: 수학 100점, 경시반 합격">
            </div>
            <div class="btn-group">
              <button class="btn btn-secondary" id="step2Prev">이전</button>
              <button class="btn btn-primary" id="step2Next">다음 단계로 갈까요?</button>
            </div>
          </div>
        `;
        root.querySelectorAll('#subjectChips .chip').forEach((chip) => {
          chip.onclick = () => {
            const v = chip.dataset.val;
            if (form.subjects.includes(v)) {
              if (form.subjects.length > 1) form.subjects = form.subjects.filter((x) => x !== v);
            } else {
              form.subjects.push(v);
            }
            draw();
          };
        });
        document.getElementById('step2Prev').onclick = () => { form.step = 1; draw(); };
        document.getElementById('step2Next').onclick = () => {
          form.advanceLevel = document.getElementById('advanceSelect').value;
          form.goal = document.getElementById('goalInput').value;
          form.step = 3;
          draw();
        };
      } else {
        root.innerHTML = `
          <div class="card center-card">
            <div class="badge">2 / 3 단계 · 선생님 맞춤 설정</div>
            <h1 class="title-lg" style="margin-top:10px;">수업 정보를 조금만 알려주실 수 있나요?</h1>
            <p class="subtitle">정확한 기관명이나 연락처 같은 실제 개인정보는 받지 않아요.</p>
            <div class="field">
              <label>현재 어떤 형태의 곳에서 근무 중이신가요?</label>
              <select class="select" id="workplaceSelect">
                ${WORKPLACES.map((w) => `<option ${form.workplaceType === w ? 'selected' : ''}>${w}</option>`).join('')}
              </select>
            </div>
            <div class="field">
              <label>주로 담당하시는 과목은 무엇인가요?</label>
              <select class="select" id="mainSubjectSelect">
                ${SUBJECTS.map((s) => `<option ${form.mainSubject === s ? 'selected' : ''}>${s}</option>`).join('')}
              </select>
            </div>
            <div class="field">
              <label>주로 어떤 학년 학생들을 가르치고 계신가요?</label>
              <select class="select" id="gradeSelect">
                ${['초등학생', '중학생', '고등학생', '전 학년'].map((g) => `<option ${form.gradeGroup === g ? 'selected' : ''}>${g}</option>`).join('')}
              </select>
            </div>
            <div class="btn-group">
              <button class="btn btn-secondary" id="step2Prev">이전</button>
              <button class="btn btn-primary" id="step2Next">다음 단계로 갈까요?</button>
            </div>
          </div>
        `;
        document.getElementById('step2Prev').onclick = () => { form.step = 1; draw(); };
        document.getElementById('step2Next').onclick = () => {
          form.workplaceType = document.getElementById('workplaceSelect').value;
          form.mainSubject = document.getElementById('mainSubjectSelect').value;
          form.gradeGroup = document.getElementById('gradeSelect').value;
          form.step = 3;
          draw();
        };
      }
      return;
    }

    root.innerHTML = `
      <div class="card center-card">
        <div class="badge">3 / 3 단계 · 계정 만들기</div>
        <h1 class="title-lg" style="margin-top:10px;">사용하실 닉네임과 계정을 정해주실래요?</h1>
        <p class="subtitle">실명이 아닌 자유로운 닉네임을 사용해 주세요.</p>
        <div id="signupError" class="alert alert-error hidden"></div>
        <div class="field">
          <label>어떻게 불러드리면 좋을까요? (닉네임)</label>
          <input class="input" id="regNickname" placeholder="2~20자 닉네임">
        </div>
        <div class="field">
          <label>로그인에 쓰실 아이디를 입력해 주실래요?</label>
          <input class="input" id="regUsername" placeholder="영문, 숫자, 밑줄(_) 4~20자">
        </div>
        <div class="field">
          <label>안전한 비밀번호를 정해주실래요?</label>
          <input class="input" id="regPassword" type="password" placeholder="8자 이상 입력해 주세요">
        </div>
        <div class="btn-group">
          <button class="btn btn-secondary" id="step3Prev">이전</button>
          <button class="btn btn-primary" id="submitSignup">SpecialME 시작하기!</button>
        </div>
      </div>
    `;

    document.getElementById('step3Prev').onclick = () => { form.step = 2; draw(); };
    document.getElementById('submitSignup').onclick = async () => {
      const errBox = document.getElementById('signupError');
      errBox.classList.add('hidden');
      try {
        const profileData = form.role === 'student'
          ? { subjects: form.subjects, advanceLevel: form.advanceLevel, goal: form.goal }
          : { workplaceType: form.workplaceType, mainSubject: form.mainSubject, gradeGroup: form.gradeGroup };

        const data = await api('/api/auth', {
          method: 'POST',
          body: JSON.stringify({
            action: 'register',
            role: form.role,
            nickname: document.getElementById('regNickname').value,
            username: document.getElementById('regUsername').value,
            password: document.getElementById('regPassword').value,
            profileData,
            fingerprint: getDeviceFingerprint()
          })
        });
        state.user = data.user;
        state.hasDeviceAccount = true;
        renderNav();
        loadDashboard();
      } catch (e) {
        errBox.textContent = e.message;
        errBox.classList.remove('hidden');
      }
    };
  }

  draw();
}

async function loadDashboard() {
  if (state.timerInterval) {
    clearInterval(state.timerInterval);
    state.timerInterval = null;
  }
  const params = new URLSearchParams({ category: state.activeTab });
  if (state.selectedSubject) params.set('subject', state.selectedSubject);
  const data = await api(`/api/exams?${params.toString()}`);
  state.exams = data.exams || [];

  const root = document.getElementById('appRoot');
  root.innerHTML = `
    <div style="margin-bottom:20px;">
      <h1 class="title-lg">${escapeHtml(state.user.nickname)}님, 오늘 어떤 문제를 풀어볼까요?</h1>
      <p class="subtitle">원하는 문제지를 선택하면 시험 모드 또는 자습 모드로 바로 풀 수 있어요.</p>
    </div>
    <div class="tabs">
      <button class="tab-btn ${state.activeTab === 'official' ? 'active' : ''}" data-tab="official">공식 문제 풀이</button>
      <button class="tab-btn ${state.activeTab === 'teacher' ? 'active' : ''}" data-tab="teacher">선생님들이 올려주신 문제 풀이</button>
      <button class="tab-btn ${state.activeTab === 'type' ? 'active' : ''}" data-tab="type">유형별 문제 풀이</button>
    </div>
    <div class="chip-wrap" style="margin-bottom:20px;">
      <button class="chip ${state.selectedSubject === '' ? 'selected' : ''}" data-subject="">전체 과목</button>
      ${SUBJECTS.map((s) => `<button class="chip ${state.selectedSubject === s ? 'selected' : ''}" data-subject="${s}">${s}</button>`).join('')}
    </div>
    <div class="exam-grid" id="examGrid">
      ${state.exams.length === 0
        ? `<div class="card" style="grid-column:1/-1;text-align:center;color:var(--muted);">아직 등록된 문제지가 없어요.</div>`
        : state.exams.map((ex) => `
            <div class="exam-card">
              <div>
                <span class="badge">${escapeHtml(ex.subject)} · ${escapeHtml(ex.topic_tag)}</span>
                <h3 style="margin:10px 0 6px;font-size:18px;">${escapeHtml(ex.title)}</h3>
                <div style="font-size:13px;color:var(--muted);">
                  총 ${ex.question_count}문항 · 출제: ${escapeHtml(ex.users?.nickname || 'SpecialME')}
                </div>
              </div>
              <button class="btn btn-primary btn-sm" data-open-exam="${ex.id}">문제 풀기</button>
            </div>
          `).join('')}
    </div>
  `;

  root.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.onclick = () => {
      state.activeTab = btn.dataset.tab;
      loadDashboard();
    };
  });

  root.querySelectorAll('[data-subject]').forEach((chip) => {
    chip.onclick = () => {
      state.selectedSubject = chip.dataset.subject;
      loadDashboard();
    };
  });

  root.querySelectorAll('[data-open-exam]').forEach((btn) => {
    btn.onclick = () => openModeSelector(btn.dataset.openExam);
  });
}

async function renderHistoryView() {
  if (state.timerInterval) {
    clearInterval(state.timerInterval);
    state.timerInterval = null;
  }
  const data = await api('/api/submit');
  const records = data.records || [];
  const root = document.getElementById('appRoot');
  root.innerHTML = `
    <div class="card">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:20px;flex-wrap:wrap;gap:10px;">
        <div>
          <h1 class="title-lg" style="margin:0;">내 성적표 및 학습 기록</h1>
          <p class="subtitle" style="margin:6px 0 0;">최근 풀이한 시험 모드와 자습 모드 기록을 확인할 수 있어요.</p>
        </div>
        <button class="btn btn-secondary btn-sm" id="histBackBtn">목록으로</button>
      </div>
      ${records.length === 0
        ? `<div style="text-align:center;padding:36px 0;color:var(--muted);">아직 풀이 기록이 없어요. 첫 문제지를 풀어볼까요?</div>`
        : records.map((r) => `
            <div class="question-box">
              <div class="question-header">
                <div>
                  <span class="badge">${r.mode === 'exam' ? '시험 모드' : '자습 모드'} · ${escapeHtml(r.exams?.subject || '')}</span>
                  <strong style="margin-left:8px;">${escapeHtml(r.exams?.title || '문제지')}</strong>
                </div>
                <strong style="color:var(--primary);font-size:18px;">${r.score}점 (${r.correct_count}/${r.total_count})</strong>
              </div>
              ${r.ai_report?.summary ? `<div class="alert alert-info" style="margin:8px 0 0;">${escapeHtml(r.ai_report.summary)}</div>` : ''}
            </div>
          `).join('')}
    </div>
  `;
  document.getElementById('histBackBtn').onclick = loadDashboard;
}

function openModeSelector(examId) {
  showModal(`
    <h2 class="title-lg" style="font-size:21px;">어떤 모드로 풀어볼까요?</h2>
    <p class="subtitle">목적에 맞는 풀이 모드를 골라주세요.</p>
    <div style="display:flex;flex-direction:column;gap:10px;">
      <button class="btn btn-primary" id="startExamMode">시험 모드 (AI 성적표 · 전체 평균 비교)</button>
      <button class="btn btn-secondary" id="startStudyMode">자습 모드 (즉시 채점 · 해설 확인)</button>
      <button class="btn btn-outline" id="closeModeBtn">닫기</button>
    </div>
  `);
  document.getElementById('closeModeBtn').onclick = closeModal;
  document.getElementById('startExamMode').onclick = () => {
    closeModal();
    startSolving(examId, 'exam');
  };
  document.getElementById('startStudyMode').onclick = () => {
    closeModal();
    startSolving(examId, 'study');
  };
}

function initCanvas(canvas, qId) {
  const ctx = canvas.getContext('2d');
  const dpr = window.devicePixelRatio || 1;
  const rect = canvas.getBoundingClientRect();
  canvas.width = (rect.width || 700) * dpr;
  canvas.height = 260 * dpr;
  ctx.scale(dpr, dpr);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const padState = {
    drawing: false,
    tool: 'pen',
    color: '#191f28',
    size: 2.5,
    history: []
  };
  state.canvases[qId] = { canvas, ctx, padState };

  const getPos = (e) => {
    const r = canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  canvas.addEventListener('pointerdown', (e) => {
    canvas.setPointerCapture(e.pointerId);
    padState.history.push(canvas.toDataURL());
    if (padState.history.length > 20) padState.history.shift();
    padState.drawing = true;
    const p = getPos(e);
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
  });

  canvas.addEventListener('pointermove', (e) => {
    if (!padState.drawing) return;
    const p = getPos(e);
    ctx.globalCompositeOperation = padState.tool === 'eraser' ? 'destination-out' : 'source-over';
    ctx.strokeStyle = padState.tool === 'highlighter' ? 'rgba(255, 226, 70, 0.45)' : padState.color;
    ctx.lineWidth = padState.tool === 'eraser' ? 18 : padState.tool === 'highlighter' ? 14 : padState.size;
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
  });

  const endDraw = () => {
    if (!padState.drawing) return;
    padState.drawing = false;
    state.answers[qId] = state.answers[qId] || {};
    state.answers[qId].drawingData = canvas.toDataURL('image/png');
  };

  canvas.addEventListener('pointerup', endDraw);
  canvas.addEventListener('pointercancel', endDraw);
}

async function startSolving(examId, mode) {
  const data = await api(`/api/exams?id=${encodeURIComponent(examId)}&mode=${mode}`);
  state.currentExam = data;
  state.currentMode = mode;
  state.answers = {};
  state.canvases = {};
  state.elapsedSec = 0;

  const root = document.getElementById('appRoot');
  root.innerHTML = `
    <div class="card" style="margin-bottom:20px;display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:12px;">
      <div>
        <span class="badge">${mode === 'exam' ? '시험 모드' : '자습 모드'} · ${escapeHtml(data.exam.subject)}</span>
        <h1 class="title-lg" style="margin:8px 0 0;font-size:22px;">${escapeHtml(data.exam.title)}</h1>
      </div>
      <div style="display:flex;align-items:center;gap:12px;">
        <div id="timerBox" style="font-weight:800;font-size:16px;color:var(--primary);">00:00</div>
        <button class="btn btn-secondary btn-sm" id="exitSolveBtn">목록으로</button>
        <button class="btn btn-primary btn-sm" id="submitExamBtn">${mode === 'exam' ? '시험 제출 및 성적표 보기' : '학습 기록 저장'}</button>
      </div>
    </div>
    <div id="questionsContainer"></div>
  `;

  if (state.timerInterval) clearInterval(state.timerInterval);
  state.timerInterval = setInterval(() => {
    state.elapsedSec += 1;
    const m = String(Math.floor(state.elapsedSec / 60)).padStart(2, '0');
    const s = String(state.elapsedSec % 60).padStart(2, '0');
    const box = document.getElementById('timerBox');
    if (box) box.textContent = `${m}:${s}`;
  }, 1000);

  const container = document.getElementById('questionsContainer');
  data.questions.forEach((q) => {
    const box = document.createElement('div');
    box.className = 'question-box';
    const hasChoices = Array.isArray(q.choices) && q.choices.length > 0;
    box.innerHTML = `
      <div class="question-header">
        <strong>${q.q_number}번</strong>
        <span class="badge">${escapeHtml(q.q_type)}</span>
      </div>
      <div class="question-prompt">${escapeHtml(q.prompt_latex)}</div>
      ${hasChoices ? `
        <div class="choice-list" data-choices="${q.id}">
          ${q.choices.map((c, idx) => `
            <div class="choice-item" data-val="${idx + 1}">${idx + 1}. ${escapeHtml(c)}</div>
          `).join('')}
        </div>
      ` : ''}
      <div class="input-mode-tabs">
        <button type="button" class="btn btn-primary btn-sm" data-switch="keyboard" data-q="${q.id}">키보드 · 수식 입력</button>
        <button type="button" class="btn btn-secondary btn-sm" data-switch="draw" data-q="${q.id}">그리기 · 필기 입력</button>
        ${mode === 'study' ? `<button type="button" class="btn btn-outline btn-sm" data-check-study="${q.id}">정답 및 해설 보기</button>` : ''}
      </div>
      <div id="kb-${q.id}">
        <math-field id="mf-${q.id}" virtual-keyboard-mode="manual" placeholder="키보드나 수식 버튼으로 답을 입력해 주세요"></math-field>
        <div class="math-bar">
          <button type="button" class="btn btn-outline btn-sm" data-vkb="${q.id}">수식 키보드 열기</button>
          <button type="button" class="btn btn-outline btn-sm" data-ins="\\frac{#0}{#?}" data-q="${q.id}">분수</button>
          <button type="button" class="btn btn-outline btn-sm" data-ins="\\sqrt{#0}" data-q="${q.id}">제곱근</button>
          <button type="button" class="btn btn-outline btn-sm" data-ins="^{#0}" data-q="${q.id}">지수</button>
          <button type="button" class="btn btn-outline btn-sm" data-ins="\\pi" data-q="${q.id}">π</button>
          <button type="button" class="btn btn-outline btn-sm" data-ins="\\pm" data-q="${q.id}">±</button>
        </div>
      </div>
      <div id="dr-${q.id}" class="hidden">
        <div class="canvas-toolbar">
          <button type="button" class="btn btn-outline btn-sm" data-tool="pen" data-q="${q.id}">펜</button>
          <button type="button" class="btn btn-outline btn-sm" data-tool="highlighter" data-q="${q.id}">형광펜</button>
          <button type="button" class="btn btn-outline btn-sm" data-tool="eraser" data-q="${q.id}">지우개</button>
          <input type="color" value="#191f28" data-color="${q.id}">
          <button type="button" class="btn btn-outline btn-sm" data-undo="${q.id}">되돌리기</button>
          <button type="button" class="btn btn-outline btn-sm" data-clear="${q.id}">전체 지우기</button>
        </div>
        <canvas class="draw-canvas" id="cv-${q.id}"></canvas>
      </div>
      <div id="study-res-${q.id}" class="alert alert-info hidden" style="margin-top:12px;"></div>
    `;
    container.appendChild(box);
    renderMath(box);

    const mf = box.querySelector(`#mf-${q.id}`);
    mf.addEventListener('input', () => {
      state.answers[q.id] = state.answers[q.id] || {};
      state.answers[q.id].textAnswer = mf.value;
    });

    box.querySelector(`[data-vkb="${q.id}"]`).onclick = () => {
      mf.focus();
      if (window.mathVirtualKeyboard) {
        window.mathVirtualKeyboard.show();
      }
    };

    box.querySelectorAll(`[data-ins][data-q="${q.id}"]`).forEach((btn) => {
      btn.onclick = () => {
        mf.focus();
        mf.insert(btn.dataset.ins);
        state.answers[q.id] = state.answers[q.id] || {};
        state.answers[q.id].textAnswer = mf.value;
      };
    });

    box.querySelectorAll(`[data-choices="${q.id}"] .choice-item`).forEach((item) => {
      item.onclick = () => {
        box.querySelectorAll(`[data-choices="${q.id}"] .choice-item`).forEach((x) => x.classList.remove('selected'));
        item.classList.add('selected');
        mf.value = item.dataset.val;
        state.answers[q.id] = state.answers[q.id] || {};
        state.answers[q.id].textAnswer = item.dataset.val;
      };
    });

    box.querySelectorAll(`[data-switch][data-q="${q.id}"]`).forEach((btn) => {
      btn.onclick = () => {
        const isKb = btn.dataset.switch === 'keyboard';
        box.querySelector(`#kb-${q.id}`).classList.toggle('hidden', !isKb);
        box.querySelector(`#dr-${q.id}`).classList.toggle('hidden', isKb);
        box.querySelectorAll(`[data-switch][data-q="${q.id}"]`).forEach((b) => {
          b.className = b === btn ? 'btn btn-primary btn-sm' : 'btn btn-secondary btn-sm';
        });
        if (!isKb && !state.canvases[q.id]) {
          initCanvas(box.querySelector(`#cv-${q.id}`), q.id);
        }
      };
    });

    box.querySelectorAll(`[data-tool][data-q="${q.id}"]`).forEach((btn) => {
      btn.onclick = () => {
        if (state.canvases[q.id]) state.canvases[q.id].padState.tool = btn.dataset.tool;
      };
    });

    const colorPicker = box.querySelector(`[data-color="${q.id}"]`);
    colorPicker.onchange = () => {
      if (state.canvases[q.id]) {
        state.canvases[q.id].padState.color = colorPicker.value;
        state.canvases[q.id].padState.tool = 'pen';
      }
    };

    box.querySelector(`[data-undo="${q.id}"]`).onclick = () => {
      const c = state.canvases[q.id];
      if (!c || c.padState.history.length === 0) return;
      const img = new Image();
      img.onload = () => {
        c.ctx.clearRect(0, 0, c.canvas.width, c.canvas.height);
        c.ctx.drawImage(img, 0, 0, c.canvas.width / (window.devicePixelRatio || 1), 260);
      };
      img.src = c.padState.history.pop();
    };

    box.querySelector(`[data-clear="${q.id}"]`).onclick = () => {
      const c = state.canvases[q.id];
      if (!c) return;
      c.ctx.clearRect(0, 0, c.canvas.width, c.canvas.height);
      if (state.answers[q.id]) state.answers[q.id].drawingData = null;
    };

    const studyBtn = box.querySelector(`[data-check-study="${q.id}"]`);
    if (studyBtn) {
      studyBtn.onclick = () => {
        const resBox = box.querySelector(`#study-res-${q.id}`);
        resBox.classList.remove('hidden');
        resBox.innerHTML = `<div><strong>정답:</strong> $${escapeHtml(q.answer)}$</div><div style="margin-top:6px;"><strong>해설:</strong> ${escapeHtml(q.explanation_latex || '해설이 등록되지 않았어요.')}</div>`;
        renderMath(resBox);
      };
    }
  });

  document.getElementById('exitSolveBtn').onclick = loadDashboard;
  document.getElementById('submitExamBtn').onclick = submitCurrentExam;
}

async function submitCurrentExam() {
  const btn = document.getElementById('submitExamBtn');
  btn.disabled = true;
  btn.textContent = 'AI가 채점 및 분석 중이에요...';
  if (state.timerInterval) clearInterval(state.timerInterval);

  try {
    const payloadAnswers = state.currentExam.questions.map((q) => ({
      questionId: q.id,
      textAnswer: state.answers[q.id]?.textAnswer || '',
      drawingData: state.answers[q.id]?.drawingData || null
    }));

    const result = await api('/api/submit', {
      method: 'POST',
      body: JSON.stringify({
        examId: state.currentExam.exam.id,
        mode: state.currentMode,
        answers: payloadAnswers
      })
    });

    renderReportCard(result);
  } catch (e) {
    btn.disabled = false;
    btn.textContent = '다시 제출하기';
    showModal(`<p>${escapeHtml(e.message)}</p><button class="btn btn-primary" id="errClose">확인</button>`);
    document.getElementById('errClose').onclick = closeModal;
  }
}

function renderReportCard(result) {
  const root = document.getElementById('appRoot');
  const ai = result.aiReport || {};
  root.innerHTML = `
    <div class="card">
      <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:12px;">
        <div>
          <span class="badge">SpecialME AI 성적표</span>
          <h1 class="title-lg" style="margin-top:8px;">${escapeHtml(state.currentExam.exam.title)} 분석 결과</h1>
        </div>
        <button class="btn btn-primary" id="reportHomeBtn">대시보드로 돌아가기</button>
      </div>

      <div class="report-grid">
        <div class="stat-box">
          <div style="color:var(--muted);font-weight:600;">내 점수</div>
          <div class="stat-num">${result.score}점</div>
          <div style="font-size:14px;color:var(--muted);">${result.totalCount}문항 중 ${result.correctCount}문항 정답</div>
        </div>
        <div class="stat-box">
          <div style="color:var(--muted);font-weight:600;">전체 응시자 평균</div>
          <div class="stat-num" style="color:var(--text);">${result.overallAverage}점</div>
          <div style="font-size:14px;color:var(--muted);">평균 대비 ${(result.score - result.overallAverage >= 0 ? '+' : '')}${(result.score - result.overallAverage).toFixed(1)}점</div>
        </div>
      </div>

      ${ai.summary ? `
        <div class="alert alert-info">
          <strong>AI 종합 분석</strong>
          <div style="margin-top:6px;">${escapeHtml(ai.summary)}</div>
        </div>
        <div class="report-grid">
          <div class="stat-box" style="text-align:left;">
            <strong style="color:var(--danger);">집중 보완이 필요한 취약 유형</strong>
            <ul>${(ai.weakTypes || []).map((t) => `<li>${escapeHtml(t)}</li>`).join('') || '<li>발견된 취약 유형이 없어요!</li>'}</ul>
          </div>
          <div class="stat-box" style="text-align:left;">
            <strong style="color:var(--success);">잘 풀고 있는 강점 유형</strong>
            <ul>${(ai.strengthTypes || []).map((t) => `<li>${escapeHtml(t)}</li>`).join('') || '<li>아직 집계된 강점 유형이 없어요.</li>'}</ul>
          </div>
        </div>
        <div class="stat-box" style="text-align:left;margin-bottom:24px;">
          <strong>AI 맞춤 학습 처방</strong>
          <ul>${(ai.studyTips || []).map((t) => `<li>${escapeHtml(t)}</li>`).join('')}</ul>
        </div>
      ` : ''}

      <h3 style="margin-bottom:12px;">문항별 채점 및 해설</h3>
      <div id="reviewList">
        ${result.details.map((d) => `
          <div class="question-box" style="border-left:5px solid ${d.isCorrect ? 'var(--success)' : 'var(--danger)'};">
            <div class="question-header">
              <strong>${d.qNumber}번 · ${d.isCorrect ? '정답' : '오답'}</strong>
              <span class="badge">${escapeHtml(d.qType)}</span>
            </div>
            <div>내 답안: <strong>${escapeHtml(d.userAnswer || '(미입력)')}</strong> / 정답: <strong>$${escapeHtml(d.correctAnswer)}$</strong></div>
            <div style="margin-top:8px;color:var(--muted);">해설: ${escapeHtml(d.explanationLatex || '')}</div>
          </div>
        `).join('')}
      </div>
    </div>
  `;

  renderMath(root);
  document.getElementById('reportHomeBtn').onclick = loadDashboard;
}

function renderUploadView() {
  state.parsedQuestions = [];
  const root = document.getElementById('appRoot');
  const isOfficial = state.user.role === 'official';

  root.innerHTML = `
    <div class="card">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px;">
        <h1 class="title-lg" style="margin:0;">PDF 문제지 업로드 (한글 수식 자동 인식)</h1>
        <button class="btn btn-secondary btn-sm" id="uploadBackBtn">목록으로</button>
      </div>
      <div id="uploadMsg" class="alert alert-info hidden"></div>
      <div class="report-grid">
        <div class="field">
          <label>문제지 제목</label>
          <input class="input" id="exTitle" placeholder="예: 중2-1 일차부등식 실전 모의고사">
        </div>
        <div class="field">
          <label>과목</label>
          <select class="select" id="exSubject">
            ${SUBJECTS.map((s) => `<option>${s}</option>`).join('')}
          </select>
        </div>
        <div class="field">
          <label>카테고리</label>
          <select class="select" id="exCategory">
            ${isOfficial ? `<option value="official">공식 문제 풀이</option>` : ''}
            <option value="teacher">선생님들이 올려주신 문제 풀이</option>
            <option value="type">유형별 문제 풀이</option>
          </select>
        </div>
        <div class="field">
          <label>대표 유형</label>
          <input class="input" id="exTopic" placeholder="예: 연립방정식 활용">
        </div>
        <div class="field">
          <label>예상 문항 수</label>
          <input class="input" id="exCount" type="number" min="1" max="100" value="10">
        </div>
        <div class="field">
          <label>PDF 문제지 파일 (3MB 이하 권장)</label>
          <input class="input" id="exPdfFile" type="file" accept="application/pdf">
        </div>
      </div>
      <div class="btn-group" style="justify-content:flex-start;">
        <button class="btn btn-primary" id="parsePdfBtn">PDF 텍스트·한글 수식 추출하기</button>
        <button class="btn btn-secondary hidden" id="publishExamBtn">검수 완료 · 문제지 게시하기</button>
      </div>
      <div id="parsedPreview" style="margin-top:24px;"></div>
    </div>
  `;

  document.getElementById('uploadBackBtn').onclick = loadDashboard;

  document.getElementById('parsePdfBtn').onclick = async () => {
    const file = document.getElementById('exPdfFile').files[0];
    const msg = document.getElementById('uploadMsg');
    if (!file) {
      msg.className = 'alert alert-error';
      msg.textContent = 'PDF 파일을 먼저 선택해 주세요.';
      msg.classList.remove('hidden');
      return;
    }
    if (file.size > 3 * 1024 * 1024) {
      msg.className = 'alert alert-error';
      msg.textContent = 'PDF 용량은 3MB 이하로 압축해서 올려주세요.';
      msg.classList.remove('hidden');
      return;
    }

    msg.className = 'alert alert-info';
    msg.textContent = 'AI가 PDF 본문과 한글(HWP) 수식을 분석하고 있어요. 잠시만 기다려 주세요...';
    msg.classList.remove('hidden');

    const base64 = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result.split(',')[1]);
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });

    try {
      const data = await api('/api/parse-pdf', {
        method: 'POST',
        body: JSON.stringify({
          pdfBase64: base64,
          expectedCount: document.getElementById('exCount').value,
          subject: document.getElementById('exSubject').value
        })
      });
      state.parsedQuestions = data.questions || [];
      msg.textContent = `총 ${state.parsedQuestions.length}개 문항이 추출되었어요. 수식을 확인한 뒤 게시해 주세요.`;
      document.getElementById('publishExamBtn').classList.remove('hidden');
      renderParsedPreview();
    } catch (e) {
      msg.className = 'alert alert-error';
      msg.textContent = e.message;
    }
  };

  document.getElementById('publishExamBtn').onclick = async () => {
    const msg = document.getElementById('uploadMsg');
    try {
      await api('/api/exams', {
        method: 'POST',
        body: JSON.stringify({
          title: document.getElementById('exTitle').value,
          subject: document.getElementById('exSubject').value,
          category: document.getElementById('exCategory').value,
          topicTag: document.getElementById('exTopic').value,
          questions: state.parsedQuestions
        })
      });
      loadDashboard();
    } catch (e) {
      msg.className = 'alert alert-error';
      msg.textContent = e.message;
      msg.classList.remove('hidden');
    }
  };
}

function renderParsedPreview() {
  const wrap = document.getElementById('parsedPreview');
  wrap.innerHTML = state.parsedQuestions.map((q, i) => `
    <div class="question-box">
      <div class="question-header">
        <strong>${q.q_number}번 문항 미리보기</strong>
        <span class="badge">${escapeHtml(q.q_type)}</span>
      </div>
      <div class="question-prompt">${escapeHtml(q.prompt_latex)}</div>
      <div class="field">
        <label>문항 원문 (LaTeX 수정 가능)</label>
        <textarea class="textarea" rows="3" data-edit-prompt="${i}">${escapeHtml(q.prompt_latex)}</textarea>
      </div>
      <div class="report-grid" style="margin:0;">
        <div class="field">
          <label>유형 태그</label>
          <input class="input" data-edit-type="${i}" value="${escapeHtml(q.q_type)}">
        </div>
        <div class="field">
          <label>정답</label>
          <input class="input" data-edit-ans="${i}" value="${escapeHtml(q.answer)}">
        </div>
      </div>
    </div>
  `).join('');

  renderMath(wrap);

  wrap.querySelectorAll('[data-edit-prompt]').forEach((el) => {
    el.oninput = () => { state.parsedQuestions[el.dataset.editPrompt].prompt_latex = el.value; };
  });
  wrap.querySelectorAll('[data-edit-type]').forEach((el) => {
    el.oninput = () => { state.parsedQuestions[el.dataset.editType].q_type = el.value; };
  });
  wrap.querySelectorAll('[data-edit-ans]').forEach((el) => {
    el.oninput = () => { state.parsedQuestions[el.dataset.editAns].answer = el.value; };
  });
}

async function bootstrap() {
  document.getElementById('brandBtn').onclick = () => {
    if (state.user) loadDashboard();
  };

  try {
    const status = await api('/api/auth');
    state.user = status.user;
    state.hasDeviceAccount = status.hasDeviceAccount;
    renderNav();

    if (state.user) {
      loadDashboard();
    } else if (!state.hasDeviceAccount) {
      renderFirstVisitView();
    } else {
      renderLoginView();
    }
  } catch {
    renderFirstVisitView();
  }
}

bootstrap();
