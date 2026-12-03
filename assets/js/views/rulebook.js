/* ============================================================
   views/rulebook.js —— 评分参考细则（随时查阅的全屏手册）
   ============================================================ */
import {
  TRACKS, EXTRA_DEDUCTIONS, REVIEW_BONUSES, SCORING_NOTES,
  RULE_GENERAL, RULE_METHOD, RULE_TALLY, RULE_TIEBREAK, RULE_FIN_FACTS, RULE_MEDIA_TYPES
} from '../rules.js';
import { h, icon, clear, escapeHtml } from '../ui.js';

/* ---------- 小工具 ---------- */
function section(title, ...children) {
  return h('section', { class: 'rb-section' },
    h('h3', { class: 'rb-h3' }, title),
    ...children
  );
}
function para(text) { return h('p', { class: 'rb-p' }, text); }
function table(headers, rows, opts = {}) {
  return h('div', { class: 'rb-table-wrap' },
    h('table', { class: 'rb-table' + (opts.compact ? ' compact' : '') },
      headers ? h('thead', {}, h('tr', {}, headers.map(x => h('th', {}, x)))) : null,
      h('tbody', {}, rows.map(r => h('tr', {}, r.map(c => {
        if (c && typeof c === 'object') return h('td', { class: c.cls || '' }, c.text);
        return h('td', {}, c);
      }))))
    )
  );
}
function bulletList(items) {
  return h('ul', { class: 'rb-list' }, items.map(t => h('li', {}, t)));
}
function callout(text, kind = '') {
  return h('div', { class: 'rb-callout ' + kind }, icon('info', 14), h('span', {}, text));
}
function steps(list) {
  return h('ol', { class: 'rb-steps' }, list.map((s, i) => h('li', {},
    h('span', { class: 'rb-step-no' }, i + 1),
    h('div', {}, h('div', { class: 'rb-step-title' }, s.title), h('div', { class: 'rb-step-text' }, s.text))
  )));
}

/* ---------- 各标签页内容 ---------- */
function tabGeneral() {
  return [
    section('评审总则',
      h('div', { class: 'rb-deflist' }, RULE_GENERAL.map(x => h('div', { class: 'rb-def' },
        h('div', { class: 'rb-def-k' }, x.title),
        h('div', { class: 'rb-def-v' }, x.text)
      )))
    ),
    section('打分方式（评委必读）',
      steps(RULE_METHOD.steps),
      h('h4', { class: 'rb-h4' }, '档位与基础分'),
      table(['档位', '判断标准', '基础分系数'], RULE_METHOD.tiers.map(t => [
        { text: t.name, cls: 'rb-tier-' + (t.name === '优秀' ? 'a' : t.name === '良好' ? 'b' : 'c') },
        t.desc, t.rate
      ])),
      callout(RULE_METHOD.example, 'example')
    ),
    section('打分口径速览',
      bulletList(SCORING_NOTES)
    )
  ];
}

function tabTrack(track, unified) {
  const dims = track.dims;
  const scoreRows = dims.map((d, i) => [
    String(i + 1),
    { text: d.name, cls: 'rb-strong' },
    String(d.max),
    d.tiers.map(t => `${t.name} ${t.base}`).join('　/　'),
    { text: d.desc, cls: 'rb-desc-cell' }
  ]);
  const refBlocks = dims.map((d, i) => h('div', { class: 'rb-refblock' },
    h('div', { class: 'rb-refblock-head' },
      h('span', { class: 'rb-refblock-no' }, i + 1),
      h('span', { class: 'rb-refblock-name' }, d.name),
      h('span', { class: 'rb-refblock-max' }, `满分 ${d.max} · 基础分 ${d.tiers.map(t => t.base).join('/')}`)
    ),
    table(['参考情形与说明', '参考分值'], d.refs.map(r => [
      r.text,
      { text: (r.delta > 0 ? '+' : '−') + Math.abs(r.delta), cls: 'rb-delta ' + (r.delta > 0 ? 'pos' : 'neg') }
    ]), { compact: true })
  ));

  const extra = [];
  if (track.id === 'J') {
    extra.push(section('金融赛道史实核查参考点（供快速判断，非评分项）',
      bulletList(RULE_FIN_FACTS)
    ));
  }
  return [
    section(unified ? '决赛统一评分标准（三个赛道完全相同）' : `${track.name} · 评分表`,
      callout(unified
        ? '革命、新时代、金融三个赛道使用完全相同的 6 个维度、相同的分值与加减分参考，保证跨赛道可比。6 个维度合计满分 100 分。'
        : `本赛道 6 个维度合计满分 100 分。勾选档位后填增减分，单维度结果限制在 0 ~ 满分。`, ''),
      table(['#', '评分维度', '满分', '档位与基础分', '评分说明'], scoreRows)
    ),
    section('分维度加减分参考（按评分表维度顺序，仅供参考）', ...refBlocks),
    ...extra
  ];
}

/* ---------- 判断当前是否使用统一标准 ---------- */
function isUnifiedRubric() {
  if (!TRACKS.length) return false;
  const first = JSON.stringify(TRACKS[0].dims);
  return TRACKS.every(t => JSON.stringify(t.dims) === first);
}

