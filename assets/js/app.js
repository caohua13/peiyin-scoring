/* ============================================================
   app.js —— 应用外壳、登录页、路由
   ============================================================ */
import { getAccounts, getConfig, login, current, logout } from './auth.js';
import { store as prelimStore, createStore } from './store.js';
import { useFinalRubric } from './rules.js';
import { h, icon, toast, modal, clear, escapeHtml, confirmDialog } from './ui.js';
import { renderJudge } from './views/judge.js';
import { renderScorer } from './views/scorer.js';
import { openRulebook } from './views/rulebook.js';

const APP = document.getElementById('app');

/* ---------------- 阶段（初赛 / 决赛） ----------------
   ?mode=final  → 决赛评分（3 位评委、算术平均、分歧度复议）
   不带参数     → 初赛评分（原有 9 位评委、去极值平均）
------------------------------------------------------- */
const CFG = getConfig() || {};
const PHASE = (() => {
  const q = new URLSearchParams(location.search).get('mode');
  if (q === 'final' || q === 'prelim') return q;
  return CFG.finals && CFG.finals.defaultPhase === 'final' ? 'final' : 'prelim';
})();
const IS_FINAL = PHASE === 'final';

/* 决赛使用三大赛道统一评分标准；初赛沿用原细则（已有成绩依赖原维度） */
if (IS_FINAL) useFinalRubric();

const store = IS_FINAL
  ? createStore({
    ns: 'final',
    worksUrl: (CFG.finals && CFG.finals.worksUrl) || 'data/finals-works.json',
    dataPath: (CFG.finals && CFG.finals.dataPath) || 'data/final-scores',
    worksKey: 'dubbing.works.final.v1',
    dqKey: 'dubbing.dq.final.v1'
  })
  : prelimStore;

/** 当前阶段的评委名单 */
function phaseJudges() {
  const all = getAccounts().filter(a => a.role === 'judge');
  if (!IS_FINAL) return all;
  const ids = (CFG.finals && Array.isArray(CFG.finals.judges)) ? CFG.finals.judges : ['j1', 'j2', 'j3'];
  return ids.map(id => all.find(a => a.id === id)).filter(Boolean);
}

const PHASE_LABEL = IS_FINAL ? '决赛' : '初赛';

let session = null;
let syncUnsub = null;

/* ---------------- 启动 ---------------- */
async function boot() {
  try {
    await store.loadWorks();
  } catch (e) { console.error(e); }
  if (IS_FINAL) {
    try { await mergeFinalSubmissions(store); } catch (e) { console.warn('[final] 提交记录合并失败', e); }
  }
  session = current();
  // 决赛只认 3 位评委：初赛账号（如评委4）的登录态在决赛页面不生效
  if (session && IS_FINAL && session.role === 'judge' &&
      !phaseJudges().some(a => a.id === session.accountId)) {
    session = null;
  }
  if (session) renderShell();
  else renderLogin();
  window.addEventListener('hashchange', onRoute);
}

/* ---------------- 决赛：把作品提交信息合并进作品清单 ----------------
   队伍提交后，作品名称 / 时长 / 成员 / 素材声明 / 转码规格
   会随提交记录一起更新到这里，无需重新发布静态清单。 */
const SUBMISSIONS_URL = (CFG.finals && CFG.finals.submissionsUrl)
  || 'https://caohua13.github.io/peiyin-submissions/data/final-submissions.json';

