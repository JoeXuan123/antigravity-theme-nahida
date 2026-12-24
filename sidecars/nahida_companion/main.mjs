import { createHash } from 'node:crypto';
import { existsSync, openSync, readFileSync, readSync, readdirSync, closeSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, isAbsolute, join, resolve as resolvePath } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SidecarApp, Response } from 'sidecar_sdk';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ASSETS_DIR = join(__dirname, 'assets');
const STATE_DIR = join(homedir(), '.gemini', 'antigravity', 'nahida_companion_state');

const POSES = ['idle', 'thinking', 'reading', 'tool', 'writing', 'delegate'];

const DELEGATE_TOOLS = new Set([
  'invoke_subagent', 'define_subagent', 'run_workflow', 'swarm', 'send_message',
]);

const READ_TOOLS = new Set([
  'read_file', 'view_file', 'view_file_outline', 'view_code_item',
  'grep_search', 'find_by_name', 'list_dir', 'search_web',
  'read_resource', 'list_resources', 'search_marketplace', 'list_plugin_accounts',
]);

const WRITE_TOOLS = new Set([
  'write_file', 'edit_file', 'write_to_file',
  'replace_file_content', 'multi_replace_file_content',
  'update_steps', 'update_focus',
]);

function defaultState(conversationId = '') {
  return {
    conversationId,
    pose: 'idle',
    label: '心流宁静',
    detail: '等待你的下一条指令',
    quote: '风很轻，心流安静流淌着，随时都可以继续哦。',
    toolName: '',
    event: 'Idle',
    source: 'default',
    updatedAt: 0,
    history: [],
  };
}

function classifyToolName(rawName, args) {
  let name = String(rawName || '').trim();
  let display = name || 'tool';
  if (name === 'call_mcp_tool' && args) {
    const inner = String(args.ToolName || args.toolName || '').replace(/^"|"$/g, '').trim();
    if (inner) {
      display = inner;
      name = inner;
    }
  }
  const lower = name.toLowerCase();
  if (DELEGATE_TOOLS.has(lower)) {
    const role = String(args?.Role || args?.role || args?.TypeName || '').replace(/^"|"$/g, '').trim();
    const labelSuffix = role ? ` → ${role.slice(0, 26)}` : '';
    return {
      pose: 'delegate',
      label: '派遣协助中',
      detail: `派遣 兰那罗 & 须弥学派学者${labelSuffix}`,
      quote: '去吧，兰那罗和须弥的学者们！把好消息一起带回来哦～',
      toolName: display,
    };
  }
  if (WRITE_TOOLS.has(lower) || /^(write|edit|create|save|patch|append|update_steps|update_focus|replace_|multi_replace|generate_)/.test(lower)) {
    return {
      pose: 'writing',
      label: '起草书写中',
      detail: `正在运笔起草 · ${display}`,
      quote: '把想法整理成清晰的脉络，认真记下来吧～',
      toolName: display,
    };
  }
  if (READ_TOOLS.has(lower) || /^(read|view|list|search|find|grep|get_|describe_|query_|compare_|video_)/.test(lower)) {
    return {
      pose: 'reading',
      label: '翻阅典籍中',
      detail: `正在查阅资料 · ${display}`,
      quote: '让我翻翻虚空与卷宗里的记载，别漏掉细节哦。',
      toolName: display,
    };
  }
  return {
    pose: 'tool',
    label: '使用道具中',
    detail: `正在摆弄道具 · ${display}`,
    quote: '呼呼，调试一下这个小机关，看看会有什么发现！',
    toolName: display,
  };
}

function safeId(raw) {
  const s = String(raw || '').trim();
  return /^[a-zA-Z0-9._-]{4,128}$/.test(s) ? s : '';
}

function resolveAppDataDirs() {
  const override = process.env.ANTIGRAVITY_SIDECAR_APP_DATA_DIR;
  if (override && isAbsolute(override) && existsSync(join(override, 'brain'))) {
    return [resolvePath(override)];
  }
  const dataDir = process.env.ANTIGRAVITY_EXECUTABLE_DATA_DIR;
  if (dataDir) {
    for (let d = dataDir; d !== dirname(d); d = dirname(d)) {
      if (basename(d) === 'sidecar_data') {
        const appData = dirname(d);
        if (existsSync(join(appData, 'brain'))) return [appData];
        break;
      }
    }
  }
  const root = join(homedir(), '.gemini');
  try {
    return readdirSync(root)
      .map((name) => join(root, name))
      .filter((dir) => existsSync(join(dir, 'brain')));
  } catch {
    return [];
  }
}

