/* ============================================================
   app.js —— 应用外壳、登录页、路由
   ============================================================ */
import { getAccounts, login, current, logout } from './auth.js';
import { store } from './store.js';
import { TRACKS, SCORING_NOTES, EXTRA_DEDUCTIONS, REVIEW_BONUSES } from './rules.js';
import { h, icon, toast, modal, clear, escapeHtml } from './ui.js';
import { renderJudge } from './views/judge.js';
import { renderScorer } from './views/scorer.js';

const APP = document.getElementById('app');

let session = null;
let syncUnsub = null;

/* ---------------- 启动 ---------------- */
async function boot() {
  try {
    await store.loadWorks();
  } catch (e) { console.error(e); }
  session = current();
  if (session) renderShell();
  else renderLogin();
  window.addEventListener('hashchange', onRoute);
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
  const judges = accounts.filter(a => a.role === 'judge');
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
        h('div', { class: 'login-sub' }, '红色与金融主题配音大赛 · 初赛评分系统')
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
    if (isJudge) await store.flush(session.accountId);
    logout();
    session = null;
    toast('已退出登录');
    renderLogin();
  });

  const helpBtn = h('button', { class: 'icon-btn', title: '评分规则说明', onclick: () => showRules() }, icon('info', 18));
  const homeBtn = h('button', { class: 'icon-btn', title: '回到首页', onclick: () => { location.hash = isJudge ? '#/judge' : '#/scorer'; } }, icon('list', 18));

  const topbar = h('header', { class: 'topbar' },
    h('div', { class: 'topbar-brand' },
      h('div', { class: 'topbar-mark' }, icon('music', 16)),
      h('div', { class: 'topbar-title' },
        '初赛评分系统',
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

  if (isJudge) renderJudge(content, { session, store });
  else renderScorer(content, { session, store });
}

/* ---------------- 规则说明弹窗 ---------------- */
export function showRules() {
  const tierRows = [
    ['优秀', '该项表现出色，无明显短板', '该项满分 × 90%（已取整到评分表所给整数）'],
    ['良好', '基本到位，偶有不足但不影响整体', '该项满分 × 75%'],
    ['合格', '有明显欠缺，勉强过关', '该项满分 × 55%']
  ];
  const body = h('div', {},
    h('div', { style: { fontSize: '12.5px', color: 'var(--text-2)', lineHeight: '1.8', marginBottom: '10px' } },
      '每件作品按申报赛道评分，6 个维度相加满分 100 分。'),
    h('div', { style: { fontWeight: '600', fontSize: '12.5px', margin: '4px 0 6px' } }, '档位与基础分'),
    h('table', { style: { width: '100%', borderCollapse: 'collapse', fontSize: '11.5px', marginBottom: '12px' } },
      h('thead', {}, h('tr', {}, ['档位', '判断标准', '基础分系数'].map(t => h('th', { style: { textAlign: 'left', padding: '5px 7px', background: '#fafbfc', borderBottom: '1px solid #e5e6eb', fontWeight: '600', color: '#4e5969' } }, t)))),
      h('tbody', {}, tierRows.map(r => h('tr', {}, r.map((c, i) => h('td', { style: { padding: '5px 7px', borderBottom: '1px solid #f2f3f5', color: i === 0 ? '#1d2129' : '#4e5969', fontWeight: i === 0 ? '600' : '400' } }, c))))))
    ,
    h('div', { style: { fontWeight: '600', fontSize: '12.5px', margin: '4px 0 6px' } }, '打分口径'),
    h('ol', { style: { paddingLeft: '18px', fontSize: '11.5px', color: '#4e5969', lineHeight: '1.9', listStyle: 'decimal' } },
      SCORING_NOTES.map(t => h('li', {}, t))
    ),
    h('div', { style: { fontWeight: '600', fontSize: '12.5px', margin: '12px 0 6px' } }, '额外扣分项'),
    h('table', { style: { width: '100%', borderCollapse: 'collapse', fontSize: '11.5px', marginBottom: '10px' } },
      h('tbody', {}, EXTRA_DEDUCTIONS.map(d => h('tr', {},
        h('td', { style: { padding: '4px 7px', borderBottom: '1px solid #f2f3f5', color: '#4e5969' } }, d.label),
        h('td', { style: { padding: '4px 7px', borderBottom: '1px solid #f2f3f5', textAlign: 'right', fontWeight: '600', color: d.dq ? '#f53f3f' : '#1d2129', whiteSpace: 'nowrap' } }, d.dq ? '取消资格' : (d.value > 0 ? '+' + d.value : d.value))
      )))),
    h('div', { style: { fontWeight: '600', fontSize: '12.5px', margin: '4px 0 6px' } }, '同分复核项（不计入总分）'),
    h('table', { style: { width: '100%', borderCollapse: 'collapse', fontSize: '11.5px' } },
      h('tbody', {}, REVIEW_BONUSES.map(d => h('tr', {},
        h('td', { style: { padding: '4px 7px', borderBottom: '1px solid #f2f3f5', color: '#4e5969' } }, d.label),
        h('td', { style: { padding: '4px 7px', borderBottom: '1px solid #f2f3f5', textAlign: 'right', fontWeight: '600', color: '#00b42a', whiteSpace: 'nowrap' } }, d.value)
      )))),
    h('div', { style: { marginTop: '12px', fontSize: '11px', color: '#86909c', lineHeight: '1.7' } },
      '提示：档位基础分已按评分表取整（如 25 分项优秀档 22 分）。增减分在档位基础分上累加，单维度结果不可超过满分、不可低于 0 分。')
  );
  modal({ title: '评分规则说明', body, width: 560, iconName: 'info' });
}

boot();

/* 供其他模块使用 */
export { session };
