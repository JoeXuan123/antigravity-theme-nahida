/**
 * Non-blocking display-layer Simplified Chinese translation engine for
 * Nahida Heartflow sidecar (v1.3.0).
 *
 * Strictly display-layer & read-only with respect to Antigravity logs:
 *   - Never modifies transcript.jsonl / board.jsonl / plan.json
 *   - Never pollutes model context
 *   - Persists config & LRU cache only under NAHIDA_STATE_DIR (default:
 *     ~/.gemini/antigravity/nahida_companion_state)
 *   - Batched, gently paced `auto` mode (google -> youdao -> bing -> mymemory)
 *     with per-sub-provider 429 cooldown so cold starts take only a few
 *     HTTP requests and never trip rate limits.
 *   - Zero npm dependencies (Node.js built-ins + global fetch + AbortSignal.timeout)
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

const VALID_PROVIDERS = new Set(['auto', 'ollama', 'openai', 'off']);
const MAX_CACHE_ENTRIES = 2000;
const LLM_CONCURRENCY = 3;
const AUTO_CONCURRENCY = 1;
const AUTO_COALESCE_MS = 35;
const AUTO_PACE_MS = 250;
const AUTO_BATCH_MAX_ITEMS = 10;
const AUTO_BATCH_MAX_CHARS = 1250;
const AUTO_BOARD_MAX_MESSAGES = 10;
const AUTO_BOARD_MAX_CHARS = 650;
const LLM_BOARD_MAX_MESSAGES = 30;
const LLM_BOARD_MAX_CHARS = 3600;
const REQUEST_TIMEOUT_MS = 5000;
const TEST_TIMEOUT_MS = 6500;
const ITEM_COOLDOWN_MS = 45_000;
const PROVIDER_BACKOFF_MS = 20_000;
const PROVIDER_FAIL_THRESHOLD = 3;
const FLUSH_DEBOUNCE_MS = 800;
const BING_SESSION_TTL_MS = 8 * 60 * 1000;

const DEFAULT_CONFIG = Object.freeze({
  enabled: true,
  provider: 'auto',
  ollamaUrl: 'http://127.0.0.1:11434',
  ollamaModel: 'qwen2.5:3b',
  openaiBaseUrl: 'https://api.openai.com/v1',
  openaiModel: 'gpt-4o-mini',
  openaiApiKey: '',
});

const LLM_SYSTEM_PROMPT =
  'You are a concise Simplified Chinese UI translator for an AI developer companion panel. ' +
  'Translate the user text into natural, clear Simplified Chinese. ' +
  'CRITICAL RULES: Keep every placeholder token matching ZXQP<digits>XZ (or NQZP<digits>ZN) EXACTLY unchanged and in its proper position. ' +
  'Preserve line breaks and Markdown list structure. Output ONLY the translation with no explanation or surrounding quotes.';

// ---------------------------------------------------------------------------
// State directory & atomic JSON IO
// ---------------------------------------------------------------------------

export function getStateDir() {
  const override = String(process.env.NAHIDA_STATE_DIR || '').trim();
  if (override) return override;
  return join(homedir(), '.gemini', 'antigravity', 'nahida_companion_state');
}

function configPath() {
  return join(getStateDir(), 'translate_config.json');
}

function cachePath() {
  return join(getStateDir(), 'translate_cache.json');
}

function writeJsonAtomic(filePath, obj) {
  mkdirSync(dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 6)}.tmp`;
  writeFileSync(tmpPath, JSON.stringify(obj, null, 2), 'utf-8');
  renameSync(tmpPath, filePath);
}

// ---------------------------------------------------------------------------
// Validation & secret masking
// ---------------------------------------------------------------------------

export function validateHttpUrl(raw, label = 'URL') {
  const s = String(raw ?? '').trim();
  if (!s) return { ok: false, error: `${label} 不能为空` };
  if (/[\x00-\x1F\x7F\s]/.test(s)) return { ok: false, error: `${label} 包含非法字符` };
  let parsed;
  try {
    parsed = new URL(s);
  } catch {
    return { ok: false, error: `${label} 格式无效，请填写 http:// 或 https:// 地址` };
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, error: `${label} 仅支持 http:// 或 https:// 协议` };
  }
  if (!parsed.hostname) {
    return { ok: false, error: `${label} 缺少有效主机名` };
  }
  return { ok: true, value: s.replace(/\/+$/, '') };
}

function maskApiKey(key) {
  const s = String(key || '');
  if (!s) return '';
  if (s.length < 8) return '••••';
  return `${s.slice(0, 3)}••••${s.slice(-4)}`;
}

// ---------------------------------------------------------------------------
// Text clipping, token protection & Genshin lore normalization
// ---------------------------------------------------------------------------

const LEADING_SWARM_PREFIX_RE = /^((?:(?:@#?[A-Za-z0-9][A-Za-z0-9_-]*|\[(?:done|stall)\])\s+)+)/i;
const LEADING_ACTIVITY_PREFIX_RE = /^((?:执行|搜索|检索|派遣子代理|绘制图像|协调蜂群|协调 Swarm|召集成员|收队成员)\s*·\s*)/;

const PROTECTION_PATTERNS = [
  /```[\s\S]*?```/g,
  /(``+)(?:(?!\1)[\s\S])*?\1/g,
  /`(?:\\.|[^`\\\n])*`/g,
  /https?:\/\/[^\s<>()[\]"'）】，。；：]+/g,
  /[A-Za-z]:\\[^\s"'`<>|）】，。；]+/g,
  /(?<![A-Za-z0-9_])(?:\/[A-Za-z0-9_.*-]+(?:\/[A-Za-z0-9_.*-]+)*|[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.*-]+)+\.[A-Za-z0-9]{1,8}|[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.*-]+){2,})/g,
  /\b[A-Za-z0-9_.-]+\.(?:mjs|cjs|js|ts|tsx|jsx|json|jsonl|html|css|svg|webp|png|jpg|jpeg|md|sh|cmd|py|go|ico)\b/g,
  /\[(?:done|stall)\]/gi,
  /(?<![A-Za-z0-9_])@#?[A-Za-z0-9][A-Za-z0-9_-]*/g,
  /(?<![A-Za-z0-9_])#\d+\b/g,
];