function findTranscriptPath(convId) {
  if (!convId) return null;
  for (const appData of resolveAppDataDirs()) {
    const p = join(appData, 'brain', convId, '.system_generated', 'logs', 'transcript.jsonl');
    if (existsSync(p)) return p;
  }
  return null;
}

function readTailLines(filePath, maxBytes = 65536) {
  try {
    const st = statSync(filePath);
    const len = Math.min(st.size, maxBytes);
    const buf = Buffer.alloc(len);
    const fd = openSync(filePath, 'r');
    try {
      readSync(fd, buf, 0, len, st.size - len);
    } finally {
      closeSync(fd);
    }
    const text = buf.toString('utf-8');
    const lines = text.split(/\r?\n/).filter(Boolean);
    if (st.size > maxBytes && lines.length > 1) lines.shift(); // drop possibly truncated first line
    return { lines, mtimeMs: st.mtimeMs };
  } catch {
    return { lines: [], mtimeMs: 0 };
  }
}

function deriveFromTranscript(convId) {
  const p = findTranscriptPath(convId);
  if (!p) return null;
  const { lines, mtimeMs } = readTailLines(p);
  if (!lines.length) return null;

  const steps = [];
  for (let i = Math.max(0, lines.length - 16); i < lines.length; i++) {
    try {
      steps.push(JSON.parse(lines[i]));
    } catch {
      // ignore malformed partial line
    }
  }
  if (!steps.length) return null;

  const last = steps[steps.length - 1];
  const lastTs = last.created_at ? Date.parse(last.created_at) || mtimeMs : mtimeMs;

  // Check if the last planner turn finished cleanly with no pending tool calls
  if (last.type === 'PLANNER_RESPONSE' && last.status === 'DONE' && (!last.tool_calls || !last.tool_calls.length)) {
    return {
      conversationId: convId,
      pose: 'idle',
      label: '心流宁静',
      detail: '本轮已完成 · 等待你的下一句',
      quote: '好啦，事情告一段落。随时都可以再叫我哦。',
      toolName: '',
      event: 'TranscriptIdle',
      source: 'transcript',
      updatedAt: Math.max(lastTs, mtimeMs),
      isTurnDone: true,
    };
  }

  if (last.type === 'PLANNER_RESPONSE' && last.status === 'CANCELED') {
    return {
      conversationId: convId,
      pose: 'idle',
      label: '心流宁静',
      detail: '已暂停 · 随时可以重新开始',
      quote: '先歇一会儿吧，等你准备好我们再出发。',
      toolName: '',
      event: 'TranscriptCanceled',
      source: 'transcript',
      updatedAt: Math.max(lastTs, mtimeMs),
      isTurnDone: true,
    };
  }

  // If a tool step is currently RUNNING, find the corresponding tool call in the preceding PLANNER_RESPONSE
  if (last.type === 'GENERIC' && last.status === 'RUNNING') {
    for (let i = steps.length - 2; i >= 0; i--) {
      const s = steps[i];
      if (s.type === 'PLANNER_RESPONSE' && Array.isArray(s.tool_calls) && s.tool_calls.length) {
        const tc = s.tool_calls[s.tool_calls.length - 1];
        return {
          conversationId: convId,
          ...classifyToolName(tc.name, tc.args),
          event: 'TranscriptTool',
          source: 'transcript',
          updatedAt: mtimeMs,
          isTurnDone: false,
        };
      }
    }
  }

  // If USER_INPUT or finished GENERIC tool result is newest, the model is thinking
  if (last.type === 'USER_INPUT' || (last.type === 'GENERIC' && last.status === 'DONE')) {
    return {
      conversationId: convId,
      pose: 'thinking',
      label: '思考推演中',
      detail: '正在整理思路…',
      quote: '嗯……让我理一理这些线索之间的联系。',
      toolName: '',
      event: 'TranscriptThinking',
      source: 'transcript',
      updatedAt: mtimeMs,
      isTurnDone: false,
    };
  }

  // If PLANNER_RESPONSE with tool_calls is newest, a tool call just started
  if (last.type === 'PLANNER_RESPONSE' && Array.isArray(last.tool_calls) && last.tool_calls.length) {
    const tc = last.tool_calls[last.tool_calls.length - 1];
    return {
      conversationId: convId,
      ...classifyToolName(tc.name, tc.args),
      event: 'TranscriptTool',
      source: 'transcript',
      updatedAt: mtimeMs,
      isTurnDone: false,
    };
  }

  return null;
}

