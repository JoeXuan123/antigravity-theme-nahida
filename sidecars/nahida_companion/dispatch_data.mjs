/**
 * Read-only Swarm & Subagent activity aggregator for Nahida Heartflow sidecar.
 *
 * Reads (strictly read-only, path-traversal safe inside <appData>/brain/):
 *   - <appData>/brain/<coordConv>/.system_generated/swarm/members.json
 *   - <appData>/brain/<coordConv>/.system_generated/swarm/board.jsonl
 *   - <appData>/brain/<coordConv>/.system_generated/swarm/plan.json
 *   - <appData>/brain/<coordConv>/.system_generated/swarm/view.json (or narrator swarm_view/view.json)
 *   - <appData>/brain/<memberConv>/.system_generated/logs/transcript.jsonl
 *   - <appData>/brain/<memberConv>/.system_generated/messages/ (undelivered bg task stops)
 *   - Current conversation's transcript.jsonl for regular `invoke_subagent` calls
 *     (deduplicated against Swarm members) and each subagent's transcript.jsonl.
 *
 * Zero npm dependencies; cross-platform Node.js built-ins only.
 */
import { createHash } from 'node:crypto';
import {
  closeSync,
  existsSync,
  fstatSync,
  openSync,
  readFileSync,
  readSync,
  readdirSync,
  realpathSync,
  statSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, isAbsolute, join, resolve as resolvePath, sep } from 'node:path';
import { translator } from './translator.mjs';

export const ARANARA_KEYS = ['arama', 'araraka', 'arapacati', 'arabalika', 'aramani', 'arafungus'];

const ARANARA_META = {
  arama: { key: 'arama', school: '生论派', aranaraName: '兰罗摩', darshan: '生论派 · 兰罗摩', defaultRole: '协作' },
  araraka: { key: 'araraka', school: '知论派', aranaraName: '兰拉迦', darshan: '知论派 · 兰拉迦', defaultRole: '调研' },
  arapacati: { key: 'arapacati', school: '妙论派', aranaraName: '兰帕卡提', darshan: '妙论派 · 兰帕卡提', defaultRole: '巧匠' },
  arabalika: { key: 'arabalika', school: '因论派', aranaraName: '兰巴力迦', darshan: '因论派 · 兰巴力迦', defaultRole: '探路' },
  aramani: { key: 'aramani', school: '素论派', aranaraName: '兰玛尼', darshan: '素论派 · 兰玛尼', defaultRole: '工程' },
  arafungus: { key: 'arafungus', school: '巡林护卫', aranaraName: '护林小蕈兽', darshan: '巡林护卫 · 护林小蕈兽', defaultRole: '巡守' },
};

const EXACT_SWARM_IDENTITIES = {
  coordinator: { key: 'arama', school: '生论派', aranaraName: '兰罗摩', roleZh: '协调' },
  backend: { key: 'aramani', school: '素论派', aranaraName: '兰玛尼', roleZh: '后端' },
  frontend: { key: 'arapacati', school: '妙论派', aranaraName: '兰帕卡提', roleZh: '前端' },
  verifier: { key: 'aramani', school: '明论派', aranaraName: '兰伽卢', roleZh: '验收' },
  qa: { key: 'aramani', school: '明论派', aranaraName: '兰伽卢', roleZh: '验收' },
  test: { key: 'aramani', school: '明论派', aranaraName: '兰伽卢', roleZh: '验收' },
  tester: { key: 'aramani', school: '明论派', aranaraName: '兰伽卢', roleZh: '验收' },
  'aranara-art': { key: 'arapacati', school: '妙论派', aranaraName: '兰那库拉', roleZh: '美术' },
  art: { key: 'arapacati', school: '妙论派', aranaraName: '兰那库拉', roleZh: '美术' },
  artist: { key: 'arapacati', school: '妙论派', aranaraName: '兰那库拉', roleZh: '美术' },
  monitor: { key: 'arafungus', school: '巡林护卫', aranaraName: '护林小蕈兽', roleZh: '巡守' },
  narrator: { key: 'araraka', school: '知论派', aranaraName: '兰拉迦', roleZh: '记述' },
  research: { key: 'araraka', school: '知论派', aranaraName: '兰拉迦', roleZh: '调研' },
  researcher: { key: 'araraka', school: '知论派', aranaraName: '兰拉迦', roleZh: '调研' },
  audit: { key: 'araraka', school: '知论派', aranaraName: '兰拉迦', roleZh: '调研' },
  auditor: { key: 'araraka', school: '知论派', aranaraName: '兰拉迦', roleZh: '调研' },
  browser: { key: 'arabalika', school: '因论派', aranaraName: '兰巴力迦', roleZh: '探路' },
  explorer: { key: 'arabalika', school: '因论派', aranaraName: '兰巴力迦', roleZh: '探路' },
};

const EXACT_SUBAGENT_IDENTITIES = {
  'idle pose illustrator': { key: 'arapacati', school: '妙论派', aranaraName: '兰帕卡提', roleZh: '待机绘师' },
  'thinking pose illustrator': { key: 'arapacati', school: '妙论派', aranaraName: '兰帕卡提', roleZh: '思考绘师' },
  'reading pose illustrator': { key: 'arapacati', school: '妙论派', aranaraName: '兰帕卡提', roleZh: '翻书绘师' },
  'reading pose regenerator': { key: 'arapacati', school: '妙论派', aranaraName: '兰帕卡提', roleZh: '翻书重绘' },
  'tool pose illustrator': { key: 'arapacati', school: '妙论派', aranaraName: '兰帕卡提', roleZh: '道具绘师' },
  'writing pose illustrator': { key: 'arapacati', school: '妙论派', aranaraName: '兰帕卡提', roleZh: '书写绘师' },
  'delegate pose illustrator': { key: 'arapacati', school: '妙论派', aranaraName: '兰帕卡提', roleZh: '派遣绘师' },
  'heartflow silhouette artist': { key: 'arapacati', school: '妙论派', aranaraName: '兰那库拉', roleZh: '心流剪影' },
};

const ARANARA_KEY_ZH = {
  arama: '兰罗摩',
  araraka: '兰拉迦',
  arapacati: '兰帕卡提',
  arabalika: '兰巴力迦',
  aramani: '兰玛尼',
  arafungus: '护林小蕈兽',
};

const ROLE_TOKEN_ZH = {
  coordinator: '协调',
  backend: '后端',
  frontend: '前端',
  verifier: '验收',
  verify: '验收',
  qa: '验收',
  tester: '测试',
  test: '测试',
  parser: '解析',
  parse: '解析',
  planner: '规划',
  plan: '规划',
  fixer: '修复',
  fix: '修复',
  docs: '文档',
  doc: '文档',
  documentation: '文档',
  reviewer: '评审',
  review: '评审',
  security: '安全',
  coder: '编码',
  code: '编码',
  codebase: '代码',
  debugger: '调试',
  debug: '调试',
  builder: '构建',
  build: '构建',
  explorer: '探索',
  explore: '探索',
  browser: '探路',
  web: '网页',
  writer: '撰稿',
  write: '撰稿',
  writing: '书写',
  artist: '美术',
  art: '美术',
  illustrator: '绘师',
  regenerator: '重绘',
  designer: '设计',
  design: '设计',
  researcher: '调研',
  research: '调研',
  auditor: '审计',
  audit: '审计',
  analyst: '分析',
  analyzer: '分析',
  investigator: '排查',
  investigate: '排查',
  ui: '界面',
  ux: '交互',
  api: '接口',
  db: '数据库',
  database: '数据库',
  infra: '运维',
  devops: '运维',
  perf: '性能',
  performance: '性能',
  refactor: '重构',
  migration: '迁移',
  helper: '助手',
  monitor: '巡守',
  narrator: '记述',
  translator: '译者',
  idle: '待机',
  thinking: '思考',
  reading: '翻书',
  tool: '道具',
  delegate: '派遣',
  silhouette: '剪影',
  heartflow: '心流',
  image: '绘景',
  generator: '生成',
};

const STATUS_LABELS = {
  working: '忙碌中',
  waiting: '待命中',
  needs_you: '需你确认',
  done: '已完成',
  error: '异常',
  killed: '已停用',
  canceled: '已取消',
};

const STATUS_ORDER = {
  needs_you: 0,
  working: 1,
  waiting: 2,
  error: 3,
  done: 4,
  canceled: 5,
  killed: 6,
};

const ID_RE = /^[0-9a-f-]{8,}$/i;
const V1_REALM_RE = /^[A-Za-z0-9_-]{1,64}$/;
const V2_HINT_RE = /^[A-Za-z0-9_-]{1,255}$/;
const V1_ACTOR_RE = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}(?:@[A-Za-z0-9][A-Za-z0-9_.-]{0,63})?$/;
const V1_LEAF_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;