async function mergeFinalSubmissions(st) {
  const res = await fetch(SUBMISSIONS_URL + '?t=' + Date.now(), { cache: 'no-cache' });
  if (!res.ok) return;
  const doc = await res.json();
  const items = (doc && doc.items) || {};
  let n = 0;

  st.works.forEach(w => {
    const s = items[w.code];
    if (!s) return;
    n++;

    if (s.work) {
      if (s.work.name) w.work = s.work.name;
      if (typeof s.work.durationSec === 'number') w.durationSec = s.work.durationSec;
      if (s.work.intro) w.intro = s.work.intro;
      if (s.work.createIdea) w.createIdea = s.work.createIdea;
      if (s.work.dubForm) w.dubForm = s.work.dubForm;
    }
    if (Array.isArray(s.members) && s.members.length) {
      w.members = s.members.map(m => ({
        name: m.name, sid: m.sid, college: m.college, leader: !!m.leader, role: m.role || ''
      }));
      const leader = w.members.find(m => m.leader);
      if (leader && leader.name) w.submitter = leader.name;
    }
    if (s.mediaStatement) w.mediaStatement = s.mediaStatement;
    if (s.video) {
      w.videoBuild = {
        status: s.video.status || 'pending',
        playbackMB: s.video.playbackMB || null,
        width: s.video.width || null,
        height: s.video.height || null,
        sizeMB: s.video.sizeMB || null
      };
      if (s.video.playbackUrl) w.video.src = s.video.playbackUrl;
      if (typeof s.video.durationSec === 'number') w.durationSec = s.video.durationSec;
    }
    if (s.submittedAt) w.submittedAt = s.submittedAt;

    /* 提交表单原文：评委端「作品信息」卡直接展示，不改动任何已有字段 */
    const ms = s.mediaStatement || {};
    w.submission = {
      name: (s.work && s.work.name) || '',
      intro: (s.work && s.work.intro) || '',
      createIdea: (s.work && s.work.createIdea) || '',
      dubForm: (s.work && s.work.dubForm) || '',
      videoSource: ms.videoSource || '',
      videoSourceName: ms.videoSourceName || ms.videoSourceOther || '',
      audioRecording: ms.audioRecording || '',
      music: ms.music || '',
      musicSource: ms.musicSource || '',
      commitment: !!ms.commitment,
      members: Array.isArray(s.members) ? s.members.map(m => ({
        name: m.name || '', sid: m.sid || '', college: m.college || '',
        leader: !!m.leader, role: m.role || ''
      })) : [],
      submittedAt: s.submittedAt || '',
      submitCount: s.submitCount || 1,
      hasContact: !!(s.leader && (s.leader.phone || s.leader.qq))
    };
    w.submitted = true;
  });

  if (n) console.info('[final] 已合并 ' + n + ' 份作品提交信息');

  /* 演练测试队：提交记录里存在、但不在正式 20 支名单中的作品，
     作为「测试作品」追加进列表，评委可以正常打开、播放、打分。
     测试作品不参与统分排名。 */
  let added = 0;
  const known = new Set(st.works.map(w => w.code));
  Object.keys(items).forEach(code => {
    const s = items[code];
    if (!s || known.has(code)) return;
    const url = s.video && s.video.playbackUrl;
    if (!url) return;
    const members = Array.isArray(s.members) ? s.members : [];
    const leader = members.find(m => m.leader) || members[0] || {};
    st.works.push({
      id: 'test-' + code,
      code: code,
      test: true,
      track: 'G',
      trackName: '演练测试',
      team: '测试队（演练用）',
      work: (s.work && s.work.name) || '测试作品',
      submitter: leader.name || '测试甲',
      members: members,
      durationSec: (s.work && s.work.durationSec) || (s.video && s.video.durationSec) || null,
      intro: (s.work && s.work.intro) || '',
      createIdea: (s.work && s.work.createIdea) || '',
      dubForm: (s.work && s.work.dubForm) || '',
      mediaStatement: s.mediaStatement || null,
      video: { type: 'remote', src: url },
      videoBuild: {
        status: (s.video && s.video.status) || 'ready',
        playbackMB: (s.video && s.video.playbackMB) || null,
        width: (s.video && s.video.width) || null,
        height: (s.video && s.video.height) || null
      },
      submitted: true,
      submittedAt: s.submittedAt || null
    });
    added++;
  });
  if (added) console.info('[final] 已加入 ' + added + ' 件演练测试作品（不参与排名）');

  /* AI 分析结果（如已生成） */
  try {
    const ai = await fetch('data/final-ai.json?t=' + Date.now(), { cache: 'no-cache' });
    if (ai.ok) {
      const doc2 = await ai.json();
      const map = (doc2 && doc2.items) || {};
      let m = 0;
      st.works.forEach(w => {
        if (map[w.code]) { w.aiReview = map[w.code]; m++; }
      });
      if (m) console.info('[final] 已载入 ' + m + ' 份 AI 分析结果');
    }
  } catch (e) { /* 没有分析结果时忽略 */ }
}

function onRoute() {
  if (!session) return renderLogin();
  const hash = location.hash || '#/judge';
  if (session.role === 'judge' && hash.startsWith('#/scorer')) { location.hash = '#/judge'; return; }
  if (session.role === 'scorer' && hash.startsWith('#/judge')) { location.hash = '#/scorer'; return; }
  renderShell();
}

