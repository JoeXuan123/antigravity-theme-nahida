(() => {
  const POSE_META = {
    idle: {
      label: '心流宁静',
      tabTitle: '纳西妲',
      detail: '等待你的下一条指令',
      quote: '风很轻，心流安静流淌着，随时都可以继续哦。',
      icon: '🌿',
    },
    thinking: {
      label: '思考推演中',
      tabTitle: '纳西妲 · 思考中',
      detail: '正在整理思路…',
      quote: '嗯……让我理一理这些线索之间的联系。',
      icon: '✨',
    },
    reading: {
      label: '翻阅典籍中',
      tabTitle: '纳西妲 · 翻书中',
      detail: '正在查阅资料与文件',
      quote: '让我翻翻虚空与卷宗里的记载，别漏掉细节哦。',
      icon: '📖',
    },
    tool: {
      label: '使用道具中',
      tabTitle: '纳西妲 · 道具中',
      detail: '正在运行命令与工具',
      quote: '呼呼，调试一下这个小机关，看看会有什么发现！',
      icon: '🔮',
    },
    writing: {
      label: '起草书写中',
      tabTitle: '纳西妲 · 起草中',
      detail: '正在编写与打草稿',
      quote: '把想法整理成清晰的脉络，认真记下来吧～',
      icon: '✒️',
    },
    delegate: {
      label: '派遣协助中',
      tabTitle: '纳西妲 · 派遣中',
      detail: '派遣兰那罗与须弥六大学派学者',
      quote: '去吧，兰那罗和须弥的学者们！把好消息一起带回来哦～',
      icon: '🌱',
    },
  };

  // Exact % bounding box of the Aranara + Sumeru Darshan emblem arc on delegate.webp (720x960)
  const HOTSPOT_BOX = { left: 53, top: 17, width: 41, height: 42 };
  const DELEGATE_DEFAULT_W = 720;
  const DELEGATE_DEFAULT_H = 960;

  const VALID_ARANARA = new Set([
    'arama',
    'araraka',
    'arapacati',
    'arabalika',
    'aramani',
    'arafungus',
  ]);

  const ARANARA_FALLBACK_NAME = {
    arama: '兰玛',
    araraka: '兰拉迦',
    arapacati: '兰帕卡提',
    arabalika: '兰百梨迦',
    aramani: '兰玛尼',
    arafungus: '兰蕈宝',
  };

  const STATUS_META = {
    needs_you: { label: '需你确认', rank: 0, corner: '!' },
    working: { label: '忙碌中', rank: 1, corner: '' },
    waiting: { label: '待命中', rank: 2, corner: '' },
    done: { label: '已完成', rank: 3, corner: '✓' },
    error: { label: '异常', rank: 4, corner: '!' },
    stopped: { label: '已停用', rank: 5, corner: '' },
    canceled: { label: '已取消', rank: 5, corner: '' },
    killed: { label: '已停用', rank: 6, corner: '' },
  };

  const STATE_POLL_MS = 400;
  const DISPATCH_POLL_MS = 700;
  const MANUAL_PREVIEW_MS = 12000;
  const BOARD_LONG_CHARS = 220;
  const BOARD_LONG_LINES = 5;
  const TRANSLATE_MODE_STORAGE_KEY = 'nahida_dispatch_translate_mode';

  const rawSearch =
    (typeof window.__ANTIGRAVITY_SIDECAR_SEARCH__ === 'string' &&
      window.__ANTIGRAVITY_SIDECAR_SEARCH__) ||
    window.location.search;
  const params = new URLSearchParams(rawSearch);
  const currentConv = () => window.sidecar?.conversationId || params.get('conversationId') || '';
  const apiFetch = window.sidecar?.fetch ? window.sidecar.fetch.bind(window.sidecar) : fetch;

  // Stage DOM
  const stageView = document.getElementById('stageView');
  const dispatchView = document.getElementById('dispatchView');
  const statusLabelEl = document.getElementById('statusLabel');
  const statusDetailEl = document.getElementById('statusDetail');
  const nahidaQuoteEl = document.getElementById('nahidaQuote');
  const syncBadgeEl = document.getElementById('syncBadge');
  const autoBtn = document.getElementById('autoBtn');
  const autoBtnText = document.getElementById('autoBtnText');
  const activityList = document.getElementById('activityList');
  const activityMeta = document.getElementById('activityMeta');
  const spriteFrame = document.getElementById('spriteFrame');
  const delegateImg = document.getElementById('delegateImg');
  const hotspotLayer = document.getElementById('hotspotLayer');
  const aranaraHotspot = document.getElementById('aranaraHotspot');
  const hotspotChipText = document.getElementById('hotspotChipText');
  const delegateBadge = document.getElementById('delegateBadge');
  const poseImgs = Array.from(document.querySelectorAll('.pose-img'));
  const poseBtns = Array.from(document.querySelectorAll('.pose-btn'));

  // Dispatch DOM
  const backToStageBtn = document.getElementById('backToStageBtn');
  const translateToggleBtn = document.getElementById('translateToggleBtn');
  const translateSettingsBtn = document.getElementById('translateSettingsBtn');
  const translatingPill = document.getElementById('translatingPill');
  const translatingPillText = document.getElementById('translatingPillText');
  const dispatchLiveDot = document.getElementById('dispatchLiveDot');
  const dispatchCountsEl = document.getElementById('dispatchCounts');
  const dispatchTabsEl = document.getElementById('dispatchTabs');
  const tabMembersBtn = document.getElementById('tabMembersBtn');
  const tabBoardBtn = document.getElementById('tabBoardBtn');
  const membersTabCount = document.getElementById('membersTabCount');
  const boardTabCount = document.getElementById('boardTabCount');
  const dispatchMembersPanel = document.getElementById('dispatchMembersPanel');
  const dispatchBoardPanel = document.getElementById('dispatchBoardPanel');
  const swarmGoalSlot = document.getElementById('swarmGoalSlot');
  const dispatchLoading = document.getElementById('dispatchLoading');
  const dispatchEmpty = document.getElementById('dispatchEmpty');
  const aranaraListEl = document.getElementById('aranaraList');
  const systemGroupSlot = document.getElementById('systemGroupSlot');
  const channelBarEl = document.getElementById('channelBar');
  const boardFeedEl = document.getElementById('boardFeed');
  const boardJumpBtn = document.getElementById('boardJumpBtn');
  const toastBanner = document.getElementById('toastBanner');

  // Translation Settings DOM
  const translateSettingsBackdrop = document.getElementById('translateSettingsBackdrop');
  const closeSettingsBtn = document.getElementById('closeSettingsBtn');
  const tsProvider = document.getElementById('tsProvider');
  const tsOllamaGroup = document.getElementById('tsOllamaGroup');
  const tsOllamaUrl = document.getElementById('tsOllamaUrl');
  const tsOllamaModel = document.getElementById('tsOllamaModel');
  const tsOpenaiGroup = document.getElementById('tsOpenaiGroup');
  const tsOpenaiBaseUrl = document.getElementById('tsOpenaiBaseUrl');
  const tsOpenaiModel = document.getElementById('tsOpenaiModel');
  const tsOpenaiApiKey = document.getElementById('tsOpenaiApiKey');
  const tsApiKeyMetaRow = document.getElementById('tsApiKeyMetaRow');
  const tsApiKeyHint = document.getElementById('tsApiKeyHint');
  const tsClearApiKey = document.getElementById('tsClearApiKey');
  const tsStatusLine = document.getElementById('tsStatusLine');
  const tsTestResult = document.getElementById('tsTestResult');
  const tsTestBtn = document.getElementById('tsTestBtn');
  const tsClearCacheBtn = document.getElementById('tsClearCacheBtn');
  const tsSaveBtn = document.getElementById('tsSaveBtn');

  // App state
  let activeView = 'stage'; // 'stage' | 'dispatch'
  let dispatchTab = 'members'; // 'members' | 'board'
  let autoMode = true;
  let manualTimer = null;
  let lastConvId = currentConv();
  let lastStateEtag = '';
  let lastLiveState = null;
  let activePose = 'idle';
  let dispatchSummary = {
    hasSwarm: false,
    total: 0,
    working: 0,
    waiting: 0,
    needsYou: 0,
    done: 0,
    error: 0,
  };

  let dispatchEtag = '';
  let lastDispatchData = null;
  let dispatchPollTimer = null;
  let dispatchPollInFlight = false;
  let dispatchFetchToken = 0;
  let selectedChannel = ''; // '' = all channels
  let systemExpanded = false;
  let boardStickBottom = true;
  let expandedBoardSeqs = new Set();
  let toastTimer = null;
  let translateMode = loadTranslateMode(); // 'zh' | 'orig'
  let settingsOpen = false;
  let settingsBusy = false;
  let loadedTranslateConfig = null;

  // ==================== HELPERS ====================
  function loadTranslateMode() {
    try {
      const saved = window.localStorage?.getItem(TRANSLATE_MODE_STORAGE_KEY);
      return saved === 'orig' ? 'orig' : 'zh';
    } catch {
      return 'zh';
    }
  }

  function saveTranslateMode(mode) {
    try {
      window.localStorage?.setItem(TRANSLATE_MODE_STORAGE_KEY, mode);
    } catch {
      // ignore storage errors in restricted contexts
    }
  }

  function pickText(orig, zh) {
    const o = String(orig || '');
    const z = String(zh || '');
    return translateMode === 'zh' && z ? z : o;
  }

  function syncTranslateToggleUI() {
    if (!translateToggleBtn) return;
    const isZh = translateMode === 'zh';
    translateToggleBtn.dataset.mode = translateMode;
    translateToggleBtn.setAttribute('aria-pressed', isZh ? 'true' : 'false');
    translateToggleBtn.title = isZh ? '当前：中文译文（点击切换原文）' : '当前：原始文本（点击切换中文译文）';
  }
  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function safeAranaraKey(raw) {
    const key = String(raw || '').trim().toLowerCase();
    return VALID_ARANARA.has(key) ? key : 'arama';
  }

  function normalizeStatus(raw) {
    const st = String(raw || '').trim().toLowerCase();
    if (STATUS_META[st]) return st;
    if (st === 'running' || st === 'active' || st === 'busy') return 'working';
    if (st === 'idle' || st === 'parked' || st === 'waiting_on') return 'waiting';
    if (st === 'completed' || st === 'finished' || st === 'success') return 'done';
    if (st === 'failed' || st === 'stuck') return 'error';
    if (st === 'cancelled') return 'canceled';
    return 'waiting';
  }

  function formatTime(ts) {
    if (!ts) return '';
    const d = new Date(ts);
    if (Number.isNaN(d.getTime())) return '';
    const pad = (n) => String(n).padStart(2, '0');
    return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  }

  function parseTimestamp(val) {
    if (typeof val === 'number' && Number.isFinite(val) && val > 0) return val;
    if (typeof val === 'string' && val.trim()) {
      const normalized = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(val.trim())
        ? val.trim().replace(' ', 'T')
        : val.trim();
      const parsed = Date.parse(normalized);
      if (Number.isFinite(parsed)) return parsed;
    }
    return 0;
  }

  function formatRelativeTime(tsOrStr) {
    const ms = parseTimestamp(tsOrStr);
    if (!ms) return '';
    const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
    if (diffSec < 8) return '刚刚';
    if (diffSec < 60) return `${diffSec}s前`;
    const mins = Math.floor(diffSec / 60);
    if (mins < 60) return `${mins}m前`;
    const hours = Math.floor(mins / 60);
    if (hours < 24) return `${hours}h前`;
    return `${Math.floor(hours / 24)}d前`;
  }

  function showToast(msg) {
    if (!toastBanner || !msg) return;
    toastBanner.textContent = String(msg);
    toastBanner.hidden = false;
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toastBanner.hidden = true;
      toastTimer = null;
    }, 2400);
  }

  function clearManualTimer() {
    if (manualTimer) {
      clearTimeout(manualTimer);
      manualTimer = null;
    }
  }

  function scheduleManualAutoResume() {
    clearManualTimer();
    if (!autoMode && activeView === 'stage') {
      manualTimer = setTimeout(() => {
        if (activeView === 'stage') setAutoMode(true);
      }, MANUAL_PREVIEW_MS);
    }
  }

  // ==================== HOTSPOT RECT ALIGNMENT ====================
  function syncHotspotRect() {
    if (!spriteFrame || !hotspotLayer || !aranaraHotspot) return;
    const frameW = spriteFrame.clientWidth;
    const frameH = spriteFrame.clientHeight;
    if (!frameW || !frameH) return;

    const natW = (delegateImg && delegateImg.naturalWidth) || DELEGATE_DEFAULT_W;
    const natH = (delegateImg && delegateImg.naturalHeight) || DELEGATE_DEFAULT_H;

    // Exact rendered rectangle of object-fit: contain inside .sprite-frame
    const scale = Math.min(frameW / natW, frameH / natH);
    const renderedW = natW * scale;
    const renderedH = natH * scale;
    const offsetX = (frameW - renderedW) / 2;
    const offsetY = (frameH - renderedH) / 2;

    hotspotLayer.style.left = `${offsetX}px`;
    hotspotLayer.style.top = `${offsetY}px`;
    hotspotLayer.style.width = `${renderedW}px`;
    hotspotLayer.style.height = `${renderedH}px`;

    aranaraHotspot.style.left = `${HOTSPOT_BOX.left}%`;
    aranaraHotspot.style.top = `${HOTSPOT_BOX.top}%`;
    aranaraHotspot.style.width = `${HOTSPOT_BOX.width}%`;
    aranaraHotspot.style.height = `${HOTSPOT_BOX.height}%`;
  }

  function updateHotspotAccessibility() {
    const isVisible = activeView === 'stage' && activePose === 'delegate';
    aranaraHotspot.tabIndex = isVisible ? 0 : -1;
    aranaraHotspot.setAttribute('aria-hidden', isVisible ? 'false' : 'true');
  }

  function renderDispatchSummaryBadges() {
    const s = dispatchSummary || {};
    const working = Number(s.working) || 0;
    const needsYou = Number(s.needsYou) || 0;
    const total = Number(s.total) || 0;

    // Hotspot chip text & attention style
    aranaraHotspot.classList.toggle('has-attention', needsYou > 0);
    if (needsYou > 0) {
      hotspotChipText.textContent = `兰纳罗派遣 · ${needsYou} 需确认`;
      aranaraHotspot.setAttribute('aria-label', `打开兰纳罗派遣总览，当前 ${needsYou} 位需你确认`);
    } else if (working > 0) {
      hotspotChipText.textContent = `兰纳罗派遣 · ${working} 忙碌`;
      aranaraHotspot.setAttribute('aria-label', `打开兰纳罗派遣总览，当前 ${working} 位忙碌中`);
    } else if (total > 0) {
      hotspotChipText.textContent = `兰纳罗派遣 · ${total} 位`;
      aranaraHotspot.setAttribute('aria-label', `打开兰纳罗派遣总览，共 ${total} 位兰纳罗`);
    } else {
      hotspotChipText.textContent = '点击查看兰纳罗';
      aranaraHotspot.setAttribute('aria-label', '打开兰纳罗派遣总览');
    }

    // Bottom 🌱 派遣 pose button live pill
    if (needsYou > 0 || working > 0 || total > 0) {
      delegateBadge.hidden = false;
      delegateBadge.classList.remove('is-working', 'is-attention');
      if (needsYou > 0) {
        delegateBadge.textContent = `${needsYou}!`;
        delegateBadge.classList.add('is-attention');
      } else if (working > 0) {
        delegateBadge.textContent = String(working);
        delegateBadge.classList.add('is-working');
      } else {
        delegateBadge.textContent = String(total);
      }
    } else {
      delegateBadge.hidden = true;
      delegateBadge.textContent = '';
      delegateBadge.classList.remove('is-working', 'is-attention');
    }
  }

  // ==================== STAGE VIEW LOGIC ====================
  function applyPoseVisual(pose, { label, detail, quote, isManual = false } = {}) {
    const meta = POSE_META[pose] || POSE_META.idle;
    activePose = pose;
    document.body.dataset.pose = pose;

    for (const img of poseImgs) {
      img.classList.toggle('is-active', img.dataset.pose === pose);
    }
    for (const btn of poseBtns) {
      btn.classList.toggle('is-selected', btn.dataset.pose === pose);
    }

    statusLabelEl.textContent = label || meta.label;
    statusDetailEl.textContent = detail || meta.detail;
    nahidaQuoteEl.textContent = quote || meta.quote;

    updateHotspotAccessibility();
    if (pose === 'delegate') {
      syncHotspotRect();
    }

    if (!isManual && window.sidecar?.ui?.setTabTitle) {
      try {
        window.sidecar.ui.setTabTitle(meta.tabTitle);
      } catch {
        // ignore if host doesn't support dynamic title
      }
    }
  }

  function renderHistory(history) {
    if (!Array.isArray(history) || !history.length) {
      const emptyLi = el(
        'li',
        'activity-empty',
        '发起对话或调用工具后，这里会同步记录纳西妲的响应动作。'
      );
      activityList.replaceChildren(emptyLi);
      return;
    }
    const items = history.slice(0, 4).map((entry) => {
      const icon = POSE_META[entry.pose]?.icon || '🌿';
      const text = `${icon} ${entry.detail || entry.event || entry.pose}`;
      const time = formatTime(entry.at);
      const li = el('li', 'activity-item');
      const spanText = el('span', 'activity-text', text);
      const spanTime = el('span', 'activity-time', time);
      li.append(spanText, spanTime);
      return li;
    });
    activityList.replaceChildren(...items);
  }

  function setAutoMode(enabled) {
    autoMode = enabled;
    clearManualTimer();
    autoBtn.classList.toggle('is-active', autoMode);
    autoBtnText.textContent = autoMode ? '自动跟随' : '手动预览';
    syncBadgeEl.textContent = autoMode ? '实时跟随对话状态' : '手动预览中 · 点右侧恢复';
    if (autoMode && lastLiveState) {
      applyPoseVisual(lastLiveState.pose || 'idle', lastLiveState);
    }
  }

  // ==================== VIEW SWITCHING ====================
  function openDispatchView() {
    if (activeView === 'dispatch') return;
    // Pause any 12s manual preview timeout so user is NEVER unexpectedly kicked back to stage
    clearManualTimer();
    activeView = 'dispatch';
    document.body.dataset.view = 'dispatch';
    stageView.setAttribute('aria-hidden', 'true');
    dispatchView.setAttribute('aria-hidden', 'false');
    updateHotspotAccessibility();

    if (!lastDispatchData) {
      dispatchLoading.hidden = false;
      dispatchEmpty.hidden = true;
    }

    startDispatchPolling();
    backToStageBtn.focus({ preventScroll: true });
  }

  function closeDispatchView() {
    if (activeView === 'stage') return;
    if (settingsOpen) closeTranslateSettings({ restoreFocus: false });
    activeView = 'stage';
    document.body.dataset.view = 'stage';
    stageView.setAttribute('aria-hidden', 'false');
    dispatchView.setAttribute('aria-hidden', 'true');
    stopDispatchPolling();
    updateHotspotAccessibility();
    syncHotspotRect();

    // If user entered from manual preview, resume auto-timeout cleanly now that they're back on stage
    scheduleManualAutoResume();
    if (activePose === 'delegate') {
      aranaraHotspot.focus({ preventScroll: true });
    }
  }

  function setDispatchTab(tab) {
    const next = tab === 'board' && lastDispatchData?.hasSwarm ? 'board' : 'members';
    dispatchTab = next;
    const isMembers = next === 'members';

    tabMembersBtn.classList.toggle('is-active', isMembers);
    tabMembersBtn.setAttribute('aria-selected', isMembers ? 'true' : 'false');
    tabBoardBtn.classList.toggle('is-active', !isMembers);
    tabBoardBtn.setAttribute('aria-selected', !isMembers ? 'true' : 'false');

    dispatchMembersPanel.hidden = !isMembers;
    dispatchBoardPanel.hidden = isMembers;

    if (!isMembers && boardStickBottom) {
      requestAnimationFrame(scrollBoardToBottom);
    }
  }

  // ==================== DATA NORMALIZATION ====================
  function normalizeDispatchSummary(raw) {
    if (!raw || typeof raw !== 'object') return null;
    return {
      hasSwarm: Boolean(raw.hasSwarm),
      total: Number(raw.total ?? raw.activeTotal ?? 0) || 0,
      activeTotal: Number(raw.activeTotal ?? 0) || 0,
      working: Number(raw.working ?? 0) || 0,
      waiting: Number(raw.waiting ?? 0) || 0,
      needsYou: Number(raw.needsYou ?? raw.needs_you ?? 0) || 0,
      done: Number(raw.done ?? 0) || 0,
      error: Number(raw.error ?? 0) || 0,
      killed: Number(raw.killed ?? 0) || 0,
    };
  }

  function normalizeAgent(raw) {
    const status = normalizeStatus(raw.status);
    const aranaraKey = safeAranaraKey(raw.aranara || raw.aranaraKey || raw.spriteKey);
    const kind = String(
      raw.kind || (raw.isCoordinator ? 'coordinator' : raw.source === 'subagent' ? 'subagent' : 'swarm')
    );
    const rawKindLabel = String(
      raw.kindLabel || (raw.isCoordinator ? '协调者' : kind === 'subagent' ? '子代理' : '蜂群')
    );
    const kindLabel = rawKindLabel === 'Swarm' ? '蜂群' : rawKindLabel;
    const convId = String(raw.conversationId || raw.conversation_id || '');
    const canOpen =
      raw.canOpen !== undefined
        ? Boolean(raw.canOpen && convId)
        : Boolean(convId && raw.local !== false);

    return {
      id: String(raw.id || convId || raw.name || Math.random()),
      name: String(raw.displayName || raw.name || raw.role || '兰纳罗'),
      rawName: String(raw.rawName || raw.name || raw.displayName || ''),
      kind,
      kindLabel,
      isCoordinator: Boolean(raw.isCoordinator || kind === 'coordinator'),
      isSystem: Boolean(raw.isSystem),
      isCurrent: Boolean(raw.isCurrent),
      status,
      statusLabel: String(raw.statusLabel || STATUS_META[status]?.label || '待命中'),
      aranara: aranaraKey,
      aranaraName: String(raw.aranaraName || ARANARA_FALLBACK_NAME[aranaraKey] || '兰纳罗'),
      darshan: String(raw.darshan || raw.school || ''),
      role: String(raw.role || raw.typeName || ''),
      typeName: String(raw.typeName || ''),
      activity: String(raw.activity || raw.currentActivity || raw.lastActivity || ''),
      activityZh: String(raw.activityZh || ''),
      activityKind: String(raw.activityKind || ''),
      task: String(raw.task || ''),
      taskZh: String(raw.taskZh || ''),
      replyAsk: String(raw.replyAsk || ''),
      replyAskZh: String(raw.replyAskZh || ''),
      errorDetail: String(raw.errorDetail || ''),
      errorDetailZh: String(raw.errorDetailZh || ''),
      toolName: String(raw.toolName || ''),
      stepCount: Number(raw.stepCount ?? raw.steps ?? 0) || 0,
      unread: Number(raw.unread ?? raw.unreadCount ?? 0) || 0,
      updatedAt: parseTimestamp(raw.updatedAt || raw.updated_at || raw.lastActiveAt),
      conversationId: convId,
      canOpen,
    };
  }

  function normalizeDispatchPayload(data) {
    const rawAgents = Array.isArray(data?.agents)
      ? data.agents
      : Array.isArray(data?.members)
        ? data.members
        : [];
    const agents = rawAgents.map(normalizeAgent);

    const swarm = data?.swarm && typeof data.swarm === 'object' ? data.swarm : null;
    const rawBoard = Array.isArray(swarm?.messages)
      ? swarm.messages
      : Array.isArray(swarm?.board)
        ? swarm.board
        : Array.isArray(data?.board)
          ? data.board
          : [];

    const rawChannels = Array.isArray(swarm?.channels) ? swarm.channels : [];
    const channels = rawChannels
      .map((c) => (typeof c === 'string' ? c : c?.name))
      .filter(Boolean);

    const hasSwarm = Boolean(data?.hasSwarm ?? swarm);

    // Derive counts fallback if backend counts object omits fields
    const nonSystem = agents.filter((a) => !a.isSystem);
    const c = data?.counts || {};
    const counts = {
      total: Number(c.total ?? nonSystem.length) || 0,
      activeTotal: Number(c.activeTotal ?? 0) || 0,
      working: Number(c.working ?? nonSystem.filter((a) => a.status === 'working').length) || 0,
      waiting: Number(c.waiting ?? nonSystem.filter((a) => a.status === 'waiting').length) || 0,
      needsYou:
        Number(c.needsYou ?? c.needs_you ?? nonSystem.filter((a) => a.status === 'needs_you').length) || 0,
      done: Number(c.done ?? nonSystem.filter((a) => a.status === 'done').length) || 0,
      error: Number(c.error ?? nonSystem.filter((a) => a.status === 'error').length) || 0,
      killed: Number(c.killed ?? nonSystem.filter((a) => a.status === 'killed').length) || 0,
      canceled: Number(c.canceled ?? nonSystem.filter((a) => a.status === 'canceled').length) || 0,
    };

    const t = data?.translation && typeof data.translation === 'object' ? data.translation : null;
    const translation = t
      ? {
          enabled: Boolean(t.enabled),
          provider: String(t.provider || 'auto'),
          pending: Number(t.pending ?? 0) || 0,
          cached: Number(t.cached ?? 0) || 0,
          lastError: String(t.lastError || ''),
        }
      : { enabled: false, provider: 'off', pending: 0, cached: 0, lastError: '' };

    return {
      conversationId: String(data?.conversationId || ''),
      hasSwarm,
      counts,
      translation,
      agents,
      swarm: swarm
        ? {
            id: String(swarm.id || ''),
            title: String(swarm.title || ''),
            titleZh: String(swarm.titleZh || ''),
            headline: String(swarm.headline || ''),
            headlineZh: String(swarm.headlineZh || ''),
            head: Number(swarm.head ?? 0) || 0,
            goal: swarm.goal || null,
            phase: swarm.phase && typeof swarm.phase === 'object' ? swarm.phase : null,
            threads: Array.isArray(swarm.threads) ? swarm.threads : [],
            tasks: swarm.tasks || null,
            memberNames:
              swarm.memberNames && typeof swarm.memberNames === 'object' ? swarm.memberNames : {},
            channels,
            messages: rawBoard,
            boardCount: Number(swarm.boardCount ?? swarm.messageCount ?? rawBoard.length) || rawBoard.length,
          }
        : null,
    };
  }

  // ==================== DISPATCH RENDERING (100% SAFE DOM-ONLY) ====================
  function openAgentConversation(agent) {
    if (!agent?.conversationId) return;
    if (window.sidecar?.ui?.toggleConversation) {
      try {
        window.sidecar.ui.toggleConversation(agent.conversationId);
        showToast(`正在打开 ${agent.name} 的对话…`);
      } catch {
        showToast(`无法打开 ${agent.name} 的对话`);
      }
    } else {
      showToast(`当前为独立预览模式（目标会话：${agent.name}）`);
    }
  }

  function renderCountPills(counts) {
    const pills = [];
    if (counts.needsYou > 0) {
      const p = el('span', 'count-pill is-attention');
      p.append(el('span', 'cp-dot'), document.createTextNode(`需确认 ${counts.needsYou}`));
      pills.push(p);
    }
    const pWork = el('span', 'count-pill is-working');
    pWork.append(el('span', 'cp-dot'), document.createTextNode(`忙碌 ${counts.working}`));
    pills.push(pWork);

    const pWait = el('span', 'count-pill is-waiting');
    pWait.append(el('span', 'cp-dot'), document.createTextNode(`待命 ${counts.waiting}`));
    pills.push(pWait);

    const pDone = el('span', 'count-pill is-done');
    pDone.append(el('span', 'cp-dot'), document.createTextNode(`已完成 ${counts.done}`));
    pills.push(pDone);

    if (counts.error > 0) {
      const pErr = el('span', 'count-pill is-error');
      pErr.append(el('span', 'cp-dot'), document.createTextNode(`异常 ${counts.error}`));
      pills.push(pErr);
    }

    dispatchCountsEl.replaceChildren(...pills);
    dispatchLiveDot.classList.toggle('is-idle', counts.working === 0 && counts.needsYou === 0);
  }

  function renderSwarmGoal(swarm) {
    const goal = swarm?.goal;
    const rawGoalTitle = String(goal?.title || swarm?.title || '').trim();
    const zhGoalTitle = String(goal?.titleZh || swarm?.titleZh || '').trim();
    const goalTitle = pickText(rawGoalTitle, zhGoalTitle).trim();

    const rawGoalLine = String(goal?.line || swarm?.headline || goal?.summary || goal?.description || '').trim();
    const zhGoalLine = String(goal?.lineZh || swarm?.headlineZh || '').trim();
    const goalLine = pickText(rawGoalLine, zhGoalLine).trim();

    const threads = Array.isArray(swarm?.threads) ? swarm.threads : [];
    const phase = swarm?.phase;

    if (!goalTitle && !threads.length) {
      swarmGoalSlot.hidden = true;
      swarmGoalSlot.replaceChildren();
      return;
    }

    const card = el('article', 'swarm-goal-card');

    const eyebrow = el('div', 'goal-eyebrow');
    eyebrow.append(el('span', '', '✨ 蜂群目标'));

    if (phase?.label) {
      const idxText =
        phase.index && phase.total ? ` ${phase.index}/${phase.total} · ` : ' ';
      const phaseLabel = pickText(phase.label, phase.labelZh);
      eyebrow.append(el('span', 'goal-phase-pill', `阶段${idxText}${phaseLabel}`));
    }

    if (threads.length > 0) {
      let sumDone = 0;
      let sumTotal = 0;
      for (const th of threads) {
        sumDone += Number(th?.doneCount ?? th?.done ?? 0) || 0;
        sumTotal += Number(th?.totalCount ?? th?.total ?? th?.taskCount ?? 0) || 0;
      }
      if (sumTotal > 0) {
        eyebrow.append(el('span', 'goal-progress-text', `进度 ${sumDone}/${sumTotal}`));
      } else {
        const doneThreads = threads.filter((t) => t?.state === 'done' || t?.status === 'done').length;
        eyebrow.append(el('span', 'goal-progress-text', `分支 ${doneThreads}/${threads.length}`));
      }
    } else if (Array.isArray(swarm?.tasks) && swarm.tasks.length > 0) {
      const doneTasks = swarm.tasks.filter((t) => t?.status === 'done').length;
      eyebrow.append(el('span', 'goal-progress-text', `进度 ${doneTasks}/${swarm.tasks.length}`));
    }
    card.append(eyebrow);

    if (goalTitle) {
      const titleEl = el('h3', 'goal-title', goalTitle);
      if (rawGoalTitle && rawGoalTitle !== goalTitle) titleEl.title = rawGoalTitle;
      card.append(titleEl);
    }
    if (goalLine) {
      const lineEl = el('p', 'goal-line', goalLine);
      if (rawGoalLine && rawGoalLine !== goalLine) lineEl.title = rawGoalLine;
      card.append(lineEl);
    }

    if (threads.length > 0) {
      const threadsWrap = el('div', 'goal-threads');
      for (const th of threads.slice(0, 6)) {
        const total = Number(th?.totalCount ?? th?.total ?? th?.taskCount ?? 0) || 0;
        const done = Number(th?.doneCount ?? th?.done ?? 0) || 0;
        const derivedState =
          th?.state || th?.status || (total > 0 && done >= total ? 'done' : 'running');
        const rawThTitle = String(th?.title || th?.name || th?.id || '分支');
        const thTitle = pickText(rawThTitle, th?.titleZh);
        const thGoal = pickText(th?.goal, th?.goalZh);
        const pill = el('span', 'thread-pill');
        pill.dataset.state = String(derivedState).toLowerCase();
        const tipParts = [];
        if (thGoal) tipParts.push(thGoal);
        if (rawThTitle !== thTitle) tipParts.push(rawThTitle);
        if (tipParts.length) pill.title = tipParts.join(' · ');
        pill.append(
          el('span', 'thread-pill-dot'),
          el('span', 'thread-pill-name', thTitle)
        );
        if (total > 0) {
          pill.append(el('span', 'thread-pill-ratio', `${done}/${total}`));
        }
        threadsWrap.append(pill);
      }
      card.append(threadsWrap);
    }

    swarmGoalSlot.hidden = false;
    swarmGoalSlot.replaceChildren(card);
  }

  function buildAranaraCard(agent) {
    const card = el('div', agent.isCurrent ? 'aranara-card is-current' : 'aranara-card');
    card.dataset.status = agent.status;
    if (agent.canOpen) {
      card.classList.add('is-clickable');
      card.setAttribute('role', 'button');
      card.tabIndex = 0;
      card.setAttribute('aria-label', `查看 ${agent.name} 的对话（${agent.statusLabel}）`);
      card.addEventListener('click', () => openAgentConversation(agent));
      card.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter' || ev.key === ' ') {
          ev.preventDefault();
          openAgentConversation(agent);
        }
      });
    }

    // Left: Aranara Sprite Medallion with live CSS state animations
    const avatar = el('div', 'aranara-avatar');
    const ring = el('span', 'av-ring');
    ring.setAttribute('aria-hidden', 'true');
    const sp1 = el('span', 'av-spark sp1');
    sp1.setAttribute('aria-hidden', 'true');
    const sp2 = el('span', 'av-spark sp2');
    sp2.setAttribute('aria-hidden', 'true');
    const zzz = el('span', 'av-zzz', 'Zzz');
    zzz.setAttribute('aria-hidden', 'true');

    const img = el('img', 'aranara-sprite');
    img.src = `/aranara/${agent.aranara}`;
    img.alt = `${agent.aranaraName} (${agent.name})`;
    img.draggable = false;
    img.loading = 'eager';

    const cornerChar = STATUS_META[agent.status]?.corner || '';
    const corner = el('span', 'av-corner', cornerChar);
    corner.setAttribute('aria-hidden', 'true');

    avatar.append(ring, sp1, sp2, zzz, img, corner);

    // Right: Agent Details Body
    const body = el('div', 'aranara-body');

    const topRow = el('div', 'aranara-top');
    const ident = el('div', 'aranara-ident');
    const nameEl = el('span', 'aranara-name', agent.name);
    nameEl.title =
      agent.rawName && agent.rawName !== agent.name
        ? `${agent.name} (${agent.rawName})`
        : agent.name;
    ident.append(nameEl);

    const kindClass = agent.isCoordinator
      ? 'kind-pill is-coordinator'
      : agent.kind === 'subagent'
        ? 'kind-pill is-subagent'
        : 'kind-pill';
    ident.append(el('span', kindClass, agent.kindLabel));

    if (agent.isCurrent) {
      ident.append(el('span', 'current-pill', '当前'));
    }

    const statusBadge = el('span', 'status-badge', agent.statusLabel);
    statusBadge.dataset.status = agent.status;
    topRow.append(ident, statusBadge);

    // Darshan + Aranara subtitle
    const subParts = [];
    if (agent.darshan) subParts.push(agent.darshan);
    if (agent.aranaraName && !agent.darshan.includes(agent.aranaraName)) {
      subParts.push(agent.aranaraName);
    }
    if (!subParts.length && agent.role) subParts.push(agent.role);
    const subText = subParts.join(' · ') || '须弥兰纳罗伙伴';
    const subEl = el('div', 'aranara-sub', subText);
    subEl.title =
      agent.rawName && agent.rawName !== agent.name
        ? `${subText} · ${agent.rawName}`
        : subText;

    // Live current activity line (honors 译 / 原 mode)
    const fallbackActivity =
      agent.status === 'working'
        ? '正在专注推进任务中…'
        : agent.status === 'waiting'
          ? '静候下一条消息或指示'
          : agent.status === 'needs_you'
            ? '等待你的确认与回复'
            : agent.status === 'done'
              ? '已完成当前派遣任务'
              : agent.status === 'error'
                ? '执行过程中遇到异常'
                : '本次派遣已结束';
    const shownReplyAsk = pickText(agent.replyAsk, agent.replyAskZh);
    const shownErrorDetail = pickText(agent.errorDetail, agent.errorDetailZh);
    const shownActivity = pickText(agent.activity, agent.activityZh);
    const shownTask = pickText(agent.task, agent.taskZh);

    const activityText =
      (agent.status === 'needs_you' && shownReplyAsk) ||
      (agent.status === 'error' && (shownErrorDetail || shownActivity)) ||
      shownActivity ||
      shownTask ||
      fallbackActivity;

    const actClasses = ['aranara-activity'];
    if (agent.status === 'working' && agent.activityKind === 'thinking') {
      actClasses.push('is-thinking');
    } else if (agent.status === 'needs_you') {
      actClasses.push('is-attention');
    } else if (agent.status === 'error') {
      actClasses.push('is-error');
    }
    const actEl = el('p', actClasses.join(' '), activityText);
    actEl.title =
      shownTask && shownTask !== activityText
        ? `${activityText}\n任务：${shownTask}`
        : activityText;

    // Footer meta row
    const footer = el('div', 'aranara-footer');
    const metaLeft = el('div', 'aranara-meta-left');
    if (agent.stepCount > 0) {
      metaLeft.append(el('span', '', `${agent.stepCount} 步`));
    }
    const relTime = formatRelativeTime(agent.updatedAt);
    if (relTime) {
      const timeSpan = el('span', 'rel-time', relTime);
      timeSpan.dataset.ts = String(agent.updatedAt);
      timeSpan.title = formatTime(agent.updatedAt);
      metaLeft.append(timeSpan);
    }
    if (agent.unread > 0) {
      metaLeft.append(el('span', 'unread-pill', `${agent.unread} 未读`));
    }
    footer.append(metaLeft);

    if (agent.canOpen) {
      footer.append(el('span', 'open-cta', '查看对话 →'));
    }

    body.append(topRow, subEl, actEl, footer);
    card.append(avatar, body);
    return card;
  }

  function sortAgents(list) {
    return list.slice().sort((a, b) => {
      const rankA = STATUS_META[a.status]?.rank ?? 9;
      const rankB = STATUS_META[b.status]?.rank ?? 9;
      if (rankA !== rankB) return rankA - rankB;
      if (a.isCoordinator !== b.isCoordinator) return a.isCoordinator ? -1 : 1;
      if (a.kind !== b.kind) return a.kind === 'swarm' ? -1 : 1;
      return (b.updatedAt || 0) - (a.updatedAt || 0);
    });
  }

  function renderMembers(dispatch) {
    const prevScrollTop = dispatchMembersPanel ? dispatchMembersPanel.scrollTop : 0;
    dispatchLoading.hidden = true;
    renderSwarmGoal(dispatch.hasSwarm ? dispatch.swarm : null);

    const primaryAgents = sortAgents(dispatch.agents.filter((a) => !a.isSystem));
    const systemAgents = sortAgents(dispatch.agents.filter((a) => a.isSystem));

    if (!primaryAgents.length && !systemAgents.length) {
      dispatchEmpty.hidden = false;
      aranaraListEl.replaceChildren();
      systemGroupSlot.hidden = true;
      systemGroupSlot.replaceChildren();
      return;
    }

    dispatchEmpty.hidden = true;
    aranaraListEl.replaceChildren(...primaryAgents.map(buildAranaraCard));

    if (systemAgents.length > 0) {
      const group = el('div', systemExpanded ? 'system-group is-open' : 'system-group');
      const toggle = el('button', 'system-toggle');
      toggle.type = 'button';
      toggle.setAttribute('aria-expanded', systemExpanded ? 'true' : 'false');
      toggle.append(
        el('span', '', `🌿 巡林护卫 (${systemAgents.length})`),
        el('span', 'system-chevron', '▸')
      );

      const list = el('div', 'system-list');
      list.hidden = !systemExpanded;
      list.append(...systemAgents.map(buildAranaraCard));

      toggle.addEventListener('click', () => {
        systemExpanded = !systemExpanded;
        group.classList.toggle('is-open', systemExpanded);
        toggle.setAttribute('aria-expanded', systemExpanded ? 'true' : 'false');
        list.hidden = !systemExpanded;
      });

      group.append(toggle, list);
      systemGroupSlot.hidden = false;
      systemGroupSlot.replaceChildren(group);
    } else {
      systemGroupSlot.hidden = true;
      systemGroupSlot.replaceChildren();
    }

    if (dispatchMembersPanel && prevScrollTop > 0) {
      dispatchMembersPanel.scrollTop = prevScrollTop;
    }
  }

  // Safely tokenize board text into DOM nodes: handles inline `code`, [done], and @mentions via textContent
  function appendFormattedBoardText(container, text, memberDisplayMap, localizeMentions) {
    const str = String(text || '');
    const tokenRe = /(?<!`)`([^`\n]+)`(?!`)|(\[done\])|(^|[^A-Za-z0-9_.`])(@[a-zA-Z0-9_#-]+)/gi;
    let lastIndex = 0;
    let match;

    while ((match = tokenRe.exec(str)) !== null) {
      if (match.index > lastIndex) {
        container.append(document.createTextNode(str.slice(lastIndex, match.index)));
      }
      if (match[1] !== undefined) {
        container.append(el('code', 'board-code', match[1]));
      } else if (match[2]) {
        const donePill = el('span', 'done-tag', '✓ 已完成');
        donePill.title = '[done]';
        container.append(donePill);
      } else {
        if (match[3]) container.append(document.createTextNode(match[3]));
        const token = match[4];
        const lowerToken = token.toLowerCase();
        const isAll = lowerToken === '@all';
        if (isAll) {
          const pill = el('span', 'mention-tag is-all', localizeMentions ? '@全体伙伴' : token);
          pill.title = '@all';
          container.append(pill);
        } else {
          const rawKey = token.slice(1).toLowerCase();
          const localized = memberDisplayMap?.get(rawKey) || '';
          const label = localizeMentions && localized ? `@${localized}` : token;
          const pill = el('span', 'mention-tag', label);
          if (localized) pill.title = localizeMentions ? token : `@${localized}`;
          container.append(pill);
        }
      }
      lastIndex = tokenRe.lastIndex;
    }

    if (lastIndex < str.length) {
      container.append(document.createTextNode(str.slice(lastIndex)));
    }
  }

  function isBoardNearBottom() {
    if (!boardFeedEl) return true;
    const distance = boardFeedEl.scrollHeight - boardFeedEl.scrollTop - boardFeedEl.clientHeight;
    return distance <= 52;
  }

  function scrollBoardToBottom() {
    if (!boardFeedEl) return;
    boardFeedEl.scrollTop = boardFeedEl.scrollHeight;
    boardStickBottom = true;
    boardJumpBtn.hidden = true;
  }

  function renderBoard(dispatch) {
    const swarm = dispatch.swarm;
    if (!dispatch.hasSwarm || !swarm) {
      channelBarEl.hidden = true;
      boardFeedEl.replaceChildren(el('div', 'board-empty', '当前对话尚未开启蜂群留言板。'));
      boardJumpBtn.hidden = true;
      return;
    }

    const wasNearBottom = boardStickBottom || isBoardNearBottom();
    const prevScrollTop = boardFeedEl.scrollTop;

    // Build sender -> Aranara key & rawName -> Chinese displayName lookup maps
    const agentSpriteMap = new Map();
    const memberDisplayMap = new Map();
    for (const a of dispatch.agents) {
      agentSpriteMap.set(a.name.toLowerCase(), a.aranara);
      if (a.rawName) {
        agentSpriteMap.set(a.rawName.toLowerCase(), a.aranara);
        memberDisplayMap.set(a.rawName.toLowerCase(), a.name);
      }
    }
    if (swarm.memberNames && typeof swarm.memberNames === 'object') {
      for (const [rawKey, displayVal] of Object.entries(swarm.memberNames)) {
        if (rawKey && displayVal) {
          memberDisplayMap.set(rawKey.toLowerCase(), String(displayVal));
        }
      }
    }

    // Channel filter chips (only when > 1 channel)
    const channels = Array.isArray(swarm.channels) ? swarm.channels : [];
    if (channels.length > 1) {
      if (selectedChannel && !channels.includes(selectedChannel)) {
        selectedChannel = '';
      }
      const chips = [];
      const allBtn = el('button', selectedChannel === '' ? 'channel-chip is-active' : 'channel-chip', '全部');
      allBtn.type = 'button';
      allBtn.addEventListener('click', () => {
        selectedChannel = '';
        if (lastDispatchData) renderBoard(lastDispatchData);
      });
      chips.push(allBtn);

      for (const ch of channels) {
        const btn = el(
          'button',
          selectedChannel === ch ? 'channel-chip is-active' : 'channel-chip',
          `#${ch}`
        );
        btn.type = 'button';
        btn.addEventListener('click', () => {
          selectedChannel = ch;
          if (lastDispatchData) renderBoard(lastDispatchData);
        });
        chips.push(btn);
      }
      channelBarEl.hidden = false;
      channelBarEl.replaceChildren(...chips);
    } else {
      selectedChannel = '';
      channelBarEl.hidden = true;
      channelBarEl.replaceChildren();
    }

    const allMsgs = (Array.isArray(swarm.messages) ? swarm.messages : []).filter(
      (m) => !(m?.isControl && !String(m?.text || '').trim())
    );
    const filtered = selectedChannel
      ? allMsgs.filter((m) => String(m?.channel || 'main') === selectedChannel)
      : allMsgs;

    if (!filtered.length) {
      boardFeedEl.replaceChildren(el('div', 'board-empty', '留言板还是空的，兰纳罗们传回消息后会出现在这里～'));
      boardJumpBtn.hidden = true;
      return;
    }

    const localizeMentions = translateMode === 'zh';

    const nodes = filtered.map((m) => {
      const rawSender = String(m?.agent || m?.sender || 'aranara');
      const displaySender = String(
        m?.agentDisplayName || memberDisplayMap.get(rawSender.toLowerCase()) || rawSender
      );
      const seq = Number(m?.seq ?? 0) || 0;
      const rawText = String(m?.text || '');
      const shownText = pickText(rawText, m?.textZh);
      const isDone = Boolean(m?.isDone || /\[done\]/i.test(rawText));
      const channel = String(m?.channel || '');
      const spriteKey = safeAranaraKey(
        m?.aranara || agentSpriteMap.get(rawSender.toLowerCase()) || 'arama'
      );

      const row = el('article', isDone ? 'board-msg is-done-msg' : 'board-msg');

      const avWrap = el('div', 'board-avatar-wrap');
      const avTips = [];
      if (rawSender !== displaySender) avTips.push(rawSender);
      if (m?.darshan) avTips.push(String(m.darshan));
      if (avTips.length) avWrap.title = avTips.join(' · ');
      const avImg = el('img', 'board-avatar');
      avImg.src = `/aranara/${spriteKey}`;
      avImg.alt = displaySender;
      avImg.draggable = false;
      avWrap.append(avImg);

      const body = el('div', 'board-msg-body');

      const head = el('div', 'board-msg-head');
      const senderWrap = el('div', 'board-sender-wrap');
      const senderEl = el('span', 'board-sender', displaySender);
      const senderTips = [];
      if (rawSender !== displaySender) senderTips.push(rawSender);
      if (m?.darshan) senderTips.push(String(m.darshan));
      if (senderTips.length) senderEl.title = senderTips.join(' · ');
      senderWrap.append(senderEl);
      if (seq > 0) senderWrap.append(el('span', 'board-seq', `#${seq}`));
      if (channel && channel !== 'main') {
        senderWrap.append(el('span', 'board-channel-tag', `#${channel}`));
      }

      const ts = parseTimestamp(m?.ts || m?.time || m?.at);
      const timeLabel = formatRelativeTime(ts) || String(m?.time || '').slice(11, 16);
      const timeEl = el('span', 'board-time rel-time', timeLabel);
      if (ts) timeEl.dataset.ts = String(ts);
      if (m?.time) timeEl.title = String(m.time);

      head.append(senderWrap, timeEl);

      const lineCount = shownText.split('\n').length;
      const isLong = shownText.length > BOARD_LONG_CHARS || lineCount > BOARD_LONG_LINES;
      const isExpanded = expandedBoardSeqs.has(seq);

      const textEl = el('div', isLong && !isExpanded ? 'board-text is-clamped' : 'board-text');
      appendFormattedBoardText(textEl, shownText, memberDisplayMap, localizeMentions);
      body.append(head, textEl);

      if (isLong) {
        const expBtn = el('button', 'board-expand-btn', isExpanded ? '收起' : '展开全部');
        expBtn.type = 'button';
        expBtn.addEventListener('click', () => {
          if (expandedBoardSeqs.has(seq)) expandedBoardSeqs.delete(seq);
          else expandedBoardSeqs.add(seq);
          const nowExp = expandedBoardSeqs.has(seq);
          textEl.classList.toggle('is-clamped', !nowExp);
          expBtn.textContent = nowExp ? '收起' : '展开全部';
        });
        body.append(expBtn);
      }

      row.append(avWrap, body);
      return row;
    });

    boardFeedEl.replaceChildren(...nodes);

    if (wasNearBottom) {
      requestAnimationFrame(scrollBoardToBottom);
    } else {
      boardFeedEl.scrollTop = prevScrollTop;
      boardJumpBtn.hidden = false;
    }
  }

  function renderTranslationIndicator(translation) {
    if (!translatingPill) return;
    const pending = Number(translation?.pending || 0) || 0;
    const show = translateMode === 'zh' && Boolean(translation?.enabled) && pending > 0;
    translatingPill.hidden = !show;
    if (show) {
      translatingPillText.textContent = '译中…';
      translatingPill.title = `正在后台翻译 ${pending} 条文本`;
    }
  }

  function renderDispatchView(dispatch) {
    renderCountPills(dispatch.counts);
    renderTranslationIndicator(dispatch.translation);

    // Sync top-level dispatch summary so stage badges stay in sync on return
    dispatchSummary = {
      hasSwarm: dispatch.hasSwarm,
      total: dispatch.counts.total,
      activeTotal: dispatch.counts.activeTotal,
      working: dispatch.counts.working,
      waiting: dispatch.counts.waiting,
      needsYou: dispatch.counts.needsYou,
      done: dispatch.counts.done,
      error: dispatch.counts.error,
      killed: dispatch.counts.killed,
    };
    renderDispatchSummaryBadges();

    // Tabs visibility (only show segmented tabs when hasSwarm is true)
    dispatchTabsEl.hidden = !dispatch.hasSwarm;
    if (dispatch.hasSwarm) {
      const memberCount = dispatch.agents.filter((a) => !a.isSystem).length;
      membersTabCount.hidden = memberCount === 0;
      membersTabCount.textContent = String(memberCount);

      const msgCount = dispatch.swarm?.boardCount || dispatch.swarm?.messages?.length || 0;
      boardTabCount.hidden = msgCount === 0;
      boardTabCount.textContent = String(msgCount);
    } else if (dispatchTab !== 'members') {
      setDispatchTab('members');
    }

    renderMembers(dispatch);
    if (dispatch.hasSwarm) {
      renderBoard(dispatch);
    }
    if (settingsOpen && dispatch.translation) {
      updateSettingsStatusLine({ stats: dispatch.translation });
    }
  }

  // ==================== TRANSLATION SETTINGS POPOVER ====================
  function setSettingsBusy(busy) {
    settingsBusy = busy;
    tsTestBtn.disabled = busy;
    tsClearCacheBtn.disabled = busy;
    tsSaveBtn.disabled = busy;
  }

  function syncProviderGroups() {
    const provider = tsProvider.value;
    tsOllamaGroup.hidden = provider !== 'ollama';
    tsOpenaiGroup.hidden = provider !== 'openai';
  }

  function updateSettingsStatusLine(info) {
    const stats = info?.stats && typeof info.stats === 'object' ? info.stats : info;
    const cached = Number(stats?.cached ?? lastDispatchData?.translation?.cached ?? 0) || 0;
    const pending = Number(stats?.pending ?? lastDispatchData?.translation?.pending ?? 0) || 0;
    const lastError = String(stats?.lastError ?? lastDispatchData?.translation?.lastError ?? '').trim();
    const base = pending > 0 ? `已缓存 ${cached} 条 · 后台翻译中 (${pending})` : `已缓存 ${cached} 条译文`;
    if (lastError) {
      tsStatusLine.textContent = `${base} · 最近提示：${lastError}`;
      tsStatusLine.classList.add('has-error');
    } else {
      tsStatusLine.textContent = base;
      tsStatusLine.classList.remove('has-error');
    }
  }

  function showSettingsTestResult(text, isError = false) {
    tsTestResult.textContent = text;
    tsTestResult.classList.toggle('is-error', isError);
    tsTestResult.hidden = false;
  }

  function populateSettingsForm(cfg) {
    loadedTranslateConfig = cfg || {};
    const provider =
      cfg?.enabled === false || cfg?.provider === 'off'
        ? 'off'
        : String(cfg?.provider || 'auto');
    tsProvider.value = ['auto', 'ollama', 'openai', 'off'].includes(provider) ? provider : 'auto';
    tsOllamaUrl.value = String(cfg?.ollamaUrl || 'http://127.0.0.1:11434');
    tsOllamaModel.value = String(cfg?.ollamaModel || 'qwen2.5:3b');
    tsOpenaiBaseUrl.value = String(cfg?.openaiBaseUrl || 'https://api.openai.com/v1');
    tsOpenaiModel.value = String(cfg?.openaiModel || 'gpt-4o-mini');
    tsOpenaiApiKey.value = '';
    tsClearApiKey.checked = false;

    const hasKey = Boolean(cfg?.hasApiKey);
    if (hasKey) {
      tsOpenaiApiKey.placeholder = '已保存（留空保持不变）';
      const preview = String(cfg?.apiKeyPreview || cfg?.apiKeyMasked || '').trim();
      tsApiKeyHint.textContent = preview ? `已保存：${preview}` : '已保存密钥';
      tsApiKeyMetaRow.hidden = false;
    } else {
      tsOpenaiApiKey.placeholder = '输入 API Key（本地接口可留空）';
      tsApiKeyHint.textContent = '';
      tsApiKeyMetaRow.hidden = true;
    }

    syncProviderGroups();
    updateSettingsStatusLine(cfg);
  }

  function collectSettingsPayload() {
    const provider = tsProvider.value || 'auto';
    const payload = {
      enabled: provider !== 'off',
      provider,
      ollamaUrl: tsOllamaUrl.value.trim(),
      ollamaModel: tsOllamaModel.value.trim(),
      openaiBaseUrl: tsOpenaiBaseUrl.value.trim(),
      openaiModel: tsOpenaiModel.value.trim(),
    };
    const keyVal = tsOpenaiApiKey.value.trim();
    if (keyVal) {
      payload.openaiApiKey = keyVal;
    } else if (tsClearApiKey.checked) {
      payload.clearApiKey = true;
    }
    return payload;
  }

  async function loadTranslateConfig() {
    try {
      const res = await apiFetch('/api/translate/config', { method: 'GET' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const cfg = await res.json();
      populateSettingsForm(cfg);
    } catch {
      populateSettingsForm(loadedTranslateConfig || {});
      updateSettingsStatusLine({
        cached: lastDispatchData?.translation?.cached || 0,
        lastError: '暂时无法读取翻译配置',
      });
    }
  }

  function openTranslateSettings() {
    if (settingsOpen) return;
    settingsOpen = true;
    translateSettingsBackdrop.hidden = false;
    translateSettingsBtn.classList.add('is-open');
    translateSettingsBtn.setAttribute('aria-expanded', 'true');
    tsTestResult.hidden = true;
    tsTestResult.textContent = '';
    loadTranslateConfig();
    tsProvider.focus({ preventScroll: true });
  }

  function closeTranslateSettings({ restoreFocus = true } = {}) {
    if (!settingsOpen) return;
    settingsOpen = false;
    translateSettingsBackdrop.hidden = true;
    translateSettingsBtn.classList.remove('is-open');
    translateSettingsBtn.setAttribute('aria-expanded', 'false');
    if (restoreFocus) {
      translateSettingsBtn.focus({ preventScroll: true });
    }
  }

  async function postJson(url, payload = {}) {
    const res = await apiFetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    let data = null;
    try {
      data = await res.json();
    } catch {
      data = null;
    }
    if (!res.ok) {
      const errMsg = data?.error || `请求失败 (${res.status})`;
      throw new Error(errMsg);
    }
    return data || {};
  }

  async function handleTestTranslation() {
    if (settingsBusy) return;
    setSettingsBusy(true);
    showSettingsTestResult('正在测试翻译连接…', false);
    try {
      const payload = collectSettingsPayload();
      const data = await postJson('/api/translate/test', payload);
      if (data.ok) {
        const providerTag = data.providerUsed || payload.provider;
        const latencyTag = Number.isFinite(data.latencyMs) ? ` · ${data.latencyMs}ms` : '';
        const sampleText =
          data.original && data.translated
            ? `：${data.original} → ${data.translated}`
            : data.translated
              ? `：${data.translated}`
              : '';
        showSettingsTestResult(`✓ 连接成功（${providerTag}${latencyTag}）${sampleText}`, false);
      } else {
        showSettingsTestResult(`✕ 测试失败：${data.error || '未能完成翻译'}`, true);
      }
    } catch (err) {
      showSettingsTestResult(`✕ 测试失败：${err?.message || '网络异常'}`, true);
    } finally {
      setSettingsBusy(false);
    }
  }

  async function handleClearTranslateCache() {
    if (settingsBusy) return;
    setSettingsBusy(true);
    try {
      const data = await postJson('/api/translate/clear-cache', {});
      updateSettingsStatusLine({ cached: Number(data?.cached ?? 0) || 0, lastError: '' });
      showSettingsTestResult('✓ 已清空本地翻译缓存，将按需重新翻译。', false);
      dispatchEtag = '';
      pollDispatch();
      showToast('翻译缓存已清空');
    } catch (err) {
      showSettingsTestResult(`✕ 清空缓存失败：${err?.message || '网络异常'}`, true);
    } finally {
      setSettingsBusy(false);
    }
  }

  async function handleSaveTranslateConfig() {
    if (settingsBusy) return;
    setSettingsBusy(true);
    try {
      const payload = collectSettingsPayload();
      const data = await postJson('/api/translate/config', payload);
      populateSettingsForm(data?.config || data);
      if (payload.provider !== 'off' && translateMode !== 'zh') {
        translateMode = 'zh';
        saveTranslateMode(translateMode);
        syncTranslateToggleUI();
      }
      dispatchEtag = '';
      closeTranslateSettings();
      pollDispatch();
      showToast(payload.provider === 'off' ? '已关闭内容翻译（保留兰纳罗汉化名）' : '翻译设置已保存并生效');
    } catch (err) {
      showSettingsTestResult(`✕ 保存失败：${err?.message || '配置无效'}`, true);
    } finally {
      setSettingsBusy(false);
    }
  }

  function refreshRelativeTimes() {
    if (activeView !== 'dispatch') return;
    const nodes = dispatchView.querySelectorAll('.rel-time[data-ts]');
    for (const node of nodes) {
      const ts = Number(node.dataset.ts);
      if (!ts) continue;
      const next = formatRelativeTime(ts);
      if (next && node.textContent !== next) node.textContent = next;
    }
  }

  // ==================== NETWORK POLLING ====================
  function handleConversationChange(conv) {
    if (conv === lastConvId) return;
    lastConvId = conv;
    lastStateEtag = '';
    dispatchEtag = '';
    lastDispatchData = null;
    selectedChannel = '';
    expandedBoardSeqs.clear();
    boardStickBottom = true;
    dispatchSummary = {
      hasSwarm: false,
      total: 0,
      working: 0,
      waiting: 0,
      needsYou: 0,
      done: 0,
      error: 0,
    };
    renderDispatchSummaryBadges();
  }

  async function pollState() {
    try {
      const conv = currentConv();
      handleConversationChange(conv);

      const qs = new URLSearchParams();
      if (conv) qs.set('conversationId', conv);
      if (lastStateEtag) qs.set('etag', lastStateEtag);
      const res = await apiFetch(`/api/state?${qs.toString()}`, { method: 'GET' });
      if (!res.ok) return;
      const data = await res.json();
      if (data.etag) lastStateEtag = data.etag;
      if (data.unchanged) return;

      lastLiveState = data;
      activityMeta.textContent =
        data.source === 'hook'
          ? 'Hook 实时同步'
          : data.source === 'transcript'
            ? '对话同步'
            : '就绪';
      renderHistory(data.history);

      const nextSummary = normalizeDispatchSummary(data.dispatchSummary);
      if (nextSummary) {
        dispatchSummary = nextSummary;
        renderDispatchSummaryBadges();
      }

      if (autoMode) {
        applyPoseVisual(data.pose || 'idle', data);
      }
    } catch {
      // transient poll error; retry on next tick
    }
  }

  async function pollDispatch() {
    if (activeView !== 'dispatch' || dispatchPollInFlight) return;
    dispatchPollInFlight = true;
    const token = dispatchFetchToken;

    try {
      const conv = currentConv();
      handleConversationChange(conv);

      const qs = new URLSearchParams();
      if (conv) qs.set('conversationId', conv);
      if (dispatchEtag) qs.set('etag', dispatchEtag);

      const res = await apiFetch(`/api/dispatch?${qs.toString()}`, { method: 'GET' });
      if (!res.ok) return;
      const data = await res.json();
      if (activeView !== 'dispatch' || token !== dispatchFetchToken) return;

      if (data.etag) dispatchEtag = data.etag;
      if (data.unchanged) return;

      const normalized = normalizeDispatchPayload(data);
      lastDispatchData = normalized;
      renderDispatchView(normalized);
    } catch {
      // transient poll error; show empty gracefully if first load failed
      if (activeView === 'dispatch' && !lastDispatchData) {
        dispatchLoading.hidden = true;
        dispatchEmpty.hidden = false;
      }
    } finally {
      dispatchPollInFlight = false;
    }
  }

  function startDispatchPolling() {
    stopDispatchPolling();
    dispatchFetchToken++;
    pollDispatch();
    dispatchPollTimer = setInterval(pollDispatch, DISPATCH_POLL_MS);
  }

  function stopDispatchPolling() {
    dispatchFetchToken++;
    if (dispatchPollTimer) {
      clearInterval(dispatchPollTimer);
      dispatchPollTimer = null;
    }
  }

  // ==================== EVENT WIRING ====================
  autoBtn.addEventListener('click', () => {
    setAutoMode(!autoMode);
  });

  for (const btn of poseBtns) {
    btn.addEventListener('click', () => {
      const pose = btn.dataset.pose;
      const meta = POSE_META[pose] || POSE_META.idle;
      setAutoMode(false);
      applyPoseVisual(pose, {
        label: `${meta.label}（预览）`,
        detail: meta.detail,
        quote: meta.quote,
        isManual: true,
      });
      scheduleManualAutoResume();
    });
  }

  aranaraHotspot.addEventListener('click', () => {
    openDispatchView();
  });

  backToStageBtn.addEventListener('click', () => {
    closeDispatchView();
  });

  translateToggleBtn.addEventListener('click', () => {
    translateMode = translateMode === 'zh' ? 'orig' : 'zh';
    saveTranslateMode(translateMode);
    syncTranslateToggleUI();
    if (lastDispatchData) {
      renderDispatchView(lastDispatchData);
    }
  });

  translateSettingsBtn.addEventListener('click', () => {
    if (settingsOpen) closeTranslateSettings();
    else openTranslateSettings();
  });

  closeSettingsBtn.addEventListener('click', () => {
    closeTranslateSettings();
  });

  translateSettingsBackdrop.addEventListener('click', (ev) => {
    if (ev.target === translateSettingsBackdrop) {
      closeTranslateSettings();
    }
  });

  tsProvider.addEventListener('change', () => {
    syncProviderGroups();
    tsTestResult.hidden = true;
  });

  tsTestBtn.addEventListener('click', () => {
    handleTestTranslation();
  });

  tsClearCacheBtn.addEventListener('click', () => {
    handleClearTranslateCache();
  });

  tsSaveBtn.addEventListener('click', () => {
    handleSaveTranslateConfig();
  });

  tabMembersBtn.addEventListener('click', () => setDispatchTab('members'));
  tabBoardBtn.addEventListener('click', () => setDispatchTab('board'));

  boardFeedEl.addEventListener('scroll', () => {
    const near = isBoardNearBottom();
    boardStickBottom = near;
    boardJumpBtn.hidden = near;
  });

  boardJumpBtn.addEventListener('click', () => {
    scrollBoardToBottom();
  });

  document.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') {
      if (settingsOpen) {
        ev.preventDefault();
        closeTranslateSettings();
      } else if (activeView === 'dispatch') {
        ev.preventDefault();
        closeDispatchView();
      }
    }
  });

  // Sync hotspot rect on image load and container resize
  if (delegateImg) {
    delegateImg.addEventListener('load', syncHotspotRect);
  }
  if (typeof ResizeObserver !== 'undefined' && spriteFrame) {
    const ro = new ResizeObserver(() => syncHotspotRect());
    ro.observe(spriteFrame);
  }
  window.addEventListener('resize', syncHotspotRect);

  // Initial layout & state sync
  syncTranslateToggleUI();
  syncHotspotRect();
  updateHotspotAccessibility();
  renderDispatchSummaryBadges();
  pollState();
  setInterval(pollState, STATE_POLL_MS);
  setInterval(refreshRelativeTimes, 10000);
})();