const MAIN = 'main';
const ROLE_WORKER_RE = /^(?:narrator|monitor)(?:-\d+)?$/;
const NARRATOR_RE = /^narrator(?:-(\d+))?$/;
const NAME_RUNE = /[\p{L}\p{Nd}_-]/u;
const DONE_POST_RE = /^(?:(?:@[A-Za-z0-9_#*-]+|\s)+)?\[done\](?:\s|$|[.,!?:;，。！？：；])/i;
const BACKGROUND_TASK_RE = /background task with task id: (\S+)/;
const TASKS_STOPPED_RE = /^\[Notice\] All your (?:subagents and )?background tasks have been stopped/;
const SYSTEM_MSG_TAG = '\n<SYSTEM_MESSAGE>\n';
const MESSAGE_ENVELOPE_RE = /^\[Message\] (?:timestamp=\S+ )?sender=(\S+) (?:priority=\S+ )?content=([\s\S]*)$/;
const QUOTA_RE = /RESOURCE_EXHAUSTED|quota|\b429\b|exhausted your capacity|rate.?limit/i;

const FS_META_TTL_MS = 2000;
const ROSTER_SCAN_TTL_MS = 3000;
const SNAPSHOT_TTL_MS = 250;
const VIEW_MAX_BYTES = 64 * 1024;
const BOARD_MAX_BYTES = 16 * 1024 * 1024;
const BOARD_MAX_MESSAGES = 80;
const SUBAGENT_MAX_ITEMS = 24;
const TRANSCRIPT_TAIL_BYTES = 256 * 1024;
const TRANSCRIPT_MAX_TAIL_BYTES = 1024 * 1024;
const SUBAGENT_SCAN_MAX_BYTES = 32 * 1024 * 1024;
const UNDELIVERED_MSG_MAX_BYTES = 512 * 1024;
const STEP_ERROR_SETTLE_MS = 60 * 1000;

// ---------------------------------------------------------------------------
// Path containment & appData resolution (strictly read-only under brain/)
// ---------------------------------------------------------------------------

function isQualifiedId(id) {
  if (typeof id !== 'string' || id.includes('..')) return false;
  const parts = id.split('/');
  if (parts[0] === 'v1' && parts.length === 4) {
    return V1_REALM_RE.test(parts[1]) && V1_ACTOR_RE.test(parts[2]) && V1_LEAF_RE.test(parts[3]);
  }
  if (parts[0] === 'v2' && parts.length === 5) {
    return V1_REALM_RE.test(parts[1]) && V1_ACTOR_RE.test(parts[2]) && V2_HINT_RE.test(parts[3]) && V1_LEAF_RE.test(parts[4]);
  }
  return false;
}

export function isValidBrainId(id) {
  return typeof id === 'string' && (ID_RE.test(id) || isQualifiedId(id));
}

function lruSet(map, key, val, limit) {
  map.delete(key);
  map.set(key, val);
  if (map.size > limit) map.delete(map.keys().next().value);
}

function safeReaddir(dirPath) {
  try {
    return readdirSync(dirPath);
  } catch {
    return [];
  }
}

function statOf(targetPath) {
  if (!targetPath) return { mtime: 0, size: -1, ino: 0 };
  try {
    const s = statSync(targetPath);
    return { mtime: s.mtimeMs, size: s.size, ino: s.ino };
  } catch {
    return { mtime: 0, size: -1, ino: 0 };
  }
}

function sidecarAppDataDir() {
  const raw = process.env.ANTIGRAVITY_SIDECAR_APP_DATA_DIR;
  if (!raw) return null;
  if (raw.trim() !== raw || /[\0,;]/.test(raw) || !isAbsolute(raw)) return '';
  const rest = /^[A-Za-z]:[\\/]/.test(raw) ? raw.slice(2) : raw;
  return rest.includes(':') ? '' : resolvePath(raw);
}

let appDataCache = { key: '', at: 0, dirs: [] };
export function resolveAppDataDirs() {
  const now = Date.now();
  const key = `${process.env.ANTIGRAVITY_SIDECAR_APP_DATA_DIR || ''}\0${process.env.ANTIGRAVITY_EXECUTABLE_DATA_DIR || ''}`;
  if (appDataCache.key === key && now - appDataCache.at < FS_META_TTL_MS) return appDataCache.dirs;

  let dirs = [];
  const override = sidecarAppDataDir();
  if (override !== null) {
    dirs = override && existsSync(join(override, 'brain')) ? [override] : [];
  } else if (process.env.ANTIGRAVITY_EXECUTABLE_DATA_DIR) {
    const dataDir = process.env.ANTIGRAVITY_EXECUTABLE_DATA_DIR;
    for (let d = dataDir; d !== dirname(d); d = dirname(d)) {
      if (basename(d) !== 'sidecar_data') continue;
      const appData = dirname(d);
      if (existsSync(join(appData, 'brain'))) dirs = [appData];
      break;
    }
  } else {
    const root = join(homedir(), '.gemini');
    dirs = safeReaddir(root)
      .sort()
      .map((name) => join(root, name))
      .filter((c) => existsSync(join(c, 'brain')));
  }

  if (dirs.length) appDataCache = { key, at: now, dirs };
  return dirs;
}

const brainPrefixes = new Map();
const safeBrainPaths = new Map();

function brainPrefix(appData) {
  const now = Date.now();
  const hit = brainPrefixes.get(appData);
  if (hit && now - hit.at < FS_META_TTL_MS) return hit.prefix;
  try {
    const real = realpathSync(join(appData, 'brain'));
    const prefix = real.endsWith(sep) ? real : real + sep;
    lruSet(brainPrefixes, appData, { prefix, at: now }, 64);
    return prefix;
  } catch {
    brainPrefixes.delete(appData);
    return '';
  }
}

function withinBrain(appData, targetPath, fileOnly = false) {
  const prefix = appData && targetPath ? brainPrefix(appData) : '';
  if (!prefix) return false;
  const ck = `${prefix}\0${targetPath}`;
  let s;
  try {
    s = statSync(targetPath);
  } catch {
    safeBrainPaths.delete(ck);
    return false;
  }
  const isFile = s.isFile();
  if (fileOnly && !isFile) {
    safeBrainPaths.delete(ck);
    return false;
  }
  const now = Date.now();
  const hit = safeBrainPaths.get(ck);
  if (hit && hit.dev === s.dev && hit.ino === s.ino && now - hit.at < FS_META_TTL_MS) {
    lruSet(safeBrainPaths, ck, hit, 4096);
    return true;
  }
  try {
    const real = realpathSync(targetPath);
    if (!real.startsWith(prefix)) {
      safeBrainPaths.delete(ck);
      return false;
    }
  } catch {
    safeBrainPaths.delete(ck);
    return false;
  }
  lruSet(safeBrainPaths, ck, { dev: s.dev, ino: s.ino, at: now }, 4096);
  return true;
}

function brainPath(appData, id, ...rel) {
  if (!appData || !isValidBrainId(id)) return null;
  const root = resolvePath(appData, 'brain');
  const sub = resolvePath(root, ...id.split('/'));
  const rootPrefix = root.endsWith(sep) ? root : root + sep;
  return sub.startsWith(rootPrefix) ? join(sub, ...rel) : null;
}

const okBrainFile = (appData, targetPath) => withinBrain(appData, targetPath, true);
const swarmDirOf = (appData, id) => brainPath(appData, id, '.system_generated', 'swarm');
const transcriptPathOf = (appData, id) => brainPath(appData, id, '.system_generated', 'logs', 'transcript.jsonl');
const messagesDirOf = (appData, id) => brainPath(appData, id, '.system_generated', 'messages');

// ---------------------------------------------------------------------------
// Cached file & tail readers
// ---------------------------------------------------------------------------

const fileCache = new Map();
function readBrainFile(appData, targetPath, maxBytes = Infinity) {
  if (!okBrainFile(appData, targetPath)) return { text: null, mtime: 0, size: -1, ino: 0 };
  const s = statOf(targetPath);
  if (s.size < 0) {
    fileCache.delete(targetPath);
    return { text: null, ...s };
  }
  if (s.size > maxBytes) {
    fileCache.delete(targetPath);
    return { text: null, tooLarge: true, ...s };
  }
  const key = `${s.mtime}:${s.size}:${s.ino}`;
  const hit = fileCache.get(targetPath);
  if (hit && hit.key === key) {
    lruSet(fileCache, targetPath, hit, 512);
    return { text: hit.text, ...s };
  }
  let text = null;
  try {
    text = readFileSync(targetPath, 'utf-8');
  } catch {
    return { text: null, ...s };
  }
  lruSet(fileCache, targetPath, { key, text }, 512);
  return { text, ...s };
}

function readExact(fd, length, position) {
  if (length <= 0) return Buffer.alloc(0);
  const buf = Buffer.allocUnsafe(length);
  let total = 0;
  while (total < length) {
    const n = readSync(fd, buf, total, length - total, position + total);
    if (n <= 0) return null;
    total += n;
  }
  return buf;
}

function splitNonEmptyLines(text) {
  const out = [];
  for (const line of String(text || '').split(/\r?\n/)) {
    if (line.trim()) out.push(line);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Swarm discovery (coordinator direct + 3s-cached worker scan)
// ---------------------------------------------------------------------------

const scopeCache = new Map();
function listQualifiedScopes(appData) {
  const now = Date.now();
  const hit = scopeCache.get(appData);
  if (hit && now - hit.at < FS_META_TTL_MS) return hit.scopes;
  const scopes = [];
  for (const version of ['v1', 'v2']) {
    const versionDir = join(appData, 'brain', version);
    if (!withinBrain(appData, versionDir)) continue;
    for (const realm of safeReaddir(versionDir)) {
      const realmDir = join(versionDir, realm);
      if (!V1_REALM_RE.test(realm) || !withinBrain(appData, realmDir)) continue;
      for (const actor of safeReaddir(realmDir)) {
        const actorDir = join(realmDir, actor);
        if (actor.includes('..') || !V1_ACTOR_RE.test(actor) || !withinBrain(appData, actorDir)) continue;
        if (version === 'v1') {
          scopes.push({ prefix: `v1/${realm}/${actor}`, dir: actorDir });
          continue;
        }
        for (const hint of safeReaddir(actorDir)) {
          const dir = join(actorDir, hint);
          if (V2_HINT_RE.test(hint) && withinBrain(appData, dir)) {
            scopes.push({ prefix: `v2/${realm}/${actor}/${hint}`, dir });
          }
        }
      }
    }
  }
  if (scopes.length) lruSet(scopeCache, appData, { at: now, scopes }, 64);
  else scopeCache.delete(appData);
  return scopes;
}

function listQualifiedIds(appData, matchLeaf = null) {
  const out = [];
  for (const { prefix, dir } of listQualifiedScopes(appData)) {
    for (const leaf of matchLeaf ? [matchLeaf] : safeReaddir(dir)) {
      if (V1_LEAF_RE.test(leaf)) out.push(`${prefix}/${leaf}`);
    }
  }
  return out;
}

function hasSwarmFile(appData, id, fileName) {
  return okBrainFile(appData, brainPath(appData, id, '.system_generated', 'swarm', fileName));
}

function parseRoster(text) {
  if (!text) return null;
  try {
    const r = JSON.parse(text);
    if (!r || typeof r !== 'object') return null;
    return {
      title: typeof r.title === 'string' ? r.title : '',
      members: r.members && typeof r.members === 'object' ? r.members : {},
    };
  } catch {
    return null;
  }
}

function readRosterAt(appData, id) {
  const dir = swarmDirOf(appData, id);
  const f = readBrainFile(appData, dir && join(dir, 'members.json'), VIEW_MAX_BYTES * 8);
  return { roster: parseRoster(f.text), stat: f };
}

function memberNamed(roster, conv) {
  if (!roster?.members) return null;
  for (const [name, m] of Object.entries(roster.members)) {
    if (m && typeof m === 'object' && m.conversation_id === conv) return name;
  }
  return null;
}

let swarmScanCache = { builtAt: 0, list: [] };
function listSwarmDirs() {
  const now = Date.now();
  if (now - swarmScanCache.builtAt < ROSTER_SCAN_TTL_MS) return swarmScanCache.list;
  const seen = new Set();
  const list = [];
  for (const appData of resolveAppDataDirs()) {
    const flat = safeReaddir(join(appData, 'brain')).filter((id) => ID_RE.test(id));
    for (const id of [...flat, ...listQualifiedIds(appData)]) {
      if (seen.has(id)) continue;
      if (hasSwarmFile(appData, id, 'members.json')) {
        seen.add(id);
        list.push({ appData, id });
      }
    }
  }
  swarmScanCache = { builtAt: now, list };
  return list;
}

function locateOwnSwarm(convId) {
  const dirs = resolveAppDataDirs();
  for (const appData of dirs) {
    if (hasSwarmFile(appData, convId, 'members.json')) return { appData, id: convId };
  }
  if (!ID_RE.test(convId)) return null;
  let found = null;
  for (const appData of dirs) {
    for (const qid of listQualifiedIds(appData, convId)) {
      if (!hasSwarmFile(appData, qid, 'members.json')) continue;
      if (found) return { ambiguous: true };
      found = { appData, id: qid };
    }
  }
  return found;
}

function resolveSwarmForConv(convId) {
  if (!isValidBrainId(convId)) return { appData: null, swarmId: null, memberName: null };
  const own = locateOwnSwarm(convId);
  if (own?.ambiguous) return { appData: null, swarmId: null, memberName: null };
  if (own) {
    const { roster } = readRosterAt(own.appData, own.id);
    return {
      appData: own.appData,
      swarmId: own.id,
      memberName: memberNamed(roster, own.id) || memberNamed(roster, convId) || 'coordinator',
    };
  }
  for (const { appData, id } of listSwarmDirs()) {
    const { roster } = readRosterAt(appData, id);
    const memberName = memberNamed(roster, convId);
    if (memberName) return { appData, swarmId: id, memberName };
  }
  return { appData: null, swarmId: null, memberName: null };
}

function locateBrainAppData(convId) {
  if (!isValidBrainId(convId)) return null;
  for (const appData of resolveAppDataDirs()) {
    if (okBrainFile(appData, transcriptPathOf(appData, convId))) return appData;
    const dir = brainPath(appData, convId);
    if (dir && withinBrain(appData, dir)) return appData;
  }
  return null;
}

function hasLocalConversation(appData, convId) {
  if (!convId || !isValidBrainId(convId)) return false;
  if (appData) {
    const dir = brainPath(appData, convId);
    if (dir && withinBrain(appData, dir)) return true;
  }
  for (const d of resolveAppDataDirs()) {
    const dir = brainPath(d, convId);
    if (dir && withinBrain(d, dir)) return true;
  }
  return false;
}

// ---------------------------------------------------------------------------
// Roles, mentions, Aranara & Sumeru Darshan semantic assignment
// ---------------------------------------------------------------------------

function roleOf(name, m) {
  const r = typeof m?.role === 'string' ? m.role : '';
  if (r && r !== 'worker') return r;
  const match = /^(narrator|monitor)(?:-\d+)?$/.exec(String(name ?? ''));
  return match ? match[1] : r || 'worker';
}

function isRoleWorker(name, m) {
  const r = roleOf(name, m);
  return Boolean((r && r !== 'worker' && r !== 'coordinator') || ROLE_WORKER_RE.test(String(name ?? '')));
}

function narratorRank(name, m) {
  if (roleOf(name, m) !== 'narrator') return -1;
  const match = NARRATOR_RE.exec(name) || /-(\d+)$/.exec(name);
  return match?.[1] ? Number(match[1]) : 1;
}

function pickNarrator(roster) {
  let live = null;
  let dead = null;
  for (const [name, m] of Object.entries(roster?.members || {})) {
    if (!m || typeof m !== 'object') continue;
    const rank = narratorRank(name, m);
    if (rank < 0) continue;
    if (m.killed) {
      if (!dead || rank > dead.rank) dead = { name, rank };
    } else if (!live || rank > live.rank) {
      live = { name, rank };
    }
  }
  return (live || dead)?.name || null;
}

function namedToken(lowerText, lowerName) {
  if (!lowerName) return false;
  for (let i = lowerText.indexOf('@'); i >= 0; i = lowerText.indexOf('@', i + 1)) {
    if (i > 0) {
      const before = [...lowerText.slice(Math.max(0, i - 2), i)].pop();
      if (NAME_RUNE.test(before)) continue;
    }
    if (!lowerText.startsWith(lowerName, i + 1)) continue;
    const j = i + 1 + lowerName.length;
    if (j >= lowerText.length) return true;
    if (!NAME_RUNE.test(String.fromCodePoint(lowerText.codePointAt(j)))) return true;
  }
  return false;
}

function namedMention(lowerText, lowerName) {
  if (namedToken(lowerText, lowerName)) return true;
  const m = lowerName.match(/^(.+)-\d+$/);
  return m ? namedToken(lowerText, m[1]) : false;
}

function stripCodeSpans(text) {
  return String(text || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/(``+)(?:(?!\1)[\s\S])*?\1/g, ' ')
    .replace(/`(?:\\.|[^`\\\n])*`/g, ' ');
}

function mentionsOf(text, names) {
  const lower = stripCodeSpans(text).toLowerCase();
  return {
    mentions: names.filter((n) => namedMention(lower, String(n).toLowerCase())),
    all: namedMention(lower, 'all'),
  };
}

export function classifyAranara({ name = '', role = '', typeName = '', isCoordinator = false, isSystem = false } = {}) {
  const lowerType = String(typeName || '').toLowerCase().trim();
  const combined = `${name} ${role} ${typeName}`.toLowerCase();

  if (role === 'narrator' || /^narrator(?:-\d+)?$/i.test(String(name || '').trim())) {
    return ARANARA_META.araraka;
  }
  if (isSystem || /\b(monitor|watcher|guard|patrol|helper)\b|monitor-|巡林|护卫|小蕈兽/.test(combined)) {
    return ARANARA_META.arafungus;
  }
  if (isCoordinator || role === 'coordinator') {
    return ARANARA_META.arama;
  }

  // Exact subagent TypeName takes top precedence so e.g. "Reading Pose Illustrator" (image-generator) maps to arapacati
  if (lowerType === 'browser') return ARANARA_META.arabalika;
  if (lowerType === 'image-generator') return ARANARA_META.arapacati;
  if (lowerType === 'research') return ARANARA_META.araraka;

  // Semantic role/name matching
  if (/art|image|illustrat|draw|paint|design|visual|ui\b|ux\b|frontend|front-end|css|svg|sprite|icon|theme|canvas|画|绘|图|美|前端|设计/.test(combined)) {
    return ARANARA_META.arapacati;
  }
  if (/browser|web|crawl|scrape|page|site|url|explor|compass|网页|浏览|探索/.test(combined)) {
    return ARANARA_META.arabalika;
  }
  if (/research|audit|search|survey|analy|doc|review|spec|investigat|plan|scholar|调研|分析|检索|审计|文档|学者/.test(combined)) {
    return ARANARA_META.araraka;
  }
  if (/code|backend|back-end|api|server|db|data|test|verif|qa\b|build|fix|debug|script|dev|eng|parse|hook|impl|infra|代码|后端|开发|调试|测试|验证|工程/.test(combined)) {
    return ARANARA_META.aramani;
  }
  return ARANARA_META.arama;
}

function normalizeGenericRoleZh(rawName, fallbackRole) {
  const trimmed = String(rawName || '').trim();
  if (!trimmed) return fallbackRole;
  // Already contains Chinese characters: keep concise Chinese label directly
  if (/[\u4E00-\u9FFF]/.test(trimmed)) {
    const cleanZh = trimmed.replace(/[·•|()\[\]{}]+/g, ' ').trim();
    return cleanZh.length > 8 ? cleanZh.slice(0, 8) : cleanZh;
  }
  // Split camelCase, hyphens, underscores, slashes, spaces
  const tokens = trimmed
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);

  const matched = [];
  for (const tok of tokens) {
    const zh = ROLE_TOKEN_ZH[tok];
    if (zh && !matched.includes(zh)) {
      matched.push(zh);
      if (matched.length >= 2) break;
    }
  }
  if (matched.length) {
    const joined = matched.join('');
    return joined.length <= 6 ? joined : matched[0];
  }
  return fallbackRole;
}

export function localizeAgentIdentity({ name = '', role = '', typeName = '', isCoordinator = false, isSystem = false } = {}) {
  const raw = String(name || role || typeName || '').trim();
  const rawLower = raw.toLowerCase();

  // Check numbered copy suffix like "backend-2" or "research-1"
  const numMatch = /^(.+?)-(\d+)$/.exec(raw);
  const baseRaw = numMatch ? numMatch[1] : raw;
  const baseLower = baseRaw.toLowerCase();
  const numSuffix = numMatch ? numMatch[2] : '';

  const build = ({ key, school, aranaraName, roleZh }) => ({
    key,
    school,
    aranaraName,
    darshan: `${school} · ${aranaraName}`,
    roleZh: `${roleZh}${numSuffix}`,
    displayName: `${aranaraName} · ${roleZh}${numSuffix}`,
  });

  // 1. Coordinator / explicit known swarm & role names
  if (isCoordinator || role === 'coordinator' || baseLower === 'coordinator') {
    return build(EXACT_SWARM_IDENTITIES.coordinator);
  }
  if (role === 'monitor' || baseLower === 'monitor') {
    return build(EXACT_SWARM_IDENTITIES.monitor);
  }
  if (role === 'narrator' || baseLower === 'narrator') {
    return build(EXACT_SWARM_IDENTITIES.narrator);
  }
  if (Object.hasOwn(EXACT_SWARM_IDENTITIES, baseLower)) {
    return build(EXACT_SWARM_IDENTITIES[baseLower]);
  }

  // 2. Exact regular invoke_subagent roles
  if (Object.hasOwn(EXACT_SUBAGENT_IDENTITIES, rawLower)) {
    return build(EXACT_SUBAGENT_IDENTITIES[rawLower]);
  }

  // 3. "<Aranara> Aranara Illustrator/Artist" -> "<对应兰纳罗> · 绘师"
  const aranaraIllust = /^(arama|araraka|arapacati|arabalika|aramani|arafungus)\s+aranara\s+(illustrator|artist|painter|designer)$/i.exec(raw);
  if (aranaraIllust) {
    const aKey = aranaraIllust[1].toLowerCase();
    const aName = ARANARA_KEY_ZH[aKey] || '兰帕卡提';
    return {
      key: aKey,
      school: '妙论派',
      aranaraName: aName,
      darshan: `妙论派 · ${aName}`,
      roleZh: '绘师',
      displayName: `${aName} · 绘师`,
    };
  }

  // 4. Smart generic fallback preserving distinct lore names for verifier/art
  const baseMeta = classifyAranara({ name: baseRaw, role, typeName, isCoordinator, isSystem });
  let school = baseMeta.school;
  let aranaraName = baseMeta.aranaraName;

  if (/\b(verif|qa|test)\w*/i.test(`${baseRaw} ${role}`)) {
    school = '明论派';
    aranaraName = '兰伽卢';
  } else if (/\b(art|artist|silhouette)\w*/i.test(`${baseRaw} ${role}`) && baseMeta.key === 'arapacati') {
    aranaraName = '兰那库拉';
  }

  const roleZh = normalizeGenericRoleZh(baseRaw, baseMeta.defaultRole);
  return build({ key: baseMeta.key, school, aranaraName, roleZh });
}

// ---------------------------------------------------------------------------
// Text / timestamp / tool activity formatting
// ---------------------------------------------------------------------------

function unquote(v) {
  if (typeof v !== 'string') return v == null ? '' : String(v);
  const s = v.trim();
  if (s.length >= 2 && s.startsWith('"') && s.endsWith('"')) {
    try {
      return String(JSON.parse(s));
    } catch {
      return s.slice(1, -1);
    }
  }
  return s;
}

function oneLine(s, maxLen = 96) {
  const out = String(s || '')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
  return out.length > maxLen ? `${out.slice(0, maxLen - 1).trimEnd()}…` : out;
}

function parseIsoMs(s) {
  if (!s) return 0;
  const ms = Date.parse(String(s));
  return Number.isFinite(ms) ? ms : 0;
}

function boardTimeMs(t) {
  if (!t) return 0;
  const ms = Date.parse(String(t).replace(' ', 'T'));
  return Number.isFinite(ms) ? ms : 0;
}

function describeToolCallZh(tc) {
  const rawName = String(tc?.name || '').trim();
  if (!rawName) return { text: '', toolName: '' };
  const args = tc.args && typeof tc.args === 'object' ? tc.args : {};
  let name = rawName;
  if (name === 'call_mcp_tool') {
    const inner = unquote(args.ToolName || args.toolName);
    if (inner) name = inner;
  }

  if (name === 'swarm_wait') return { text: '等待留言板消息', toolName: name };
  if (name === 'read_board') return { text: '查阅留言板动态', toolName: name };
  if (name === 'post_message') return { text: '在留言板汇报进展', toolName: name };
  if (name === 'send_message') return { text: '回报任务结果', toolName: name };
  if (name === 'update_focus') {
    const focus = unquote(args.focus);
    return { text: focus ? oneLine(focus, 80) : '整理当前思路', toolName: name };
  }

  const filePath = unquote(args.Path || args.AbsolutePath || args.TargetFile);
  if (filePath) {
    const file = basename(filePath);
    if (name === 'read_file' || name === 'view_file') return { text: `查阅 ${file}`, toolName: name };
    if (name === 'write_file' || name === 'write_to_file') return { text: `编写 ${file}`, toolName: name };
    if (name === 'edit_file' || name === 'replace_file_content' || name === 'multi_replace_file_content') {
      return { text: `编辑 ${file}`, toolName: name };
    }
  }

  if (name === 'generate_image') {
    const imgName = unquote(args.ImageName || args.imageName);
    return { text: imgName ? oneLine(`绘制图像 · ${imgName}`, 80) : '绘制图像中', toolName: name };
  }
  if (name === 'invoke_subagent') {
    const role = unquote(args.Role || args.role || args.TypeName || args.typeName);
    return { text: role ? oneLine(`派遣子代理 · ${role}`, 80) : '派遣子代理中', toolName: name };
  }
  if (name === 'swarm') {
    const act = unquote(args.action);
    const target = unquote(args.name);
    if (act === 'add') return { text: oneLine(`召集成员 · ${target || '新成员'}`, 80), toolName: name };
    if (act === 'kill') return { text: oneLine(`收队成员 · ${target}`, 80), toolName: name };
    if (act) return { text: oneLine(`协调蜂群 · ${act}${target ? ' ' + target : ''}`, 80), toolName: name };
    return { text: '协调蜂群中', toolName: name };
  }
  if (name === 'code_search' || name === 'grep_search') {
    const q = unquote(args.Query || args.query);
    return { text: q ? oneLine(`检索 · ${q}`, 80) : '检索代码中', toolName: name };
  }
  if (name === 'search_web') {
    const q = unquote(args.query || args.Query);
    return { text: q ? oneLine(`搜索 · ${q}`, 80) : '搜索资料中', toolName: name };
  }
  if (name === 'find_by_name' || name === 'list_dir') {
    return { text: '浏览项目文件', toolName: name };
  }
  if (name === 'schedule') {
    return { text: '设定巡检定时', toolName: name };
  }
  if (name === 'manage_task') {
    return { text: '管理后台任务', toolName: name };
  }

  const summary = unquote(args.toolSummary) || unquote(args.toolAction);
  if (summary) {
    return {
      text: name === 'run_command' ? oneLine(`执行 · ${summary}`, 80) : oneLine(summary, 80),
      toolName: name,
    };
  }
  if (name === 'run_command') return { text: '运行终端命令', toolName: name };
  return { text: oneLine(`调用 ${name}`, 80), toolName: name };
}

function thinkingHeading(thinking) {
  if (typeof thinking !== 'string') return '';
  const hs = [...thinking.matchAll(/(?:^|\n)\s*\*\*([^*\n]{3,96})\*\*\s*(?=\n|$)/g)];
  if (hs.length) return oneLine(hs[hs.length - 1][1], 88);
  const firstSentence = thinking.trim().split(/\n+/)[0] || '';
  return firstSentence.length >= 6 ? oneLine(firstSentence, 84) : '';
}

function cleanDoneSummary(text) {
  const stripped = String(text || '')
    .replace(/^(?:(?:@[A-Za-z0-9_#*-]+|\s)+)/, '')
    .replace(/^\[done\]\s*/i, '')
    .trim();
  const firstLine = stripped.split(/\r?\n/).find((l) => l.trim()) || stripped;
  return oneLine(firstLine, 92);
}

// ---------------------------------------------------------------------------
// Transcript tail summarization (matching swarm_board rules)
// ---------------------------------------------------------------------------

function isUiOnlySystemMessage(step) {
  return (
    step.type === 'SYSTEM_MESSAGE' &&
    step.source === 'SYSTEM_SDK' &&
    step.status === 'DONE' &&
    !step.error &&
    (step.content === undefined || step.content === null || step.content === '') &&
    (!Array.isArray(step.media) || step.media.length === 0)
  );
}

function stopFromMessage(sender, content) {
  return {
    all: sender === 'system' && TASKS_STOPPED_RE.test(content),
    taskId: sender && content.startsWith(`Task id "${sender}" `) ? sender : '',
  };
}

function stopFromSystemStep(stepContent) {
  let body = String(stepContent || '');
  if (body.startsWith('The following is a <SYSTEM_MESSAGE>')) {
    const tag = body.indexOf(SYSTEM_MSG_TAG);
    if (tag >= 0) body = body.slice(tag + SYSTEM_MSG_TAG.length);
  }
  const m = MESSAGE_ENVELOPE_RE.exec(body);
  return m ? stopFromMessage(m[1], m[2]) : null;
}

function turnEnded(lines) {
  const results = [];
  for (let i = lines.length - 1; i >= 0; i--) {
    let step;
    try {
      step = JSON.parse(lines[i]);
    } catch {
      return false;
    }
    if (!step || typeof step !== 'object') return false;
    if (isUiOnlySystemMessage(step)) continue;
    if (step.type === 'GENERIC') {
      results.unshift(step);
      continue;
    }
    if (step.type !== 'PLANNER_RESPONSE') return false;
    const calls = Array.isArray(step.tool_calls) ? step.tool_calls : [];
    if (calls.length === 0) return results.length === 0;
    const wait = calls.findIndex((c) => c?.name === 'swarm_wait');
    return wait >= 0 && results.length >= calls.length && results[wait].status === 'DONE';
  }
  return false;
}

function backgroundCommands(lines) {
  if (!lines.some((line) => BACKGROUND_TASK_RE.test(line))) return [];
  const running = new Map();
  let calls = [];
  let plannerIndex = NaN;
  let results = 0;
  for (const line of lines) {
    let step;
    try {
      step = JSON.parse(line);
    } catch {
      continue;
    }
    if (!step || typeof step !== 'object') continue;
    const content = typeof step.content === 'string' ? step.content : '';
    if (step.type === 'PLANNER_RESPONSE') {
      calls = Array.isArray(step.tool_calls) ? step.tool_calls : [];
      plannerIndex = step.step_index;
      results = 0;
    } else if (step.type === 'GENERIC') {
      const byIndex = Number.isInteger(step.step_index) && Number.isInteger(plannerIndex);
      const call = calls[byIndex ? step.step_index - plannerIndex - 1 : results];
      results++;
      if (call?.name === 'manage_task' && step.status === 'DONE' && unquote(call.args?.Action) === 'kill') {
        const killed = unquote(call.args?.TaskId);
        for (const id of running.keys()) {
          if (id === killed || id.endsWith(`/${killed}`)) running.delete(id);
        }
      }
      const id = step.status === 'RUNNING' ? BACKGROUND_TASK_RE.exec(content)?.[1] : '';
      if (id && call?.name === 'run_command' && unquote(call.args?.IsDaemon) !== 'true') {
        running.set(id, describeToolCallZh(call));
      }
    } else if (step.type === 'SYSTEM_MESSAGE') {
      const stop = stopFromSystemStep(content);
      if (stop?.all) running.clear();
      if (stop?.taskId) running.delete(stop.taskId);
    }
  }
  return [...running.entries()];
}

function finalReply(lines) {
  for (let i = lines.length - 1; i >= 0; i--) {
    let step;
    try {
      step = JSON.parse(lines[i]);
    } catch {
      return null;
    }
    if (!step || typeof step !== 'object') return null;
    if (isUiOnlySystemMessage(step)) continue;
    const calls = Array.isArray(step.tool_calls) ? step.tool_calls : [];
    return step.type === 'PLANNER_RESPONSE' && calls.length === 0 ? String(step.content || '') : null;
  }
  return null;
}

function replyQuestion(text) {
  const plain = String(text || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/^[ \t]*<details\b[\s\S]*?<\/details>/gim, ' ')
    .replace(/^[ \t]*>.*$/gm, ' ')
    .replace(/^[ \t]*\|.*\|[ \t]*$/gm, ' ')
    .replace(/^[ \t]*#{1,6}\s+.*$/gm, ' ')
    .replace(/`([^`\n]*)`/g, (_, s) => s.replace(/\?/g, ''))
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/"[^"\n]*"|“[^”\n]*”/g, ' ')
    .replace(/(^|[\s(])'([^'\n]*)'(?=[\s.,;:!?)]|$)/g, (_, pre, s) => `${pre}'${s.replace(/\?/g, '')}'`)
    .replace(/\*\*|__/g, '');
  const qs = plain
    .split(/\n+|(?<=[.!?。！？])\s+/)
    .map((x) => x.replace(/^[\s*-]+/, '').trim())
    .filter((x) => /[?？]$/.test(x) && x.length > 3);
  return qs.length ? oneLine(qs[qs.length - 1], 140) : '';
}

function summarizeTranscriptLines(lines, totalLines, mtime, isPartial = false) {
  let steps = totalLines;
  let activity = '';
  let activityKind = '';
  let toolName = '';
  let last = null;
  let sawStepIndex = false;
  let bounded = !isPartial;
  let lastCreatedAt = 0;

  for (let i = lines.length - 1; i >= 0; i--) {
    let step;
    try {
      step = JSON.parse(lines[i]);
    } catch {
      continue;
    }
    if (!step || typeof step !== 'object') continue;
    if (!sawStepIndex && Number.isFinite(step.step_index) && step.step_index >= 0) {
      steps = Math.max(steps, Math.floor(step.step_index) + 1 + (lines.length - 1 - i));
      sawStepIndex = true;
    }
    if (isUiOnlySystemMessage(step)) continue;
    if (!last) {
      lastCreatedAt = parseIsoMs(step.created_at);
      last = {
        type: String(step.type || ''),
        status: String(step.status || ''),
        error: typeof step.error === 'string' ? oneLine(step.error, 200) : '',
      };
    }
    if (step.type === 'USER_INPUT') {
      bounded = true;
      break;
    }
    if (step.type !== 'PLANNER_RESPONSE') continue;
    const calls = Array.isArray(step.tool_calls) ? step.tool_calls : [];
    if (calls.some((tc) => tc?.name === 'swarm_wait')) {
      bounded = true;
      break;
    }
    const described = calls
      .map((tc) => describeToolCallZh(tc))
      .filter((d) => d.text)
      .pop();
    const heading = thinkingHeading(step.thinking);
    if (described) {
      activity = described.text;
      toolName = described.toolName;
      activityKind = 'tool';
    } else if (heading) {
      activity = heading;
      activityKind = 'thinking';
    } else {
      continue;
    }
    bounded = true;
    break;
  }

  if (!bounded) return null;
  const ended = turnEnded(lines);
  const reply = finalReply(lines);
  const replied = reply !== null;
  const replyAsk = replied ? replyQuestion(reply) : '';
  const finalSummary = replied ? oneLine(reply.split(/\r?\n/).find((l) => l.trim()) || reply, 96) : '';
  const bgCommands = ended && !replyAsk ? backgroundCommands(lines) : [];
  return {
    steps,
    activity,
    activityKind,
    toolName,
    last,
    idle: ended,
    replied,
    replyAsk,
    finalSummary,
    mtime: Math.max(mtime, lastCreatedAt),
    bgCommands,
  };
}

const undeliveredMsgCache = new Map();
function readUndeliveredStop(appData, targetPath) {
  if (!okBrainFile(appData, targetPath)) {
    undeliveredMsgCache.delete(targetPath);
    return null;
  }
  const s = statOf(targetPath);
  if (s.size < 0 || s.size > UNDELIVERED_MSG_MAX_BYTES) {
    undeliveredMsgCache.delete(targetPath);
    return null;
  }
  const key = `${s.mtime}:${s.size}:${s.ino}`;
  const hit = undeliveredMsgCache.get(targetPath);
  if (hit && hit.key === key) return hit;
  try {
    const msg = JSON.parse(readFileSync(targetPath, 'utf-8'));
    if (!msg || typeof msg !== 'object') return null;
    const entry = {
      key,
      ...stopFromMessage(typeof msg.sender === 'string' ? msg.sender : '', typeof msg.content === 'string' ? msg.content : ''),
    };
    lruSet(undeliveredMsgCache, targetPath, entry, 256);
    return entry;
  } catch {
    undeliveredMsgCache.delete(targetPath);
    return null;
  }
}

function activeBackgroundCommands(appData, convId, commands) {
  const dir = messagesDirOf(appData, convId);
  const undelivered = dir && join(dir, 'undelivered');
  if (!undelivered || !withinBrain(appData, undelivered)) return commands;
  const ids = safeReaddir(undelivered);
  if (!ids.length) return commands;
  const active = new Set(commands.map(([taskId]) => taskId));
  for (const id of ids) {
    if (!id || id.startsWith('.') || id.includes('/') || id.includes('\\')) continue;
    const stop = readUndeliveredStop(appData, join(dir, `${id}.json`));
    if (!stop) continue;
    if (stop.all) return [];
    if (stop.taskId && active.delete(stop.taskId) && !active.size) return [];
  }
  return active.size === commands.length ? commands : commands.filter(([taskId]) => active.has(taskId));
}

const transcriptSummaryCache = new Map();
function summarizeTranscript(appData, convId) {
  const targetPath = transcriptPathOf(appData, convId);
  if (!okBrainFile(appData, targetPath)) return null;
  const s = statOf(targetPath);
  if (s.size < 0) {
    transcriptSummaryCache.delete(targetPath);
    return null;
  }
  const key = `${s.mtime}:${s.size}:${s.ino}`;
  const hit = transcriptSummaryCache.get(targetPath);
  let base = hit && hit.key === key ? hit.summary : null;

  if (!base) {
    let fd = -1;
    try {
      fd = openSync(targetPath, 'r');
      const fs = fstatSync(fd);
      if (fs.size > TRANSCRIPT_TAIL_BYTES) {
        for (let win = TRANSCRIPT_TAIL_BYTES; win < fs.size && win <= TRANSCRIPT_MAX_TAIL_BYTES; win *= 2) {
          const buf = readExact(fd, win, fs.size - win);
          if (!buf) break;
          const firstNl = buf.indexOf(0x0a);
          if (firstNl < 0) continue;
          const lines = splitNonEmptyLines(buf.subarray(firstNl + 1).toString('utf-8'));
          if (!lines.length) continue;
          const summary = summarizeTranscriptLines(lines, lines.length, fs.mtimeMs, true);
          if (summary) {
            base = summary;
            break;
          }
        }
      }
      if (!base) {
        const readLen = Math.min(fs.size, TRANSCRIPT_MAX_TAIL_BYTES);
        const startPos = fs.size - readLen;
        const buf = readExact(fd, readLen, startPos);
        if (buf) {
          let text = buf.toString('utf-8');
          if (startPos > 0) {
            const firstNl = text.indexOf('\n');
            if (firstNl >= 0) text = text.slice(firstNl + 1);
          }
          const lines = splitNonEmptyLines(text);
          base = summarizeTranscriptLines(lines, lines.length, fs.mtimeMs, false);
        }
      }
    } catch {
      base = null;
    } finally {
      if (fd >= 0) {
        try {
          closeSync(fd);
        } catch {}
      }
    }
    if (base) lruSet(transcriptSummaryCache, targetPath, { key, summary: base }, 512);
  }

  if (!base) return null;
  if (!base.bgCommands?.length) return base;
  const commands = activeBackgroundCommands(appData, convId, base.bgCommands);
  if (!commands.length) return base;
  const latestBg = commands[commands.length - 1][1];
  return {
    ...base,
    idle: false,
    background: true,
    activity: latestBg.text || base.activity,
    toolName: latestBg.toolName || base.toolName,
    activityKind: 'tool',
  };
}

function stepFailure(tr, now) {
  const last = tr?.last;
  if (!last) return null;
  const modelError = last.type === 'ERROR_MESSAGE';
  const settledToolError = last.status === 'ERROR' && now - (tr.mtime || 0) >= STEP_ERROR_SETTLE_MS;
  if (!modelError && !settledToolError) return null;
  const text = last.error || (modelError ? '模型调用出错' : '工具步骤执行失败');
  return { kind: QUOTA_RE.test(text) ? 'quota' : 'error', text };
}

// ---------------------------------------------------------------------------
// Board, Plan & View parsing
// ---------------------------------------------------------------------------

const boardCache = new Map();
function readBoardMessages(appData, swarmId) {
  const dir = swarmDirOf(appData, swarmId);
  const targetPath = dir && join(dir, 'board.jsonl');
  if (!okBrainFile(appData, targetPath)) return { msgs: [], statKey: '0:-1:0' };
  const s = statOf(targetPath);
  if (s.size < 0 || s.size > BOARD_MAX_BYTES) return { msgs: [], statKey: `${s.mtime}:${s.size}:${s.ino}` };
  const key = `${s.mtime}:${s.size}:${s.ino}`;
  const hit = boardCache.get(targetPath);
  if (hit && hit.key === key) return { msgs: hit.msgs, statKey: key };

  let text = '';
  try {
    text = readFileSync(targetPath, 'utf-8');
  } catch {
    return { msgs: [], statKey: key };
  }
  const msgs = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    try {
      const m = JSON.parse(line);
      if (m && typeof m === 'object') msgs.push(m);
    } catch {
      // ignore torn line
    }
  }
  lruSet(boardCache, targetPath, { key, msgs }, 64);
  return { msgs, statKey: key };
}

function readPlanJson(appData, swarmId) {
  const dir = swarmDirOf(appData, swarmId);
  const f = readBrainFile(appData, dir && join(dir, 'plan.json'), VIEW_MAX_BYTES);
  const statKey = `${f.mtime}:${f.size}:${f.ino}`;
  if (!f.text) return { plan: null, statKey };
  try {
    const v = JSON.parse(f.text);
    return { plan: v && typeof v === 'object' && !Array.isArray(v) ? v : null, statKey };
  } catch {
    return { plan: null, statKey };
  }
}

function readViewJson(appData, swarmId, narratorConvId) {
  const dir = swarmDirOf(appData, swarmId);
  let f = readBrainFile(appData, dir && join(dir, 'view.json'), VIEW_MAX_BYTES);
  if (f.size < 0 && isValidBrainId(narratorConvId)) {
    const altDir = brainPath(appData, narratorConvId, 'swarm_view');
    if (altDir) f = readBrainFile(appData, join(altDir, 'view.json'), VIEW_MAX_BYTES);
  }
  const statKey = `${f.mtime}:${f.size}:${f.ino}`;
  if (!f.text) return { view: null, statKey };
  try {
    const v = JSON.parse(f.text);
    return { view: v && typeof v === 'object' && !Array.isArray(v) ? v : null, statKey };
  } catch {
    return { view: null, statKey };
  }
}

// ---------------------------------------------------------------------------
// Regular `invoke_subagent` discovery from conversation transcript
// ---------------------------------------------------------------------------

const subagentScanCache = new Map();
function scanConversationSubagents(appData, convId) {
  const targetPath = transcriptPathOf(appData, convId);
  if (!okBrainFile(appData, targetPath)) return { subagents: [], lastRestartTs: 0, statKey: '0:-1:0' };
  const s = statOf(targetPath);
  const statKey = `${s.mtime}:${s.size}:${s.ino}`;
  if (s.size < 0 || s.size > SUBAGENT_SCAN_MAX_BYTES) return { subagents: [], lastRestartTs: 0, statKey };

  const hit = subagentScanCache.get(targetPath);
  if (hit && hit.key === statKey) return { subagents: hit.subagents, lastRestartTs: hit.lastRestartTs, statKey };

  let text = '';
  try {
    text = readFileSync(targetPath, 'utf-8');
  } catch {
    return { subagents: [], lastRestartTs: 0, statKey };
  }

  const byConv = new Map(); // subagentConvId -> record
  const pendingWithoutId = [];
  let calls = [];
  let plannerIndex = NaN;
  let results = 0;
  let lastRestartTs = 0;

  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    // Quick skip when we don't have pending calls and line isn't relevant
    if (!calls.length && !line.includes('invoke_subagent') && !line.includes('send_message') && !line.includes('SYSTEM_MESSAGE')) {
      continue;
    }
    let step;
    try {
      step = JSON.parse(line);
    } catch {
      continue;
    }
    if (!step || typeof step !== 'object') continue;

    if (step.type === 'PLANNER_RESPONSE') {
      calls = Array.isArray(step.tool_calls) ? step.tool_calls : [];
      plannerIndex = step.step_index;
      results = 0;
      // Track send_message revivals to already-known subagents
      const ts = parseIsoMs(step.created_at);
      for (const c of calls) {
        if (c?.name === 'send_message') {
          const recipient = unquote(c.args?.Recipient || c.args?.recipient);
          const rec = byConv.get(recipient);
          if (rec && ts > rec.revivedAt) rec.revivedAt = ts;
        }
      }
    } else if (step.type === 'GENERIC') {
      const byIndex = Number.isInteger(step.step_index) && Number.isInteger(plannerIndex);
      const call = calls[byIndex ? step.step_index - plannerIndex - 1 : results];
      results++;
      if (call?.name === 'invoke_subagent') {
        const content = String(step.content || '');
        const match = /"conversationId"\s*:\s*"([^"]+)"/.exec(content);
        const subConvId = match ? match[1] : '';
        const role = unquote(call.args?.Role || call.args?.role);
        const typeName = unquote(call.args?.TypeName || call.args?.typeName);
        const prompt = unquote(call.args?.Prompt || call.args?.prompt);
        const createdAt = parseIsoMs(step.created_at);
        const rec = {
          conversationId: subConvId,
          role,
          typeName,
          promptPreview: oneLine(prompt, 120),
          createdAt,
          revivedAt: createdAt,
          createStatus: String(step.status || ''),
          createError: typeof step.error === 'string' ? oneLine(step.error, 180) : '',
          repliedAt: 0,
          replyPreview: '',
        };
        if (subConvId && isValidBrainId(subConvId)) {
          byConv.set(subConvId, rec);
        } else if (step.status === 'RUNNING' || step.status === 'ERROR') {
          pendingWithoutId.push({ ...rec, pendingId: `pending:${step.step_index || pendingWithoutId.length}` });
        }
      }
    } else if (step.type === 'SYSTEM_MESSAGE') {
      const content = String(step.content || '');
      const env = stopFromSystemStep(content);
      const ts = parseIsoMs(step.created_at);
      if (env?.all && ts > lastRestartTs) {
        lastRestartTs = ts;
      }
      let body = content;
      if (body.startsWith('The following is a <SYSTEM_MESSAGE>')) {
        const tag = body.indexOf(SYSTEM_MSG_TAG);
        if (tag >= 0) body = body.slice(tag + SYSTEM_MSG_TAG.length);
      }
      const m = MESSAGE_ENVELOPE_RE.exec(body);
      if (m) {
        const sender = m[1];
        const msgBody = m[2];
        const rec = byConv.get(sender);
        if (rec) {
          rec.repliedAt = Math.max(rec.repliedAt, ts);
          const firstLine = msgBody.split(/\r?\n/).find((l) => l.trim()) || msgBody;
          rec.replyPreview = oneLine(firstLine, 100);
        }
      }
    }
  }

  const subagents = [...byConv.values(), ...pendingWithoutId];
  lruSet(subagentScanCache, targetPath, { key: statKey, subagents, lastRestartTs }, 64);
  return { subagents, lastRestartTs, statKey };
}