/* ---------------- 登录页 ---------------- */
function renderLogin() {
  if (syncUnsub) { syncUnsub(); syncUnsub = null; }
  const accounts = getAccounts();
  const judges = phaseJudges();
  const scorer = accounts.find(a => a.role === 'scorer');
  let selected = null;
  let showPass = false;

  const errEl = h('div', { class: 'login-error' });
  const passInput = h('input', {
    class: 'input', type: 'password', placeholder: '请输入密码', autocomplete: 'off',
    inputmode: 'numeric', maxlength: 12
  });

  const loginBtn = h('button', { class: 'btn btn-primary btn-lg btn-block login-btn', disabled: true }, '登 录');

  const card = h('div', { class: 'login-card' });

  function submit() {
    if (!selected) { errEl.textContent = '请先选择要登录的账号'; return; }
    const val = passInput.value.trim();
    if (!val) { errEl.textContent = '请输入密码'; passInput.focus(); return; }
    loginBtn.disabled = true;
    errEl.textContent = '';
    login(selected, val).then(r => {
      if (r.ok) {
        session = r.session;
        toast('欢迎，' + r.session.name, 'ok');
        location.hash = session.role === 'judge' ? '#/judge' : '#/scorer';
        renderShell();
      } else {
        errEl.textContent = r.error;
        passInput.value = '';
        passInput.focus();
        loginBtn.disabled = false;
        card.querySelector('.login-card-inner')?.classList.add('shake');
      }
    });
  }

  loginBtn.addEventListener('click', submit);
  passInput.addEventListener('keydown', e => { if (e.key === 'Enter') submit(); });
  passInput.addEventListener('input', () => { errEl.textContent = ''; });

  const eyeBtn = h('button', { class: 'icon-btn pass-eye', type: 'button', title: '显示密码' }, icon('eye', 16));
  eyeBtn.addEventListener('click', () => {
    showPass = !showPass;
    passInput.type = showPass ? 'text' : 'password';
    clear(eyeBtn).appendChild(icon(showPass ? 'eyeOff' : 'eye', 16));
  });

  function pickAccount(id) {
    selected = id;
    card.querySelectorAll('.account-item').forEach(el => {
      el.classList.toggle('selected', el.dataset.id === id);
    });
    loginBtn.disabled = false;
    errEl.textContent = '';
    setTimeout(() => passInput.focus(), 30);
  }

  const judgeItems = judges.map(a => {
    const num = a.name.replace(/\D/g, '');
    return h('button', {
      class: 'account-item', type: 'button', 'data-id': a.id, onclick: () => pickAccount(a.id)
    },
      h('span', { class: 'acc-avatar' }, num),
      h('span', { class: 'account-name' }, a.name),
      h('span', { class: 'account-role' }, '评委')
    );
  });

  const scorerItem = scorer ? h('button', {
    class: 'account-item scorer', type: 'button', 'data-id': scorer.id, onclick: () => pickAccount(scorer.id)
  },
    h('span', { class: 'acc-avatar' }, icon('chart', 14)),
    h('span', { class: 'account-name' }, scorer.name),
    h('span', { class: 'account-role' }, '查看进度 · 统分排名'),
    h('span', { class: 'account-meta' }, '管理员')
  ) : null;

  const inner = h('div', { class: 'login-card-inner' },
    h('div', { class: 'login-brand' },
      h('div', { class: 'login-brand-mark' }, icon('music', 24)),
      h('div', {},
        h('div', { class: 'login-title' }, '声映红途，财启新程'),
        h('div', { class: 'login-sub' }, '红色与金融主题配音大赛 · ' + PHASE_LABEL + '评分系统')
      )
    ),
    h('div', { class: 'login-step' },
      h('span', { class: 'step-dot active' }, '1'),
      h('span', {}, '选择你的账号'),
      h('span', { style: { color: 'var(--text-4)' } }, '共 ' + accounts.length + ' 个')
    ),
    h('div', { class: 'account-grid' }, judgeItems, scorerItem),
    h('div', { class: 'login-step', style: { marginTop: '18px' } },
      h('span', { class: 'step-dot active' }, '2'),
      h('span', {}, '输入登录密码')
    ),
    h('div', { class: 'login-pass' },
      h('div', { class: 'pass-row' }, passInput, eyeBtn),
      errEl,
      loginBtn
    ),
    h('div', { class: 'login-foot' },
      h('span', { class: 'remember' }, icon('lock', 12), '登录状态保留 48 小时'),
      h('span', {}, 'v1.0')
    ),
    h('div', { class: 'login-tip' },
      '评委请选择自己的账号登录，初始密码由统分员统一发放。评分过程自动保存，可随时中断、下次继续。'
    ),
    h('div', { style: { marginTop: '10px', textAlign: 'center' } },
      h('button', {
        class: 'btn btn-ghost btn-sm',
        style: { color: 'var(--blue)', fontSize: '12px' },
        onclick: () => openRulebook()
      }, icon('bookmark', 13), '查看评分参考细则（无需登录）'),
      IS_FINAL
        ? h('a', {
            class: 'btn btn-ghost btn-sm',
            href: '?mode=prelim#/judge',
            style: { color: 'var(--text-2)', fontSize: '12px', marginLeft: '8px', textDecoration: 'none' }
          }, '← 返回初赛评分')
        : h('a', {
            class: 'btn btn-ghost btn-sm',
            href: '?mode=final#/judge',
            style: { color: 'var(--blue)', fontSize: '12px', marginLeft: '8px', textDecoration: 'none' }
          }, '决赛评分入口（3 位评委）→')
    )
  );

  card.appendChild(inner);
  APP.replaceChildren(h('div', { class: 'login-wrap' }, card));
  setTimeout(() => { /* 自动聚焦第一个账号 */ }, 50);
}

