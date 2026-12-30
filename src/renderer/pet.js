/**
 * Kogepan Desktop Pet Engine
 * - 10 distinct actions with custom transparent sprites, CSS motion & particle effects
 * - Free autonomous roaming across Windows desktop with edge turning & gentle pacing
 * - Drag-and-drop, poke reaction (multi-click -> burn), whisper mumbles
 */

const KOGEPAN_ACTIONS = [
  {
    id: 'idle',
    name: '發呆放空',
    emoji: '🍞',
    sprite: '../../assets/sprites/idle.png',
    duration: [3500, 6500],
    roamWeight: 20,
    particles: ['☁️', '·'],
    particleInterval: 1800,
    whispers: ['反正我都燒焦咗…', '今日個桌面都幾闊…', '發下呆先…'],
  },
  {
    id: 'walk',
    name: '自由散步',
    emoji: '🚶',
    sprite: '../../assets/sprites/walk.png',
    duration: [4000, 8500],
    roamWeight: 32,
    moves: true,
    speed: 62,
    particles: ['🐾'],
    particleInterval: 1400,
    whispers: ['去巡下桌面先…', '慢慢行算啦…'],
  },
  {
    id: 'sleep',
    name: '打瞌睡',
    emoji: '💤',
    sprite: '../../assets/sprites/sleep.png',
    duration: [5500, 9500],
    roamWeight: 14,
    particles: ['z', 'Z', '💤'],
    particleInterval: 1100,
    whispers: ['好眼瞓…唔好叫醒我…', '呼…呼…'],
  },
  {
    id: 'milk',
    name: '飲牛奶',
    emoji: '🥛',
    sprite: '../../assets/sprites/milk.png',
    duration: [4500, 7500],
    roamWeight: 14,
    particles: ['🥛', '✨', '♡'],
    particleInterval: 1200,
    whispers: ['飲啖牛奶開心返少少…', '唔係成日都咁厭世嘅…'],
  },
  {
    id: 'sigh',
    name: '蹲低厭世',
    emoji: '🌧️',
    sprite: '../../assets/sprites/sigh.png',
    duration: [4200, 7000],
    roamWeight: 14,
    particles: ['💨', '☁️', '…'],
    particleInterval: 1150,
    whispers: ['點解我會燒焦咗…', '蹲喺角落算啦…', '唉…'],
  },
  {
    id: 'jump',
    name: '開心跳起',
    emoji: '⭐',
    sprite: '../../assets/sprites/jump.png',
    duration: [2600, 4200],
    roamWeight: 10,
    particles: ['✨', '⭐', '♪'],
    particleInterval: 650,
    whispers: ['耶！', '偶爾都要跳一下！'],
  },
  {
    id: 'roll',
    name: '碌地翻滾',
    emoji: '🌀',
    sprite: '../../assets/sprites/roll.png',
    duration: [2800, 4800],
    roamWeight: 10,
    moves: true,
    speed: 108,
    particles: ['💨', '🌀'],
    particleInterval: 600,
    whispers: ['碌呀碌呀碌…', '我係一舊會滾嘅麵包…'],
  },
  {
    id: 'think',
    name: '放大鏡思考',
    emoji: '🔍',
    sprite: '../../assets/sprites/think.png',
    duration: [3500, 5500],
    roamWeight: 6,
    particles: ['❓', '💡', '🔍'],
    particleInterval: 950,
    whispers: ['等我查下先…', '嗯…有啲意思…'],
  },
  {
    id: 'talk',
    name: '戴耳機對話',
    emoji: '🎧',
    sprite: '../../assets/sprites/talk.png',
    duration: [3500, 5500],
    roamWeight: 4,
    particles: ['♪', '♫', '〰️'],
    particleInterval: 780,
    whispers: ['有咩想問我呀？', '戴好耳機聽緊你講！'],
  },
  {
    id: 'burn',
    name: '烤焦冒煙',
    emoji: '🔥',
    sprite: '../../assets/sprites/burn.png',
    duration: [2400, 3600],
    roamWeight: 4,
    particles: ['💨', '🔥', '💢'],
    particleInterval: 420,
    whispers: ['唔好再篤我啦！焦到冒煙喇！', '好熱呀！已經夠焦喇！'],
  },
];

