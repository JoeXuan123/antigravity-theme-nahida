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

  const params = new URLSearchParams(window.location.search);
  const currentConv = () => window.sidecar?.conversationId || params.get('conversationId') || '';
  const apiFetch = window.sidecar?.fetch ? window.sidecar.fetch.bind(window.sidecar) : fetch;

  const statusLabelEl = document.getElementById('statusLabel');
  const statusDetailEl = document.getElementById('statusDetail');
  const nahidaQuoteEl = document.getElementById('nahidaQuote');
  const syncBadgeEl = document.getElementById('syncBadge');
  const autoBtn = document.getElementById('autoBtn');
  const autoBtnText = document.getElementById('autoBtnText');
  const activityList = document.getElementById('activityList');
  const activityMeta = document.getElementById('activityMeta');
  const poseImgs = Array.from(document.querySelectorAll('.pose-img'));
  const poseBtns = Array.from(document.querySelectorAll('.pose-btn'));

  let autoMode = true;
  let manualTimer = null;
  let lastEtag = '';
  let lastLiveState = null;
  let activePose = 'idle';

  function formatTime(ts) {
    if (!ts) return '';
    const d = new Date(ts);
    const pad = (n) => String(n).padStart(2, '0');
    return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  }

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
      activityList.innerHTML = '<li class="activity-empty">发起对话或调用工具后，这里会同步记录纳西妲的响应动作。</li>';
      return;
    }
    const items = history.slice(0, 4).map((entry) => {
      const icon = POSE_META[entry.pose]?.icon || '🌿';
      const text = `${icon} ${entry.detail || entry.event || entry.pose}`;
      const time = formatTime(entry.at);
      const li = document.createElement('li');
      li.className = 'activity-item';
      const spanText = document.createElement('span');
      spanText.className = 'activity-text';
      spanText.textContent = text;
      const spanTime = document.createElement('span');
      spanTime.className = 'activity-time';
      spanTime.textContent = time;
      li.append(spanText, spanTime);
      return li;
    });
    activityList.replaceChildren(...items);
  }

  function setAutoMode(enabled) {
    autoMode = enabled;
    if (manualTimer) {
      clearTimeout(manualTimer);
      manualTimer = null;
    }
    autoBtn.classList.toggle('is-active', autoMode);
    autoBtnText.textContent = autoMode ? '自动跟随' : '手动预览';
    syncBadgeEl.textContent = autoMode ? '实时跟随对话状态' : '手动预览中 · 点右侧恢复';
    if (autoMode && lastLiveState) {
      applyPoseVisual(lastLiveState.pose, lastLiveState);
    }
  }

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
      // Automatically resume live sync after 12 seconds if user forgets
      manualTimer = setTimeout(() => setAutoMode(true), 12000);
    });
  }

  async function pollState() {
    try {
      const conv = currentConv();
      const qs = new URLSearchParams();
      if (conv) qs.set('conversationId', conv);
      if (lastEtag) qs.set('etag', lastEtag);
      const res = await apiFetch(`/api/state?${qs.toString()}`, { method: 'GET' });
      if (!res.ok) return;
      const data = await res.json();
      if (data.etag) lastEtag = data.etag;
      if (data.unchanged) return;

      lastLiveState = data;
      activityMeta.textContent = data.source === 'hook' ? 'Hook 实时同步' : data.source === 'transcript' ? '对话同步' : '就绪';
      renderHistory(data.history);

      if (autoMode) {
        applyPoseVisual(data.pose || 'idle', data);
      }
    } catch {
      // transient poll error; retry on next tick
    }
  }

  // Initial sync + responsive 400ms polling (zero-cost when etag matches)
  pollState();
  setInterval(pollState, 400);
})();