function clipCleanly(rawText, maxChars) {
  const text = String(rawText ?? '');
  if (!maxChars || text.length <= maxChars) return { clipped: text, wasClipped: false };

  let slice = text.slice(0, maxChars);
  // Prefer a clean newline or sentence boundary
  const lastNl = slice.lastIndexOf('\n');
  if (lastNl >= maxChars * 0.55) {
    slice = slice.slice(0, lastNl);
  } else {
    const lastSent = Math.max(slice.lastIndexOf('. '), slice.lastIndexOf('! '), slice.lastIndexOf('? '));
    if (lastSent >= maxChars * 0.5) {
      slice = slice.slice(0, lastSent + 1);
    } else {
      const lastSp = slice.lastIndexOf(' ');
      if (lastSp >= maxChars * 0.6) slice = slice.slice(0, lastSp);
    }
  }

  // Never end inside an unclosed fenced block or inline backtick span
  const fenceCount = (slice.match(/```/g) || []).length;
  if (fenceCount % 2 === 1) {
    const idx = slice.lastIndexOf('```');
    if (idx > 40) slice = slice.slice(0, idx);
  }
  const singleTicks = (slice.replace(/```/g, '').match(/(?<!\\)`/g) || []).length;
  if (singleTicks % 2 === 1) {
    const idx = slice.lastIndexOf('`');
    if (idx > 40) slice = slice.slice(0, idx);
  }

  return { clipped: slice.trimEnd(), wasClipped: true };
}

export function protectText(rawText) {
  const text = String(rawText ?? '');
  let prefix = '';
  let rest = text;

  const swarmPrefix = LEADING_SWARM_PREFIX_RE.exec(rest);
  if (swarmPrefix) {
    prefix += swarmPrefix[1];
    rest = rest.slice(swarmPrefix[1].length);
  }
  const actPrefix = LEADING_ACTIVITY_PREFIX_RE.exec(rest);
  if (actPrefix) {
    prefix += actPrefix[1];
    rest = rest.slice(actPrefix[1].length);
  }

  let tagStart = 'ZXQP';
  let tagEnd = 'XZ';
  if (rest.includes(tagStart)) {
    tagStart = 'NQZP';
    tagEnd = 'ZN';
  }

  const tokens = [];
  let protectedBody = rest;
  for (const re of PROTECTION_PATTERNS) {
    protectedBody = protectedBody.replace(re, (match) => {
      const idx = tokens.length;
      tokens.push(match);
      return `${tagStart}${idx}${tagEnd}`;
    });
  }

  return { prefix, protectedBody, tokens, tagStart, tagEnd };
}

function postLocalizeLore(text) {
  return String(text || '')
    .replace(/\bAranara\b|阿拉纳拉|阿兰那拉|阿兰纳拉/gi, '兰那罗')
    .replace(/\bNahida\b|纳希达/gi, '纳西妲')
    .replace(/\bSumeru\b|苏美鲁|苏梅鲁/gi, '须弥')
    .replace(/(?<=[\u4E00-\u9FFF])\s+(?=兰那罗|纳西妲|须弥)/g, '')
    .replace(/(?<=兰那罗|纳西妲|须弥)\s+(?=[\u4E00-\u9FFF])/g, '');
}

export function restoreText(translatedBody, { prefix, tokens, tagStart, tagEnd }) {
  let out = postLocalizeLore(translatedBody);
  for (let i = 0; i < tokens.length; i++) {
    const tokenRe = new RegExp(`${tagStart}\\s*${i}\\s*${tagEnd}`, 'gi');
    out = out.replace(tokenRe, () => tokens[i]);
  }
  return `${prefix}${out}`;
}

export function needsTranslation(rawText) {
  const s = String(rawText ?? '').trim();
  if (!s) return false;
  const { protectedBody, tagStart, tagEnd } = protectText(s);
  const stripTokenRe = new RegExp(`${tagStart}\\d+${tagEnd}`, 'g');
  const plainProse = protectedBody.replace(stripTokenRe, ' ');
  const asciiLetters = (plainProse.match(/[A-Za-z]/g) || []).length;
  if (asciiLetters < 4) return false;
  const cjkChars = (plainProse.match(/[\u4E00-\u9FFF]/g) || []).length;
  if (cjkChars / (cjkChars + asciiLetters) >= 0.35) return false;
  return true;
}

function splitIntoChunks(text, maxChars) {
  if (text.length <= maxChars) return [text];
  const lines = text.split('\n');
  const chunks = [];
  let cur = '';

  const pushCur = () => {
    if (cur) {
      chunks.push(cur);
      cur = '';
    }
  };

  for (const line of lines) {
    if (line.length > maxChars) {
      pushCur();
      let rem = line;
      while (rem.length > maxChars) {
        let cut = rem.lastIndexOf('. ', maxChars);
        if (cut < maxChars * 0.4) cut = rem.lastIndexOf(' ', maxChars);
        if (cut < maxChars * 0.25) cut = maxChars;
        else cut += 1;
        chunks.push(rem.slice(0, cut).trimEnd());
        rem = rem.slice(cut).trimStart();
      }
      if (rem) cur = rem;
      continue;
    }
    const next = cur ? `${cur}\n${line}` : line;
    if (next.length > maxChars) {
      pushCur();
      cur = line;
    } else {
      cur = next;
    }
  }
  pushCur();
  return chunks;
}

function decodeHtmlEntities(s) {
  return String(s || '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)));
}

// ---------------------------------------------------------------------------
// Free & configured provider HTTP adapters
// ---------------------------------------------------------------------------

function makeHttpError(provider, status, msg) {
  const err = new Error(msg || `${provider} HTTP ${status}`);
  err.status = status;
  err.subProvider = provider;
  return err;
}

async function fetchGoogleChunk(chunk, signal) {
  const res = await fetch(
    'https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=zh-CN&dt=t',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
        'User-Agent': 'Mozilla/5.0',
      },
      body: new URLSearchParams({ q: chunk }).toString(),
      signal,
    }
  );
  if (!res.ok) throw makeHttpError('google', res.status, `Google HTTP ${res.status}`);
  const data = await res.json();
  if (!Array.isArray(data) || !Array.isArray(data[0])) {
    throw makeHttpError('google', 502, 'Google 返回格式异常');
  }
  const out = data[0].map((seg) => (Array.isArray(seg) && typeof seg[0] === 'string' ? seg[0] : '')).join('');
  if (!out.trim()) throw makeHttpError('google', 502, 'Google 返回空译文');
  return out;
}