const ACTION_MAP = Object.fromEntries(KOGEPAN_ACTIONS.map((a) => [a.id, a]));

class KogepanPet {
  constructor(options = {}) {
    this.actorEl = document.getElementById('pet-actor');
    this.spriteEl = document.getElementById('pet-sprite');
    this.particlesEl = document.getElementById('pet-particles');
    this.whisperEl = document.getElementById('pet-whisper');
    this.liveRingsEl = document.getElementById('live-rings');

    this.onPositionChange = options.onPositionChange || (() => {});
    this.onActionChange = options.onActionChange || (() => {});
    this.onSingleClick = options.onSingleClick || (() => {});
    this.onRightClick = options.onRightClick || (() => {});

    this.scale = 1.0;
    this.baseSize = 136;
    this.freeRoam = true;
    this.lockedAction = null; // e.g., 'think' or 'talk' during Gemini request / Live

    // Start near bottom-right of Windows desktop like a cozy resident companion
    this.x = Math.max(40, window.innerWidth - 220);
    this.y = Math.max(60, window.innerHeight - 210);
    this.vx = 0;
    this.vy = 0;
    this.facingLeft = false;

    this.currentAction = 'idle';
    this.actionEndTime = 0;
    this.lastParticleTime = 0;
    this.whisperTimer = null;

    // Drag & poke detection
    this.isDragging = false;
    this.dragMoved = false;
    this.dragOffsetX = 0;
    this.dragOffsetY = 0;
    this.pokeCount = 0;
    this.lastPokeTime = 0;

    this.preloadSprites();
    this.bindPointerEvents();
    this.applyScale(1.0);
    this.setAction('idle', { whisper: '哈囉，我係焦麵包…點我可以問問題' });

    this.lastFrameTime = performance.now();
    this.loop = this.loop.bind(this);
    requestAnimationFrame(this.loop);
  }

  get size() {
    return Math.round(this.baseSize * this.scale);
  }

  preloadSprites() {
    for (const action of KOGEPAN_ACTIONS) {
      const img = new Image();
      img.src = action.sprite;
    }
  }

  applyScale(scale) {
    this.scale = Number(scale) || 1.0;
    document.documentElement.style.setProperty('--pet-size', `${this.size}px`);
    this.clampToViewport();
    this.renderPosition();
  }

  setFreeRoam(enabled) {
    this.freeRoam = Boolean(enabled);
    if (!this.freeRoam && (this.currentAction === 'walk' || this.currentAction === 'roll')) {
      this.vx = 0;
      this.vy = 0;
      this.setAction('idle');
    }
  }

  setLiveVisual(active) {
    this.liveRingsEl.classList.toggle('hidden', !active);
    if (active) {
      this.lockAction('talk', '戴好耳機！開始 Gemini Live 語音');
    } else {
      this.unlockAction();
    }
  }

  lockAction(actionId, whisperText = null) {
    this.lockedAction = actionId;
    this.vx = 0;
    this.vy = 0;
    this.setAction(actionId, { whisper: whisperText, locked: true });
  }

  unlockAction() {
    this.lockedAction = null;
    this.setAction('idle');
  }

  triggerAction(actionId, options = {}) {
    if (!ACTION_MAP[actionId]) return;
    if (this.lockedAction && !options.locked) return;
    this.setAction(actionId, { ...options, manual: true });
  }

