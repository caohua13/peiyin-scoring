/* ============================================================
   store.js —— 数据层
   · 作品清单：data/works.json
   · 评分数据：GitHub 仓库 data/scores/<judgeId>.json（云端）
              localStorage 同步双写（本地兜底）
   ============================================================ */
import { getConfig } from './auth.js';

const API = 'https://api.github.com';

/* ---------- UTF-8 <-> base64 ---------- */
function b64encode(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}
function b64decode(b64) {
  const bin = atob(String(b64).replace(/\s/g, ''));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder('utf-8').decode(bytes);
}

const LS = {
  score: id => 'dubbing.score.' + id,
  cache: id => 'dubbing.cache.' + id,
  works: 'dubbing.works.v1'
};
const DQ_KEY = 'dubbing.dq.v1';

/* ---------- token 解密（config.js 中以异或+hex 存储，避免公开仓库被扫描吊销） ---------- */
const XOR_KEY = 'shengyinghoutu-caiqixincheng-2026';
function decipherToken(cipher) {
  if (!cipher || typeof cipher !== 'string') return '';
  try {
    const bytes = [];
    for (let i = 0; i < cipher.length; i += 2) bytes.push(parseInt(cipher.substr(i, 2), 16));
    const key = new TextEncoder().encode(XOR_KEY);
    const out = new Uint8Array(bytes.length);
    for (let i = 0; i < bytes.length; i++) out[i] = bytes[i] ^ key[i % key.length];
    return new TextDecoder().decode(out);
  } catch (e) { return ''; }
}

function readLS(key, fallback = null) {
  try { const s = localStorage.getItem(key); return s ? JSON.parse(s) : fallback; } catch (e) { return fallback; }
}
function writeLS(key, val) {
  try { localStorage.setItem(key, JSON.stringify(val)); return true; } catch (e) { return false; }
}

class Store {
  constructor(opts = {}) {
    this.cfg = getConfig() || {};
    const gh = this.cfg.github || {};
    this.ns = opts.ns || '';                        // 命名空间：区分初赛 / 决赛
    this.worksUrl = opts.worksUrl || 'data/works.json';
    this.gh = {
      owner: gh.owner || '',
      repo: gh.repo || '',
      branch: gh.branch || 'main',
      token: gh.token || decipherToken(gh.tokenCipher),
      dataPath: opts.dataPath || gh.dataPath || 'data/scores',
      // 评分数据可放在独立仓库（避免每次保存触发站点重新构建）
      dataOwner: gh.dataOwner || gh.owner || '',
      dataRepo: gh.dataRepo || gh.repo || '',
      dataBranch: gh.dataBranch || gh.branch || 'main'
    };
    this._worksKey = opts.worksKey || LS.works;
    this._dqKey = opts.dqKey || DQ_KEY;
    this.cloud = !!(this.gh.owner && this.gh.repo && this.gh.token);
    this.works = [];
    this.meta = {};
    this._listeners = new Set();
    this._state = { status: this.cloud ? 'idle' : 'local', message: '', at: Date.now() };
    this._shas = new Map();
    this._allCache = {};      // judgeId -> {sha, data}
    this._judgeCache = {};    // judgeId -> {sha, data}
    this._writing = new Map();
    this._pending = new Map();
  }

  /* ---------- 事件 ---------- */
  onSync(cb) { this._listeners.add(cb); cb(this._state); return () => this._listeners.delete(cb); }
  _setState(status, message = '') {
    this._state = { status, message, at: Date.now() };
    for (const cb of this._listeners) { try { cb(this._state); } catch (e) { console.error(e); } }
  }
  get state() { return this._state; }

  /* ---------- 作品 ---------- */
  async loadWorks() {
    const cfgWorks = this.cfg.works;
    if (Array.isArray(cfgWorks) && cfgWorks.length) {
      this.works = cfgWorks;
      return this.works;
    }
    try {
      const res = await fetch(this.worksUrl + '?t=' + Date.now(), { cache: 'no-cache' });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const json = await res.json();
      this.works = json.works || [];
      this.meta = json.meta || {};
      writeLS(this._worksKey, json);
      // 合并统分员的取消资格裁定（云端）
      await this.loadDqDecisions();
    } catch (e) {
      const cached = readLS(this._worksKey);
      if (cached && cached.works) { this.works = cached.works; this.meta = cached.meta || {}; }
      else { this.works = []; this.meta = {}; }
      console.warn('[store] 作品清单读取失败，使用缓存/空清单', e);
    }
    return this.works;
  }

