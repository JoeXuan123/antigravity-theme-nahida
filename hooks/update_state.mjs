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

const DELEGATE_TOOLS = new Set([
  'invoke_subagent', 'define_subagent', 'run_workflow', 'swarm', 'send_message',
  'post_message', 'swarm_wait',
]);

function pickDarshanSquad(rawName, args) {
  const lowerTool = rawName.toLowerCase();
  const typeName = String(args?.TypeName || args?.typeName || '').trim();
  const role = String(args?.Role || args?.role || args?.Description || args?.name || '').trim();
  const text = `${typeName} ${role}`.toLowerCase();

  if (lowerTool === 'post_message') {
    return {
      squad: '兰那罗留言板',
      detail: '向兰那罗留言板同步协作进展',
      quote: '把消息发到兰那罗留言板啦，伙伴们马上就会收到哦～',
    };
  }

  if (lowerTool === 'swarm_wait') {
    return {
      squad: '兰那罗协作小队',
      detail: '在留言板守候兰那罗与学者回音',
      quote: '兰那罗和各学派的伙伴正在忙碌，我们静候好消息吧～',
    };
  }

  if (lowerTool === 'swarm' || lowerTool === 'run_workflow') {
    const taskLabel = role ? ` → ${role.slice(0, 28)}` : '';
    return {
      squad: '兰那罗小队 & 六大学派贤者',
      detail: `统筹派遣 兰那罗与六大学派${taskLabel}`,
      quote: '大家分工合作吧！兰那罗和各大学派的贤者们已经出发啦～',
    };
  }

  if (typeName === 'browser') {
    const target = role || '网页探索';
    return {
      squad: '因论派学者 · 兰罗摩',
      detail: `派遣 因论派学者 & 兰那罗 → ${target.slice(0, 26)}`,
      quote: '因论派与兰那罗去外面的世界替你看看情况，很快就有回音啦～',
    };
  }

  if (typeName === 'image-generator') {
    const target = role || '绘景创作';
    return {
      squad: '妙论派工匠 · 兰帕卡提',
      detail: `派遣 妙论派工匠 & 兰那罗 → ${target.slice(0, 26)}`,
      quote: '妙论派的巧思加上兰那罗的画笔，一定能做出很漂亮的作品哦！',
    };
  }

  if (typeName === 'research' || /research|search|audit|survey|analy|doc|read|调研|分析|检索/.test(text)) {
    const target = role || typeName || '调研任务';
    return {
      squad: '知论派学者 · 兰拉迦',
      detail: `派遣 知论派学者 & 兰那罗 → ${target.slice(0, 26)}`,
      quote: '知论派的学者和兰那罗最擅长查清脉络了，放心交给他们吧！',
    };
  }

  if (/browser|web|page|site|url|网页|浏览/.test(text)) {
    const target = role || typeName || '网页探索';
    return {
      squad: '因论派学者 · 兰罗摩',
      detail: `派遣 因论派学者 & 兰那罗 → ${target.slice(0, 26)}`,
      quote: '因论派与兰那罗去外面的世界替你看看情况，很快就有回音啦～',
    };
  }

  if (/image|art|illustrat|draw|design|paint|visual|silhouette|画|绘|图|美/.test(text)) {
    const target = role || typeName || '绘景创作';
    return {
      squad: '妙论派工匠 · 兰帕卡提',
      detail: `派遣 妙论派工匠 & 兰那罗 → ${target.slice(0, 26)}`,
      quote: '妙论派的巧思加上兰那罗的画笔，一定能做出很漂亮的作品哦！',
    };
  }

  if (/code|fix|debug|build|test|db|script|dev|代码|开发|调试|测试/.test(text)) {
    const target = role || typeName || '工程任务';
    return {
      squad: '素论派 & 明论派学者',
      detail: `派遣 素论派学者 & 兰那罗 → ${target.slice(0, 26)}`,
      quote: '素论派与明论派已经开始推演构筑啦，兰那罗也在旁边帮忙呢！',
    };
  }

  const target = role || typeName || rawName;
  return {
    squad: '生论派学者 · 兰那罗小队',
    detail: `派遣 兰那罗 & 生论派学者 → ${target.slice(0, 26)}`,
    quote: '去吧，兰那罗和须弥的学者们！把好消息一起带回来哦～',
  };
}