  setAction(actionId, opts = {}) {
    const def = ACTION_MAP[actionId] || ACTION_MAP.idle;
    this.currentAction = def.id;

    // Swap sprite and animation class
    this.spriteEl.src = def.sprite;
    for (const a of KOGEPAN_ACTIONS) {
      this.actorEl.classList.remove(`action-${a.id}`);
    }
    this.actorEl.classList.add(`action-${def.id}`);

    // Compute duration
    const [minD, maxD] = def.duration;
    const duration = opts.duration || minD + Math.random() * (maxD - minD);
    this.actionEndTime = performance.now() + duration;

    // Movement velocity
    if (def.moves && (this.freeRoam || opts.manual)) {
      const speed = def.speed || 65;
      // Pick a pleasant desktop direction (mostly horizontal, gentle vertical drift)
      const angle = (Math.random() - 0.5) * 0.7;
      const dirX = Math.random() < 0.5 ? -1 : 1;
      // Avoid walking straight into wall if already near edge
      const margin = 90;
      let finalDirX = dirX;
      if (this.x < margin) finalDirX = 1;
      else if (this.x > window.innerWidth - this.size - margin) finalDirX = -1;

      this.vx = Math.cos(angle) * speed * finalDirX;
      this.vy = def.id === 'roll' ? Math.sin(angle) * speed * 0.25 : Math.sin(angle) * speed * 0.48;
      this.setFacing(this.vx < 0);
    } else {
      this.vx = 0;
      this.vy = 0;
    }

    if (opts.whisper) {
      this.sayWhisper(opts.whisper);
    } else if (opts.manual || Math.random() < 0.28) {
      const lines = def.whispers || [];
      if (lines.length) {
        this.sayWhisper(lines[Math.floor(Math.random() * lines.length)]);
      }
    }

    this.onActionChange(def.id);
  }

  setFacing(left) {
    this.facingLeft = Boolean(left);
    this.actorEl.classList.toggle('facing-left', this.facingLeft);
  }

  sayWhisper(text, ms = 2800) {
    if (!text) return;
    this.whisperEl.textContent = text;
    this.whisperEl.classList.remove('hidden');
    clearTimeout(this.whisperTimer);
    this.whisperTimer = setTimeout(() => {
      this.whisperEl.classList.add('hidden');
    }, ms);
  }

  hideWhisper() {
    clearTimeout(this.whisperTimer);
    this.whisperEl.classList.add('hidden');
  }

  spawnParticle(symbol) {
    const el = document.createElement('span');
    el.className = 'particle';
    el.textContent = symbol;
    const leftPct = 22 + Math.random() * 56;
    const topPct = 6 + Math.random() * 24;
    const dx = Math.round((Math.random() - 0.5) * 28);
    el.style.left = `${leftPct}%`;
    el.style.top = `${topPct}%`;
    el.style.setProperty('--dx', `${dx}px`);
    this.particlesEl.appendChild(el);
    setTimeout(() => el.remove(), 2250);
  }

  pickNextAutonomousAction() {
    const pool = KOGEPAN_ACTIONS.filter((a) => {
      if (!this.freeRoam && a.moves) return false;
      // Avoid repeating same non-walk action twice in a row
      if (a.id === this.currentAction && a.id !== 'walk') return false;
      return true;
    });
    const totalWeight = pool.reduce((sum, a) => sum + (a.roamWeight || 5), 0);
    let r = Math.random() * totalWeight;
    for (const a of pool) {
      r -= a.roamWeight || 5;
      if (r <= 0) return a.id;
    }
    return 'idle';
  }

  clampToViewport() {
    const pad = 12;
    const maxX = Math.max(pad, window.innerWidth - this.size - pad);
    const maxY = Math.max(pad, window.innerHeight - this.size - pad);
    if (this.x < pad) {
      this.x = pad;
      if (this.vx < 0) {
        this.vx = -this.vx;
        this.setFacing(false);
      }
    } else if (this.x > maxX) {
      this.x = maxX;
      if (this.vx > 0) {
        this.vx = -this.vx;
        this.setFacing(true);
      }
    }

    if (this.y < pad) {
      this.y = pad;
      if (this.vy < 0) this.vy = -this.vy;
    } else if (this.y > maxY) {
      this.y = maxY;
      if (this.vy > 0) this.vy = -this.vy;
    }
  }