function tabDeduction() {
  const autoRules = [
    ['时长不足 3 分钟或超过 8 分钟', '−5（系统自动判定，所有评委统一执行）'],
    ['画面或声音严重不达标，无法正常观看', '−10（评委判断）'],
    ['内容存在明显史实错误或政治导向偏差', '−10 ~ −20（评委判断）'],
    ['脚本抄袭、搬运他人成品、AI 直接生成未经加工', '建议取消，由统分员最终裁定'],
    ['配音使用 AI 语音合成、变声软件或他人代配', '建议取消，由统分员最终裁定']
  ];
  return [
    section('额外扣分项（计入总分）',
      table(['情形', '扣分'], autoRules.map(r => [r[0], { text: r[1], cls: 'rb-delta neg' }])),
      callout('「时长异常」由系统根据提交视频自动判定，所有评委统一执行，评委无需重复填写；其余情形由评委自行判断填写。', 'warn'),
      callout('取消资格：评委标记仅为「建议」，最终由统分员裁定并记录理由。', 'warn')
    ),
    section('同分复核项（仅用于同分排序，不计入总分）',
      table(['情形', '加分'], REVIEW_BONUSES.map(d => [
        d.label,
        { text: d.value.replace('+', '+'), cls: 'rb-delta pos' }
      ]))
    ),
    section('同分排序与回避规则',
      h('div', { class: 'rb-deflist' }, RULE_TIEBREAK.map(x => h('div', { class: 'rb-def' },
        h('div', { class: 'rb-def-k' }, x.title),
        h('div', { class: 'rb-def-v' }, x.text)
      )))
    ),
    section('统分汇总表口径',
      callout(RULE_TALLY.formula, 'strong'),
      RULE_TALLY.reviewFormula ? callout(RULE_TALLY.reviewFormula, '') : null,
      table(['列名', '含义'], RULE_TALLY.columns)
    )
  ];
}

function tabNotes() {
  return [
    section('视频素材三类口径一览',
      table(['素材类型', '是否允许', '计分处理'], RULE_MEDIA_TYPES.map(r => [
        r.type,
        { text: r.allowed, cls: r.allowed === '禁止' ? 'rb-delta neg' : 'rb-delta pos' },
        r.rule
      ]))
    ),
    section('金融赛道史实核查参考点（供快速判断，非评分项）',
      bulletList(RULE_FIN_FACTS)
    ),
    section('其他说明',
      bulletList([
        '配音必须由参赛队员本人录制，严禁 AI 语音合成、变声软件或他人代配。',
        '视频素材允许 AI 生成或搬运，但会按“视频质量”维度条款计扣，两项合并最多 −1 分。',
        '三赛道分开评分、分开排名；最终名次以统分结果为准。',
        '原始评分表与统分记录留存备查，请评委在评分备注中写明加减分理由。'
      ])
    )
  ];
}

/* ---------- 主入口 ---------- */
export function openRulebook(initialTab = 'general') {
  if (document.querySelector('.rb-mask')) return;

  const tabs = [
    { id: 'general', label: '总则与打分', icon: 'info', render: tabGeneral },
    ...(isUnifiedRubric()
      ? [{ id: 'rubric', label: '统一评分标准', icon: 'film', render: () => tabTrack(TRACKS[0], true) }]
      : TRACKS.map(t => ({
          id: 'track-' + t.id, label: t.name, icon: 'film',
          render: () => tabTrack(t)
        }))),
    { id: 'deduction', label: '扣分与排序', icon: 'alert', render: tabDeduction },
    { id: 'notes', label: '附注', icon: 'file', render: tabNotes }
  ];

  let active = tabs.some(t => t.id === initialTab) ? initialTab : 'general';
  const contentEl = h('div', { class: 'rb-content' });
  const navEl = h('nav', { class: 'rb-nav' });
  const scrollPos = {};

  const mask = h('div', { class: 'rb-mask' });
  const panel = h('div', { class: 'rb-panel' });
  const close = () => {
    document.removeEventListener('keydown', onKey);
    mask.remove();
    document.body.style.overflow = '';
  };
  const onKey = e => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey);
  document.body.style.overflow = 'hidden';

  function renderNav() {
    clear(navEl);
    tabs.forEach(t => {
      navEl.appendChild(h('button', {
        class: 'rb-nav-item' + (active === t.id ? ' active' : ''),
        onclick: () => { scrollPos[active] = contentEl.scrollTop; active = t.id; renderNav(); renderContent(); }
      }, icon(t.icon, 14), h('span', {}, t.label)));
    });
  }

  function renderContent() {
    clear(contentEl);
    const tab = tabs.find(t => t.id === active) || tabs[0];
    const frag = document.createDocumentFragment();
    for (const child of tab.render()) frag.appendChild(child);
    contentEl.appendChild(frag);
    contentEl.scrollTop = scrollPos[active] || 0;
    // 移动端把当前 tab 滚到可见
    const activeBtn = navEl.querySelector('.rb-nav-item.active');
    if (activeBtn && activeBtn.scrollIntoView) activeBtn.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  const head = h('div', { class: 'rb-head' },
    h('div', { class: 'rb-title-wrap' },
      h('div', { class: 'rb-title' }, icon('bookmark', 17), '评分参考细则'),
      h('div', { class: 'rb-sub' }, '“声映红途，财启新程”红色与金融主题配音大赛 · 初赛评分表（分赛道 · 先定档后增减版）')
    ),
    h('button', { class: 'rb-close', title: '关闭 (Esc)', onclick: close }, icon('chevronDown', 18))
  );
  panel.appendChild(head);
  panel.appendChild(h('div', { class: 'rb-body' }, navEl, contentEl));
  mask.appendChild(panel);
  mask.addEventListener('mousedown', e => { if (e.target === mask) close(); });
  document.body.appendChild(mask);

  renderNav();
  renderContent();
  return { close };
}

/* 渲染一个赛道 tab 的 id，供外部跳转 */
export function trackTabId(trackId) { return 'track-' + trackId; }