function classifyTool(toolCall) {
  let rawName = String(toolCall?.name || '').trim();
  let displayName = rawName || 'tool';
  const args = toolCall?.args || {};

  // Unwrap MCP tool calls so reading/writing MCP tools map accurately
  if (rawName === 'call_mcp_tool' && args) {
    const mcpTool = String(args.ToolName || args.toolName || '').trim();
    if (mcpTool) {
      displayName = mcpTool;
      rawName = mcpTool;
    }
  }
  const lower = rawName.toLowerCase();

  if (DELEGATE_TOOLS.has(lower)) {
    const dispatch = pickDarshanSquad(rawName, args);
    return {
      pose: 'delegate',
      label: '派遣协助中',
      detail: dispatch.detail,
      quote: dispatch.quote,
      squad: dispatch.squad,
      toolName: displayName,
    };
  }

  if (THINK_TOOLS.has(lower)) {
    return {
      pose: 'thinking',
      label: '思考推演中',
      detail: '正在整理当前思路…',
      quote: '嗯……让我理一理这些线索之间的联系。',
      toolName: displayName,
    };
  }

  if (WRITE_TOOLS.has(lower) || /^(write|edit|create|save|patch|append|update_steps|replace_|multi_replace|generate_)/.test(lower)) {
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

function mapEventToState(payload, prev) {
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
      // If a subagent was just dispatched within the last 4s, keep delegate briefly visible
      if (prev?.pose === 'delegate' && prev?.delegatedUntil && now < prev.delegatedUntil) {
        return {
          ...prev,
          event,
          updatedAt: now,
        };
      }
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
        ...(info.pose === 'delegate' ? { delegatedUntil: now + 5000 } : {}),
        event,
        updatedAt: now,
      };
    }
    case 'PostToolUse': {
      const toolName = String(payload?.toolCall?.name || '');
      const lower = toolName.toLowerCase();
      if (DELEGATE_TOOLS.has(lower)) {
        const dispatch = pickDarshanSquad(toolName, payload?.toolCall?.args || {});
        const postDetail = lower === 'swarm_wait'
          ? '正在等待留言板上的伙伴回音'
          : lower === 'post_message'
            ? '已向兰那罗留言板传达消息'
            : `已派出 ${dispatch.squad} 执行中`;
        return {
          pose: 'delegate',
          label: '派遣协助中',
          detail: postDetail,
          quote: dispatch.quote,
          toolName,
          delegatedUntil: now + 4500,
          event,
          updatedAt: now,
        };
      }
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
      // When background subagents/tasks are still running (fullyIdle === false), stay in delegate pose!
      if (payload?.fullyIdle === false) {
        return {
          pose: 'delegate',
          label: '派遣协助中',
          detail: prev?.detail && prev.pose === 'delegate'
            ? prev.detail
            : '兰那罗与须弥学者正在后台奔波…',
          quote: '兰那罗和学派贤者们正在外面忙碌，我们安心等好消息吧～',
          toolName: prev?.toolName || 'subagent',
          event,
          updatedAt: now,
        };
      }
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
  const convId = safeId(payload?.conversationId);
  const filePath = join(STATE_DIR, `${convId}.json`);
  let prev = null;
  if (existsSync(filePath)) {
    try {
      prev = JSON.parse(readFileSync(filePath, 'utf-8'));
    } catch {
      prev = null;
    }
  }

  const next = mapEventToState(payload, prev);

  if (next) {
    try {
      mkdirSync(STATE_DIR, { recursive: true });
      const history = Array.isArray(prev?.history) ? [...prev.history] : [];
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