async function fetchYoudaoChunk(chunk, signal) {
  const res = await fetch('https://m.youdao.com/translate', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
    },
    body: new URLSearchParams({ inputtext: chunk, type: 'EN2ZH_CN' }).toString(),
    signal,
  });
  if (!res.ok) throw makeHttpError('youdao', res.status, `Youdao HTTP ${res.status}`);
  const html = await res.text();
  const ul = /<ul id="translateResult">([\s\S]*?)<\/ul>/.exec(html);
  if (!ul) throw makeHttpError('youdao', 502, 'Youdao 未返回译文节点');
  const lines = [...ul[1].matchAll(/<li>([\s\S]*?)<\/li>/g)].map((m) => decodeHtmlEntities(m[1]));
  const out = lines.join('\n').trim();
  if (!out) throw makeHttpError('youdao', 502, 'Youdao 返回空译文');
  return out;
}

let bingSession = null;
async function getBingSession(signal) {
  const now = Date.now();
  if (bingSession && now < bingSession.expiresAt && bingSession.count < 80) {
    return bingSession;
  }
  const ua = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
  const page = await fetch('https://www.bing.com/translator', {
    headers: { 'User-Agent': ua, 'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8' },
    redirect: 'follow',
    signal,
  });
  if (!page.ok) throw makeHttpError('bing', page.status, `Bing 页面 HTTP ${page.status}`);
  const origin = new URL(page.url).origin;
  const setCookies = typeof page.headers.getSetCookie === 'function' ? page.headers.getSetCookie() : [];
  const cookie = setCookies.map((c) => c.split(';')[0]).filter(Boolean).join('; ');
  const html = await page.text();
  const ig = /IG:"([^"]+)"/.exec(html)?.[1];
  const iid = /data-iid="([^"]+)"/.exec(html)?.[1] || 'translator.5028';
  const params = /var params_AbusePreventionHelper\s*=\s*\[(\d+),\s*"([^"]+)"/.exec(html);
  if (!ig || !params) throw makeHttpError('bing', 502, 'Bing 令牌解析失败');
  bingSession = {
    ua,
    origin,
    referer: page.url,
    cookie,
    ig,
    iid,
    key: params[1],
    token: params[2],
    count: 0,
    expiresAt: now + BING_SESSION_TTL_MS,
  };
  return bingSession;
}

async function fetchBingChunk(chunk, signal) {
  const s = await getBingSession(signal);
  s.count++;
  const url = `${s.origin}/ttranslatev3?isVertical=1&IG=${encodeURIComponent(s.ig)}&IID=${encodeURIComponent(s.iid)}.${s.count}`;
  const body = new URLSearchParams({
    fromLang: 'en',
    to: 'zh-Hans',
    text: chunk,
    key: s.key,
    token: s.token,
    tryFetchingGenderDebiasedTranslations: 'true',
  });
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'User-Agent': s.ua,
      Referer: s.referer,
      Origin: s.origin,
      ...(s.cookie ? { Cookie: s.cookie } : {}),
    },
    body: body.toString(),
    signal,
  });
  const txt = await res.text();
  if (!res.ok || !txt) {
    bingSession = null;
    throw makeHttpError('bing', res.status || 502, `Bing HTTP ${res.status || 'empty'}`);
  }
  let data;
  try {
    data = JSON.parse(txt);
  } catch {
    bingSession = null;
    throw makeHttpError('bing', 502, 'Bing JSON 解析失败');
  }
  if (data?.statusCode && data.statusCode >= 400) {
    bingSession = null;
    throw makeHttpError('bing', data.statusCode, `Bing 状态码 ${data.statusCode}`);
  }
  const out = String(data?.[0]?.translations?.[0]?.text || '').trim();
  if (!out) {
    bingSession = null;
    throw makeHttpError('bing', 502, 'Bing 返回空译文');
  }
  return out;
}

async function fetchMyMemoryChunk(chunk, signal) {
  const url =
    'https://api.mymemory.translated.net/get?q=' +
    encodeURIComponent(chunk) +
    '&langpair=en|zh-CN';
  const res = await fetch(url, { method: 'GET', signal });
  if (!res.ok) throw makeHttpError('mymemory', res.status, `MyMemory HTTP ${res.status}`);
  const data = await res.json();
  const status = Number(data?.responseStatus) || 0;
  const out = String(data?.responseData?.translatedText || '').trim();
  if (status !== 200 || !out || /^MYMEMORY WARNING/i.test(out)) {
    throw makeHttpError('mymemory', status === 429 || /USED ALL AVAILABLE/i.test(out) ? 429 : 502, data?.responseDetails || 'MyMemory 配额或状态异常');
  }
  return out;
}