// ---------------------------------------------------------------------------
// Main snapshot builder
// ---------------------------------------------------------------------------

function emptyCounts() {
  return {
    total: 0,
    activeTotal: 0,
    working: 0,
    waiting: 0,
    needsYou: 0,
    done: 0,
    error: 0,
    killed: 0,
    canceled: 0,
    systemTotal: 0,
  };
}

function emptyDispatch(conversationId) {
  const counts = emptyCounts();
  const translation = translator.getStatus();
  const etag = createHash('sha1')
    .update(`empty|${conversationId || ''}|${translator.getRevision()}|${translation.pending}`)
    .digest('hex')
    .slice(0, 16);
  return {
    conversationId: conversationId || '',
    etag,
    updatedAt: 0,
    hasSwarm: false,
    currentMember: null,
    counts,
    translation,
    swarm: null,
    agents: [],
  };
}

function computeCounts(agents) {
  const c = emptyCounts();
  for (const a of agents) {
    if (a.isSystem) {
      c.systemTotal++;
      continue;
    }
    c.total++;
    if (a.status === 'working') c.working++;
    else if (a.status === 'waiting') c.waiting++;
    else if (a.status === 'needs_you') c.needsYou++;
    else if (a.status === 'done') c.done++;
    else if (a.status === 'error') c.error++;
    else if (a.status === 'killed') c.killed++;
    else if (a.status === 'canceled') c.canceled++;
  }
  c.activeTotal = c.working + c.waiting + c.needsYou;
  return c;
}