function readHookState(convId) {
  const candidates = [];
  if (convId) candidates.push(join(STATE_DIR, `${convId}.json`));
  else candidates.push(join(STATE_DIR, 'latest.json'));

  for (const p of candidates) {
    if (!existsSync(p)) continue;
    try {
      const parsed = JSON.parse(readFileSync(p, 'utf-8'));
      if (parsed && POSES.includes(parsed.pose)) {
        return { ...parsed, source: 'hook' };
      }
    } catch {
      // ignore concurrent partial read
    }
  }
  return null;
}

function resolveState(convId) {
  const hook = readHookState(convId);
  const tr = convId ? deriveFromTranscript(convId) : null;

  if (hook && tr) {
    // If the transcript clearly shows the turn finished AFTER the last hook event (e.g. canceled or Stop missed),
    // smoothly return to idle so Nahida never gets stuck in an active pose.
    if (tr.isTurnDone && hook.pose !== 'idle' && tr.updatedAt > (hook.updatedAt || 0) + 1800) {
      return {
        ...tr,
        history: Array.isArray(hook.history) ? hook.history : [],
      };
    }
    // If hook is fresher (instantaneous PreInvocation/PreToolUse/PostToolUse/Stop), prefer hook!
    return hook;
  }

  if (hook) {
    // Guard against stale non-idle state when no transcript is reachable (> 3 min old)
    if (hook.pose !== 'idle' && hook.updatedAt && Date.now() - hook.updatedAt > 180_000) {
      return {
        ...defaultState(convId),
        history: Array.isArray(hook.history) ? hook.history : [],
      };
    }
    return hook;
  }

  if (tr) {
    return { ...tr, history: [] };
  }

  return defaultState(convId);
}

function findPoseAsset(pose) {
  for (const ext of ['.webp', '.png', '.jpg', '.jpeg']) {
    const p = join(ASSETS_DIR, `${pose}${ext}`);
    if (existsSync(p)) {
      const mime = ext === '.webp' ? 'image/webp' : ext === '.png' ? 'image/png' : 'image/jpeg';
      return { path: p, mime };
    }
  }
  return null;
}

const app = new SidecarApp();

app.page('/', () => readFileSync(join(__dirname, 'index.html'), 'utf-8'));

app.api('/styles.css', () => new Response(readFileSync(join(__dirname, 'styles.css'), 'utf-8'), {
  contentType: 'text/css; charset=utf-8',
  headers: { 'Cache-Control': 'no-cache' },
}), 'GET');

app.api('/app.js', () => new Response(readFileSync(join(__dirname, 'app.js'), 'utf-8'), {
  contentType: 'application/javascript; charset=utf-8',
  headers: { 'Cache-Control': 'no-cache' },
}), 'GET');

for (const pose of POSES) {
  app.api(`/pose/${pose}`, () => {
    const asset = findPoseAsset(pose);
    if (!asset) return new Response('Not found', { status: 404 });
    return new Response(readFileSync(asset.path), {
      contentType: asset.mime,
      headers: { 'Cache-Control': 'private, max-age=3600' },
    });
  }, 'GET');
}

app.api('/api/state', (data) => {
  const convId = safeId(data.conversationId || app.config.conversationId || '');
  const state = resolveState(convId);
  const etag = createHash('sha1')
    .update(`${state.conversationId}|${state.pose}|${state.event}|${state.detail}|${state.updatedAt}`)
    .digest('hex')
    .slice(0, 16);

  if (data.etag && data.etag === etag) {
    return { unchanged: true, etag };
  }
  return { ...state, etag };
}, 'GET');

app.run();