async function translateViaSubProvider(name, body, signal) {
  const maxChunk = name === 'google' ? 1600 : name === 'bing' ? 950 : name === 'youdao' ? 1400 : 400;
  if (name === 'mymemory' && body.length > 420) {
    throw makeHttpError('mymemory', 413, 'MyMemory 仅用于短文本');
  }
  const chunks = splitIntoChunks(body, maxChunk);
  const parts = [];
  for (const chunk of chunks) {
    if (!chunk.trim()) {
      parts.push(chunk);
      continue;
    }
    if (name === 'google') parts.push(await fetchGoogleChunk(chunk, signal));
    else if (name === 'youdao') parts.push(await fetchYoudaoChunk(chunk, signal));
    else if (name === 'bing') parts.push(await fetchBingChunk(chunk, signal));
    else parts.push(await fetchMyMemoryChunk(chunk, signal));
  }
  return parts.join('\n');
}

async function translateViaOllama(body, cfg, signal) {
  const base = cfg.ollamaUrl.replace(/\/+$/, '');
  const model = cfg.ollamaModel || DEFAULT_CONFIG.ollamaModel;
  const chatRes = await fetch(`${base}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model,
      stream: false,
      options: { temperature: 0.1 },
      messages: [
        { role: 'system', content: LLM_SYSTEM_PROMPT },
        { role: 'user', content: body },
      ],
    }),
    signal,
  });

  if (chatRes.ok) {
    const data = await chatRes.json();
    const out = String(data?.message?.content || data?.response || '').trim();
    if (out) return out;
    throw new Error('Ollama 返回空译文');
  }

  if (chatRes.status === 404 || chatRes.status === 405) {
    const genRes = await fetch(`${base}/api/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model,
        stream: false,
        options: { temperature: 0.1 },
        prompt: `${LLM_SYSTEM_PROMPT}\n\n${body}`,
      }),
      signal,
    });
    if (!genRes.ok) throw new Error(`Ollama HTTP ${genRes.status}`);
    const data = await genRes.json();
    const out = String(data?.response || '').trim();
    if (out) return out;
    throw new Error('Ollama generate 返回空译文');
  }

  throw new Error(`Ollama HTTP ${chatRes.status}`);
}

async function translateViaOpenAI(body, cfg, signal) {
  const base = cfg.openaiBaseUrl.replace(/\/+$/, '');
  const model = cfg.openaiModel || DEFAULT_CONFIG.openaiModel;
  const headers = { 'Content-Type': 'application/json' };
  if (cfg.openaiApiKey) {
    headers.Authorization = `Bearer ${cfg.openaiApiKey}`;
  }
  const res = await fetch(`${base}/chat/completions`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      model,
      temperature: 0.1,
      messages: [
        { role: 'system', content: LLM_SYSTEM_PROMPT },
        { role: 'user', content: body },
      ],
    }),
    signal,
  });
  if (!res.ok) {
    let errMsg = `OpenAI 兼容接口 HTTP ${res.status}`;
    try {
      const errJson = await res.json();
      if (errJson?.error?.message) errMsg += `: ${String(errJson.error.message).slice(0, 120)}`;
    } catch {}
    throw new Error(errMsg);
  }
  const data = await res.json();
  const out = String(data?.choices?.[0]?.message?.content || '').trim();
  if (!out) throw new Error('OpenAI 兼容接口返回空译文');
  return out;
}

// ---------------------------------------------------------------------------
// Stateful Translator Engine (config, LRU disk cache, batched async queue)
// ---------------------------------------------------------------------------

const AUTO_SUB_PROVIDERS = ['google', 'youdao', 'bing', 'mymemory'];

class TranslatorEngine {
  constructor() {
    this.loadedStateDir = '';
    this.config = { ...DEFAULT_CONFIG };
    this.cache = new Map(); // sha1Key -> translatedString
    this.queue = []; // [{ key, text, maxChars, priority, configSnapshot }]
    this.queuedKeys = new Set();
    this.inFlightKeys = new Set();
    this.failedUntil = new Map(); // sha1Key -> epochMs
    this.subCooldownUntil = new Map(); // subProvider -> epochMs
    this.activeWorkers = 0;
    this.consecutiveFails = 0;
    this.providerBackoffUntil = 0;
    this.lastError = '';
    this.revision = 1;
    this.epoch = 1;
    this.epochAbort = new AbortController();
    this.coalesceTimer = null;
    this.paceTimer = null;
    this.flushTimer = null;
    this.dirtyCache = false;
  }

  resetEpoch() {
    this.epoch++;
    try {
      this.epochAbort.abort();
    } catch {}
    this.epochAbort = new AbortController();
    if (this.coalesceTimer) {
      clearTimeout(this.coalesceTimer);
      this.coalesceTimer = null;
    }
    if (this.paceTimer) {
      clearTimeout(this.paceTimer);
      this.paceTimer = null;
    }
    this.queue = [];
    this.queuedKeys.clear();
    this.inFlightKeys.clear();
    this.failedUntil.clear();
    this.subCooldownUntil.clear();
    this.consecutiveFails = 0;
    this.providerBackoffUntil = 0;
    this.lastError = '';
  }

