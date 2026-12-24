import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const STATE_DIR = join(homedir(), '.gemini', 'antigravity', 'nahida_companion_state');

const READ_TOOLS = new Set([
  'read_file', 'view_file', 'view_file_outline', 'view_code_item',
  'grep_search', 'find_by_name', 'list_dir', 'search_web',
  'read_resource', 'list_resources', 'search_marketplace', 'list_plugin_accounts',
]);

const WRITE_TOOLS = new Set([
  'write_file', 'edit_file', 'write_to_file',
  'replace_file_content', 'multi_replace_file_content',
  'update_steps',
]);

const THINK_TOOLS = new Set([
  'update_focus',
]);

function classifyTool(toolCall) {
  let rawName = String(toolCall?.name || '').trim();
  let displayName = rawName || 'tool';
  // Unwrap MCP tool calls so reading/writing MCP tools map accurately
  if (rawName === 'call_mcp_tool' && toolCall?.args) {
    const mcpTool = String(toolCall.args.ToolName || toolCall.args.toolName || '').trim();
    if (mcpTool) {
      displayName = mcpTool;
      rawName = mcpTool;
    }
  }
  const lower = rawName.toLowerCase();

  if (THINK_TOOLS.has(lower)) {
    return {
      pose: 'thinking',
      label: '思考推演中',
      detail: '正在整理当前思路…',
      quote: '嗯……让我理一理这些线索之间的联系。',
      toolName: displayName,
    };
  }

  if (WRITE_TOOLS.has(lower) || /^(write|edit|create|save|patch|append|update_steps|update_focus|replace_|multi_replace|generate_)/.test(lower)) {
    return {
      pose: 'writing',
      label: '起草书写中',
      detail: `正在运笔起草 · ${displayName}`,
      quote: '把想法整理成清晰的脉络，认真记下来吧～',
      toolName: displayName,
    };
  }

  if (
    READ_TOOLS.has(lower) ||
    /^(read|view|list|search|find|grep|get_|describe_|query_|compare_|video_)/.test(lower)
  ) {
    return {
      pose: 'reading',
      label: '翻阅典籍中',
      detail: `正在查阅资料 · ${displayName}`,
      quote: '让我翻翻虚空与卷宗里的记载，别漏掉细节哦。',
      toolName: displayName,
    };
  }

  return {
    pose: 'tool',
    label: '使用道具中',
    detail: `正在摆弄道具 · ${displayName}`,
    quote: '呼呼，调试一下这个小机关，看看会有什么发现！',
    toolName: displayName,
  };
}

function mapEventToState(payload) {
  const event = String(payload?.hookEventName || '');
  const now = Date.now();

  switch (event) {
    case 'SessionStart':
      return {
        pose: 'idle',
        label: '心流宁静',
        detail: '新对话已开启',
        quote: '你好呀，今天的灵感风很轻，我们从哪里开始呢？',
        toolName: '',
        event,
        updatedAt: now,
      };
    case 'PreInvocation':
      return {
        pose: 'thinking',
        label: '思考推演中',
        detail: payload?.invocationNum > 0
          ? `第 ${Number(payload.invocationNum) + 1} 轮思考规划…`
          : '正在整理思路…',
        quote: '嗯……让我理一理这些线索之间的联系。',
        toolName: '',
        event,
        updatedAt: now,
      };
    case 'PreToolUse': {
      const info = classifyTool(payload?.toolCall);
      return {
        ...info,
        event,
        updatedAt: now,
      };
    }
    case 'PostToolUse': {
      const toolName = String(payload?.toolCall?.name || '');
      return {
        pose: 'thinking',
        label: '思考推演中',
        detail: toolName ? `消化 ${toolName} 的结果…` : '消化工具结果…',
        quote: '拿到结果啦，让我再想想下一步怎么走～',
        toolName,
        event,
        updatedAt: now,
      };
    }
    case 'Stop':
      return {
        pose: 'idle',
        label: '心流宁静',
        detail: '本轮已完成 · 等待你的下一句',
        quote: '好啦，事情告一段落。随时都可以再叫我哦。',
        toolName: '',
        event,
        updatedAt: now,
      };
    default:
      return null;
  }
}

function safeId(raw) {
  const s = String(raw || '').trim();
  return /^[a-zA-Z0-9._-]{4,128}$/.test(s) ? s : 'default';
}

function writeJsonAtomic(filePath, obj) {
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  writeFileSync(tmpPath, JSON.stringify(obj, null, 2), 'utf-8');
  renameSync(tmpPath, filePath);
}

function main() {
  let raw = '';
  try {
    raw = readFileSync(0, 'utf-8');
  } catch {
    raw = '';
  }

  let payload = {};
  if (raw.trim()) {
    try {
      payload = JSON.parse(raw);
    } catch {
      payload = {};
    }
  }

  const event = String(payload?.hookEventName || '');
  const next = mapEventToState(payload);

  if (next) {
    try {
      mkdirSync(STATE_DIR, { recursive: true });
      const convId = safeId(payload?.conversationId);
      const filePath = join(STATE_DIR, `${convId}.json`);
      let history = [];
      if (existsSync(filePath)) {
        try {
          const prev = JSON.parse(readFileSync(filePath, 'utf-8'));
          if (Array.isArray(prev.history)) history = prev.history;
        } catch {
          history = [];
        }
      }
      history.unshift({
        pose: next.pose,
        event: next.event,
        detail: next.detail,
        toolName: next.toolName,
        at: next.updatedAt,
      });
      if (history.length > 8) history.length = 8;

      const record = {
        conversationId: convId,
        ...next,
        history,
      };
      writeJsonAtomic(filePath, record);
      writeJsonAtomic(join(STATE_DIR, 'latest.json'), record);
    } catch {
      // Never block or fail the agent loop on state file IO
    }
  }

  // Emit strict protojson-compliant response per event type
  if (event === 'PreToolUse') {
    process.stdout.write('{"decision":"allow"}\n');
  } else if (event === 'Stop') {
    process.stdout.write('{"decision":"stop"}\n');
  } else if (event === 'SessionStart') {
    // Show a zero-token inline launcher pill at the start of every new conversation
    process.stdout.write(JSON.stringify({
      injectSteps: [
        {
          systemMessage: {
            systemMessage: '',
            metadata: {
              user_markdown: '🌿 纳西妲心流陪伴已就绪：[纳西妲](sidecar://nahida-heartflow/nahida_companion/)',
            },
          },
        },
      ],
    }) + '\n');
  } else {
    process.stdout.write('{}\n');
  }
}

main();