function sortAgents(agents) {
  return agents.sort((a, b) => {
    if (a.isSystem !== b.isSystem) return a.isSystem ? 1 : -1;
    const sa = STATUS_ORDER[a.status] ?? 9;
    const sb = STATUS_ORDER[b.status] ?? 9;
    if (sa !== sb) return sa - sb;
    if (a.isCoordinator !== b.isCoordinator) return a.isCoordinator ? -1 : 1;
    if (a.kind !== b.kind) return a.kind === 'swarm' ? -1 : 1;
    if ((b.updatedAt || 0) !== (a.updatedAt || 0)) return (b.updatedAt || 0) - (a.updatedAt || 0);
    return String(a.name || '').localeCompare(String(b.name || ''));
  });
}

const snapshotCache = new Map(); // cacheKey -> { at, rev, data }

export function getDispatchSnapshot(convId, { translate = true } = {}) {
  const cleanId = String(convId || '').trim();
  if (!cleanId || !isValidBrainId(cleanId)) {
    return emptyDispatch(cleanId);
  }

  const now = Date.now();
  const trRev = translate ? translator.getRevision() : 0;
  const cacheKey = `${cleanId}\0${translate ? 'tr' : 'raw'}`;
  const cached = snapshotCache.get(cacheKey);
  if (cached && cached.rev === trRev && now - cached.at < SNAPSHOT_TTL_MS) {
    return cached.data;
  }

  const trLookup = (text, priority, opts) => (translate ? translator.lookupOrEnqueue(text, { priority, ...opts }) : '');
  const trCachedOnly = (text) => (translate ? translator.lookupCachedOnly(text) : '');
  const boardBudget = translate ? translator.getBoardBudget() : { maxMessages: 0, maxChars: 0 };

  const resolved = resolveSwarmForConv(cleanId);
  const appData = resolved.appData || locateBrainAppData(cleanId);
  if (!appData) {
    const empty = emptyDispatch(cleanId);
    lruSet(snapshotCache, cacheKey, { at: now, rev: trRev, data: empty }, 64);
    return empty;
  }

  const agents = [];
  const swarmMemberConvIds = new Set();
  let swarmObj = null;
  let currentMember = resolved.memberName || null;
  let maxUpdatedAt = 0;
  let planStatKey = '';
  let viewStatKey = '';
  let boardStatKey = '';

  // 1. Swarm members, board, plan, view
  if (resolved.swarmId) {
    const swarmId = resolved.swarmId;
    const { roster } = readRosterAt(appData, swarmId);
    const membersMap = roster?.members || {};
    const names = Object.keys(membersMap).filter((n) => membersMap[n] && typeof membersMap[n] === 'object');

    const { msgs: rawMsgs, statKey: bKey } = readBoardMessages(appData, swarmId);
    boardStatKey = bKey;
    const head = rawMsgs.length ? Number(rawMsgs[rawMsgs.length - 1].seq) || rawMsgs.length : 0;

    const { plan, statKey: pKey } = readPlanJson(appData, swarmId);
    planStatKey = pKey;
    const narratorName = pickNarrator(roster);
    const narratorConvId = narratorName ? membersMap[narratorName]?.conversation_id || '' : '';
    const { view, statKey: vKey } = readViewJson(appData, swarmId, narratorConvId);
    viewStatKey = vKey;

    // Pre-localize each member for board message enrichment & memberNames map
    const memberIdentity = new Map();
    const memberNames = {};
    for (const name of names) {
      const m = membersMap[name];
      const role = roleOf(name, m);
      const idInfo = localizeAgentIdentity({
        name,
        role,
        isCoordinator: role === 'coordinator',
        isSystem: isRoleWorker(name, m),
      });
      memberIdentity.set(name, idInfo);
      memberNames[name] = idInfo.displayName;
    }

    // Parse board messages + per-member stats
    const postStats = new Map();
    const lastMentionedSeq = new Map();
    const channelSet = new Set([MAIN]);
    const parsedMsgs = [];

    for (const m of rawMsgs) {
      const seq = Number(m.seq) || 0;
      const agent = String(m.agent ?? '');
      const text = String(m.text ?? '');
      const time = typeof m.time === 'string' ? m.time : '';
      const ts = boardTimeMs(time);
      const channel = typeof m.channel === 'string' && m.channel ? m.channel : MAIN;
      const isControl = Boolean(m.control && typeof m.control === 'object' && !Array.isArray(m.control));
      channelSet.add(channel);

      const aInfo = memberIdentity.get(agent) || localizeAgentIdentity({ name: agent });

      if (isControl) {
        parsedMsgs.push({
          seq,
          agent,
          agentDisplayName: aInfo.displayName,
          aranara: aInfo.key,
          darshan: aInfo.darshan,
          channel,
          text,
          textZh: '',
          time,
          ts,
          mentions: [],
          all: false,
          isDone: false,
          isControl: true,
        });
        continue;
      }

      const { mentions, all } = mentionsOf(text, names);
      const isDone = DONE_POST_RE.test(text);

      const ps = postStats.get(agent) || {
        posts: 0,
        lastPostSeq: 0,
        lastPostTime: '',
        lastPostTs: 0,
        lastDoneSeq: 0,
        lastDoneText: '',
      };
      ps.posts++;
      ps.lastPostSeq = seq;
      ps.lastPostTime = time;
      ps.lastPostTs = ts;
      if (isDone) {
        ps.lastDoneSeq = seq;
        ps.lastDoneText = cleanDoneSummary(text);
      }
      postStats.set(agent, ps);

      // Only non-[done] posts reopen a finished worker's postedFinalDone status;
      // if a worker actually wakes up and runs, tr.idle === false already marks it working.
      if (!isDone) {
        const targets = all ? names : mentions;
        for (const target of targets) {
          if (target === agent) continue;
          const prev = lastMentionedSeq.get(target) || 0;
          if (seq > prev) lastMentionedSeq.set(target, seq);
        }
      }

      parsedMsgs.push({
        seq,
        agent,
        agentDisplayName: aInfo.displayName,
        aranara: aInfo.key,
        darshan: aInfo.darshan,
        channel,
        text,
        textZh: '',
        time,
        ts,
        mentions,
        all,
        isDone,
        isControl: false,
      });
    }

    const planTasks = plan?.tasks && typeof plan.tasks === 'object' && !Array.isArray(plan.tasks) ? plan.tasks : {};
    const memberStatusByName = new Map();

    for (const name of names) {
      const m = membersMap[name];
      const memberConvId = typeof m.conversation_id === 'string' ? m.conversation_id : '';
      if (memberConvId) swarmMemberConvIds.add(memberConvId);

      const role = roleOf(name, m);
      const isCoordinator = role === 'coordinator';
      const isSystem = isRoleWorker(name, m);
      const aInfo = memberIdentity.get(name) || localizeAgentIdentity({ name, role, isCoordinator, isSystem });
      const tr = memberConvId ? summarizeTranscript(appData, memberConvId) : null;
      const failure = stepFailure(tr, now);
      const ps = postStats.get(name) || {
        posts: 0,
        lastPostSeq: 0,
        lastPostTime: '',
        lastPostTs: 0,
        lastDoneSeq: 0,
        lastDoneText: '',
      };
      const lastReadSeq = Number(m.last_read_seq) || 0;
      const unread = Math.max(0, head - lastReadSeq);
      const wakeMode = typeof m.wake_mode === 'string' ? m.wake_mode : '';
      const taskText = typeof planTasks[name] === 'string' ? planTasks[name] : '';
      const mentionedAfterDone = (lastMentionedSeq.get(name) || 0) > ps.lastDoneSeq;
      const postedFinalDone = !isCoordinator && !isSystem && ps.lastDoneSeq > 0 && ps.lastDoneSeq >= ps.lastPostSeq && !mentionedAfterDone;

      let status;
      if (m.killed) {
        status = 'killed';
      } else if (failure) {
        status = 'error';
      } else if (tr?.idle && tr.replyAsk) {
        status = 'needs_you';
      } else if (tr?.idle && postedFinalDone) {
        status = 'done';
      } else if (typeof tr?.idle === 'boolean') {
        status = tr.idle ? 'waiting' : 'working';
      } else if (postedFinalDone) {
        status = 'done';
      } else if (wakeMode === 'mentions' || wakeMode === 'anything') {
        status = 'waiting';
      } else {
        status = 'working';
      }

      memberStatusByName.set(name, { status, hasDonePost: ps.lastDoneSeq > 0 });

      let activity = '';
      let activityKind = '';
      let toolName = '';
      if (status === 'working') {
        activity = tr?.activity || '正在思考规划…';
        activityKind = tr?.activityKind || 'thinking';
        toolName = tr?.toolName || '';
      } else if (status === 'needs_you') {
        activity = tr?.replyAsk || '等待你的确认回复';
        activityKind = 'status';
      } else if (status === 'done') {
        activity = ps.lastDoneText || tr?.finalSummary || '已完成分配任务';
        activityKind = 'done';
      } else if (status === 'error') {
        activity = failure?.text || '执行遇到异常';
        activityKind = 'error';
      } else if (status === 'killed') {
        activity = ps.lastDoneText || '任务结束，已归队休息';
        activityKind = 'status';
      } else {
        activity = isSystem
          ? '正在静默巡守，防止协作停滞'
          : wakeMode === 'anything'
            ? '守候留言板动态，随时响应'
            : '等待 @提及 或新任务分配';
        activityKind = 'status';
      }

      const updatedAt = Math.max(tr?.mtime || 0, ps.lastPostTs || 0);
      if (updatedAt > maxUpdatedAt) maxUpdatedAt = updatedAt;

      const isActiveStatus = status === 'working' || status === 'needs_you' || status === 'waiting';
      const activityZh = trLookup(activity, isActiveStatus ? 82 : 55);
      const taskZh = !activity && taskText ? trLookup(taskText, 38) : '';
      const replyAskZh = status === 'needs_you' && tr?.replyAsk ? trLookup(tr.replyAsk, 86) : '';
      const errorDetailZh = status === 'error' && failure?.text ? trLookup(failure.text, 84) : '';

      agents.push({
        id: `swarm:${name}`,
        kind: 'swarm',
        kindLabel: isCoordinator ? '协调者' : isSystem ? '巡林护卫' : '蜂群',
        name,
        rawName: name,
        displayName: aInfo.displayName,
        role,
        typeName: '',
        conversationId: memberConvId,
        canOpen: hasLocalConversation(appData, memberConvId),
        isCurrent: memberConvId === cleanId,
        isCoordinator,
        isSystem,
        aranara: aInfo.key,
        spriteUrl: `/aranara/${aInfo.key}`,
        darshan: aInfo.darshan,
        darshanSchool: aInfo.school,
        aranaraName: aInfo.aranaraName,
        status,
        statusLabel: failure?.kind === 'quota' ? '额度不足' : STATUS_LABELS[status] || status,
        activity,
        activityZh,
        activityKind,
        toolName,
        task: taskText,
        taskZh,
        stepCount: tr?.steps || 0,
        unread,
        posts: ps.posts,
        lastPostSeq: ps.lastPostSeq,
        model: typeof m.model === 'string' ? m.model : '',
        wakeMode,
        replyAsk: tr?.replyAsk || '',
        replyAskZh,
        errorDetail: failure?.text || '',
        errorDetailZh,
        updatedAt,
      });
    }

    // Build plan goal & threads with live doneCount + Chinese translations
    let goal = null;
    if (plan?.goal && typeof plan.goal === 'object') {
      const title = typeof plan.goal.title === 'string' ? plan.goal.title.trim() : '';
      const line = typeof plan.goal.line === 'string' ? plan.goal.line.trim() : '';
      if (title || line) {
        const finalTitle = title || roster?.title || '';
        goal = {
          title: finalTitle,
          titleZh: trLookup(finalTitle, 100),
          line,
          lineZh: trLookup(line, 98),
        };
      }
    } else if (typeof view?.headline === 'string' && view.headline.trim()) {
      const hl = view.headline.trim();
      goal = { title: hl, titleZh: trLookup(hl, 100), line: '', lineZh: '' };
    }

    const threads = Array.isArray(plan?.threads)
      ? plan.threads
          .filter((t) => t && typeof t === 'object')
          .map((t) => {
            const taskNames = Array.isArray(t.tasks) ? t.tasks.filter((x) => typeof x === 'string') : [];
            let doneCount = 0;
            for (const tn of taskNames) {
              const ms = memberStatusByName.get(tn);
              if (ms && (ms.status === 'done' || (ms.status === 'killed' && ms.hasDonePost))) {
                doneCount++;
              }
            }
            const tTitle = typeof t.title === 'string' ? t.title : '';
            const tGoal = typeof t.goal === 'string' ? t.goal : '';
            return {
              id: typeof t.id === 'string' ? t.id : '',
              title: tTitle,
              titleZh: trLookup(tTitle, 92),
              goal: tGoal,
              goalZh: boardBudget.maxChars >= 1000 ? trLookup(tGoal, 88) : trCachedOnly(tGoal),
              tasks: taskNames,
              doneCount,
              totalCount: taskNames.length,
            };
          })
      : [];

    const phase =
      view?.phase && typeof view.phase === 'object' && typeof view.phase.label === 'string'
        ? {
            label: view.phase.label,
            index: Number(view.phase.index) || 0,
            total: Number(view.phase.total) || 0,
          }
        : null;

    // Translate visible latest board messages within smart provider budget
    // (auto: latest 10 non-control messages clipped cleanly to preview; ollama/openai: latest 30 full)
    const visibleMsgs = parsedMsgs.slice(-BOARD_MAX_MESSAGES);
    let enqueuedBoard = 0;
    for (let i = visibleMsgs.length - 1; i >= 0; i--) {
      const msg = visibleMsgs[i];
      if (msg.isControl) continue;
      if (enqueuedBoard < boardBudget.maxMessages) {
        const prio = 70 - enqueuedBoard;
        msg.textZh = trLookup(msg.text, prio, { maxChars: boardBudget.maxChars });
        enqueuedBoard++;
      } else {
        msg.textZh = trCachedOnly(msg.text);
      }
    }

    const headline = typeof view?.headline === 'string' ? view.headline : '';
    const swarmTitle = roster?.title || goal?.title || '蜂群协作';
    const swarmTitleZh = goal?.title && goal.title === swarmTitle ? goal.titleZh : trLookup(swarmTitle, 96);

    swarmObj = {
      id: swarmId,
      title: swarmTitle,
      titleZh: swarmTitleZh,
      head,
      channels: [...channelSet],
      memberNames,
      goal,
      tasks: planTasks,
      threads,
      headline,
      headlineZh: headline ? trLookup(headline, 95) : '',
      phase,
      messages: visibleMsgs,
    };
  }

  // 2. Regular `invoke_subagent` calls from current conversation transcript (excluding Swarm members)
  const { subagents, lastRestartTs } = scanConversationSubagents(appData, cleanId);
  const regularSubagents = subagents
    .filter((s) => !s.conversationId || !swarmMemberConvIds.has(s.conversationId))
    .slice(-SUBAGENT_MAX_ITEMS);

  for (const s of regularSubagents) {
    const subConvId = s.conversationId || '';
    const tr = subConvId ? summarizeTranscript(appData, subConvId) : null;
    const failure = stepFailure(tr, now);

    let status;
    if (s.createStatus === 'ERROR') {
      status = 'error';
    } else if (tr) {
      if (failure) {
        status = 'error';
      } else if (tr.last?.status === 'CANCELED') {
        status = 'canceled';
      } else if (tr.idle) {
        status = 'done';
      } else if (lastRestartTs > Math.max(tr.mtime || 0, s.revivedAt || 0, s.createdAt || 0) + 1000) {
        status = 'canceled';
      } else {
        status = 'working';
      }
    } else if (s.repliedAt > 0) {
      status = 'done';
    } else if (lastRestartTs > Math.max(s.revivedAt || 0, s.createdAt || 0) + 1000) {
      status = 'canceled';
    } else {
      status = 'working';
    }

    const rawName = s.role || s.typeName || '子代理';
    const aInfo = localizeAgentIdentity({
      name: rawName,
      role: s.role,
      typeName: s.typeName,
      isCoordinator: false,
      isSystem: false,
    });

    let activity = '';
    let activityKind = '';
    let toolName = '';
    if (status === 'working') {
      activity = tr?.activity || '正在执行子代理任务…';
      activityKind = tr?.activityKind || 'thinking';
      toolName = tr?.toolName || '';
    } else if (status === 'done') {
      activity = tr?.finalSummary || s.replyPreview || tr?.activity || '已完成任务并汇报';
      activityKind = 'done';
    } else if (status === 'error') {
      activity = failure?.text || s.createError || '子代理执行异常';
      activityKind = 'error';
    } else {
      activity = '子代理已中止或取消';
      activityKind = 'status';
    }

    const updatedAt = Math.max(tr?.mtime || 0, s.repliedAt || 0, s.createdAt || 0);
    if (updatedAt > maxUpdatedAt) maxUpdatedAt = updatedAt;

    const activityZh = trLookup(activity, status === 'working' ? 80 : 48);
    const taskZh = !activity && s.promptPreview ? trLookup(s.promptPreview, 25) : '';
    const errorDetailZh = status === 'error' && (failure?.text || s.createError) ? trLookup(failure?.text || s.createError, 75) : '';

    agents.push({
      id: subConvId ? `subagent:${subConvId}` : `subagent:${s.pendingId || rawName}`,
      kind: 'subagent',
      kindLabel: '子代理',
      name: rawName,
      rawName,
      displayName: aInfo.displayName,
      role: s.role || 'subagent',
      typeName: s.typeName || '',
      conversationId: subConvId,
      canOpen: hasLocalConversation(appData, subConvId),
      isCurrent: false,
      isCoordinator: false,
      isSystem: false,
      aranara: aInfo.key,
      spriteUrl: `/aranara/${aInfo.key}`,
      darshan: aInfo.darshan,
      darshanSchool: aInfo.school,
      aranaraName: aInfo.aranaraName,
      status,
      statusLabel: failure?.kind === 'quota' ? '额度不足' : STATUS_LABELS[status] || status,
      activity,
      activityZh,
      activityKind,
      toolName,
      task: s.promptPreview,
      taskZh,
      stepCount: tr?.steps || 0,
      unread: 0,
      posts: 0,
      lastPostSeq: 0,
      model: '',
      wakeMode: '',
      replyAsk: '',
      replyAskZh: '',
      errorDetail: failure?.text || s.createError || '',
      errorDetailZh,
      updatedAt,
    });
  }

  sortAgents(agents);
  const counts = computeCounts(agents);
  const translation = translator.getStatus();
  const finalRev = translator.getRevision();

  const hashInput = [
    cleanId,
    Boolean(swarmObj),
    currentMember || '',
    swarmObj ? `${swarmObj.id}|${swarmObj.title}|${swarmObj.head}|${boardStatKey}|${planStatKey}|${viewStatKey}` : '',
    `${counts.total}:${counts.working}:${counts.waiting}:${counts.needsYou}:${counts.done}:${counts.error}:${counts.killed}:${counts.canceled}:${counts.systemTotal}`,
    `${finalRev}:${translation.enabled ? 1 : 0}:${translation.provider}:${translation.pending}:${translation.cached}:${translation.lastError}`,
    agents.map((a) => `${a.id}|${a.status}|${a.activity}|${a.activityZh}|${a.toolName}|${a.stepCount}|${a.unread}|${a.posts}|${a.updatedAt}`).join(';'),
  ].join('\n');

  const etag = createHash('sha1').update(hashInput).digest('hex').slice(0, 16);

  const data = {
    conversationId: cleanId,
    etag,
    updatedAt: maxUpdatedAt,
    hasSwarm: Boolean(swarmObj),
    currentMember,
    counts,
    translation,
    swarm: swarmObj,
    agents,
  };

  lruSet(snapshotCache, cacheKey, { at: now, rev: finalRev, data }, 64);
  return data;
}

export function getDispatchSummary(convId) {
  const snap = getDispatchSnapshot(convId, { translate: false });
  const c = snap.counts;
  const summary = {
    hasSwarm: snap.hasSwarm,
    total: c.total,
    activeTotal: c.activeTotal,
    working: c.working,
    waiting: c.waiting,
    needsYou: c.needsYou,
    done: c.done,
    error: c.error,
    killed: c.killed,
  };
  const key = `${summary.hasSwarm ? 1 : 0}:${summary.total}:${summary.activeTotal}:${summary.working}:${summary.waiting}:${summary.needsYou}:${summary.done}:${summary.error}:${summary.killed}`;
  return { summary, key };
}