  ensureLoaded() {
    const dir = getStateDir();
    if (this.loadedStateDir === dir) return;
    this.loadedStateDir = dir;
    this.config = { ...DEFAULT_CONFIG };
    this.cache = new Map();
    this.resetEpoch();

    const cfgFile = configPath();
    if (existsSync(cfgFile)) {
      try {
        const parsed = JSON.parse(readFileSync(cfgFile, 'utf-8'));
        if (parsed && typeof parsed === 'object') {
          const provider = VALID_PROVIDERS.has(parsed.provider) ? parsed.provider : DEFAULT_CONFIG.provider;
          const enabled = provider === 'off' ? false : parsed.enabled !== false;
          this.config = {
            enabled,
            provider,
            ollamaUrl: typeof parsed.ollamaUrl === 'string' && parsed.ollamaUrl.trim() ? parsed.ollamaUrl.trim().replace(/\/+$/, '') : DEFAULT_CONFIG.ollamaUrl,
            ollamaModel: typeof parsed.ollamaModel === 'string' && parsed.ollamaModel.trim() ? parsed.ollamaModel.trim() : DEFAULT_CONFIG.ollamaModel,
            openaiBaseUrl: typeof parsed.openaiBaseUrl === 'string' && parsed.openaiBaseUrl.trim() ? parsed.openaiBaseUrl.trim().replace(/\/+$/, '') : DEFAULT_CONFIG.openaiBaseUrl,
            openaiModel: typeof parsed.openaiModel === 'string' && parsed.openaiModel.trim() ? parsed.openaiModel.trim() : DEFAULT_CONFIG.openaiModel,
            openaiApiKey: typeof parsed.openaiApiKey === 'string' ? parsed.openaiApiKey : '',
          };
        }
      } catch {
        // Keep defaults on corrupted config
      }
    }

    const cFile = cachePath();
    if (existsSync(cFile)) {
      try {
        const parsed = JSON.parse(readFileSync(cFile, 'utf-8'));
        const entries = Array.isArray(parsed?.entries) ? parsed.entries : [];
        for (const pair of entries.slice(-MAX_CACHE_ENTRIES)) {
          if (Array.isArray(pair) && typeof pair[0] === 'string' && typeof pair[1] === 'string') {
            this.cache.set(pair[0], pair[1]);
          }
        }
      } catch {
        // Start clean on corrupted cache
      }
    }
  }

  isActive() {
    this.ensureLoaded();
    return Boolean(this.config.enabled && this.config.provider !== 'off');
  }

  getBoardBudget() {
    this.ensureLoaded();
    if (!this.isActive()) return { maxMessages: 0, maxChars: 0 };
    if (this.config.provider === 'auto') {
      return { maxMessages: AUTO_BOARD_MAX_MESSAGES, maxChars: AUTO_BOARD_MAX_CHARS };
    }
    return { maxMessages: LLM_BOARD_MAX_MESSAGES, maxChars: LLM_BOARD_MAX_CHARS };
  }

  providerKey(cfg = this.config) {
    if (cfg.provider === 'ollama') return `ollama:${cfg.ollamaModel || DEFAULT_CONFIG.ollamaModel}`;
    if (cfg.provider === 'openai') return `openai:${cfg.openaiModel || DEFAULT_CONFIG.openaiModel}`;
    return cfg.provider || 'auto';
  }

  makeCacheKey(text, cfg = this.config) {
    return createHash('sha1').update(`${this.providerKey(cfg)}\0${text}`).digest('hex');
  }

  getRevision() {
    this.ensureLoaded();
    return this.revision;
  }

  getStatus() {
    this.ensureLoaded();
    const active = this.isActive();
    return {
      enabled: active,
      provider: this.config.provider,
      pending: active ? this.queue.length + this.inFlightKeys.size : 0,
      cached: this.cache.size,
      lastError: active ? this.lastError : '',
    };
  }

  getSanitizedConfig() {
    this.ensureLoaded();
    const active = this.isActive();
    return {
      enabled: active,
      provider: this.config.provider,
      ollamaUrl: this.config.ollamaUrl,
      ollamaModel: this.config.ollamaModel,
      openaiBaseUrl: this.config.openaiBaseUrl,
      openaiModel: this.config.openaiModel,
      hasApiKey: Boolean(this.config.openaiApiKey),
      apiKeyPreview: maskApiKey(this.config.openaiApiKey),
      stats: {
        cached: this.cache.size,
        pending: active ? this.queue.length + this.inFlightKeys.size : 0,
        lastError: active ? this.lastError : '',
      },
    };
  }

  updateConfig(input = {}) {
    this.ensureLoaded();
    const next = { ...this.config };

    if (input.provider !== undefined) {
      const p = String(input.provider).trim();
      if (!VALID_PROVIDERS.has(p)) {
        return { ok: false, error: `不支持的翻译引擎：${p}` };
      }
      next.provider = p;
      next.enabled = p === 'off' ? false : input.enabled !== false;
    } else if (input.enabled !== undefined) {
      next.enabled = Boolean(input.enabled);
      if (!next.enabled) next.provider = 'off';
      else if (next.provider === 'off') next.provider = 'auto';
    }

    if (input.ollamaUrl !== undefined) {
      const check = validateHttpUrl(input.ollamaUrl, 'Ollama 接口地址');
      if (!check.ok) return check;
      next.ollamaUrl = check.value;
    }
    if (input.ollamaModel !== undefined) {
      const m = String(input.ollamaModel).trim();
      if (!m || m.length > 128) return { ok: false, error: 'Ollama 模型名称无效' };
      next.ollamaModel = m;
    }
    if (input.openaiBaseUrl !== undefined) {
      const check = validateHttpUrl(input.openaiBaseUrl, 'OpenAI Base URL');
      if (!check.ok) return check;
      next.openaiBaseUrl = check.value;
    }
    if (input.openaiModel !== undefined) {
      const m = String(input.openaiModel).trim();
      if (!m || m.length > 128) return { ok: false, error: 'OpenAI 模型名称无效' };
      next.openaiModel = m;
    }

    if (input.clearApiKey === true) {
      next.openaiApiKey = '';
    } else if (typeof input.openaiApiKey === 'string' && input.openaiApiKey.trim()) {
      next.openaiApiKey = input.openaiApiKey.trim();
    }

    this.config = next;
    this.resetEpoch();
    this.revision++;

    try {
      writeJsonAtomic(configPath(), this.config);
    } catch (err) {
      return { ok: false, error: `保存配置失败：${err.message}` };
    }

    return { ok: true, config: this.getSanitizedConfig() };
  }

