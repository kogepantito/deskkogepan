/**
 * DeskKogepan Renderer Controller
 * Coordinates Pet Engine, Ultra-Compact 2-Line Gemini Mini, Gemini Live Voice,
 * Windows click-through transparency, and Browser Preview Mode fallback.
 */

(async function initDeskKogepan() {
  const isElectron = Boolean(window.deskKogepan && window.deskKogepan.isElectron);

  const DEFAULT_SETTINGS = {
    apiProvider: 'gemini',
    apiKey: '',
    geminiBaseUrl: '',
    textModel: 'gemini-3.8-flash',
    liveModel: 'gemini-live-1',
    openaiBaseUrl: 'https://openrouter.ai/api/v1',
    openaiApiKey: '',
    openaiModel: 'google/gemini-2.5-flash',
    proxyUrl: '',
    persona: 'kogepan',
    voiceName: 'Puck',
    micDeviceId: '',
    useGoogleSearch: true,
    freeRoam: true,
    petScale: 1.0,
    autoStart: false,
    alwaysOnTop: true,
  };

  // Fallback persistence when running in browser preview mode
  const bridge = isElectron
    ? window.deskKogepan
    : {
        isElectron: false,
        getSettings: async () => {
          try {
            return { ...DEFAULT_SETTINGS, ...JSON.parse(localStorage.getItem('deskkogepan_settings') || '{}') };
          } catch {
            return { ...DEFAULT_SETTINGS };
          }
        },
        saveSettings: async (partial) => {
          const cur = await bridge.getSettings();
          const next = { ...cur, ...partial };
          localStorage.setItem('deskkogepan_settings', JSON.stringify(next));
          return next;
        },
        setIgnoreMouseEvents: () => {},
        focusWindow: () => {},
        openExternal: (url) => window.open(url, '_blank', 'noopener'),
        captureScreenSnapshot: async () => null,
        onSettingsUpdated: () => {},
        onTriggerAction: () => {},
        onOpenMiniChat: () => {},
        onToggleMiniChat: () => {},
        onToggleLive: () => {},
        onOpenSettings: () => {},
        onDisplayResized: () => {},
      };

  let settings = await bridge.getSettings();

  // DOM refs
  const miniEl = document.getElementById('gemini-mini');
  const miniQaEl = document.getElementById('mini-qa');
  const qaQText = document.getElementById('qa-q-text');
  const qaAText = document.getElementById('qa-a-text');
  const qaATag = document.getElementById('qa-a-tag');
  const btnExpand = document.getElementById('btn-expand');
  const btnClearQa = document.getElementById('btn-clear-qa');

  const miniForm = document.getElementById('mini-form');
  const miniInput = document.getElementById('mini-input');
  const btnSend = document.getElementById('btn-send');
  const btnLive = document.getElementById('btn-live');
  const btnSettings = document.getElementById('btn-settings');
  const btnCloseMini = document.getElementById('btn-close-mini');

  const liveStrip = document.getElementById('live-strip');
  const liveStatusText = document.getElementById('live-status-text');
  const liveBars = Array.from(document.querySelectorAll('.live-meter .bar'));
  const btnLiveMute = document.getElementById('btn-live-mute');
  const btnLiveScreen = document.getElementById('btn-live-screen');
  const btnLiveStop = document.getElementById('btn-live-stop');

  const hoverChatBtn = document.getElementById('hover-chat-btn');
  const hoverLiveBtn = document.getElementById('hover-live-btn');
  const hoverMenuBtn = document.getElementById('hover-menu-btn');

  const ctxMenu = document.getElementById('pet-context-menu');
  const ctxActionGrid = document.getElementById('ctx-action-grid');
  const ctxClose = document.getElementById('ctx-close');
  const ctxToggleRoam = document.getElementById('ctx-toggle-roam');
  const ctxOpenChat = document.getElementById('ctx-open-chat');
  const ctxOpenLive = document.getElementById('ctx-open-live');
  const ctxOpenSettings = document.getElementById('ctx-open-settings');

  const settingsModal = document.getElementById('settings-modal');
  const btnCloseSettings = document.getElementById('btn-close-settings');
  const btnSaveSettings = document.getElementById('btn-save-settings');
  const linkGetKey = document.getElementById('link-get-key');

  const previewBanner = document.getElementById('preview-banner');
  const previewActionPills = document.getElementById('preview-action-pills');

  // State
  let miniOpen = false;
  let isQuerying = false;
  let isClickThrough = true;
  const actionButtons = new Map();
  const previewButtons = new Map();

  const textClient = new window.GeminiTextClient();

  // Initialize Pet Engine
  const pet = new window.KogepanPet({
    onPositionChange: () => {
      if (miniOpen) positionMiniNearPet();
    },
    onActionChange: (actionId) => {
      highlightActiveAction(actionId);
    },
    onSingleClick: () => {
      hideContextMenu();
      toggleMiniChat();
    },
    onRightClick: (cx, cy) => {
      openContextMenu(cx, cy);
    },
  });

  // Initialize Gemini Live Client
  const liveClient = new window.GeminiLiveClient({
    onStateChange: (state, meta = {}) => {
      const active = state === 'connecting' || state === 'live';
      btnLive.classList.toggle('active', active);
      hoverLiveBtn.classList.toggle('live-on', active);
      liveStrip.classList.toggle('hidden', !active);
      pet.setLiveVisual(state === 'live');

      if (state === 'connecting') {
        liveStatusText.textContent = 'Gemini Live 連線中…';
        openMiniChat(false);
      } else if (state === 'live') {
        if (meta.micAvailable) {
          liveStatusText.textContent = 'Gemini Live 聆聽中…直接講嘢就得';
          btnLiveMute.classList.remove('hidden');
        } else {
          liveStatusText.textContent = 'Gemini Live（無咪模式：打字問，焦麵包開聲答）';
          btnLiveMute.classList.add('hidden');
        }
        qaATag.textContent = 'Live';
        qaATag.classList.add('live-tag');
        openMiniChat(!meta.micAvailable);
      } else {
        qaATag.textContent = '焦';
        qaATag.classList.remove('live-tag');
        btnLiveMute.classList.remove('hidden', 'muted');
        btnLiveMute.textContent = '🎤';
      }
      positionMiniNearPet();
    },
    onStatusNotice: (notice) => {
      if (!notice) return;
      showQa('🎙️ Gemini Live', notice, true);
    },
    onUserTranscript: (text) => {
      if (!text) return;
      showQa(text, qaAText.textContent || '聆聽中…', true);
    },
    onModelTranscript: (text) => {
      if (!text) return;
      showQa(qaQText.textContent || '🎙️ 語音對話', text, true);
    },
    onAudioLevel: (rms) => {
      const level = Math.min(1, rms * 9);
      liveBars.forEach((bar, i) => {
        const wave = Math.max(4, Math.round(4 + level * (10 + (i % 2) * 4)));
        bar.style.height = `${wave}px`;
      });
    },
    onModelSpeaking: (speaking) => {
      if (liveClient.state === 'live') {
        if (liveClient.micAvailable) {
          liveStatusText.textContent = speaking ? '焦麵包講緊嘢…（隨時可以插咀）' : 'Gemini Live 聆聽中…';
        } else {
          liveStatusText.textContent = speaking ? '焦麵包開聲答緊你…' : 'Gemini Live（無咪模式：打字問，焦麵包開聲答）';
        }
      }
    },
    onError: (errMsg) => {
      showQa('🎙️ Gemini Live', errMsg, false);
      pet.sayWhisper('Live 連線出咗啲問題…');
    },
  });

  // Apply loaded settings
  function applySettingsToRuntime(s) {
    settings = { ...DEFAULT_SETTINGS, ...s };
    pet.applyScale(settings.petScale);
    pet.setFreeRoam(settings.freeRoam);
    ctxToggleRoam.textContent = settings.freeRoam ? '🚶 自由走動：開' : '🚶 自由走動：關';
  }
  applySettingsToRuntime(settings);

  // Build 10-action buttons in context menu & preview bar

  for (const a of window.KOGEPAN_ACTIONS) {
    const btn = document.createElement('button');
    btn.className = 'ctx-action-btn';
    btn.textContent = `${a.emoji} ${a.name}`;
    btn.addEventListener('click', () => {
      pet.triggerAction(a.id);
      hideContextMenu();
    });
    ctxActionGrid.appendChild(btn);
    actionButtons.set(a.id, btn);

    if (!isElectron) {
      const pill = document.createElement('button');
      pill.className = 'preview-pill';
      pill.textContent = `${a.emoji} ${a.name}`;
      pill.addEventListener('click', () => pet.triggerAction(a.id));
      previewActionPills.appendChild(pill);
      previewButtons.set(a.id, pill);
    }
  }

  function highlightActiveAction(actionId) {
    for (const [id, el] of actionButtons.entries()) {
      el.classList.toggle('active', id === actionId);
    }
    for (const [id, el] of previewButtons.entries()) {
      el.classList.toggle('active', id === actionId);
    }
  }
  highlightActiveAction(pet.currentAction);

  // Enable Browser Preview Mode when opened outside Electron
  if (!isElectron) {
    document.body.classList.add('preview-mode');
    previewBanner.classList.remove('hidden');
  }

  // =========================
  // WINDOWS CLICK-THROUGH HIT TEST
  // =========================
  function updateClickThrough(shouldIgnore) {
    if (!isElectron) return;
    if (shouldIgnore === isClickThrough) return;
    isClickThrough = shouldIgnore;
    bridge.setIgnoreMouseEvents(shouldIgnore);
  }

  if (isElectron) {
    window.addEventListener('mousemove', (e) => {
      if (pet.isDragging || !settingsModal.classList.contains('hidden')) {
        updateClickThrough(false);
        return;
      }
      const el = document.elementFromPoint(e.clientX, e.clientY);
      const overInteractive = Boolean(el && el.closest('.interactive'));
      updateClickThrough(!overInteractive);
    });
  }

  // =========================
  // ULTRA-COMPACT 2-LINE MINI CHAT
  // =========================
  function positionMiniNearPet() {
    const b = pet.getBounds();
    const mw = miniEl.offsetWidth || 324;
    const mh = miniEl.offsetHeight || 52;
    const margin = 12;

    // Prefer above pet centered; if near top, place below pet
    let left = b.x + b.width / 2 - mw / 2;
    let top = b.y - mh - 10;

    if (top < margin) {
      top = b.y + b.height + 10;
    }
    if (top + mh > window.innerHeight - margin) {
      top = Math.max(margin, window.innerHeight - mh - margin);
    }
    left = Math.max(margin, Math.min(window.innerWidth - mw - margin, left));

    miniEl.style.left = `${Math.round(left)}px`;
    miniEl.style.top = `${Math.round(top)}px`;
  }

  function openMiniChat(focusInput = true) {
    miniOpen = true;
    pet.hideWhisper();
    miniEl.classList.remove('hidden');
    positionMiniNearPet();
    if (focusInput) {
      bridge.focusWindow();
      setTimeout(() => miniInput.focus(), 20);
    }
  }

  function closeMiniChat() {
    miniOpen = false;
    miniEl.classList.add('hidden');
    miniInput.blur();
  }

  function toggleMiniChat() {
    if (miniOpen) {
      closeMiniChat();
    } else {
      openMiniChat(true);
    }
  }

  function showQa(question, answer, isLive = false) {
    qaQText.textContent = question;
    qaAText.textContent = answer;
    qaATag.textContent = isLive ? 'Live' : '焦';
    qaATag.classList.toggle('live-tag', isLive);
    miniQaEl.classList.remove('hidden');
    positionMiniNearPet();
  }

  function clearQa() {
    miniQaEl.classList.add('hidden');
    miniQaEl.classList.remove('expanded');
    qaQText.textContent = '';
    qaAText.textContent = '';
    textClient.clearHistory();
    positionMiniNearPet();
  }

  async function handleAskSubmit(e) {
    e.preventDefault();
    const q = miniInput.value.trim();
    if (!q || isQuerying) return;

    miniInput.value = '';

    // If Gemini Live voice session is currently active, send text directly into the Live session!
    if (liveClient.state === 'live') {
      showQa(q, '焦麵包語音回覆中…', true);
      liveClient.sendText(q);
      return;
    }

    isQuerying = true;
    btnSend.disabled = true;
    showQa(q, '焦麵包拎起放大鏡諗緊…', false);
    pet.lockAction('think', null);

    try {
      const answer = await textClient.ask(q, settings);
      showQa(q, answer, false);
      pet.lockAction('talk', null);
      setTimeout(() => {
        if (!liveClient.isActive && !isQuerying) {
          pet.unlockAction();
        }
      }, 3200);
    } catch (err) {
      showQa(q, `出咗少少錯：${err.message}`, false);
      pet.unlockAction();
      pet.triggerAction('sigh', { whisper: '查唔到添…檢查下 API Key 呀' });
    } finally {
      isQuerying = false;
      btnSend.disabled = false;
    }
  }

  async function toggleGeminiLive() {
    if (liveClient.isActive) {
      await liveClient.disconnect();
      pet.sayWhisper('收返起耳機先…');
      return;
    }
    try {
      await liveClient.connect(settings);
    } catch (err) {
      openMiniChat(false);
      showQa('🎙️ Gemini Live', err.message, false);
      if (!settings.apiKey) {
        openSettingsModal();
      }
    }
  }

  // =========================
  // CONTEXT MENU & SETTINGS
  // =========================
  function openContextMenu(cx, cy) {
    ctxMenu.classList.remove('hidden');
    const mw = ctxMenu.offsetWidth || 256;
    const mh = ctxMenu.offsetHeight || 280;
    const left = Math.max(10, Math.min(window.innerWidth - mw - 10, cx));
    const top = Math.max(10, Math.min(window.innerHeight - mh - 10, cy));
    ctxMenu.style.left = `${Math.round(left)}px`;
    ctxMenu.style.top = `${Math.round(top)}px`;
  }

  function hideContextMenu() {
    ctxMenu.classList.add('hidden');
  }

  const tabProviderGemini = document.getElementById('tab-provider-gemini');
  const tabProviderOpenai = document.getElementById('tab-provider-openai');
  const sectionGemini = document.getElementById('section-gemini');
  const sectionOpenai = document.getElementById('section-openai');
  const linkOpenrouter = document.getElementById('link-openrouter');
  const presetChips = Array.from(document.querySelectorAll('.preset-chip'));

  const OPENAI_PRESETS = {
    openrouter: {
      base: 'https://openrouter.ai/api/v1',
      model: 'google/gemini-2.5-flash',
    },
    deepseek: {
      base: 'https://api.deepseek.com/v1',
      model: 'deepseek-chat',
    },
    groq: {
      base: 'https://api.groq.com/openai/v1',
      model: 'llama-3.3-70b-versatile',
    },
    ollama: {
      base: 'http://127.0.0.1:11434/v1',
      model: 'qwen2.5:7b',
    },
  };

  let editingProvider = 'gemini';

  function setProviderTab(provider) {
    editingProvider = provider === 'openai' ? 'openai' : 'gemini';
    tabProviderGemini.classList.toggle('active', editingProvider === 'gemini');
    tabProviderOpenai.classList.toggle('active', editingProvider === 'openai');
    sectionGemini.classList.toggle('hidden', editingProvider !== 'gemini');
    sectionOpenai.classList.toggle('hidden', editingProvider !== 'openai');
  }

  tabProviderGemini.addEventListener('click', () => setProviderTab('gemini'));
  tabProviderOpenai.addEventListener('click', () => setProviderTab('openai'));

  presetChips.forEach((chip) => {
    chip.addEventListener('click', () => {
      const preset = OPENAI_PRESETS[chip.dataset.preset];
      if (!preset) return;
      document.getElementById('set-openai-base').value = preset.base;
      document.getElementById('set-openai-model').value = preset.model;
    });
  });

  async function populateMicDevices(selectedId = '') {
    const selectEl = document.getElementById('set-mic-device');
    const badgeEl = document.getElementById('mic-count-badge');
    if (!selectEl) return;

    selectEl.innerHTML = '<option value="">系統預設（自動嘗試全部麥克風）</option>';
    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) {
        if (badgeEl) badgeEl.textContent = '未能列舉裝置';
        return;
      }
      const devices = await navigator.mediaDevices.enumerateDevices();
      const inputs = devices.filter(
        (d) => d.kind === 'audioinput' && d.deviceId && d.deviceId !== 'default' && d.deviceId !== 'communications'
      );
      if (badgeEl) {
        badgeEl.textContent = inputs.length ? `偵測到 ${inputs.length} 支麥克風` : '未偵測到麥克風';
      }
      inputs.forEach((dev, idx) => {
        const opt = document.createElement('option');
        opt.value = dev.deviceId;
        opt.textContent = dev.label || `麥克風裝置 ${idx + 1}`;
        selectEl.appendChild(opt);
      });
      if (selectedId && Array.from(selectEl.options).some((o) => o.value === selectedId)) {
        selectEl.value = selectedId;
      } else {
        selectEl.value = '';
      }
    } catch (_) {
      if (badgeEl) badgeEl.textContent = '無法讀取清單';
    }
  }

  function openSettingsModal() {
    hideContextMenu();
    setProviderTab(settings.apiProvider || 'gemini');
    document.getElementById('set-apikey').value = settings.apiKey || '';
    document.getElementById('set-gemini-base').value = settings.geminiBaseUrl || '';
    document.getElementById('set-text-model').value = settings.textModel || 'gemini-3.5-flash-lite';
    document.getElementById('set-live-model').value = settings.liveModel || 'gemini-live-1';
    document.getElementById('set-openai-key').value = settings.openaiApiKey || '';
    document.getElementById('set-openai-base').value = settings.openaiBaseUrl || 'https://openrouter.ai/api/v1';
    document.getElementById('set-openai-model').value = settings.openaiModel || 'google/gemini-2.5-flash';
    document.getElementById('set-proxy').value = settings.proxyUrl || '';
    document.getElementById('set-persona').value = settings.persona || 'kogepan';
    document.getElementById('set-voice').value = settings.voiceName || 'Puck';
    document.getElementById('set-scale').value = String(settings.petScale || 1);
    document.getElementById('set-search').checked = Boolean(settings.useGoogleSearch);
    document.getElementById('set-roam').checked = Boolean(settings.freeRoam);
    document.getElementById('set-autostart').checked = Boolean(settings.autoStart);
    populateMicDevices(settings.micDeviceId || '');

    settingsModal.classList.remove('hidden');
    updateClickThrough(false);
    bridge.focusWindow();
  }

  function closeSettingsModal() {
    settingsModal.classList.add('hidden');
  }

  // =========================
  // EVENT BINDINGS
  // =========================
  miniForm.addEventListener('submit', handleAskSubmit);
  btnLive.addEventListener('click', toggleGeminiLive);
  btnSettings.addEventListener('click', openSettingsModal);
  btnCloseMini.addEventListener('click', closeMiniChat);
  btnClearQa.addEventListener('click', clearQa);
  btnExpand.addEventListener('click', () => {
    miniQaEl.classList.toggle('expanded');
    positionMiniNearPet();
  });
  qaAText.addEventListener('click', () => {
    miniQaEl.classList.toggle('expanded');
    positionMiniNearPet();
  });

  // Gemini Live controls
  btnLiveMute.addEventListener('click', () => {
    const nextMuted = !liveClient.muted;
    liveClient.setMuted(nextMuted);
    btnLiveMute.classList.toggle('muted', nextMuted);
    btnLiveMute.textContent = nextMuted ? '🔇' : '🎤';
  });

  btnLiveScreen.addEventListener('click', async () => {
    if (liveClient.state !== 'live') return;
    const snap = await bridge.captureScreenSnapshot();
    if (!snap) {
      pet.sayWhisper('呢個環境未支援擷取桌面畫面');
      return;
    }
    liveClient.sendScreenFrame(snap);
    liveClient.sendText('我剛剛截咗張 Windows 桌面圖俾你睇，如果有咩要問我會即刻講。');
    pet.sayWhisper('已影低你個畫面俾 Gemini Live 睇！');
  });

  btnLiveStop.addEventListener('click', () => {
    liveClient.disconnect();
  });

  // Hover pills on pet
  hoverChatBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    openMiniChat(true);
  });
  hoverLiveBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    toggleGeminiLive();
  });
  hoverMenuBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const b = pet.getBounds();
    openContextMenu(b.x + b.width + 8, b.y);
  });

  // Context menu footer actions
  ctxClose.addEventListener('click', hideContextMenu);
  ctxToggleRoam.addEventListener('click', async () => {
    const next = await bridge.saveSettings({ freeRoam: !settings.freeRoam });
    applySettingsToRuntime(next);
    hideContextMenu();
  });
  ctxOpenChat.addEventListener('click', () => {
    hideContextMenu();
    openMiniChat(true);
  });
  ctxOpenLive.addEventListener('click', () => {
    hideContextMenu();
    toggleGeminiLive();
  });
  ctxOpenSettings.addEventListener('click', openSettingsModal);

  // Settings modal actions
  btnCloseSettings.addEventListener('click', closeSettingsModal);
  btnSaveSettings.addEventListener('click', async () => {
    const updated = await bridge.saveSettings({
      apiProvider: editingProvider,
      apiKey: document.getElementById('set-apikey').value.trim(),
      geminiBaseUrl: document.getElementById('set-gemini-base').value.trim(),
      textModel: document.getElementById('set-text-model').value,
      liveModel: document.getElementById('set-live-model').value,
      openaiApiKey: document.getElementById('set-openai-key').value.trim(),
      openaiBaseUrl: document.getElementById('set-openai-base').value.trim(),
      openaiModel: document.getElementById('set-openai-model').value.trim(),
      proxyUrl: document.getElementById('set-proxy').value.trim(),
      persona: document.getElementById('set-persona').value,
      voiceName: document.getElementById('set-voice').value,
      micDeviceId: document.getElementById('set-mic-device').value,
      petScale: Number(document.getElementById('set-scale').value) || 1.0,
      useGoogleSearch: document.getElementById('set-search').checked,
      freeRoam: document.getElementById('set-roam').checked,
      autoStart: document.getElementById('set-autostart').checked,
    });
    applySettingsToRuntime(updated);
    closeSettingsModal();
    pet.triggerAction('jump', { whisper: '設定已儲存！隨時叫我啦～' });
  });

  linkGetKey.addEventListener('click', (e) => {
    if (isElectron) {
      e.preventDefault();
      bridge.openExternal('https://aistudio.google.com/apikey');
    }
  });

  if (linkOpenrouter) {
    linkOpenrouter.addEventListener('click', (e) => {
      if (isElectron) {
        e.preventDefault();
        bridge.openExternal('https://openrouter.ai/keys');
      }
    });
  }

  // Close menus on Esc or outside click
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (!settingsModal.classList.contains('hidden')) {
        closeSettingsModal();
      } else if (!ctxMenu.classList.contains('hidden')) {
        hideContextMenu();
      } else if (miniOpen) {
        closeMiniChat();
      }
    }
    if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      toggleMiniChat();
    }
  });

  document.addEventListener('pointerdown', (e) => {
    if (!ctxMenu.classList.contains('hidden') && !ctxMenu.contains(e.target)) {
      hideContextMenu();
    }
  });

  // Wire Electron Main -> Renderer IPC events
  bridge.onSettingsUpdated((s) => applySettingsToRuntime(s));
  bridge.onTriggerAction((actionId) => pet.triggerAction(actionId));
  bridge.onOpenMiniChat(() => openMiniChat(true));
  bridge.onToggleMiniChat(() => toggleMiniChat());
  bridge.onToggleLive(() => toggleGeminiLive());
  bridge.onOpenSettings(() => openSettingsModal());
  bridge.onDisplayResized(() => {
    pet.clampToViewport();
    pet.renderPosition();
    if (miniOpen) positionMiniNearPet();
  });
})().catch((err) => {
  console.error('[DeskKogepan] Initialization error:', err);
});
