/* ============================================================
   views/scorer.js —— 统分员端：评委进度 + 统分表 + 排名
   ============================================================ */
import { TRACKS, TRACK_MAP, computeResults, judgeProgress, computeItemScore, round2 } from '../rules.js';
import { getAccounts } from '../auth.js';
import { h, icon, clear, toast, modal, fmtTime, relTime, download, toCSV, confirmDialog } from '../ui.js';

let pollTimer = null;

export function renderScorer(root, ctx) {
  const { store } = ctx;
  const isFinal = ctx.mode === 'final';
  const disputeGap = (isFinal && ctx.disputeGap) || 15;
  const judges = (Array.isArray(ctx.judges) && ctx.judges.length)
    ? ctx.judges
    : getAccounts().filter(a => a.role === 'judge');

  const state = {
    tab: 'progress',
    rankTrack: 'ALL',
    cmtTrack: 'ALL',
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
      // 先同步统分员的取消资格裁定（云端优先），再重算排名
      try { await store.loadDqDecisions(); } catch (e) { console.warn('[scorer] DQ 同步失败', e); }
      const scores = await store.loadAllScores();
      state.scores = scores;
      state.results = computeResults(store.works.filter(w => !w.test), scores, judges, { mode: isFinal ? 'final' : 'prelim', disputeGap });
      state.progress = judgeProgress(store.works.filter(w => !w.test), scores, judges);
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
      ['comments', '评语汇总', 'file'],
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
        `共 ${store.works.filter(w => !w.test).length} 件作品 · ${judges.length} 位评委 · `,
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
    else if (state.tab === 'comments') renderComments();
    else renderRank();
  }

  function emptyBox(iconName, title, desc) {
    return h('div', { class: 'empty-state' }, icon(iconName, 32), h('div', { class: 'empty-title' }, title), h('div', { class: 'empty-desc' }, desc));
  }

  /* ---------------- 进度总览 ---------------- */
  function renderProgress() {
    const works = store.works.filter(w => !w.test);
    const totalCells = works.length * judges.length;
    const doneCells = (state.progress || []).reduce((s, p) => s + p.done, 0);
    const fullyDone = (state.results ? state.results.rows.filter(r => r.count === judges.length) : []).length;
    const pendingWorks = works.length - fullyDone;

    body.appendChild(h('div', { class: 'stat-grid' },
      statCard('作品总数', works.length, `待提交赛道：${TRACKS.filter(t => !works.some(w => w.track === t.id)).map(t => t.short).join('、') || '无'}`, 'film', true),
      statCard('评分完成度', totalCells ? Math.round((doneCells / totalCells) * 100) + '%' : '0%', `已收 ${doneCells} / ${totalCells} 份评分`, 'checkCircle'),
      statCard('可统分作品', fullyDone, pendingWorks ? `还有 ${pendingWorks} 件未收齐` : '全部作品已收齐', 'chart'),
      statCard('评委人数', judges.length, `${judges.length} 位评委独立打分`, 'users')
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
    const judgeDqWorks = state.results.rows.filter(r => r.judgeDq && !r.dqDecided);
    if (judgeDqWorks.length) {
      body.appendChild(h('div', { class: 'panel', style: { borderColor: 'var(--orange)', background: '#fffaf3' } },
        h('div', { class: 'panel-head', style: { borderColor: '#ffe0b8' } },
          h('div', { class: 'panel-title', style: { color: '#ad5b00' } }, icon('alert', 16), '待统分员裁定的取消资格建议'),
          h('span', { class: 'panel-sub' }, '点击行可查看明细并作出最终裁定')
        ),
        h('div', { style: { padding: '10px 14px', fontSize: '12px', lineHeight: '2' } },
          ...judgeDqWorks.map(r => h('div', { style: { cursor: 'pointer' }, onclick: () => showWorkDetail(r) },
            h('span', { class: 'chip chip-red', style: { height: '17px' } }, r.code), ' ',
            h('b', {}, r.team), ' · ', r.work, '　',
            h('span', { class: 'chip chip-orange' }, `${r.dqVoteCount} 位评委建议 DQ`), '　',
            h('span', { style: { color: 'var(--blue)' } }, '点击查看并裁定 →')
          ))
        )
      ));
    }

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
    const sorted = store.works.filter(w => !w.test).slice().sort((a, b) => (a.track === b.track ? codeNum(a.code) - codeNum(b.code) : trackOrder(a.track) - trackOrder(b.track)));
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
    const pending = store.works.filter(w => !w.test).filter(w => {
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
        h('div', { class: 'panel-title' }, icon('chart', 16), '统分汇总表',
          h('span', { class: 'panel-sub' }, isFinal
            ? `${judges.length} 位评委取算术平均（不掐极值） · 保留两位小数`
            : `${judges.length} 位评委去一高一低取平均 · 保留两位小数`)),
        h('div', { class: 'panel-sub' }, isFinal
          ? `排名：①最终得分 ②同分比分歧度（小者优先）`
          : '排名：①总排名 ②赛道排名（同分比极端分歧度、剩余有效分）')
      )
    );
    panel.appendChild(trackTabs);
    panel.appendChild(h('div', { class: 'legend' },
      isFinal
        ? h('span', {}, `最终得分 = ${judges.length} 位评委总分的算术平均 + 系统自动扣分`)
        : h('span', {}, `最终得分 =（${judges.length} 位评委总分 − 最高分 − 最低分）÷ ${Math.max(1, judges.length - 2)} + 系统自动扣分`),
      h('span', {}, '• 系统自动扣分：时长异常等客观项，所有评委统一执行'),
      h('span', {}, isFinal
        ? `• 分歧度 = 最高分 − 最低分，超过 ${disputeGap} 分标红「复议」；同分时分歧度小者排前`
        : '• 同分排序：极端分歧度（去高去低之差）→ 去极值平均分 → 剩余有效分逐位比较 → 系统随机'),
      h('span', {}, '• 标注 "回避" 的作品按剩余评委计算'),
      h('span', {}, '• DQ = 取消资格，不参与排名')
    ));

    const tableWrap = h('div', { class: 'table-wrap' });
    const table = h('table', { class: 'tally' });
    const headRow1 = [
      h('th', { rowspan: 2, class: 'left' }, '队伍名称'),
      h('th', { rowspan: 2, class: 'left' }, '作品名称'),
      h('th', { rowspan: 2 }, '赛道编号'),
      h('th', { colspan: judges.length, class: 'grp' }, '评委总分')
    ];
    if (isFinal) {
      headRow1.push(h('th', {
        rowspan: 2,
        title: `最高分 − 最低分；超过 ${disputeGap} 分标记为「复议」`
      }, '分歧度'));
    } else {
      headRow1.push(h('th', { rowspan: 2 }, '去高'), h('th', { rowspan: 2 }, '去低'));
    }
    headRow1.push(
      h('th', { rowspan: 2 }, '均分'),
      h('th', { rowspan: 2 }, '系统扣分'),
      h('th', { rowspan: 2 }, '最终得分'),
      h('th', { rowspan: 2 }, '总排名'),
      h('th', { rowspan: 2 }, '赛道排名'),
      h('th', { rowspan: 2, style: { width: '78px' } }, '裁定')
    );
    const groups = h('thead', {},
      h('tr', {}, ...headRow1),
      h('tr', {}, ...judges.map(j => h('th', {}, j.name.replace('评委', '评'))))
    );
    const tbody = h('tbody', {});
    rows.forEach(r => {
      const tr = h('tr', {
        class: (r.dq ? 'dq dq-row' : '') + ' clickable-row',
        title: '点击查看评分明细、评语，并可作为统分员作出取消资格裁定',
        onclick: () => showWorkDetail(r)
      },
        h('td', { class: 'left t-team', title: r.team }, r.team, r.dq ? h('span', { class: 'dq-tag' }, 'DQ') : (r.judgeDq ? h('span', { class: 'dq-tag', style: { background: 'var(--orange)' }, title: '评委建议取消资格，待统分员裁定' }, '待裁') : null)),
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
      if (isFinal) {
        tr.appendChild(h('td', {
          class: 't-spread' + (r.disputed ? ' disputed' : ''),
          title: r.disputed
            ? `分歧度 ${r.spread} 分，已超过 ${disputeGap} 分阈值，建议复议`
            : (r.spread != null ? `分歧度 ${r.spread} 分（越小说明评委越一致）` : '暂无完整评分')
        },
          r.spread != null ? r.spread.toFixed(1) : '—',
          r.disputed ? h('span', { class: 'dispute-tag' }, '复议') : null));
      } else {
        tr.appendChild(h('td', {}, r.high != null ? r.high.toFixed(1) : '—'));
        tr.appendChild(h('td', {}, r.low != null ? r.low.toFixed(1) : '—'));
      }
      tr.appendChild(h('td', { class: 't-avg' }, r.finalRaw != null ? r.finalRaw.toFixed(2) : '—'));
      tr.appendChild(h('td', { style: { color: r.autoDeduct && r.autoDeduct.total < 0 ? 'var(--primary)' : 'var(--text-4)' } }, r.autoDeduct && r.autoDeduct.total < 0 ? String(r.autoDeduct.total) : '—'));
      tr.appendChild(h('td', { class: 't-final' }, r.final != null ? r.final.toFixed(2) : '—'));
      tr.appendChild(h('td', {}, r.dq ? h('span', { class: 'chip chip-red' }, 'DQ') : (r.rank ? h('span', { class: 'rank-badge' + (r.rank <= 3 ? ' r' + r.rank : '') }, String(r.rank)) : '—')));
      tr.appendChild(h('td', {}, r.trackRank ? String(r.trackRank) : '—'));
      const dqLabel = r.dq ? '已DQ' : (r.judgeDq ? `裁定${r.dqVoteCount}` : '裁定');
      const dqCls = r.dq ? 'btn-dq btn-dq-on' : (r.judgeDq ? 'btn-dq btn-dq-warn' : 'btn-dq');
      tr.appendChild(h('td', { style: { textAlign: 'center' } },
        h('button', {
          class: 'btn btn-xs ' + dqCls,
          title: r.dq ? '点击撤销取消资格' : (r.judgeDq ? `${r.dqVoteCount} 位评委建议取消资格，点击裁定` : '点击取消该作品参赛资格'),
          onclick: (e) => { e.stopPropagation(); quickDq(r); }
        }, dqLabel)));
      tbody.appendChild(tr);
    });
    table.appendChild(groups); table.appendChild(tbody);
    tableWrap.appendChild(table);
    panel.appendChild(tableWrap);

    const missing = state.results.pending;
    if (missing.length) {
      panel.appendChild(h('div', { style: { padding: '10px 14px', fontSize: '11.5px', color: 'var(--orange)', borderTop: '1px solid var(--line-2)', background: '#fffaf5' } },
        icon('alert', 13), ' 仍有 ' + missing.length + ' 件作品未收齐全部 ' + judges.length + ' 位评委评分，最终得分暂按已收有效分计算：' + missing.map(m => m.code).join('、')));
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

  /* ---------------- 评语汇总 ---------------- */
  function renderComments() {
    if (!state.results) { body.appendChild(emptyBox('file', '正在加载…', '')); return; }

    const trackTabs = h('div', { class: 'rank-tabs' },
      h('button', { class: 'btn btn-sm ' + (state.cmtTrack === 'ALL' ? 'btn-primary' : ''), onclick: () => { state.cmtTrack = 'ALL'; render(); } }, '全部赛道'),
      ...TRACKS.map(t => h('button', {
        class: 'btn btn-sm ' + (state.cmtTrack === t.id ? 'btn-primary' : ''),
        onclick: () => { state.cmtTrack = t.id; render(); }
      }, t.name))
    );
    body.appendChild(trackTabs);

    const works = store.works.filter(w => !w.test)
      .filter(w => state.cmtTrack === 'ALL' || w.track === state.cmtTrack)
      .slice().sort((a, b) => (a.track === b.track ? codeNum(a.code) - codeNum(b.code) : trackOrder(a.track) - trackOrder(b.track)));

    let totalNotes = 0;
    const panels = [];
    for (const w of works) {
      const row = state.results.rows.find(r => r.workId === w.id);
      if (!row) continue;
      const rows = judges.map(j => {
        const cell = row.cells.find(c => c.judgeId === j.id);
        return { j, cell };
      }).filter(x => x.cell && x.cell.state !== 'none');
      const withNote = rows.filter(x => x.cell.score && x.cell.score.note && String(x.cell.score.note).trim());
      totalNotes += withNote.length;

      const head = h('div', { class: 'panel-head' },
        h('div', { class: 'panel-title' },
          h('span', { class: 'chip chip-red', style: { height: '18px' } }, w.code),
          w.team,
          h('span', { class: 'panel-sub' }, w.work)
        ),
        h('div', { style: { display: 'flex', gap: '6px', alignItems: 'center' } },
          withNote.length
            ? h('span', { class: 'chip chip-green' }, `${withNote.length} 条评语`)
            : h('span', { class: 'chip' }, '暂无评语'),
          h('span', { class: 'chip chip-blue' }, `已评 ${rows.filter(x => x.cell.state === 'done').length}/${judges.length}`)
        )
      );

      const tableEl = h('table', { class: 'cmt-table' });
      tableEl.appendChild(h('thead', {}, h('tr', {},
        h('th', { style: { width: '72px' } }, '评委'),
        h('th', { style: { width: '64px' } }, '总分'),
        h('th', { style: { width: '64px' } }, '系统扣分'),
        h('th', { style: { width: '60px' } }, '状态'),
        h('th', {}, '评语 / 加减分理由')
      )));
      const tbody = h('tbody', {});
      rows.forEach(({ j, cell }) => {
        const note = cell.score && cell.score.note ? String(cell.score.note) : '';
        const stateTxt = cell.state === 'abstain' ? '回避' : cell.state === 'partial' ? '未完成' : '已评';
        const stateCls = cell.state === 'abstain' ? 'chip-orange' : cell.state === 'partial' ? 'chip' : 'chip-green';
        tbody.appendChild(h('tr', {},
          h('td', {}, j.name),
          h('td', { class: 'num' }, cell.total != null ? cell.total.toFixed(1) : '—'),
          h('td', { class: 'num' }, cell.score ? cell.score.review : '—'),
          h('td', {}, h('span', { class: 'chip ' + stateCls }, stateTxt)),
          h('td', { class: 'cmt-note' + (note ? '' : ' empty') }, note || (stateTxt === '未完成' ? '（尚未填完评分）' : '—'))
        ));
      });
      tableEl.appendChild(tbody);
      panels.push(h('div', { class: 'panel' }, head, h('div', { class: 'table-wrap' }, tableEl)));
    }

    body.appendChild(h('div', { class: 'legend', style: { border: '1px solid var(--line)', borderRadius: '9px', background: '#fff', marginBottom: '12px' } },
      h('span', {}, `当前筛选范围内共 ${works.length} 件作品、${totalNotes} 条评语`),
      h('span', {}, '• 评委在评分页「备注」中填写的内容会实时同步到这里'),
      h('span', {}, '• 也可在「统分表」中点击任意一行查看该作品的评分明细与全部评语')
    ));

    if (!panels.length) { body.appendChild(emptyBox('file', '暂无作品', '')); return; }
    if (!totalNotes) {
      body.appendChild(h('div', { class: 'panel', style: { padding: '16px' } },
        h('div', { style: { display: 'flex', gap: '8px', alignItems: 'center', color: 'var(--text-3)', fontSize: '12.5px' } },
          icon('info', 16), '目前还没有评委填写评语。评委在评分表底部的「备注」框里写的内容会自动出现在这里。')
      ));
    }
    panels.forEach(p => body.appendChild(p));
  }

  /* ---------------- 单件作品评分明细 ---------------- */
  /* 一键裁定取消资格（统分员最终决定权） */
  function quickDq(row) {
    const isDq = !!row.dq;
    const hasVotes = row.judgeDq;
    const defaultReason = isDq ? '经复核，撤销取消资格裁定' :
      (hasVotes ? `经技术核查与评委会商，确认该作品存在取消参赛资格情形（${row.dqVoteCount} 位评委建议）` : '');

    const box = h('div', {});
    box.appendChild(h('div', {
      style: { background: '#fafbfc', border: '1px solid var(--line-2)', borderRadius: '8px', padding: '10px 13px', marginBottom: '13px', fontSize: '12.5px', lineHeight: '1.85' }
    },
      h('div', {}, h('b', {}, row.code), ' · ', row.team, ' · ', row.work),
      h('div', { class: 'muted', style: { fontSize: '11.5px', marginTop: '2px' } },
        row.trackName, '　最终得分：', row.final != null ? row.final.toFixed(2) : '待统分'),
      hasVotes ? h('div', { style: { color: '#ad5b00', marginTop: '3px', fontSize: '11.5px' } },
        '⚠ 已有 ' + row.dqVoteCount + ' 位评委建议取消资格') : null,
      isDq ? h('div', { style: { color: 'var(--primary)', marginTop: '3px', fontSize: '11.5px' } },
        '当前状态：已取消参赛资格' + (row.dqReason ? '（' + row.dqReason + '）' : '')) : null
    ));

    box.appendChild(h('div', { style: { fontSize: '12px', fontWeight: '600', marginBottom: '6px' } },
      isDq ? '撤销理由（可选）' : '取消资格理由（必填）'));
    const ta = h('textarea', {
      class: 'input',
      style: { width: '100%', height: '74px', padding: '8px 11px', resize: 'vertical', lineHeight: '1.6', fontSize: '12.5px' },
      placeholder: isDq ? '可选填写撤销理由' : '请填写取消资格的具体理由，将记入统分档案'
    });
    ta.value = defaultReason;
    box.appendChild(ta);

    const quickReasons = [
      '经频谱检测与听审，确认配音为 AI 合成语音',
      '音频与他人公开发布作品逐段比对一致，确认为搬运',
      '视频为他人成品直接搬运，未做实质改造',
      '内容存在明显史实错误或政治导向偏差'
    ];
    box.appendChild(h('div', { style: { display: 'flex', gap: '6px', flexWrap: 'wrap', marginTop: '8px' } },
      ...quickReasons.map(r => h('button', {
        class: 'btn btn-xs',
        style: { height: '22px', fontSize: '10.5px', padding: '0 8px' },
        onclick: () => { ta.value = r; }
      }, r.slice(0, 15) + '…'))
    ));

    return modal({
      title: (isDq ? '撤销取消资格' : '取消参赛资格') + ' · ' + row.team,
      body: box,
      width: 540,
      iconName: 'alert',
      actions: [
        { label: '取消' },
        {
          label: isDq ? '确认撤销' : '确认取消参赛资格',
          primary: !isDq,
          onClick: async (close) => {
            const reason = ta.value.trim();
            if (!isDq && !reason) { toast('请填写取消资格的理由', 'err'); return; }
            try {
              await store.setDqDecision(row.workId, !isDq, { reason, by: '统分员', basis: '《评分表》六、额外扣分项' });
              toast(isDq ? '已撤销取消资格，排名已更新' : '已取消参赛资格，排名已更新', 'ok');
              close();
              await load(false);
            } catch (e) {
              toast('保存失败：' + e.message, 'err');
            }
          }
        }
      ]
    });
  }

  function showWorkDetail(row) {
    let selfModal = null;
    const track = TRACK_MAP[row.track];
    const wrap = h('div', {});
    wrap.appendChild(h('div', { style: { display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap', marginBottom: '10px', fontSize: '12.5px' } },
      h('span', { class: 'chip chip-red' }, row.code),
      h('span', { style: { fontWeight: '600' } }, row.team),
      h('span', { class: 'muted' }, row.work),
      h('span', { class: 'chip chip-blue' }, row.trackName),
      row.final != null ? h('span', { class: 'chip chip-green' }, `最终 ${row.final.toFixed(2)}`) : h('span', { class: 'chip' }, '尚未收齐'),
      row.autoDeduct && row.autoDeduct.total < 0 ? h('span', { class: 'chip chip-orange' }, `系统扣分 ${row.autoDeduct.total}`) : null
    ));

    // ---- 取消资格状态（只读展示，裁定操作统一走统分表的「裁定」按钮）----
    const dqBox = h('div', { class: 'dq-decision' + (row.dq ? ' is-dq' : '') });
    const statusEl = h('div', { class: 'dq-status' });
    if (row.dqDecided) {
      statusEl.appendChild(h('span', { class: 'chip ' + (row.dq ? 'chip-red' : 'chip-green') },
        row.dq ? '已取消参赛资格（DQ）' : '已裁定：不取消资格'));
      statusEl.appendChild(h('span', { class: 'muted', style: { fontSize: '11px' } },
        `${row.dqBy} · ${new Date(row.dqAt).toLocaleString('zh-CN')}`));
    } else if (row.judgeDq) {
      statusEl.appendChild(h('span', { class: 'chip chip-orange' },
        `${row.dqVoteCount} 位评委建议取消资格，待统分员裁定`));
    } else {
      statusEl.appendChild(h('span', { class: 'chip' }, '暂无取消资格标记'));
    }
    if (row.dqReason) statusEl.appendChild(h('div', { class: 'dq-reason' }, '裁定理由：' + row.dqReason));
    dqBox.appendChild(h('div', { class: 'dq-head' }, icon('alert', 14), '取消资格（DQ）状态', statusEl));
    dqBox.appendChild(h('button', {
      class: 'btn btn-sm ' + (row.dq ? '' : 'btn-primary'),
      style: { marginTop: '8px' },
      onclick: () => { if (selfModal) selfModal.close(); quickDq(row); }
    }, row.dq ? '撤销取消资格' : '作出取消资格裁定'));
    wrap.appendChild(dqBox);

    const tableEl = h('table', { class: 'cmt-table detail-table' });
    const dims = track.dims;
    tableEl.appendChild(h('thead', {}, h('tr', {},
      h('th', {}, '评委'),
      ...dims.map((d, i) => h('th', { title: d.name }, `${i + 1}`)),
      h('th', {}, '额外扣分'),
      h('th', {}, '合计'),
      h('th', {}, '系统扣分'),
      h('th', { style: { minWidth: '180px' } }, '评语 / 备注')
    )));
    const tbody = h('tbody', {});
    judges.forEach(j => {
      const cell = row.cells.find(c => c.judgeId === j.id);
      if (!cell || cell.state === 'none') {
        tbody.appendChild(h('tr', {}, h('td', {}, j.name), h('td', { colspan: dims.length + 4, class: 'muted' }, '未评')));
        return;
      }
      const s = cell.score;
      const dimCells = s.dims.map(d => {
        const adj = d.adjust ? (d.adjust > 0 ? '+' + d.adjust : String(d.adjust)) : '';
        return h('td', { class: 'num' + (d.hasTier ? '' : ' muted') },
          d.hasTier ? `${d.final}${adj ? ' (' + adj + ')' : ''}` : '—');
      });
      tbody.appendChild(h('tr', { class: cell.state === 'abstain' ? 'row-abstain' : '' },
        h('td', {}, j.name + (cell.state === 'abstain' ? '（回避）' : '')),
        ...dimCells,
        h('td', { class: 'num' }, s.extraDeduct ? String(s.extraDeduct) : '0'),
        h('td', { class: 'num' }, cell.total != null ? cell.total.toFixed(1) : (s.subtotal ? s.subtotal.toFixed(1) + '*' : '—')),
        h('td', { class: 'num', style: { color: row.autoDeduct && row.autoDeduct.total < 0 ? 'var(--primary)' : 'inherit' } }, row.autoDeduct && row.autoDeduct.total < 0 ? String(row.autoDeduct.total) : '0'),
        h('td', { class: 'cmt-note' + (s.note ? '' : ' empty') }, s.note || '—')
      ));
    });
    tableEl.appendChild(tbody);
    wrap.appendChild(h('div', { class: 'table-wrap' }, tableEl));
    wrap.appendChild(h('div', { style: { fontSize: '10.5px', color: 'var(--text-3)', marginTop: '8px', lineHeight: '1.7' } },
      '维度列按评分表顺序编号，括号内为评委填写的增减分；带 * 的合计表示该评委尚未填完整。'));

    selfModal = modal({ title: '评分明细 · ' + row.team, body: wrap, width: 860, iconName: 'file' });
  }

  /* ---------------- 排名 ---------------- */
  function renderRank() {
    if (!state.results) return;
    const pendingDqList = state.results.rows.filter(r => r.dqPending);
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
          h('div', { style: { fontSize: '10.5px', color: 'var(--text-3)', marginTop: '2px' } }, '极端分歧度 ' + (r.high != null && r.low != null ? (r.high - r.low).toFixed(1) : '—'))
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
            h('span', {}, '极端分歧度 ' + (r.high != null && r.low != null ? (r.high - r.low).toFixed(1) : '—')),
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

    if ((state.results.dqList.length || pendingDqList.length) && state.rankTrack === 'ALL') {
      const dqPanel = h('div', { class: 'panel', style: { marginTop: '14px' } });
      if (state.results.dqList.length) {
        dqPanel.appendChild(h('div', { class: 'panel-head' }, h('div', { class: 'panel-title' }, icon('alert', 16), '已取消参赛资格（不参与排名）')));
        dqPanel.appendChild(h('div', { style: { padding: '10px 14px', fontSize: '12px', color: 'var(--text-2)', lineHeight: '1.9' } },
          ...state.results.dqList.map(r => h('div', {},
            h('b', {}, r.team), ' · ', r.code, ' · ', r.work,
            r.dqReason ? h('span', { class: 'muted' }, '（' + r.dqReason + '）') : null))));
      }
      if (pendingDqList.length) {
        dqPanel.appendChild(h('div', { class: 'panel-head', style: { background: '#fffaf3' } },
          h('div', { class: 'panel-title', style: { color: '#ad5b00' } }, icon('alert', 16), '待统分员裁定（暂按正常作品参与排名）')));
        dqPanel.appendChild(h('div', { style: { padding: '10px 14px', fontSize: '12px', color: 'var(--text-2)', lineHeight: '1.9' } },
          ...pendingDqList.map(r => h('div', {},
            h('b', {}, r.team), ' · ', r.code, ' · ', r.work,
            h('span', { class: 'chip chip-orange', style: { marginLeft: '6px' } }, r.dqVoteCount + ' 位评委建议 DQ')))));
      }
      body.appendChild(dqPanel);
    }
  }

  /* ---------------- 导出 ---------------- */
  function exportCSV() {
    if (!state.results) { toast('数据尚未就绪'); return; }
    const header = ['队伍名称', '作品名称', '赛道', '赛道作品编号', ...judges.map(j => j.name), '去高', '去低', '系统扣分', '最终得分', '总排名', '赛道排名', '备注'];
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
      line.push(r.autoDeduct && r.autoDeduct.total ? String(r.autoDeduct.total) : '', r.final != null ? r.final.toFixed(2) : '');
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
  body.appendChild(h('div', { class: 'empty-state' }, icon('refresh', 26), h('div', { class: 'empty-title' }, '正在汇总 ' + judges.length + ' 位评委数据…')));
  load(false);
  pollTimer = setInterval(() => { if (document.visibilityState !== 'hidden') load(false); }, 30000);
}