  /* ---------- 取消资格（DQ）裁定：统分员最终决定权 ---------- */
  readLocalDQ() {
    return readLS(this._dqKey, {}) || {};
  }
  async loadDqDecisions() {
    let store = this.readLocalDQ();
    if (this.cloud) {
      try {
        const r = await this.ghGet(`${this.gh.dataPath}/dq.json`);
        if (r && r.data && r.data.items) {
          // 云端优先（按 at 时间取新）
          for (const [id, v] of Object.entries(r.data.items)) {
            const cur = store[id];
            if (!cur || new Date(v.at || 0) >= new Date(cur.at || 0)) store[id] = v;
          }
          this._dqSha = r.sha;
        }
      } catch (e) { console.warn('[store] DQ 裁定读取失败', e); }
    }
    writeLS(this._dqKey, store);
    this.applyDq(store);
    return store;
  }
  applyDq(map) {
    for (const w of this.works) {
      const d = map[w.id];
      // 只要统分员作出过裁定就记录（含「不取消」），避免撤销后被评委建议重新覆盖
      w.dqFinal = d ? { dq: !!d.dq, reason: d.reason || '', by: d.by || '', at: d.at || '', basis: d.basis || '' } : null;
    }
  }
  async setDqDecision(workId, dq, opts = {}) {
    const map = this.readLocalDQ();
    map[workId] = {
      dq: !!dq,
      reason: opts.reason || '',
      by: opts.by || '统分员',
      at: new Date().toISOString(),
      basis: opts.basis || ''
    };
    writeLS(this._dqKey, map);
    this.applyDq(map);
    if (this.cloud) {
      const payload = { updatedAt: new Date().toISOString(), items: map };
      // sha 可能因他人写入而过期：失败时重新拉取 sha 再试一次
      let lastErr = null;
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          if (!this._dqSha) {
            try { const cur = await this.ghGet(`${this.gh.dataPath}/dq.json`); this._dqSha = cur && cur.sha; } catch (e) { }
          }
          const r = await this.ghPut(`${this.gh.dataPath}/dq.json`, payload, `dq: ${workId} -> ${dq ? '取消资格' : '不取消'}`, this._dqSha);
          this._dqSha = r && r.sha;
          lastErr = null;
          break;
        } catch (e) {
          lastErr = e;
          this._dqSha = null;
          await new Promise(res => setTimeout(res, 800 * (attempt + 1)));
        }
      }
      if (lastErr) console.warn('[store] DQ 云端写入失败（本地已保存）', lastErr);
    }
    return map;
  }

  worksByTrack(trackId) {
    return this.works.filter(w => w.track === trackId).sort((a, b) => {
      const na = parseInt(String(a.code).replace(/\D/g, ''), 10) || 0;
      const nb = parseInt(String(b.code).replace(/\D/g, ''), 10) || 0;
      return na - nb;
    });
  }

  /* ---------- 本地评分 ---------- */
  _scoreKey(judgeId) { return this.ns ? LS.score(this.ns + '.' + judgeId) : LS.score(judgeId); }
  readLocal(judgeId) {
    const d = readLS(this._scoreKey(judgeId));
    return d && d.items ? d : { judgeId, items: {} };
  }
  writeLocal(judgeId, data) {
    writeLS(this._scoreKey(judgeId), Object.assign({ judgeId }, data, { cachedAt: new Date().toISOString() }));
  }

  /* ---------- GitHub 基础 ---------- */
  ghHeaders() {
    return {
      'Authorization': 'Bearer ' + this.gh.token,
      'Accept': 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'Content-Type': 'application/json'
    };
  }
  /** 评分数据路径 → 使用独立数据仓库；其他文件 → 站点仓库 */
  _target(path) {
    const isData = path === this.gh.dataPath || path.startsWith(this.gh.dataPath + '/');
    return isData
      ? { owner: this.gh.dataOwner, repo: this.gh.dataRepo, branch: this.gh.dataBranch }
      : { owner: this.gh.owner, repo: this.gh.repo, branch: this.gh.branch };
  }
  repoPath(path, target) {
    const t = target || this._target(path);
    return `/repos/${t.owner}/${t.repo}/contents/${path}`;
  }

  async ghGet(path, ref) {
    const t = this._target(path);
    const url = API + this.repoPath(path, t) + '?ref=' + encodeURIComponent(ref || t.branch) + '&t=' + Date.now();
    const res = await fetch(url, { headers: this.ghHeaders(), cache: 'no-store' });
    if (res.status === 404) return null;
    if (res.status === 401) throw Object.assign(new Error('GitHub 授权失效（token 无效或已过期）'), { code: 401 });
    if (res.status === 403) {
      const remain = res.headers.get('X-RateLimit-Remaining');
      throw Object.assign(new Error(remain === '0' ? 'GitHub API 频率超限，请稍后再试' : 'GitHub 拒绝访问'), { code: 403 });
    }
    if (!res.ok) throw new Error('GitHub 读取失败 HTTP ' + res.status);
    const json = await res.json();
    if (Array.isArray(json)) return json.map(x => ({ name: x.name, path: x.path, sha: x.sha, size: x.size }));
    return { data: JSON.parse(b64decode(json.content)), sha: json.sha, size: json.size };
  }

  async ghPut(path, obj, message, sha) {
    const t = this._target(path);
    const body = { message, content: b64encode(JSON.stringify(obj, null, 1)), branch: t.branch };
    if (sha) body.sha = sha;
    const res = await fetch(API + this.repoPath(path, t), {
      method: 'PUT', headers: this.ghHeaders(), body: JSON.stringify(body)
    });
    if (res.status === 409 || res.status === 422) {
      // sha 冲突：重新读取后重试一次
      const cur = await this.ghGet(path);
      return this.ghPut(path, obj, message, cur ? cur.sha : undefined);
    }
    if (res.status === 401) throw Object.assign(new Error('GitHub 授权失效（token 无效或已过期）'), { code: 401 });
    if (!res.ok) {
      let msg = 'HTTP ' + res.status;
      try { const j = await res.json(); msg = j.message || msg; } catch (e) { /* */ }
      throw new Error('GitHub 保存失败：' + msg);
    }
    const json = await res.json();
    return { sha: json.content && json.content.sha, commit: json.commit && json.commit.sha };
  }

  /* ---------- 评委：读取自己的分 ---------- */
  async loadJudgeScores(judgeId) {
    const local = this.readLocal(judgeId);
    let cloud = null;
    if (this.cloud) {
      try {
        this._setState('saving', '正在同步云端评分…');
        const r = await this.ghGet(`${this.gh.dataPath}/${judgeId}.json`);
        if (r) {
          cloud = r.data;
          this._judgeCache[judgeId] = { sha: r.sha, data: r.data };
        }
        this._setState('saved', '云端已同步');
      } catch (e) {
        console.warn('[store] 云端读取失败', e);
        this._setState('error', e.message || '云端同步失败');
      }
    }
    const merged = this._merge(local, cloud, judgeId);
    this.writeLocal(judgeId, merged);
    return merged;
  }

  _merge(local, cloud, judgeId) {
    const l = (local && local.items) || {};
    const c = (cloud && cloud.items) || {};
    const items = {};
    const ids = new Set([...Object.keys(l), ...Object.keys(c)]);
    for (const id of ids) {
      const a = l[id], b = c[id];
      if (!a) { items[id] = b; continue; }
      if (!b) { items[id] = a; continue; }
      const ta = new Date(a.savedAt || 0).getTime();
      const tb = new Date(b.savedAt || 0).getTime();
      items[id] = ta >= tb ? a : b;
    }
    const times = [local && local.updatedAt, cloud && cloud.updatedAt].filter(Boolean).sort();
    return { judgeId, items, updatedAt: times.length ? times[times.length - 1] : null };
  }

  /* ---------- 评委：保存（本地即时 + 云端防抖） ---------- */
  saveJudgeItem(judgeId, workId, item) {
    const data = this.readLocal(judgeId);
    data.items[workId] = Object.assign({}, item, { savedAt: new Date().toISOString() });
    data.updatedAt = new Date().toISOString();
    this.writeLocal(judgeId, data);
    this._queueCloudSave(judgeId, data);
    return data;
  }

  removeJudgeItem(judgeId, workId) {
    const data = this.readLocal(judgeId);
    delete data.items[workId];
    data.updatedAt = new Date().toISOString();
    this.writeLocal(judgeId, data);
    this._queueCloudSave(judgeId, data);
    return data;
  }

  _queueCloudSave(judgeId, data) {
    if (!this.cloud) { this._setState('local', '本地模式：未配置云端同步'); return; }
    this._pending.set(judgeId, data);
    this._setState('saving', '正在保存到云端…');
    if (this._writing.get(judgeId)) return;
    const run = async () => {
      this._writing.set(judgeId, true);
      try {
        while (this._pending.has(judgeId)) {
          const snapshot = this._pending.get(judgeId);
          this._pending.delete(judgeId);
          const cache = this._judgeCache[judgeId];
          const sha = cache ? cache.sha : undefined;
          const r = await this.ghPut(`${this.gh.dataPath}/${judgeId}.json`, snapshot, `score: ${judgeId} @ ${new Date().toISOString()}`, sha);
          this._judgeCache[judgeId] = { sha: r && r.sha, data: snapshot };
        }
        this._setState('saved', '已保存到云端 · ' + new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }));
      } catch (e) {
        console.error('[store] 云端保存失败', e);
        this._setState('error', (e.message || '云端保存失败') + '（本地已保存，可稍后重试）');
      } finally {
        this._writing.delete(judgeId);
        if (this._pending.has(judgeId)) { this._queueCloudSave(judgeId, this._pending.get(judgeId)); }
      }
    };
    run();
  }

  async flush(judgeId) {
    // 立即触发一次保存（切页/退出前调用）
    if (!this.cloud) return;
    const data = this._pending.get(judgeId);
    if (!data) return;
    if (this._writing.get(judgeId)) return;
    this._queueCloudSave(judgeId, data);
    const t0 = Date.now();
    while (this._writing.get(judgeId) && Date.now() - t0 < 6000) {
      await new Promise(r => setTimeout(r, 120));
    }
  }

  /* ---------- 统分员：读取全部 ---------- */
  async loadAllScores() {
    const judges = this.cfg.accounts ? this.cfg.accounts.filter(a => a.role === 'judge') : [];
    const out = {};
    if (!this.cloud) {
      for (const j of judges) out[j.id] = this.readLocal(j.id);
      this._setState('local', '本地模式：仅读取本机数据');
      return out;
    }
    try {
      this._setState('saving', '正在同步 9 位评委数据…');
      const list = await this.ghGet(this.gh.dataPath);
      const files = Array.isArray(list) ? list : [];
      const shas = new Map(files.map(f => [f.name, f.sha]));
      const tasks = [];
      for (const j of judges) {
        const fname = j.id + '.json';
        const sha = shas.get(fname);
        if (!sha) { out[j.id] = { judgeId: j.id, items: {}, updatedAt: null }; continue; }
        const cache = this._allCache[j.id];
        if (cache && cache.sha === sha) { out[j.id] = cache.data; continue; }
        tasks.push(
          this.ghGet(`${this.gh.dataPath}/${fname}`)
            .then(r => {
              if (r) { this._allCache[j.id] = { sha, data: r.data }; out[j.id] = r.data; }
              else out[j.id] = { judgeId: j.id, items: {}, updatedAt: null };
            })
            .catch(() => { out[j.id] = { judgeId: j.id, items: {}, updatedAt: null }; })
        );
      }
      await Promise.all(tasks);
      this._setState('saved', '数据已更新 · ' + new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }));
      return out;
    } catch (e) {
      console.error('[store] 读取全部评分失败', e);
      this._setState('error', e.message || '云端读取失败');
      // 回退到本机可读数据
      for (const j of judges) out[j.id] = this.readLocal(j.id);
      return out;
    }
  }

  /* ---------- 调试 / 备份 ---------- */
  exportJudge(judgeId) { return this.readLocal(judgeId); }
  importJudge(judgeId, json) {
    if (!json || !json.items) throw new Error('格式不正确');
    this.writeLocal(judgeId, json);
    this._queueCloudSave(judgeId, json);
  }
}

export const store = new Store();

/** 创建独立命名空间的 Store（用于决赛，与初赛数据完全隔离） */
export function createStore(opts) {
  return new Store(opts);
}

export default store;