  clearCache() {
    this.ensureLoaded();
    this.cache.clear();
    this.resetEpoch();
    this.revision++;
    this.dirtyCache = true;
    this.flushCacheNow();
    return { ok: true, cached: 0 };
  }

  scheduleCacheFlush() {
    this.dirtyCache = true;
    if (this.flushTimer) return;
    this.flushTimer = setTimeout(() => {
      this.flushTimer = null;
      this.flushCacheNow();
    }, FLUSH_DEBOUNCE_MS);
    if (typeof this.flushTimer.unref === 'function') this.flushTimer.unref();
  }

  flushCacheNow() {
    if (!this.dirtyCache) return;
    this.dirtyCache = false;
    if (this.flushTimer) {
      clearTimeout(this.flushTimer);
      this.flushTimer = null;
    }
    try {
      writeJsonAtomic(cachePath(), {
        version: 1,
        updatedAt: Date.now(),
        entries: [...this.cache.entries()],
      });
    } catch {
      // Never crash sidecar on disk cache flush error
    }
  }

  putCache(key, value) {
    this.cache.delete(key);
    this.cache.set(key, value);
    while (this.cache.size > MAX_CACHE_ENTRIES) {
      this.cache.delete(this.cache.keys().next().value);
    }
    this.scheduleCacheFlush();
  }

  lookupCachedOnly(rawText) {
    this.ensureLoaded();
    if (!this.isActive()) return '';
    const text = String(rawText ?? '');
    if (!text) return '';
    const key = this.makeCacheKey(text);
    const cached = this.cache.get(key);
    if (cached !== undefined) {
      this.cache.delete(key);
      this.cache.set(key, cached);
      return cached;
    }
    return '';
  }

  lookupOrEnqueue(rawText, { priority = 0, maxChars = 0 } = {}) {
    this.ensureLoaded();
    if (!this.isActive()) return '';
    const text = String(rawText ?? '');
    if (!needsTranslation(text)) return '';

    const key = this.makeCacheKey(text);
    const cached = this.cache.get(key);
    if (cached !== undefined) {
      this.cache.delete(key);
      this.cache.set(key, cached);
      return cached;
    }

    const now = Date.now();
    if (now < this.providerBackoffUntil) return '';
    if ((this.failedUntil.get(key) || 0) > now) return '';
    if (this.inFlightKeys.has(key) || this.queuedKeys.has(key)) return '';
    if (this.queue.length >= 160) return '';

    const effMaxChars =
      maxChars > 0
        ? maxChars
        : this.config.provider === 'auto'
          ? AUTO_BOARD_MAX_CHARS
          : LLM_BOARD_MAX_CHARS;

    this.queuedKeys.add(key);
    this.queue.push({ key, text, maxChars: effMaxChars, priority, configSnapshot: { ...this.config } });
    if (this.queue.length > 1) {
      this.queue.sort((a, b) => b.priority - a.priority);
    }

    this.schedulePump();
    return '';
  }

  schedulePump() {
    if (this.config.provider === 'auto') {
      if (this.coalesceTimer || this.paceTimer) return;
      this.coalesceTimer = setTimeout(() => {
        this.coalesceTimer = null;
        this.pumpQueue();
      }, AUTO_COALESCE_MS);
      if (typeof this.coalesceTimer.unref === 'function') this.coalesceTimer.unref();
    } else {
      this.pumpQueue();
    }
  }

  orderedAutoSubProviders({ includeCooled = false } = {}) {
    const now = Date.now();
    const ready = [];
    const cooled = [];
    for (const name of AUTO_SUB_PROVIDERS) {
      const until = this.subCooldownUntil.get(name) || 0;
      if (until > now) cooled.push(name);
      else ready.push(name);
    }
    return includeCooled ? [...ready, ...cooled] : ready;
  }

  markSubProviderFailure(name, err) {
    const status = Number(err?.status) || 0;
    const isRateLimit = status === 429 || status === 403 || /429|quota|USED ALL AVAILABLE/i.test(String(err?.message || ''));
    const cooldownMs = isRateLimit ? (name === 'mymemory' ? 180_000 : 90_000) : 30_000;
    this.subCooldownUntil.set(name, Date.now() + cooldownMs);
  }

  async translateAutoBody(body, timeoutMs, outerSignal, { isTest = false } = {}) {
    const candidates = this.orderedAutoSubProviders({ includeCooled: isTest });
    const list = candidates.length ? candidates : AUTO_SUB_PROVIDERS;
    const errs = [];

    for (const sub of list) {
      if (outerSignal?.aborted) throw new Error('aborted');
      const timeoutSignal = AbortSignal.timeout(timeoutMs);
      const signal =
        outerSignal && typeof AbortSignal.any === 'function'
          ? AbortSignal.any([outerSignal, timeoutSignal])
          : timeoutSignal;
      try {
        const out = await translateViaSubProvider(sub, body, signal);
        this.subCooldownUntil.delete(sub);
        return { translatedBody: out, providerUsed: sub };
      } catch (err) {
        if (outerSignal?.aborted) throw err;
        this.markSubProviderFailure(sub, err);
        errs.push(`${sub}: ${err.message}`);
      }
    }
    throw new Error(`自动翻译暂不可用（${errs.join('; ')}）`);
  }