  renderPosition() {
    this.actorEl.style.transform = `translate3d(${Math.round(this.x)}px, ${Math.round(this.y)}px, 0)`;
    this.onPositionChange(this.getBounds());
  }

  getBounds() {
    return {
      x: this.x,
      y: this.y,
      width: this.size,
      height: this.size,
    };
  }

  bindPointerEvents() {
    let startX = 0;
    let startY = 0;

    this.actorEl.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      if (e.target.closest('.mini-pill')) return;
      e.preventDefault();
      this.isDragging = true;
      this.dragMoved = false;
      startX = e.clientX;
      startY = e.clientY;
      this.dragOffsetX = e.clientX - this.x;
      this.dragOffsetY = e.clientY - this.y;
      this.actorEl.classList.add('dragging');
      this.actorEl.setPointerCapture(e.pointerId);
    });

    this.actorEl.addEventListener('pointermove', (e) => {
      if (!this.isDragging) return;
      const dist = Math.hypot(e.clientX - startX, e.clientY - startY);
      if (dist > 5) {
        this.dragMoved = true;
        if (!this.lockedAction && this.currentAction !== 'jump') {
          this.spriteEl.src = ACTION_MAP.jump.sprite;
        }
      }
      if (this.dragMoved) {
        this.x = e.clientX - this.dragOffsetX;
        this.y = e.clientY - this.dragOffsetY;
        this.clampToViewport();
        this.renderPosition();
      }
    });

    const endDrag = (e) => {
      if (!this.isDragging) return;
      this.isDragging = false;
      this.actorEl.classList.remove('dragging');
      try {
        this.actorEl.releasePointerCapture(e.pointerId);
      } catch (_) {}

      if (this.dragMoved) {
        if (!this.lockedAction) {
          this.setAction('idle', { whisper: '放返落嚟啦…頭暈暈…' });
        }
      } else {
        // Click / poke handling
        const now = Date.now();
        if (now - this.lastPokeTime < 850) {
          this.pokeCount += 1;
        } else {
          this.pokeCount = 1;
        }
        this.lastPokeTime = now;

        if (this.pokeCount >= 3 && !this.lockedAction) {
          this.pokeCount = 0;
          this.setAction('burn', {
            manual: true,
            whisper: '唔好再篤我啦！焦到冒煙喇！',
          });
        } else {
          this.onSingleClick();
        }
      }
    };

    this.actorEl.addEventListener('pointerup', endDrag);
    this.actorEl.addEventListener('pointercancel', endDrag);

    this.actorEl.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      this.onRightClick(e.clientX, e.clientY);
    });

    window.addEventListener('resize', () => {
      this.clampToViewport();
      this.renderPosition();
    });
  }

  loop(now) {
    const dt = Math.min(0.05, (now - this.lastFrameTime) / 1000);
    this.lastFrameTime = now;

    if (!this.isDragging) {
      // Autonomous movement
      if ((this.vx !== 0 || this.vy !== 0) && !this.lockedAction) {
        this.x += this.vx * dt;
        this.y += this.vy * dt;
        this.clampToViewport();
        this.renderPosition();
      }

      // Autonomous action switching
      if (!this.lockedAction && now >= this.actionEndTime) {
        const nextId = this.pickNextAutonomousAction();
        this.setAction(nextId);
      }
    }

    // Spawn ambient action particles
    const def = ACTION_MAP[this.currentAction];
    if (def && def.particles && def.particles.length) {
      const interval = def.particleInterval || 1200;
      if (now - this.lastParticleTime >= interval) {
        this.lastParticleTime = now;
        const sym = def.particles[Math.floor(Math.random() * def.particles.length)];
        this.spawnParticle(sym);
      }
    }

    requestAnimationFrame(this.loop);
  }
}

window.KOGEPAN_ACTIONS = KOGEPAN_ACTIONS;
window.KogepanPet = KogepanPet;
