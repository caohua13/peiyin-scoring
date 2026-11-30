/* ============================================================
   auth.js —— 本地账号登录（密码只存 SHA-256 哈希）
   ============================================================ */
import { DEFAULT_ACCOUNTS } from './rules.js';

const SESSION_KEY = 'dubbing.session.v1';
const HASH_CACHE = new Map();

export function getConfig() {
  return (typeof window !== 'undefined' && window.APP_CONFIG) || {};
}

export function getAccounts() {
  const cfg = getConfig();
  const accounts = cfg.accounts && cfg.accounts.length ? cfg.accounts : DEFAULT_ACCOUNTS;
  return accounts.map(a => ({ id: a.id, name: a.name, role: a.role, passwordHash: a.passwordHash || a.hash || '' }));
}

export function getJudges() {
  return getAccounts().filter(a => a.role === 'judge');
}

async function sha256Hex(text) {
  if (!HASH_CACHE.has(text)) {
    const buf = new TextEncoder().encode(text);
    const digest = await crypto.subtle.digest('SHA-256', buf);
    const hex = Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, '0')).join('');
    HASH_CACHE.set(text, hex);
  }
  return HASH_CACHE.get(text);
}

export async function login(accountId, password) {
  const account = getAccounts().find(a => a.id === accountId);
  if (!account) return { ok: false, error: '账号不存在' };
  if (!account.passwordHash) return { ok: false, error: '该账号未配置密码，请联系统分员' };
  const hash = await sha256Hex(String(password).trim());
  if (hash !== account.passwordHash.toLowerCase()) return { ok: false, error: '密码不正确，请重新输入' };
  const session = {
    accountId: account.id,
    name: account.name,
    role: account.role,
    exp: Date.now() + (Number(getConfig().sessionHours) || 48) * 3600 * 1000,
    at: new Date().toISOString()
  };
  try { localStorage.setItem(SESSION_KEY, JSON.stringify(session)); } catch (e) { /* ignore */ }
  return { ok: true, session };
}

export function current() {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const s = JSON.parse(raw);
    if (!s || !s.exp || s.exp < Date.now()) { localStorage.removeItem(SESSION_KEY); return null; }
    // 账号若被移出配置则失效
    if (!getAccounts().some(a => a.id === s.accountId)) { localStorage.removeItem(SESSION_KEY); return null; }
    return s;
  } catch (e) { return null; }
}

export function logout() {
  try { localStorage.removeItem(SESSION_KEY); } catch (e) { /* ignore */ }
}

export function requireSession(role) {
  const s = current();
  if (!s) return null;
  if (role && s.role !== role) return null;
  return s;
}

export { sha256Hex };