  async translateSingleJob(job, timeoutMs, outerSignal, { isTest = false } = {}) {
    const { clipped, wasClipped } = clipCleanly(job.text, job.maxChars);
    const prot = protectText(clipped);
    if (!prot.protectedBody.trim()) {
      return { translated: job.text, providerUsed: job.configSnapshot.provider };
    }

    const cfg = job.configSnapshot;
    const provider = cfg.provider || 'auto';
    let translatedBody = '';
    let providerUsed = provider;

    if (provider === 'auto') {
      const res = await this.translateAutoBody(prot.protectedBody, timeoutMs, outerSignal, { isTest });
      translatedBody = res.translatedBody;
      providerUsed = res.providerUsed;
    } else if (provider === 'ollama') {
      const timeoutSignal = AbortSignal.timeout(timeoutMs);
      const signal = outerSignal && typeof AbortSignal.any === 'function' ? AbortSignal.any([outerSignal, timeoutSignal]) : timeoutSignal;
      translatedBody = await translateViaOllama(prot.protectedBody, cfg, signal);
      providerUsed = 'ollama';
    } else if (provider === 'openai') {
      const timeoutSignal = AbortSignal.timeout(timeoutMs);
      const signal = outerSignal && typeof AbortSignal.any === 'function' ? AbortSignal.any([outerSignal, timeoutSignal]) : timeoutSignal;
      translatedBody = await translateViaOpenAI(prot.protectedBody, cfg, signal);
      providerUsed = 'openai';
    } else {
      return { translated: job.text, providerUsed: 'off' };
    }

    let restored = restoreText(translatedBody, prot);
    if (wasClipped) {
      restored += '\n……（长文前段已译，点右上角「原」或切换本地/OpenAI 引擎查看全文）';
    }
    return { translated: restored, providerUsed };
  }

  async translateAutoBatch(batch, timeoutMs, outerSignal) {
    if (batch.length === 1) {
      const res = await this.translateSingleJob(batch[0], timeoutMs, outerSignal);
      return [{ job: batch[0], translated: res.translated }];
    }

    const prepared = batch.map((job) => {
      const { clipped, wasClipped } = clipCleanly(job.text, job.maxChars);
      const prot = protectText(clipped);
      return { job, wasClipped, prot };
    });

    const combinedRaw = prepared.map((p) => p.prot.protectedBody).join(' ');
    const sepStart = combinedRaw.includes('ZXQB') ? 'NQZB' : 'ZXQB';
    const sepEnd = sepStart === 'ZXQB' ? 'BZ' : 'ZN';

    let payload = prepared[0].prot.protectedBody;
    for (let i = 1; i < prepared.length; i++) {
      payload += `\n${sepStart}${i - 1}${sepEnd}\n${prepared[i].prot.protectedBody}`;
    }

    const { translatedBody } = await this.translateAutoBody(payload, timeoutMs, outerSignal);

    // Split sequentially using exact numbered delimiters
    const parts = [];
    let rem = translatedBody;
    let splitOk = true;
    for (let i = 0; i < prepared.length - 1; i++) {
      const re = new RegExp(`\\s*${sepStart}\\s*${i}\\s*${sepEnd}\\s*`, 'i');
      const m = re.exec(rem);
      if (!m) {
        splitOk = false;
        break;
      }
      parts.push(rem.slice(0, m.index).trim());
      rem = rem.slice(m.index + m[0].length);
    }
    if (splitOk) {
      parts.push(rem.trim());
    }

    if (splitOk && parts.length === prepared.length) {
      return prepared.map((p, idx) => {
        let restored = restoreText(parts[idx], p.prot);
        if (p.wasClipped) {
          restored += '\n……（长文前段已译，点右上角「原」或切换本地/OpenAI 引擎查看全文）';
        }
        return { job: p.job, translated: restored };
      });
    }

    // Rare fallback if a sub-provider corrupted a batch delimiter: translate sequentially
    const results = [];
    for (const job of batch) {
      const res = await this.translateSingleJob(job, timeoutMs, outerSignal);
      results.push({ job, translated: res.translated });
    }
    return results;
  }

  popAutoBatch() {
    const batch = [];
    let totalChars = 0;
    while (this.queue.length > 0 && batch.length < AUTO_BATCH_MAX_ITEMS) {
      const peek = this.queue[0];
      const estLen = Math.min(peek.text.length, peek.maxChars) + 14;
      if (batch.length > 0 && totalChars + estLen > AUTO_BATCH_MAX_CHARS) break;
      const job = this.queue.shift();
      this.queuedKeys.delete(job.key);
      if (this.cache.has(job.key) || this.inFlightKeys.has(job.key)) continue;
      batch.push(job);
      totalChars += estLen;
    }
    return batch;
  }

