/* ============================================================
   views/scorer.js —— 统分员端：评委进度 + 统分表 + 排名
   ============================================================ */
import { TRACKS, TRACK_MAP, computeResults, judgeProgress, computeItemScore, round2 } from '../rules.js';
import { getAccounts } from '../auth.js';
import { h, icon, clear, toast, modal, fmtTime, relTime, download, toCSV, confirmDialog } from '../ui.js';

let pollTimer = null;

export function renderScorer(root, ctx) {
  const { store } = ctx;
  const judges = getAccounts().filter(a => a.role === 'judge');

  const state = {
    tab: 'progress',
    rankTrack: 'ALL',
    scores: {},
    results: null,
    progress: null,
    loading: true,
    error: '',
    lastRefresh: null,
    trackFilter: 'ALL'
  };

  if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }

  const pageHead = h('div', { class: 'page-head' });
  const body = h('div', {});
  const wrap = h('div', { class: 'scorer-wrap' }, pageHead, body);
  root.replaceChildren(wrap);

  /* ---------------- 数据 ---------------- */
  async function load(showToast) {
    state.loading = true;
    renderHead();
    try {
      const scores = await store.loadAllScores();
      state.scores = scores;
      state.results = computeResults(store.works, scores, judges);
      state.progress = judgeProgress(store.works, scores, judges);
      state.error = '';
      state.lastRefresh = new Date();
    } catch (e) {
      console.error(e);
      state.error = e.message || '读取失败';
    }
    state.loading = false;
    renderHead();
    render();
    if (showToast) toast('数据已刷新', 'ok');
  }

  /* ---------------- 头部 ---------------- */
  function renderHead() {
    clear(pageHead);
    const tabs = [
      ['progress', '进度总览', 'list'],
      ['tally', '统分表', 'chart'],
      ['rank', '排名结果', 'trophy']
    ];
    const seg = h('div', { class: 'seg' }, ...tabs.map(([k, label, ic]) =>
      h('button', {
        class: 'seg-btn' + (state.tab === k ? ' active' : ''),
        onclick: () => { state.tab = k; renderHead(); render(); }
      }, icon(ic, 13), h('span', { style: { marginLeft: '4px' } }, label))
    ));
    const refreshBtn = h('button', { class: 'btn', onclick: () => load(true) }, icon('refresh', 14), '刷新数据');
    const exportBtn = h('button', { class: 'btn', onclick: exportCSV }, icon('download', 14), '导出 CSV');
    const printBtn = h('button', { class: 'btn', onclick: () => window.print() }, icon('print', 14), '打印');

    pageHead.appendChild(h('div', {},
      h('div', { class: 'page-title' }, icon('chart', 20), '统分工作台'),
      h('div', { class: 'page-desc' },
        `共 ${store.works.length} 件作品 · ${judges.length} 位评委 · `,
        state.lastRefresh ? `最后更新 ${state.lastRefresh.toLocaleTimeString('zh-CN')}` : '正在载入…',
        state.loading ? ' · 同步中…' : '')
    ));
    pageHead.appendChild(h('div', { style: { display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' } },
      seg, exportBtn, printBtn, refreshBtn));
  }

  /* ---------------- 主渲染 ---------------- */
  function render() {
    clear(body);
    if (state.error) {
      body.appendChild(h('div', { class: 'panel', style: { padding: '14px' } },
        h('div', { style: { display: 'flex', gap: '8px', alignItems: 'center', color: 'var(--primary)', fontSize: '12.5px' } },
          icon('alert', 16), '数据读取异常：' + state.error + '（显示的是本地缓存数据，可点击“刷新数据”重试）')
      ));
    }
    if (!store.works.length) {
      body.appendChild(emptyBox('database', '还没有作品数据', '请确认 data/works.json 已生成并上传'));
      return;
    }
    if (state.tab === 'progress') renderProgress();
    else if (state.tab === 'tally') renderTally();
    else renderRank();
  }

  function emptyBox(iconName, title, desc) {
    return h('div', { class: 'empty-state' }, icon(iconName, 32), h('div', { class: 'empty-title' }, title), h('div', { class: 'empty-desc' }, desc));
  }

  /* ---------------- 进度总览 ---------------- */
  function renderProgress() {
    const works = store.works;
    const totalCells = works.length * judges.length;
    const doneCells = (state.progress || []).reduce((s, p) => s + p.done, 0);
    const fullyDone = (state.results ? state.results.rows.filter(r => r.count === judges.length) : []).length;
    const pendingWorks = works.length - fullyDone;

    body.appendChild(h('div', { class: 'stat-grid' },
      statCard('作品总数', works.length, `待提交赛道：${TRACKS.filter(t => !works.some(w => w.track === t.id)).map(t => t.short).join('、') || '无'}`, 'film', true),
      statCard('评分完成度', totalCells ? Math.round((doneCells / totalCells) * 100) + '%' : '0%', `已收 ${doneCells} / ${totalCells} 份评分`, 'checkCircle'),
      statCard('可统分作品', fullyDone, pendingWorks ? `还有 ${pendingWorks} 件未收齐` : '全部作品已收齐', 'chart'),
      statCard('评委人数', judges.length, '9 位评委独立打分', 'users')
    ));

    /* 评委进度卡 */
    const panel = h('div', { class: 'panel' },
      h('div', { class: 'panel-head' },
        h('div', { class: 'panel-title' }, icon('users', 16), '评委打分进度', h('span', { class: 'panel-sub' }, '点击卡片查看该评委未评作品')),
        h('div', { class: 'panel-sub' }, '自动每 30 秒刷新')
      )
    );
    const cards = h('div', { class: 'progress-cards' });
    (state.progress || []).forEach(p => {
      const cls = p.done === p.total ? 'done' : p.done > 0 ? 'partial' : '';
      const stale = !p.updatedAt || (Date.now() - new Date(p.updatedAt).getTime() > 3600 * 1000);
      const card = h('div', { class: 'judge-card' + (stale ? ' stale' : ''), onclick: () => showJudgeDetail(p.id) },
        h('div', { class: 'judge-card-head' },
          h('span', { class: 'jc-avatar' }, p.name.replace(/\D/g, '')),
          h('span', { class: 'jc-name' }, p.name),
          h('span', { class: 'jc-time' }, relTime(p.updatedAt))
        ),
        h('div', { class: 'jc-stats' }, h('span', {}, '已评'), h('span', {}, h('b', {}, p.done), ` / ${p.total}`)),
        h('div', { class: 'progress-track' }, h('div', { class: 'progress-fill ' + cls, style: { width: p.percent + '%' } }))
      );
      cards.appendChild(card);
    });
    panel.appendChild(cards);
    body.appendChild(panel);

    /* 矩阵 */
    const matrixPanel = h('div', { class: 'panel' },
      h('div', { class: 'panel-head' },
        h('div', { class: 'panel-title' }, icon('grid', 16), '评分矩阵', h('span', { class: 'panel-sub' }, '行 = 作品，列 = 评委；绿点=已完成，橙点=未填完，空心=未评')),
        h('div', { class: 'legend', style: { border: 'none', padding: '0', background: 'none' } },
          legendItem('#00b42a', '已完成'), legendItem('#ff7d00', '未完成'), legendItem('#e5e6eb', '未评'), legendItem('#f53f3f', 'DQ'))
      )
    );
    const mwrap = h('div', { class: 'matrix-wrap' });
    const table = h('table', { class: 'matrix' });
    const thead = h('thead', {}, h('tr', {},
      h('th', { class: 'col-work', style: { minWidth: '190px' } }, '作品'),
      ...judges.map(j => h('th', {}, j.name)),
      h('th', {}, '完成'),
      h('th', {}, '均分')
    ));
    const tbody = h('tbody', {});
    const sorted = store.works.slice().sort((a, b) => (a.track === b.track ? codeNum(a.code) - codeNum(b.code) : trackOrder(a.track) - trackOrder(b.track)));
    sorted.forEach(w => {
      const rowEl = h('tr', {},
        h('td', { class: 'col-work' },
          h('span', { class: 'mw-code' }, w.code),
          h('span', { class: 'mw-team' }, w.team),
          h('span', { class: 'mw-name' }, w.work)
        )
      );
      judges.forEach(j => {
        const file = state.scores[j.id];
        const item = file && file.items ? file.items[w.id] : null;
        let dotCls = '';
        if (item) {
          const s = computeItemScore(item, w.track);
          if (s.dq) dotCls = 'dq';
          else if (s.complete || s.abstain) dotCls = 'on';
          else dotCls = 'partial';
        }
        const cell = h('td', { class: 'cell-dot', title: `${w.team} · ${j.name}` },
          h('span', { class: 'dot ' + dotCls, style: dotCls === 'partial' ? { background: '#ff7d00', borderColor: '#ff7d00' } : {} }));
        rowEl.appendChild(cell);
      });
      const result = state.results && state.results.rows.find(r => r.workId === w.id);
      rowEl.appendChild(h('td', {}, `${result ? result.count : 0}/${judges.length}`));
      rowEl.appendChild(h('td', { class: 'mm-total ' + (result && result.final != null ? 'full' : 'low') }, result && result.final != null ? result.final.toFixed(2) : '—'));
      tbody.appendChild(rowEl);
    });
    table.appendChild(thead); table.appendChild(tbody);
    mwrap.appendChild(table);
    matrixPanel.appendChild(mwrap);
    body.appendChild(matrixPanel);
  }

  function legendItem(color, label) {
    return h('span', { class: 'lg' }, h('span', { class: 'sw', style: { background: color } }), label);
  }

  function statCard(label, val, sub, ic, accent) {
    return h('div', { class: 'stat-card' + (accent ? ' accent' : '') },
      h('div', { class: 's-icon' }, icon(ic, 20)),
      h('div', { class: 's-label' }, label),
      h('div', { class: 's-val' }, val),
      h('div', { class: 's-sub' }, sub)
    );
  }

  function showJudgeDetail(judgeId) {
    const p = state.progress.find(x => x.id === judgeId);
    if (!p) return;
    const pending = store.works.filter(w => {
      const item = state.scores[judgeId] && state.scores[judgeId].items ? state.scores[judgeId].items[w.id] : null;
      if (!item) return true;
      const s = computeItemScore(item, w.track);
      return !(s.complete || s.abstain);
    });
    const bodyEl = h('div', {},
      h('div', { style: { fontSize: '12.5px', marginBottom: '8px', color: 'var(--text-2)' } },
        `${p.name}：已评 ${p.done} / ${p.total} 件，最后保存 ${relTime(p.updatedAt)}`),
      pending.length ? h('div', { style: { fontSize: '12px', color: '#4e5969', lineHeight: '2' } },
        h('div', { style: { fontWeight: '600', marginBottom: '3px' } }, '未完成作品：'),
        ...pending.map(w => h('div', {}, h('span', { class: 'cw-code', style: { fontWeight: '700', color: '#86909c', marginRight: '5px' } }, w.code), w.team + ' · ' + w.work)
        )) : h('div', { style: { color: '#00b42a', fontSize: '12.5px' } }, '该评委已完成全部作品评分 ✓')
    );
    modal({ title: p.name + ' · 评分进度', body: bodyEl, width: 480, iconName: 'user' });
  }

  /* ---------------- 统分表 ---------------- */
  function renderTally() {
    if (!state.results) { body.appendChild(emptyBox('chart', '正在统分…', '')); return; }

    const trackTabs = h('div', { class: 'rank-tabs' },
      h('button', { class: 'btn btn-sm ' + (state.trackFilter === 'ALL' ? 'btn-primary' : ''), onclick: () => { state.trackFilter = 'ALL'; render(); } }, '全部赛道'),
      ...TRACKS.map(t => h('button', {
        class: 'btn btn-sm ' + (state.trackFilter === t.id ? 'btn-primary' : ''),
        onclick: () => { state.trackFilter = t.id; render(); }
      }, t.name))
    );

    const rows = state.results.rows
      .filter(r => state.trackFilter === 'ALL' || r.track === state.trackFilter)
      .slice().sort((a, b) => {
        // 有排名的按排名升序，DQ/未完成排最后
        const ra = a.rank || (a.dq ? 9000 : 8000);
        const rb = b.rank || (b.dq ? 9000 : 8000);
        if (ra !== rb) return ra - rb;
        return codeNum(a.code) - codeNum(b.code);
      });

    const panel = h('div', { class: 'panel' },
      h('div', { class: 'panel-head' },
        h('div', { class: 'panel-title' }, icon('chart', 16), '统分汇总表', h('span', { class: 'panel-sub' }, '9 位评委去一高一低取平均 · 保留两位小数')),
        h('div', { class: 'panel-sub' }, '排名：①总排名 ②赛道排名（同分依次比复核分、剩余有效分）')
      )
    );
    panel.appendChild(trackTabs);
    panel.appendChild(h('div', { class: 'legend' },
      h('span', {}, '最终得分 =（9 位评委总分 − 最高分 − 最低分）÷ 7'),
      h('span', {}, '• 复核分均分 = 各评委复核分算术平均（不去极值），仅用于同分排序'),
      h('span', {}, '• 同分先比复核分均分 → 再去极值平均分 → 剩余有效分逐位比较 → 系统随机'),
      h('span', {}, '• 标注 "回避" 的作品按剩余评委去极值计算'),
      h('span', {}, '• DQ = 取消资格，不参与排名')
    ));

    const tableWrap = h('div', { class: 'table-wrap' });
    const table = h('table', { class: 'tally' });
    const groups = h('thead', {},
      h('tr', {},
        h('th', { rowspan: 2, class: 'left' }, '队伍名称'),
        h('th', { rowspan: 2, class: 'left' }, '作品名称'),
        h('th', { rowspan: 2 }, '赛道编号'),
        h('th', { colspan: judges.length, class: 'grp' }, '评委总分'),
        h('th', { rowspan: 2 }, '去高'),
        h('th', { rowspan: 2 }, '去低'),
        h('th', { rowspan: 2 }, '均分'),
        h('th', { rowspan: 2 }, '复核分均分'),
        h('th', { rowspan: 2 }, '最终得分'),
        h('th', { rowspan: 2 }, '总排名'),
        h('th', { rowspan: 2 }, '赛道排名')
      ),
      h('tr', {}, ...judges.map(j => h('th', {}, j.name.replace('评委', '评'))))
    );
    const tbody = h('tbody', {});
    rows.forEach(r => {
      const tr = h('tr', { class: r.dq ? 'dq' : '' },
        h('td', { class: 'left t-team', title: r.team }, r.team),
        h('td', { class: 't-work', title: r.work }, r.work),
        h('td', { class: 't-code' }, r.code + (r.track !== state.trackFilter && state.trackFilter === 'ALL' ? '' : ''))
      );
      judges.forEach(j => {
        const cell = r.cells.find(c => c.judgeId === j.id);
        let txt = '—', cls = 't-judge empty', title = '';
        if (cell && cell.state === 'abstain') { txt = '回避'; cls = 't-judge abst'; }
        else if (cell && cell.state === 'done' && cell.total != null) { txt = cell.total.toFixed(1); cls = 't-judge'; title = '总分 ' + cell.total.toFixed(2) + (cell.dq ? ' · DQ' : ''); }
        else if (cell && cell.state === 'partial') { txt = '…'; cls = 't-judge empty'; title = '未填完整'; }
        tr.appendChild(h('td', { class: cls, title }, txt));
      });
      tr.appendChild(h('td', {}, r.high != null ? r.high.toFixed(1) : '—'));
      tr.appendChild(h('td', {}, r.low != null ? r.low.toFixed(1) : '—'));
      tr.appendChild(h('td', { class: 't-avg' }, r.finalRaw != null ? r.finalRaw.toFixed(2) : '—'));
      tr.appendChild(h('td', {}, r.reviewAvg != null ? r.reviewAvg.toFixed(2) : '—'));
      tr.appendChild(h('td', { class: 't-final' }, r.final != null ? r.final.toFixed(2) : '—'));
      tr.appendChild(h('td', {}, r.dq ? h('span', { class: 'chip chip-red' }, 'DQ') : (r.rank ? h('span', { class: 'rank-badge' + (r.rank <= 3 ? ' r' + r.rank : '') }, String(r.rank)) : '—')));
      tr.appendChild(h('td', {}, r.trackRank ? String(r.trackRank) : '—'));
      tbody.appendChild(tr);
    });
    table.appendChild(groups); table.appendChild(tbody);
    tableWrap.appendChild(table);
    panel.appendChild(tableWrap);

    const missing = state.results.pending;
    if (missing.length) {
      panel.appendChild(h('div', { style: { padding: '10px 14px', fontSize: '11.5px', color: 'var(--orange)', borderTop: '1px solid var(--line-2)', background: '#fffaf5' } },
        icon('alert', 13), ' 仍有 ' + missing.length + ' 件作品未收齐全部 9 位评委评分，最终得分暫按已收有效分计算：' + missing.map(m => m.code).join('、')));
    }
    body.appendChild(panel);

    if (state.results.dqList.length) {
      const dqPanel = h('div', { class: 'panel' },
        h('div', { class: 'panel-head' }, h('div', { class: 'panel-title' }, icon('alert', 16), '取消资格（DQ）名单')),
        h('div', { style: { padding: '10px 14px', fontSize: '12px', color: 'var(--text-2)', lineHeight: '1.9' } },
          ...state.results.dqList.map(r => h('div', {}, r.code + ' · ' + r.team + ' · ' + r.work + '（分数 ' + (r.final != null ? r.final.toFixed(2) : '—') + '，不参与排名）')))
      );
      body.appendChild(dqPanel);
    }
  }

  /* ---------------- 排名 ---------------- */
  function renderRank() {
    if (!state.results) return;
    const tabs = h('div', { class: 'rank-tabs' },
      h('button', { class: 'btn btn-sm ' + (state.rankTrack === 'ALL' ? 'btn-primary' : ''), onclick: () => { state.rankTrack = 'ALL'; render(); } }, '全部赛道总排名'),
      ...TRACKS.map(t => h('button', {
        class: 'btn btn-sm ' + (state.rankTrack === t.id ? 'btn-primary' : ''),
        onclick: () => { state.rankTrack = t.id; render(); }
      }, t.name))
    );
    body.appendChild(tabs);

    const list = state.rankTrack === 'ALL' ? state.results.overall : state.results.byTrack[state.rankTrack];
    const trackObj = state.rankTrack === 'ALL' ? null : TRACK_MAP[state.rankTrack];

    if (!list || !list.length) {
      body.appendChild(emptyBox('trophy', '暂无排名数据',
        trackObj ? `${trackObj.name} 尚未收到作品，或作品评分尚未收齐` : '还没有收到任何评分'));
      return;
    }

    /* 前三名 */
    if (list.length >= 1) {
      const podium = h('div', { class: 'podium' });
      list.slice(0, 3).forEach((r, i) => {
        podium.appendChild(h('div', { class: 'podium-card p' + (i + 1) },
          h('div', { class: 'pc-badge' }, icon('trophy', 13), i === 0 ? '第 1 名' : i === 1 ? '第 2 名' : '第 3 名'),
          h('div', { class: 'pc-team' }, r.team),
          h('div', { class: 'pc-work' }, r.code + ' · ' + r.work),
          h('div', { class: 'pc-score' }, r.final.toFixed(2)),
          h('div', { style: { fontSize: '10.5px', color: 'var(--text-3)', marginTop: '2px' } }, '复核分均分 ' + (r.reviewAvg != null ? r.reviewAvg.toFixed(2) : '—'))
        ));
      });
      body.appendChild(podium);
    }

    const listEl = h('div', { class: 'rank-list' });
    list.forEach(r => {
      const rank = state.rankTrack === 'ALL' ? r.rank : r.trackRank;
      const medalCls = rank <= 3 ? ' r' + rank : '';
      listEl.appendChild(h('div', { class: 'rank-item' + (r.dq ? ' dq' : '') },
        h('div', { class: 'rank-no' + medalCls }, String(rank)),
        h('div', { class: 'rank-main' },
          h('div', { class: 'rank-title' }, r.team,
            h('span', { class: 'chip chip-red' }, r.code),
            state.rankTrack === 'ALL' ? h('span', { class: 'chip' }, r.trackName) : null
          ),
          h('div', { class: 'rank-sub' },
            h('span', {}, r.work),
            h('span', {}, '·'),
            h('span', {}, '有效评委 ' + r.count + ' 人'),
            h('span', {}, '·'),
            h('span', {}, '复核分均分 ' + (r.reviewAvg != null ? r.reviewAvg.toFixed(2) : '—')),
            state.rankTrack === 'ALL' ? h('span', { class: 'chip chip-blue' }, '赛道第 ' + (r.trackRank || '—') + ' 名') : null
          )
        ),
        h('div', { class: 'rank-score' },
          h('div', { class: 'rs-val' }, r.final.toFixed(2)),
          h('div', { class: 'rs-sub' }, '评1–9 去极值均分')
        )
      ));
    });
    body.appendChild(listEl);

    if (state.results.dqList.length && state.rankTrack === 'ALL') {
      body.appendChild(h('div', { class: 'panel', style: { marginTop: '14px' } },
        h('div', { class: 'panel-head' }, h('div', { class: 'panel-title' }, icon('alert', 16), '取消资格（不参与排名）')),
        h('div', { style: { padding: '10px 14px', fontSize: '12px', color: 'var(--text-2)', lineHeight: '1.9' } },
          ...state.results.dqList.map(r => h('div', {}, r.team + ' · ' + r.code + ' · ' + r.work)))
      ));
    }
  }

  /* ---------------- 导出 ---------------- */
  function exportCSV() {
    if (!state.results) { toast('数据尚未就绪'); return; }
    const header = ['队伍名称', '作品名称', '赛道', '赛道作品编号', ...judges.map(j => j.name), '去高', '去低', '复核分均分', '最终得分', '总排名', '赛道排名', '备注'];
    const rows = [header];
    state.results.rows.slice().sort((a, b) => {
      if (a.rank == null && b.rank == null) return a.code.localeCompare(b.code);
      if (a.rank == null) return 1;
      if (b.rank == null) return -1;
      return a.rank - b.rank;
    }).forEach(r => {
      const line = [r.team, r.work, r.trackName, r.code];
      judges.forEach(j => {
        const c = r.cells.find(x => x.judgeId === j.id);
        line.push(c && c.state === 'done' && c.total != null ? c.total.toFixed(2) : c && c.state === 'abstain' ? '回避' : '');
      });
      line.push(r.high != null ? r.high.toFixed(2) : '', r.low != null ? r.low.toFixed(2) : '');
      line.push(r.reviewAvg != null ? r.reviewAvg.toFixed(2) : '', r.final != null ? r.final.toFixed(2) : '');
      line.push(r.rank != null ? r.rank : '', r.trackRank != null ? r.trackRank : '', r.dq ? 'DQ' : '');
      rows.push(line);
    });
    download(`统分汇总_${new Date().toLocaleDateString('zh-CN').replace(/\//g, '-')}.csv`, '\uFEFF' + toCSV(rows), 'text/csv');
    toast('已导出 CSV', 'ok');
  }

  /* ---------------- 工具 ---------------- */
  function trackOrder(id) { return { G: 0, X: 1, J: 2 }[id] ?? 9; }
  function codeNum(code) { return parseInt(String(code).replace(/\D/g, ''), 10) || 0; }

  /* ---------------- 启动 ---------------- */
  renderHead();
  body.appendChild(h('div', { class: 'empty-state' }, icon('refresh', 26), h('div', { class: 'empty-title' }, '正在汇总 9 位评委数据…')));
  load(false);
  pollTimer = setInterval(() => { if (document.visibilityState !== 'hidden') load(false); }, 30000);
}