/* ---------------- 应用外壳 ---------------- */
function renderShell() {
  const acc = getAccounts().find(a => a.id === session.accountId) || { name: session.name, role: session.role };
  const isJudge = session.role === 'judge';

  const syncEl = h('span', { class: 'sync-indicator', title: '数据同步状态' }, h('span', { class: 'dot' }), h('span', { class: 'txt' }, '同步中…'));
  if (syncUnsub) syncUnsub();
  syncUnsub = store.onSync(st => {
    const map = {
      idle: ['', '待同步'],
      saving: ['is-saving', '正在保存…'],
      saved: ['is-saved', st.message || '已同步'],
      error: ['is-error', '云端异常 · 已存本地'],
      local: ['is-offline', '本地模式'],
      offline: ['is-offline', '离线 · 已存本地']
    };
    const [cls, text] = map[st.status] || ['', st.status];
    syncEl.className = 'sync-indicator ' + cls;
    syncEl.querySelector('.txt').textContent = text;
    syncEl.title = st.message || text;
  });

  const userBtn = h('button', { class: 'topbar-user', title: '点击退出登录' },
    h('span', { class: 'user-avatar' + (isJudge ? '' : ' scorer') }, isJudge ? acc.name.replace(/\D/g, '') : icon('chart', 14)),
    h('div', {},
      h('div', { class: 'user-name' }, acc.name),
      h('div', { class: 'user-role' }, isJudge ? '评委' : '统分员')
    ),
    icon('chevronDown', 13)
  );
  userBtn.addEventListener('click', async () => {
    const ok = await confirmDialog(
      '退出登录',
      '确定要退出当前账号吗？\n\n退出前会自动保存当前评分，重新登录后可继续打分。',
      '退出登录'
    );
    if (!ok) return;
    if (isJudge) await store.flush(session.accountId);
    logout();
    session = null;
    toast('已退出登录');
    renderLogin();
  });

  const helpBtn = h('button', { class: 'icon-btn', title: '评分参考细则（随时查阅）', onclick: () => openRulebook() }, icon('bookmark', 18));
  const homeBtn = h('button', { class: 'icon-btn', title: '回到首页', onclick: () => { location.hash = isJudge ? '#/judge' : '#/scorer'; } }, icon('list', 18));

  const topbar = h('header', { class: 'topbar' },
    h('div', { class: 'topbar-brand' },
      h('div', { class: 'topbar-mark' }, icon('music', 16)),
      h('div', { class: 'topbar-title' },
        PHASE_LABEL + '评分系统' + (IS_FINAL ? ' · 3 位评委' : ''),
        h('small', {}, '声映红途，财启新程 · 红色与金融主题配音大赛')
      )
    ),
    h('div', { class: 'topbar-spacer' }),
    isJudge ? syncEl : null,
    helpBtn,
    homeBtn,
    userBtn
  );

  const content = h('main', { class: 'content-root', style: { flex: '1', minHeight: '0' } });

  clear(APP).appendChild(h('div', { class: 'app-shell' }, topbar, content));

  if (isJudge) renderJudge(content, { session, store, mode: PHASE, judges: phaseJudges() });
  else renderScorer(content, { session, store, mode: PHASE, judges: phaseJudges() });
}

/* ---------------- 评分参考细则 ---------------- */
export function showRules(initialTab) {
  return openRulebook(initialTab);
}

boot();

/* 供其他模块使用 */
export { session };