  pumpQueue() {
    const isAuto = this.config.provider === 'auto';
    const maxWorkers = isAuto ? AUTO_CONCURRENCY : LLM_CONCURRENCY;

    while (this.activeWorkers < maxWorkers && this.queue.length > 0) {
      if (!this.isActive() || Date.now() < this.providerBackoffUntil) {
        this.queue = [];
        this.queuedKeys.clear();
        return;
      }

      if (isAuto) {
        const batch = this.popAutoBatch();
        if (!batch.length) continue;

        const jobEpoch = this.epoch;
        const jobSignal = this.epochAbort.signal;
        for (const j of batch) this.inFlightKeys.add(j.key);
        this.activeWorkers++;

        this.translateAutoBatch(batch, REQUEST_TIMEOUT_MS, jobSignal)
          .then((results) => {
            if (jobEpoch !== this.epoch) return;
            this.consecutiveFails = 0;
            this.lastError = '';
            for (const { job, translated } of results) {
              this.putCache(job.key, translated);
            }
            this.revision++;
          })
          .catch((err) => {
            if (jobEpoch !== this.epoch) return;
            const msg = String(err?.message || err || '翻译请求失败').slice(0, 180);
            this.lastError = msg;
            const exp = Date.now() + ITEM_COOLDOWN_MS;
            for (const j of batch) this.failedUntil.set(j.key, exp);
            this.consecutiveFails++;
            if (this.consecutiveFails >= PROVIDER_FAIL_THRESHOLD) {
              this.providerBackoffUntil = Date.now() + PROVIDER_BACKOFF_MS;
              this.queue = [];
              this.queuedKeys.clear();
            }
            this.revision++;
          })
          .finally(() => {
            if (jobEpoch === this.epoch) {
              for (const j of batch) this.inFlightKeys.delete(j.key);
            }
            this.activeWorkers--;
            if (jobEpoch === this.epoch && this.queue.length > 0 && !this.paceTimer) {
              this.paceTimer = setTimeout(() => {
                this.paceTimer = null;
                this.pumpQueue();
              }, AUTO_PACE_MS);
              if (typeof this.paceTimer.unref === 'function') this.paceTimer.unref();
            }
          });
      } else {
        const job = this.queue.shift();
        this.queuedKeys.delete(job.key);
        if (this.cache.has(job.key) || this.inFlightKeys.has(job.key)) continue;

        const jobEpoch = this.epoch;
        const jobSignal = this.epochAbort.signal;
        this.inFlightKeys.add(job.key);
        this.activeWorkers++;

        this.translateSingleJob(job, REQUEST_TIMEOUT_MS, jobSignal)
          .then(({ translated }) => {
            if (jobEpoch !== this.epoch) return;
            this.consecutiveFails = 0;
            this.lastError = '';
            this.putCache(job.key, translated);
            this.revision++;
          })
          .catch((err) => {
            if (jobEpoch !== this.epoch) return;
            const msg = String(err?.message || err || '翻译请求失败').slice(0, 180);
            this.lastError = msg;
            this.failedUntil.set(job.key, Date.now() + ITEM_COOLDOWN_MS);
            if (this.failedUntil.size > 512) {
              this.failedUntil.delete(this.failedUntil.keys().next().value);
            }
            this.consecutiveFails++;
            if (this.consecutiveFails >= PROVIDER_FAIL_THRESHOLD) {
              this.providerBackoffUntil = Date.now() + PROVIDER_BACKOFF_MS;
              this.queue = [];
              this.queuedKeys.clear();
            }
            this.revision++;
          })
          .finally(() => {
            if (jobEpoch === this.epoch) {
              this.inFlightKeys.delete(job.key);
            }
            this.activeWorkers--;
            this.pumpQueue();
          });
      }
    }
  }

  async testConnection(input = {}) {
    this.ensureLoaded();
    const cfg = { ...this.config };

    if (input.provider !== undefined) {
      const p = String(input.provider).trim();
      if (!VALID_PROVIDERS.has(p)) {
        return { ok: false, original: '', translated: '', providerUsed: p, latencyMs: 0, error: `不支持的翻译引擎：${p}` };
      }
      cfg.provider = p;
      cfg.enabled = p !== 'off';
    }
    if (input.ollamaUrl !== undefined) {
      const check = validateHttpUrl(input.ollamaUrl, 'Ollama 接口地址');
      if (!check.ok) return { ok: false, original: '', translated: '', providerUsed: cfg.provider, latencyMs: 0, error: check.error };
      cfg.ollamaUrl = check.value;
    }
    if (input.ollamaModel !== undefined && String(input.ollamaModel).trim()) {
      cfg.ollamaModel = String(input.ollamaModel).trim();
    }
    if (input.openaiBaseUrl !== undefined) {
      const check = validateHttpUrl(input.openaiBaseUrl, 'OpenAI Base URL');
      if (!check.ok) return { ok: false, original: '', translated: '', providerUsed: cfg.provider, latencyMs: 0, error: check.error };
      cfg.openaiBaseUrl = check.value;
    }
    if (input.openaiModel !== undefined && String(input.openaiModel).trim()) {
      cfg.openaiModel = String(input.openaiModel).trim();
    }
    if (input.clearApiKey === true) {
      cfg.openaiApiKey = '';
    } else if (typeof input.openaiApiKey === 'string' && input.openaiApiKey.trim()) {
      cfg.openaiApiKey = input.openaiApiKey.trim();
    }

    const sample =
      typeof input.text === 'string' && input.text.trim()
        ? input.text.trim().slice(0, 400)
        : 'Verified `dispatch_data.mjs` and @backend status #15 cleanly.';

    if (cfg.provider === 'off') {
      return {
        ok: true,
        original: sample,
        translated: sample,
        providerUsed: 'off',
        latencyMs: 0,
        error: '',
      };
    }

    const t0 = Date.now();
    try {
      const { translated, providerUsed } = await this.translateSingleJob(
        { text: sample, maxChars: 1000, configSnapshot: cfg },
        TEST_TIMEOUT_MS,
        null,
        { isTest: true }
      );
      this.consecutiveFails = 0;
      this.providerBackoffUntil = 0;
      this.lastError = '';
      return {
        ok: true,
        original: sample,
        translated,
        providerUsed,
        latencyMs: Date.now() - t0,
        error: '',
      };
    } catch (err) {
      const msg = String(err?.message || err || '连接测试失败').slice(0, 200);
      return {
        ok: false,
        original: sample,
        translated: '',
        providerUsed: cfg.provider,
        latencyMs: Date.now() - t0,
        error: msg,
      };
    }
  }
}

export const translator = new TranslatorEngine();

process.on('beforeExit', () => {
  translator.flushCacheNow();
});
