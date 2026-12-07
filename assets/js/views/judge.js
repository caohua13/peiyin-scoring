/* ============================================================
   views/judge.js —— 评委端：作品列表 + 视频播放 + 评分表
   ============================================================ */
import { TRACKS, TRACK_MAP, computeItemScore, computeDim, TIER_RATE, computeAutoDeduct, assessQuality, QUALITY_TIERS, clamp } from '../rules.js';
import { h, icon, clear, toast, debounce, modal, fmtDuration, fmtTime, fmtDurationCN } from '../ui.js';
import { openRulebook } from './rulebook.js';

const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2];

export function renderJudge(root, ctx) {
  const { session, store } = ctx;
  const isFinal = ctx.mode === 'final';
  const disputeGap = (isFinal && ctx.disputeGap) || 15;
  const judgeId = session.accountId;

  /** 决赛：作品整体质量等级认定的上下文（初赛在决赛队中的位次） */
  function gradeCtx(work) {
    if (!isFinal) return {};
    const list = store.works.filter(w => typeof w.prelimScore === 'number').slice().sort((a, b) => b.prelimScore - a.prelimScore);
    const idx = list.findIndex(w => w.id === work.id);
    return { rankInFinal: idx >= 0 ? idx + 1 : null, total: store.works.length };
  }

  let activeNoteEl = null;
  let activeNoteWorkId = null;

  const state = {
    track: null,
    workId: null,
    filter: 'all',
    scores: {},
    loading: true,
    video: null,
    dirty: false,
    pendingWorkId: null,
    lastSaved: null
  };

  // 默认选中第一个有作品的赛道
  const tracksWithWorks = TRACKS.filter(t => store.works.some(w => w.track === t.id));
  state.track = (tracksWithWorks[0] || TRACKS[0]).id;

  const trackBar = h('div', { class: 'track-bar' });
  const listHead = h('div', { class: 'work-panel-head' }, h('div', { class: 'work-panel-title' }, '作品列表'), h('div', { class: 'work-progress' }, '加载中…'));
  const filterBar = h('div', { class: 'work-filter' });
  const workList = h('div', { class: 'work-list' });
  const mainPanel = h('section', { class: 'main-panel' });
  const actionBar = h('div', { class: 'action-bar' });

  const layout = h('div', { class: 'judge-layout' },
    h('aside', { class: 'work-panel' }, listHead, filterBar, workList),
    mainPanel
  );

  root.replaceChildren(trackBar, layout, actionBar);

  /* ---------------- 赛道栏 ---------------- */
  function renderTrackBar() {
    clear(trackBar);
    for (const t of TRACKS) {
      const mine = store.works.filter(w => w.track === t.id);
      const done = mine.filter(w => isDone(w.id)).length;
      trackBar.appendChild(h('button', {
        class: 'track-tab' + (state.track === t.id ? ' active' : ''),
        onclick: () => {
          if (state.track === t.id) return;
          state.track = t.id;
          const first = getTrackWorks()[0];
          if (state.dirty && state.pendingWorkId) { saveDebounced.cancel(); doSave(state.pendingWorkId, true); }
          state.workId = first ? first.id : null;
          renderTrackBar(); renderList(); renderMain();
        }
      },
        h('span', { class: 'track-dot', style: { background: t.color } }),
        h('span', { class: 'track-name-full' }, t.name),
        h('span', { class: 'track-name-short' }, t.short),
        h('span', { class: 'track-count' }, mine.length ? `${done}/${mine.length}` : '待提交')
      ));
    }
  }

  function getTrackWorks() { return store.worksByTrack(state.track); }

  function isDone(workId) {
    const w = store.works.find(x => x.id === workId);
    if (!w) return false;
    const s = computeItemScore(state.scores[workId], w.track);
    return s && (s.complete || s.abstain);
  }
  function isPartial(workId) {
    const w = store.works.find(x => x.id === workId);
    if (!w || isDone(workId)) return false;
    const it = state.scores[workId];
    if (!it) return false;
    return Object.keys(it.tiers || {}).length > 0;
  }

  /* ---------------- 列表 ---------------- */
  function renderFilter() {
    clear(filterBar);
    const opts = [['all', '全部'], ['todo', '未评'], ['done', '已评']];
    for (const [k, label] of opts) {
      filterBar.appendChild(h('button', {
        class: 'filter-btn' + (state.filter === k ? ' active' : ''),
        onclick: () => { state.filter = k; renderFilter(); renderList(); }
      }, label));
    }
  }

  function renderList() {
    clear(workList);
    const all = getTrackWorks();
    const total = all.length;
    const done = all.filter(w => isDone(w.id)).length;
    listHead.querySelector('.work-progress').innerHTML = total
      ? `已评 <b>${done}</b> / ${total}`
      : '该赛道暂无作品';

    let list = all;
    if (state.filter === 'todo') list = all.filter(w => !isDone(w.id));
    if (state.filter === 'done') list = all.filter(w => isDone(w.id));

    if (!total) {
      workList.appendChild(emptyBox('video', '该赛道作品尚未提交', '等待统分员导入后即可评分'));
      return;
    }
    if (!list.length) {
      workList.appendChild(emptyBox('checkCircle', state.filter === 'done' ? '还没有已评作品' : '全部作品都已评完', state.filter === 'done' ? '完成评分后会显示在这里' : '可在“全部”中复查修改'));
      return;
    }

    for (const w of list) {
      const doneW = isDone(w.id), partW = isPartial(w.id);
      const item = h('div', {
        class: 'work-item' + (state.workId === w.id ? ' active' : ''),
        dataset: { id: w.id },
        onclick: () => selectWork(w.id)
      },
        h('div', {
          class: 'work-thumb',
          style: w.video && w.video.poster ? { backgroundImage: `url("${w.video.poster}")` } : {}
        },
          w.durationSec ? h('span', { class: 'mini-dur' }, fmtDuration(w.durationSec)) : null,
          h('span', { class: 'mini-play' }, icon('play', 14))
        ),
        h('div', { class: 'work-info' },
          h('div', { class: 'work-line1' },
            h('span', { class: 'work-code' }, w.code),
            h('span', { class: 'work-team' }, w.team)
          ),
          h('div', { class: 'work-name' }, w.work)
        ),
        h('span', { class: 'work-status' + (doneW ? ' done' : partW ? ' half' : '') },
          doneW ? icon('check', 9) : null)
      );
      workList.appendChild(item);
    }
  }

  function emptyBox(iconName, title, desc) {
    return h('div', { class: 'empty-state' }, icon(iconName, 30), h('div', { class: 'empty-title' }, title), h('div', { class: 'empty-desc' }, desc));
  }

  function selectWork(id) {
    if (state.workId === id) return;
    // 切换前先把上一件未落盘的修改立即保存
    if (state.dirty && state.pendingWorkId) { saveDebounced.cancel(); doSave(state.pendingWorkId, true); }
    if (state.video) { try { state.video.pause(); } catch (e) { /* */ } }
    state.workId = id;
    workList.querySelectorAll('.work-item').forEach(el => el.classList.toggle('active', el.dataset.id === id));
    renderMain();
  }

  /* ---------------- 主区 ---------------- */
  function currentWork() { return store.works.find(w => w.id === state.workId) || null; }

  function draftFor(work) {
    if (!state.scores[work.id]) {
      // 默认「直接打总分」；评委可切换为按标准逐维度评分
      state.scores[work.id] = { mode: 'total', total: null, tiers: {}, adjust: {}, extraDeduct: 0, dq: false, review: 0, note: '', abstain: false };
    }
    const d = state.scores[work.id];
    if (!d.mode) d.mode = (d.tiers && Object.keys(d.tiers).length) ? 'standard' : 'total';
    return d;
  }

  function renderMain() {
    clear(mainPanel);
    const work = currentWork();
    if (!work) {
      mainPanel.appendChild(emptyBox('video', '请选择左侧作品开始评分', '点击作品卡片即可载入视频与评分表'));
      renderActionBar(null);
      return;
    }
    const track = TRACK_MAP[work.track];
    const draft = draftFor(work);

    /* --- 头部 --- */
    const score = computeItemScore(draft, work.track);
    const headScore = h('div', { class: 'head-score' },
      h('div', { class: 'val ' + (score.complete ? '' : 'dim'), id: 'headScoreVal' }, score.complete ? score.total.toFixed(1) : '—'),
      h('div', { class: 'lbl' }, '当前合计 / 100')
    );

    const submissionCard = buildSubmissionCard(work);
    const memberList = h('div', { class: 'member-list' },
      h('div', { class: 'ml-row', style: { paddingTop: '6px' } },
        h('span', { class: 'muted' }, '参赛成员：'),
        ...(work.members || []).map(m => h('span', { class: 'ml-chip' }, m.name))
      )
    );
    let memberOpen = false;
    const memberToggle = h('span', { class: 'member-toggle' }, `成员 ${(work.members || []).length} 人`);
    memberToggle.addEventListener('click', () => {
      memberOpen = !memberOpen;
      memberList.classList.toggle('open', memberOpen);
      memberToggle.textContent = memberOpen ? '收起成员' : `成员 ${(work.members || []).length} 人`;
    });

    const head = h('div', { class: 'work-head' },
      h('div', { class: 'work-head-main' },
        h('div', { class: 'work-head-title' },
          h('span', { class: 'chip chip-red', style: { height: '22px', fontSize: '11px' } }, work.code),
          h('span', {}, work.team),
          h('span', { class: 'chip chip-blue' }, track.name)
        ),
        h('div', { class: 'work-head-sub' },
          h('span', {}, work.work),
          h('span', {}, '·'),
          h('span', {}, '报名人 ' + (work.submitter || '—')),
          h('span', {}, '·'),
          h('span', {}, work.durationSec ? fmtDurationCN(work.durationSec) : '时长未知'),
          work.dq ? h('span', { class: 'chip chip-red' }, '已标记取消资格') : null
        )
      ),
      headScore
    );

    /* --- 播放器 --- */
    const playerCol = h('div', {}, buildPlayer(work, track), buildPlayerMeta(work, memberToggle, memberList));

    /* --- 评分表 --- */
    const scoreCard = buildScoreCard(work, track, draft);

    mainPanel.appendChild(head);
    if (submissionCard) mainPanel.appendChild(submissionCard);
    if (isFinal) {
      const qc = buildQualityCard(work, draft);
      if (qc) mainPanel.appendChild(qc);   // 未提交作品不渲染 AI 参考
    }
    mainPanel.appendChild(h('div', { class: 'judge-grid' }, playerCol, scoreCard));
    renderActionBar(work);
  }

  /* ---------------- 决赛：整体质量等级认定（评委参考） ---------------- */
  /* 提交表单取值 → 中文标签（与提交页选项一致） */
  const SUB_LABELS = {
    dubForm: { solo: '单人独配', duo: '双人对配', group: '三人以上群配' },
    videoSource: { original: '队员原创拍摄/制作', ai: 'AI 生成画面', film: '影视剧/纪录片片段', network: '网络素材/图片', mix: '多种来源混合' },
    audioRecording: { self: '全部本人录制', partial: '部分本人录制、部分用原片音频' },
    music: { none: '无，仅人声', free: '公共版权音乐', film: '影视原声', other: '其他' }
  };
  const labelOf = (kind, v) => (SUB_LABELS[kind] && SUB_LABELS[kind][v]) || (v ? String(v) : '未填写');

  /** 作品信息卡：把队伍提交时填的内容完整展示给评委 */
  function buildSubmissionCard(work) {
    const sub = work.submission;
    if (!sub) return null;
    const row = (k, v, cls) => v
      ? h('div', { class: 'si-row' + (cls ? ' ' + cls : '') },
        h('span', { class: 'si-k' }, k),
        h('span', { class: 'si-v' }, v))
      : null;
    const para = (k, v) => v
      ? h('div', { class: 'si-block' },
        h('div', { class: 'si-k' }, k),
        h('div', { class: 'si-text' }, v))
      : null;

    const musicBase = labelOf('music', sub.music);
    const musicText = sub.musicSource
      ? (musicBase ? musicBase + '：' + sub.musicSource : sub.musicSource)
      : musicBase;
    const vsText = labelOf('videoSource', sub.videoSource) + (sub.videoSourceName ? '（' + sub.videoSourceName + '）' : '');

    return h('div', { class: 'card sub-info-card' },
      h('div', { class: 'si-head' },
        h('span', { class: 'si-title' }, '作品信息'),
        h('span', { class: 'si-sub muted' }, '队伍提交时填写')
      ),
      para('作品简介', sub.intro),
      para('创作思路', sub.createIdea),
      h('div', { class: 'si-grid' },
        row('作品名称', sub.name),
        row('配音形式', labelOf('dubForm', sub.dubForm)),
        row('视频来源', vsText),
        row('人声录制', labelOf('audioRecording', sub.audioRecording)),
        row('背景音乐', musicText),
        row('AI 生成工具', sub.aiTools),
        row('素材补充说明', sub.note),
        row('原创声明', sub.commitment ? '已勾选：作品未使用 AI 配音' : '未勾选'),
        row('提交时间', sub.submittedAt ? new Date(sub.submittedAt).toLocaleString('zh-CN') : '—'),
        row('提交次数', '第 ' + sub.submitCount + ' 次')
      )
    );
  }

  /** 六维判定表：对齐决赛统一评分标准 */
  const DIM_VERDICT_CLASS = {
    '优秀': 'dv-a', '良好': 'dv-b', '合格': 'dv-c',
    '优': 'dv-a', '良': 'dv-b', '中': 'dv-c', '待提升': 'dv-d'
  };
  function dimsBlock(ai) {
    const dims = ai && Array.isArray(ai.dims) ? ai.dims : null;
    if (!dims || !dims.length) return null;
    const total = dims.reduce((t, d) => t + (Number(d.score) || 0), 0);
    return h('div', { class: 'qc-dims' },
      h('div', { class: 'qc-dims-head' },
        h('span', { class: 'qc-dims-t' }, '按评分标准逐条判定'),
        h('span', { class: 'qc-dims-sum' }, '小计 ' + total.toFixed(1) + ' / 100')
      ),
      ...dims.map(d => h('div', { class: 'qc-dim-row' },
        h('span', { class: 'qc-dim-name' }, (d.name || d.key), h('i', {}, ' ' + (d.full || '') + '分')),
        h('span', { class: 'qc-dim-verdict ' + (DIM_VERDICT_CLASS[d.verdict] || 'dv-c') }, d.verdict || '—'),
        h('span', { class: 'qc-dim-score' }, (Number(d.score) || 0) + '/' + (d.full || '')),
        h('span', { class: 'qc-dim-reason' }, d.reason || '')
      ))
    );
  }

  /** 声学指标条：AI 听觉分析的原始数据 */
  function audioStrip(ai) {
    const a = ai && ai.audio;
    if (!a) return null;
    const items = [
      { k: '语速', v: a.syllableRate, u: ' 音节/秒' },
      { k: '停顿', v: a.pauseCount, u: ' 次 · 均 ' + a.pauseAvg + ' 秒' },
      { k: '音高', v: a.f0Median, u: ' Hz · 跨 ' + a.f0RangeSt + ' 半音' },
      { k: '声部', v: a.estVoices, u: ' 个（' + (a.voiceHz || []).join('/') + ' Hz）' },
      { k: '音量动态', v: a.dynRangeDb, u: ' dB' },
      { k: '静音占比', v: a.silenceRatio, u: ' %' }
    ].filter(x => x.v !== undefined && x.v !== null);
    return h('div', { class: 'qc-audio' },
      h('span', { class: 'qc-audio-t' }, '声音指标'),
      ...items.map(x => h('span', { class: 'qc-audio-chip' },
        h('i', {}, x.k), h('b', {}, String(x.v)), x.u))
    );
  }

  /** AI 参考：默认收起、次要样式，绝不预先影响评委打分 */
  const aiOpenSet = new Set();   // 已展开的作品 id（只影响界面，不写入任何评分数据）
  function buildQualityCard(work, draft) {
    const ai = work.aiReview || null;
    if (!ai && !work.submitted) return null;          // 未提交：不渲染

    const fb = assessQuality(work, gradeCtx(work));   // 没有 AI 结果时的兜底
    const tier = (ai && ai.tier) || fb.tier;
    const tierObj = QUALITY_TIERS.find(t => t.key === tier) || null;
    const suggested = (ai && Array.isArray(ai.suggested) && ai.suggested.length === 2)
      ? ai.suggested : (fb.suggested || [0, 0]);
    const confidence = (ai && ai.confidence) || fb.confidence;
    const basis = (ai && Array.isArray(ai.basis) && ai.basis.length)
      ? ai.basis.map(x => ({ key: '依据', value: x, note: '' }))
      : fb.basis;
    const comment = (ai && ai.comment) || '';
    const ad = draft.qualityAdopt;

    const basisEl = basis && basis.length ? h('div', { class: 'qc-basis' },
      ...basis.map(b => h('div', { class: 'qc-basis-row' },
        h('span', { class: 'qc-k' }, b.key),
        h('span', { class: 'qc-v' }, b.value)
      ))
    ) : null;

    /* 填入建议区间：必须二次确认，且只改「直接打总分」模式下的总分草稿 */
    const btnAdopt = h('button', {
      class: 'btn btn-sm btn-ghost ai-ref-btn',
      onclick: () => {
        const cur = (draft.mode || 'total') === 'total' && draft.total != null ? draft.total : null;
        const mid = Math.round(((suggested[0] + suggested[1]) / 2) * 10) / 10;
        const msg = '确定用 AI 建议区间 ' + Number(suggested[0]).toFixed(1) + '–' + Number(suggested[1]).toFixed(1) +
          ' 分（中值 ' + mid + '）覆盖你当前填写的内容吗？' +
          (cur != null ? '\n\n当前总分：' + cur + ' 分' : '') +
          '\n\nAI 仅供参考，建议先独立打分再对比。';
        if (!window.confirm(msg)) return;
        draft.qualityAdopt = true;
        draft.qualityTier = tier;
        draft.qualityRange = suggested;
        if ((draft.mode || 'total') === 'total') draft.total = mid;
        state.dirty = true;
        rerenderMain();
        toast('已按你的确认填入 ' + mid + ' 分', 'ok');
      }
    }, '填入建议区间');

    const btnIgnore = h('button', {
      class: 'btn btn-sm btn-ghost ai-ref-btn',
      onclick: () => {
        draft.qualityAdopt = false;
        delete draft.qualityTier;
        delete draft.qualityRange;
        state.dirty = true;
        rerenderMain();
        toast('已记录为「自行判断」');
      }
    }, '自行判断');

    const statusText = ad === true ? '已确认填入建议区间'
      : ad === false ? '已记录为自行判断'
        : '未处理（默认不影响你的评分）';

    const tierLine = 'AI 判断：' + (tierObj ? tierObj.label + ' · ' + tierObj.title : tier) +
      ' · 建议区间 ' + Number(suggested[0]).toFixed(1) + '–' + Number(suggested[1]).toFixed(1) +
      ' 分（置信度 ' + confidence + '）';

    const open = aiOpenSet.has(work.id);
    const body = !open ? null : h('div', { class: 'ai-ref-body' },
      h('div', { class: 'ai-ref-tier' }, tierLine),
      dimsBlock(ai),
      audioStrip(ai),
      comment ? h('div', { class: 'qc-comment' }, comment) : null,
      basisEl,
      h('div', { class: 'ai-ref-foot' },
        h('span', { class: 'muted' }, statusText),
        h('span', { class: 'ai-ref-btns' }, btnIgnore, btnAdopt)
      ),
      h('div', { class: 'ai-ref-note muted' },
        '以上均为 AI 依据声音数据与提交材料生成的参考，吐字准确度与情感到位程度需评委现场判断。' +
        '评委的分数完全由评委本人决定。'),
      ai && ai.analyzedAt ? h('div', { class: 'qc-ref' },
        'AI 声音分析于 ' + new Date(ai.analyzedAt).toLocaleString('zh-CN')) : null
    );

    const card = h('details', {
      class: 'ai-ref',
      open: open ? true : null,   // 注意：'' 会被转成 false，必须用 true
      ontoggle: (e) => {
        const isOpen = e.target.open;
        if (isOpen === aiOpenSet.has(work.id)) return;   // 初始挂载不重复渲染
        if (isOpen) aiOpenSet.add(work.id); else aiOpenSet.delete(work.id);
        rerenderMain();
      }
    },
      h('summary', { class: 'ai-ref-sum' },
        icon('info', 13),
        h('span', {}, 'AI 参考'),
        h('span', { class: 'ai-ref-sub' }, '仅供参考，不影响你的打分（点击展开）')
      ),
      body
    );
    return card;
  }

  function rerenderMain() {
    const scrollTop = mainPanel.querySelector('.score-card')?.scrollTop || 0;
    renderMain();
    const sc = mainPanel.querySelector('.score-card');
    if (sc) sc.scrollTop = scrollTop;
  }

  /* ---------------- 播放器 ---------------- */
  let playerCleanup = null;

  function buildPlayer(work, track) {
    if (playerCleanup) { try { playerCleanup(); } catch (e) { /* */ } playerCleanup = null; }
    state.video = null;

    const src = work.video && work.video.src ? work.video.src : '';
    const poster = work.video && work.video.poster ? work.video.poster : '';

    if (!src) {
      return h('div', { class: 'player-card' },
        h('div', { class: 'player-stage' },
          poster ? h('div', { class: 'player-cover', style: { backgroundImage: `url("${poster}")` } },
            h('div', { class: 'cover-missing' }, '视频尚未提交', h('br'), '等待统分员上传后即可观看评分')) : null
        )
      );
    }

    const video = h('video', {
      src, poster, preload: 'metadata', playsinline: true, controls: false,
      crossorigin: 'anonymous'
    });
    state.video = video;

    const cover = h('div', { class: 'player-cover' + (poster ? '' : ' hide'), style: poster ? { backgroundImage: `url("${poster}")` } : {} },
      h('div', { class: 'play-big' }, icon('play', 24)),
      h('div', { class: 'cover-title' }, work.team),
      h('div', { class: 'cover-sub' }, work.work)
    );

    const playBtn = h('button', { class: 'pc-btn', title: '播放 / 暂停 (空格)' }, icon('play', 17));
    const timeEl = h('span', { class: 'pc-time' }, '0:00 / --:--');
    const seek = h('input', { type: 'range', min: 0, max: 1000, value: 0, step: 1, title: '进度' });
    const speedWrap = h('div', { class: 'pc-speed' });
    const muteBtn = h('button', { class: 'pc-btn', title: '静音' }, icon('volume', 17));
    const fsBtn = h('button', { class: 'pc-btn', title: '全屏' }, icon('fullscreen', 17));

    SPEEDS.forEach(s => {
      const b = h('button', {
        class: 'speed-btn' + (s === 1 ? ' active' : ''), dataset: { speed: s },
        onclick: () => setSpeed(s)
      }, s === 1 ? '1x' : s + 'x');
      speedWrap.appendChild(b);
    });

    function setSpeed(s) {
      if (!video) return;
      video.playbackRate = s;
      speedWrap.querySelectorAll('.speed-btn').forEach(b => b.classList.toggle('active', Number(b.dataset.speed) === s));
    }

    const toggle = () => {
      if (video.paused) { video.play().catch(() => { }); } else video.pause();
    };
    playBtn.addEventListener('click', toggle);
    cover.addEventListener('click', () => { cover.classList.add('hide'); toggle(); });
    video.addEventListener('click', toggle);
    video.addEventListener('play', () => { cover.classList.add('hide'); clear(playBtn).appendChild(icon('pause', 17)); });
    video.addEventListener('pause', () => clear(playBtn).appendChild(icon('play', 17)));
    video.addEventListener('ended', () => clear(playBtn).appendChild(icon('play', 17)));
    video.addEventListener('loadedmetadata', () => {
      timeEl.textContent = '0:00 / ' + fmtDuration(video.duration);
      if (video.duration && video.duration > 0) video.playbackRate = Number(speedWrap.querySelector('.speed-btn.active').dataset.speed) || 1;
    });
    video.addEventListener('timeupdate', () => {
      if (!video.duration) return;
      seek.value = Math.round((video.currentTime / video.duration) * 1000);
      timeEl.textContent = `${fmtDuration(video.currentTime)} / ${fmtDuration(video.duration)}`;
      seek.style.background = `linear-gradient(90deg,#f53f3f ${(video.currentTime / video.duration) * 100}%,rgba(255,255,255,.18) ${(video.currentTime / video.duration) * 100}%)`;
    });
    video.addEventListener('error', () => {
      cover.classList.remove('hide');
      cover.querySelector('.cover-title') && (cover.querySelector('.cover-title').textContent = '视频加载失败');
      cover.querySelector('.cover-sub') && (cover.querySelector('.cover-sub').textContent = '请检查网络，或联系统分员');
    });
    seek.addEventListener('input', () => {
      if (video.duration) video.currentTime = (Number(seek.value) / 1000) * video.duration;
    });
    muteBtn.addEventListener('click', () => {
      video.muted = !video.muted;
      clear(muteBtn).appendChild(icon(video.muted ? 'mute' : 'volume', 17));
    });
    const card = h('div', { class: 'player-card' },
      h('div', { class: 'player-stage' }, video, cover),
      h('div', { class: 'player-controls' },
        playBtn, timeEl, seek, speedWrap, muteBtn, fsBtn
      )
    );
    fsBtn.addEventListener('click', () => {
      if (document.fullscreenElement) document.exitFullscreen();
      else if (card.requestFullscreen) card.requestFullscreen();
    });

    const onKey = e => {
      if (e.target && /input|textarea|select/i.test(e.target.tagName)) return;
      if (e.code === 'Space') { e.preventDefault(); toggle(); }
      if (e.code === 'ArrowRight') { video.currentTime = Math.min(video.duration || 0, video.currentTime + 5); }
      if (e.code === 'ArrowLeft') { video.currentTime = Math.max(0, video.currentTime - 5); }
      if (e.key === ']') setSpeed(SPEEDS[Math.min(SPEEDS.length - 1, SPEEDS.indexOf(video.playbackRate) + 1)] || 2);
      if (e.key === '[') setSpeed(SPEEDS[Math.max(0, SPEEDS.indexOf(video.playbackRate) - 1)] || 0.5);
    };
    document.addEventListener('keydown', onKey);
    playerCleanup = () => { document.removeEventListener('keydown', onKey); try { video.pause(); } catch (e) { } };
    return card;
  }

  function buildPlayerMeta(work, memberToggle, memberList) {
    return h('div', {},
      h('div', { class: 'player-meta' },
        h('div', { class: 'pm-left' },
          h('span', { class: 'pm-item' }, icon('clock', 13), work.durationSec ? fmtDuration(work.durationSec) : '--:--'),
          h('span', { class: 'pm-item' }, icon('users', 13), (work.members || []).length + ' 人'),
          h('span', { class: 'pm-item' }, icon('film', 13), '编号 ' + work.code),
          h('span', { class: 'pm-item muted' }, '支持 0.5x–2x 倍速，空格播放/暂停，←→ 快进 5 秒')
        ),
        memberToggle
      ),
      memberList
    );
  }

  /* ---------------- 评分表 ---------------- */
  function buildScoreCard(work, track, draft) {
    const isTotal = (draft.mode || 'total') === 'total';
    const card = h('div', { class: 'score-card' + (isTotal ? ' total-mode' : '') });

    const mkMode = (key, label) => {
      const b = h('button', {
        class: 'mode-btn' + ((draft.mode || 'total') === key ? ' on' : ''),
        title: key === 'total' ? '直接给一个总分（0–100）' : '按评分标准逐维度打分'
      }, label);
      b.addEventListener('click', () => {
        if ((draft.mode || 'total') === key) return;
        draft.mode = key;
        if (key === 'total' && draft.total == null) {
          // 从逐维度分推算一个初值，省得重打
          const r = computeItemScore(draft, track.id);
          if (r && r.complete && draft.tiers && Object.keys(draft.tiers).length) {
            draft.total = Math.round(r.subtotal * 10) / 10;
          }
        }
        onDraftChange(work, true);
        rerenderMain();
        toast(key === 'total' ? '已切换为「直接打总分」' : '已切换为「按标准评分」，可逐维度打分', 'ok');
      });
      return b;
    };

    const modeSwitch = h('div', { class: 'mode-switch' },
      mkMode('total', '直接打总分'),
      mkMode('standard', '按标准评分')
    );

    const head = h('div', { class: 'score-card-head' },
      h('div', { class: 'score-card-title' }, icon('sliders', 16), '评分表', h('span', { class: 'score-card-sub' }, track.name + ' · 满分 100')),
      h('div', { style: { display: 'flex', alignItems: 'center', gap: '8px' } },
        modeSwitch,
        h('button', {
          class: 'btn btn-sm', title: '打开完整评分参考细则',
          onclick: () => openRulebook('track-' + track.id)
        }, icon('bookmark', 12), '细则')
      )
    );

    /* ---- 直接打总分 ---- */
    const totalInput = h('input', {
      class: 'total-input', type: 'text', inputmode: 'decimal',
      value: (draft.total != null && draft.total !== '') ? String(draft.total) : '',
      placeholder: '—', title: '输入 0 – 100 的总分'
    });
    const totalHint = h('div', { class: 'total-hint' }, '');

    const syncTotal = () => {
      const raw = totalInput.value.trim();
      if (raw === '' || raw === '-' || raw === '+' || raw === '.') {
        draft.total = null;
      } else {
        const n = Number(raw);
        if (isFinite(n)) draft.total = clamp(n, 0, 100);
      }
      const r = computeItemScore(draft, track.id);
      const sub = r && r.totalScore != null ? r.totalScore : null;
      totalHint.textContent = sub == null
        ? '填入 0 – 100 的总分即可；下方「额外扣分」会在此基础上叠加'
        : '总分 ' + sub + ' 分' + (r.extraDeduct ? '，额外扣分 ' + r.extraDeduct + ' → 最终 ' + r.total + ' 分' : '');
      onDraftChange(work, false);
    };
    totalInput.addEventListener('input', syncTotal);
    totalInput.addEventListener('blur', () => {
      if (draft.total == null) totalInput.value = '';
      else totalInput.value = String(draft.total);
      syncTotal();
    });

    const totalBox = h('div', { class: 'total-box' },
      h('div', { class: 'total-label' }, '本作品总分'),
      h('div', { class: 'total-row' },
        totalInput,
        h('span', { class: 'total-max' }, '/ 100')
      ),
      totalHint,
      h('div', { class: 'total-scale' },
        h('span', {}, '90+ 优秀'),
        h('span', {}, '80–89 良好'),
        h('span', {}, '70–79 中等'),
        h('span', {}, '60–69 及格'),
        h('span', {}, '<60 待改进')
      )
    );
    // 初始化提示文字
    const r0 = computeItemScore(draft, track.id);
    totalHint.textContent = (r0 && r0.totalScore != null)
      ? '总分 ' + r0.totalScore + ' 分' + (r0.extraDeduct ? '，额外扣分 ' + r0.extraDeduct + ' → 最终 ' + r0.total + ' 分' : '')
      : '填入 0 – 100 的总分即可；下方「额外扣分」会在此基础上叠加';

    const list = h('div', { class: 'dim-list' });

    track.dims.forEach((dim, idx) => {
      const row = h('div', { class: 'dim-row', dataset: { key: dim.key } });
      const finalEl = h('div', { class: 'dim-final none' }, '最终 ', h('b', {}, '—'), ` /${dim.max}`);
      const tierGroup = h('div', { class: 'tier-group' });
      dim.tiers.forEach(t => {
        const b = h('button', {
          class: 'tier-btn', dataset: { tier: t.name },
          onclick: () => {
            draft.tiers[dim.key] = (draft.tiers[dim.key] === t.name) ? null : t.name;
            if (draft.tiers[dim.key] == null) delete draft.tiers[dim.key];
            refreshRow(row, dim, draft, finalEl, tierGroup);
            onDraftChange(work, false);
          }
        }, h('span', {}, t.name), h('span', { class: 'tier-base' }, String(t.base)));
        tierGroup.appendChild(b);
      });

      const adjustInput = h('input', {
        class: 'adjust-input', type: 'text', inputmode: 'decimal', value: '', placeholder: '0',
        title: '增减分（可为负）'
      });
      const minusBtn = h('button', { class: 'adjust-btn', title: '减 1 分' }, icon('minus', 12));
      const plusBtn = h('button', { class: 'adjust-btn', title: '加 1 分' }, icon('plus', 12));

      const setAdj = v => {
        const n = Math.round(v * 2) / 2;
        draft.adjust[dim.key] = n;
        adjustInput.value = n === 0 ? '' : String(n);
        refreshRow(row, dim, draft, finalEl, tierGroup);
        onDraftChange(work, false);
      };
      minusBtn.addEventListener('click', () => setAdj((Number(draft.adjust[dim.key]) || 0) - 1));
      plusBtn.addEventListener('click', () => setAdj((Number(draft.adjust[dim.key]) || 0) + 1));
      adjustInput.addEventListener('input', () => {
        const raw = adjustInput.value.trim();
        if (raw === '' || raw === '-' || raw === '+') { draft.adjust[dim.key] = 0; return; }
        const n = Number(raw);
        if (isFinite(n)) {
          draft.adjust[dim.key] = n;
          refreshRow(row, dim, draft, finalEl, tierGroup);
          onDraftChange(work, false);
        }
      });
      adjustInput.addEventListener('blur', () => {
        const n = Number(draft.adjust[dim.key]) || 0;
        adjustInput.value = n === 0 ? '' : String(n);
      });

      /* --- 自由评分输入（切换后替代定档 + 增减） --- */
      const freeInput = h('input', {
        class: 'free-input', type: 'text', inputmode: 'decimal',
        value: (draft.free && draft.free[dim.key] != null) ? String(draft.free[dim.key]) : '',
        placeholder: '0', title: `直接给分（0 – ${dim.max}）`
      });
      freeInput.addEventListener('input', () => {
        draft.free = draft.free || {};
        const raw = freeInput.value.trim();
        if (raw === '' || raw === '-' || raw === '+' || raw === '.') {
          delete draft.free[dim.key];
        } else {
          const n = Number(raw);
          if (isFinite(n)) draft.free[dim.key] = clamp(n, 0, dim.max);
        }
        refreshRow(row, dim, draft, finalEl, tierGroup);
        onDraftChange(work, false);
      });
      freeInput.addEventListener('blur', () => {
        const v = draft.free ? draft.free[dim.key] : null;
        freeInput.value = (v == null) ? '' : String(v);
      });

      const refTable = h('div', { class: 'dim-ref' },
        h('table', {}, h('tbody', {}, dim.refs.map(r => h('tr', {},
          h('td', {}, r.text),
          h('td', { class: r.delta > 0 ? 'pos' : 'neg' }, (r.delta > 0 ? '+' : '−') + Math.abs(r.delta))
        ))))
      );
      const refBtn = h('button', { class: 'dim-ref-btn', title: '查看本维度加减分参考' }, icon('info', 11), '参考', icon('chevronDown', 11));
      refBtn.addEventListener('click', () => {
        refTable.classList.toggle('open');
        refBtn.classList.toggle('open');
      });

      row.appendChild(h('div', { class: 'dim-top' },
        h('div', { class: 'dim-name-wrap' },
          h('div', { class: 'dim-name' }, h('span', {}, `${idx + 1}. ${dim.name}`), h('span', { class: 'dim-max' }, `/${dim.max}`)),
          h('div', { class: 'dim-desc' }, dim.desc)
        ),
        refBtn
      ));
      row.appendChild(h('div', { class: 'dim-body' },
        tierGroup,
        h('div', { class: 'adjust-wrap' }, minusBtn, adjustInput, plusBtn, h('span', { class: 'adjust-label' }, '增减')),
        h('div', { class: 'free-wrap' }, freeInput, h('span', { class: 'adjust-label' }, '直接给分')),
        finalEl
      ));
      row.appendChild(refTable);
      list.appendChild(row);
      refreshRow(row, dim, draft, finalEl, tierGroup);
      adjustInput.value = draft.adjust[dim.key] ? String(draft.adjust[dim.key]) : '';
    });

    card.appendChild(head);
    if (isTotal) card.appendChild(totalBox);
    card.appendChild(list);
    if (isTotal) list.classList.add('dim-list-hidden');
    card.appendChild(buildExtraBlock(work, draft));
    return card;
  }

  function refreshRow(row, dim, draft, finalEl, tierGroup) {
    // 自由评分模式：直接用输入值
    if (draft.freeMode) {
      const v = draft.free ? draft.free[dim.key] : null;
      const has = v != null && v !== '' && isFinite(Number(v));
      const val = has ? clamp(Number(v), 0, dim.max) : null;
      row.classList.toggle('free-on', true);
      row.classList.toggle('filled', has);
      finalEl.classList.toggle('none', !has);
      finalEl.innerHTML = has ? `最终 <b>${val}</b> /${dim.max}` : `最终 <b>—</b> /${dim.max}`;
      return;
    }
    row.classList.toggle('free-on', false);
    const tierName = draft.tiers[dim.key];
    const adj = Number(draft.adjust[dim.key]) || 0;
    tierGroup.querySelectorAll('.tier-btn').forEach(b => b.classList.toggle('on', b.dataset.tier === tierName));
    const r = computeDim(null, dim, tierName, adj);
    row.classList.toggle('filled', !!tierName);
    if (tierName) {
      finalEl.classList.remove('none');
      finalEl.innerHTML = `最终 <b>${r.final}</b> /${dim.max}`;
      if (adj > 0) finalEl.innerHTML += ` <span style="color:var(--green);font-size:10px">+${adj}</span>`;
      else if (adj < 0) finalEl.innerHTML += ` <span style="color:var(--primary);font-size:10px">${adj}</span>`;
    } else {
      finalEl.classList.add('none');
      finalEl.innerHTML = `最终 <b>—</b> /${dim.max}`;
    }
  }

  function buildExtraBlock(work, draft) {
    const box = h('div', { class: 'extra-block' });
    const chipWrap = h('div', { class: 'extra-chips' });
    const deductInput = h('input', {
      class: 'mini-num', type: 'text', inputmode: 'numeric', value: draft.extraDeduct ? String(draft.extraDeduct) : '',
      placeholder: '0', title: '额外扣分（负数）'
    });
    const dqSwitch = h('input', { type: 'checkbox', checked: !!draft.dq });
    const abstainSwitch = h('input', { type: 'checkbox', checked: !!draft.abstain });

    const quick = [
      { label: '无扣分', v: 0 },
      { label: '音画严重不达标', v: -10 },
      { label: '史实/导向偏差（中）', v: -15 },
      { label: '史实/导向偏差（重）', v: -20 }
    ];
    quick.forEach(q => {
      const b = h('button', { class: 'extra-chip' }, q.label, q.v !== 0 ? h('span', { class: 'v' }, String(q.v)) : null);
      b.addEventListener('click', () => {
        draft.extraDeduct = q.v;
        deductInput.value = q.v === 0 ? '' : String(q.v);
        syncChips();
        onDraftChange(work, true);
      });
      chipWrap.appendChild(b);
    });
    function syncChips() {
      chipWrap.querySelectorAll('.extra-chip').forEach((b, i) => {
        b.classList.toggle('on', Number(draft.extraDeduct) === quick[i].v);
      });
    }
    syncChips();

    deductInput.addEventListener('input', () => {
      const v = Number(deductInput.value);
      draft.extraDeduct = isFinite(v) ? Math.min(0, v) : 0;
      syncChips();
      onDraftChange(work, false);
    });
    dqSwitch.addEventListener('change', () => { draft.dq = dqSwitch.checked; onDraftChange(work, true); });
    abstainSwitch.addEventListener('change', () => { draft.abstain = abstainSwitch.checked; onDraftChange(work, true); });

    // 复核分已取消（同分排序改用「极端分歧度」），不再采集

    const noteArea = h('textarea', { placeholder: '请填写加减分理由（评分表要求每份评分表填写；填写增减分时建议说明依据）', rows: 2 });
    noteArea.value = draft.note || '';
    // 输入即写入草稿（不防抖），保存动作本身仍然防抖，避免“打完字立刻保存/切换”丢评语
    noteArea.addEventListener('input', () => {
      draft.note = noteArea.value;
      onDraftChange(work, false);
    });
    noteArea.addEventListener('blur', () => {
      draft.note = noteArea.value;
      onDraftChange(work, true);
    });
    activeNoteEl = noteArea;
    activeNoteWorkId = work.id;

    // 系统自动扣分提示（客观项，无需评委填写）
    const autoInfo = (typeof computeAutoDeduct === 'function') ? computeAutoDeduct(work) : { items: [], total: 0 };
    if (autoInfo.total < 0) {
      box.appendChild(h('div', { class: 'auto-deduct-box' },
        icon('info', 13),
        h('span', {}, h('b', {}, '系统自动扣分 ' + autoInfo.total + ' 分'), '：' + autoInfo.items.map(x => x.label).join('；') + '（所有评委统一执行，无需重复填写）')
      ));
    }
    box.appendChild(h('div', { class: 'extra-title' }, icon('alert', 13), '额外扣分', h('span', { class: 'hint' }, '以下为主观判断项；时长异常已由系统自动判定')));
    box.appendChild(chipWrap);
    box.appendChild(h('div', { class: 'extra-row' },
      h('label', { class: 'field-inline' }, '自定义扣分', deductInput, '分'),
      h('label', { class: 'switch' }, dqSwitch, h('span', { class: 'track' }), h('span', {}, '标记取消资格（DQ）')),
      h('label', { class: 'switch' }, abstainSwitch, h('span', { class: 'track' }), h('span', {}, '本人需回避该作品'))
    ));
    // 复核分已按新规则取消（同分排序改用「极端分歧度」），不再采集
    box.appendChild(h('div', { class: 'note-row' }, noteArea));
    return box;
  }

  /* ---------------- 保存 ---------------- */
  const saveDebounced = debounce(() => { if (state.pendingWorkId) doSave(state.pendingWorkId, false); }, 900);

  function onDraftChange(work, immediate) {
    state.dirty = true;
    state.pendingWorkId = work.id;
    updateActionBar();
    updateHeadScore(work);
    renderTrackBar();
    renderListProgressOnly();
    if (immediate) { saveDebounced.cancel(); doSave(work.id, false); }
    else saveDebounced();
  }

  function renderListProgressOnly() {
    // 仅更新列表中当前项状态，避免整表重绘
    const el = workList.querySelector(`.work-item[data-id="${state.workId}"]`);
    if (!el) return;
    const doneW = isDone(state.workId), partW = isPartial(state.workId);
    const status = el.querySelector('.work-status');
    status.className = 'work-status' + (doneW ? ' done' : partW ? ' half' : '');
    clear(status).appendChild(doneW ? icon('check', 9) : document.createComment('x'));
    const all = getTrackWorks();
    listHead.querySelector('.work-progress').innerHTML = `已评 <b>${all.filter(w => isDone(w.id)).length}</b> / ${all.length}`;
  }

  function updateHeadScore(work) {
    const work2 = currentWork();
    if (!work2) return;
    const s = computeItemScore(draftFor(work2), work2.track);
    const el = mainPanel.querySelector('#headScoreVal');
    if (el) {
      el.textContent = s.complete ? s.total.toFixed(1) : (s.subtotal || s.extraDeduct ? (s.subtotal + s.extraDeduct).toFixed(1) : '—');
      el.classList.toggle('dim', !s.complete);
    }
  }

  function doSave(workId, silent) {
    const work2 = store.works.find(w => w.id === workId);
    if (!work2) return;
    const draft = draftFor(work2);
    if (activeNoteEl && activeNoteWorkId === work2.id) draft.note = activeNoteEl.value;
    const clean = {};
    for (const [k, v] of Object.entries(draft)) if (k[0] !== '_') clean[k] = v;
    const saved = store.saveJudgeItem(judgeId, work2.id, clean);
    state.dirty = false;
    state.lastSaved = new Date();
    state.scores[work2.id] = saved.items[work2.id];
    updateActionBar();
    if (!silent) {
      const s = computeItemScore(draft, work2.track);
      if (!s.complete) toast('已暂存（评分尚未填完整）');
    }
  }

  /* ---------------- 底部操作条 ---------------- */
  function renderActionBar(work) {
    clear(actionBar);
    const totalEl = h('div', { class: 'action-total' },
      h('span', { class: 't-label', id: 'actionLabel' }, '合计'),
      h('span', { class: 't-val empty', id: 'actionTotal' }, '—'),
      h('span', { class: 't-max' }, '/ 100')
    );
    const msgEl = h('div', { class: 'action-msg', id: 'actionMsg' }, '');
    const prevBtn = h('button', { class: 'btn btn-prev', onclick: () => gotoAdjacent(-1) }, icon('chevronLeft', 14), h('span', { class: 'btn-txt' }, '上一件'));
    const nextBtn = h('button', { class: 'btn btn-next', onclick: () => gotoAdjacent(1) }, h('span', { class: 'btn-txt' }, '下一件'), icon('chevronRight', 14));
    const saveBtn = h('button', { class: 'btn btn-save', onclick: () => { saveDebounced.cancel(); doSave(state.workId, false); } }, h('span', { class: 'btn-txt' }, '保存'));
    const saveNextBtn = h('button', { class: 'btn btn-primary btn-savenext', onclick: () => { saveDebounced.cancel(); doSave(state.workId, true); gotoAdjacent(1); } }, h('span', { class: 'btn-txt' }, '保存并下一件'), icon('check', 14));
    actionBar.append(totalEl, msgEl,
      h('div', { class: 'action-btns' }, prevBtn, nextBtn, saveBtn, saveNextBtn));
    actionBar._totalEl = totalEl.querySelector('#actionTotal');
    actionBar._labelEl = totalEl.querySelector('#actionLabel');
    actionBar._msgEl = msgEl;
    updateActionBar();
  }

  function updateActionBar() {
    if (!actionBar._totalEl) return;
    const work = currentWork();
    if (!work) { actionBar._totalEl.textContent = '—'; return; }
    const draft = draftFor(work);
    const s = computeItemScore(draft, work.track);
    const el = actionBar._totalEl;
    const hasAny = s.subtotal > 0 || s.extraDeduct < 0 || Object.keys(draft.tiers || {}).length > 0;
    if (s.complete) {
      el.textContent = s.total.toFixed(1); el.classList.remove('empty');
      if (actionBar._labelEl) actionBar._labelEl.textContent = '合计';
    } else if (hasAny) {
      el.textContent = (s.subtotal + s.extraDeduct).toFixed(1); el.classList.remove('empty');
      if (actionBar._labelEl) actionBar._labelEl.textContent = '小计';
    } else {
      el.textContent = '—'; el.classList.add('empty');
      if (actionBar._labelEl) actionBar._labelEl.textContent = '合计';
    }
    const msg = actionBar._msgEl;
    if (state.dirty) { msg.className = 'action-msg warn'; msg.textContent = '有未保存的修改…'; }
    else if (s.abstain) { msg.className = 'action-msg'; msg.textContent = '已标记回避，该作品不计入本人评分'; }
    else if (s.complete) { msg.className = 'action-msg'; msg.textContent = '已自动保存 · ' + (state.lastSaved ? fmtTime(state.lastSaved.toISOString()) : ''); }
    else {
      const doneDims = work.track ? TRACK_MAP[work.track].dims.filter(d => draft.tiers && draft.tiers[d.key]).length : 0;
      msg.className = 'action-msg'; msg.textContent = `还需完成 ${TRACK_MAP[work.track].dims.length - doneDims} 个维度`;
    }
  }

  function gotoAdjacent(dir) {
    const list = getTrackWorks();
    if (!list.length) return;
    let idx = list.findIndex(w => w.id === state.workId);
    if (idx < 0) idx = 0;
    const next = list[Math.max(0, Math.min(list.length - 1, idx + dir))];
    if (next.id === state.workId) { toast('已经是' + (dir > 0 ? '最后' : '第一') + '一件了'); return; }
    state.filter = 'all';
    selectWork(next.id);
    renderFilter(); renderList();
    mainPanel.scrollTop = 0;
  }

  /* ---------------- 初始化 ---------------- */
  async function init() {
    // 先本地数据秒开
    const local = store.readLocal(judgeId);
    state.scores = Object.assign({}, local.items || {});
    state.loading = false;
    renderTrackBar(); renderFilter(); renderList();
    const first = getTrackWorks()[0];
    state.workId = first ? first.id : null;
    renderList(); renderMain();

    // 再从云端同步
    const merged = await store.loadJudgeScores(judgeId);
    state.scores = Object.assign({}, merged.items || {});
    renderTrackBar(); renderList(); renderMain();
  }

  // 页面隐藏时尝试保存
  window.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && state.dirty && state.pendingWorkId) { saveDebounced.cancel(); doSave(state.pendingWorkId, true); }
  });
  window.addEventListener('beforeunload', () => {
    if (state.dirty && state.pendingWorkId) { try { saveDebounced.cancel(); doSave(state.pendingWorkId, true); } catch (e) { } }
  });

  init();
}
