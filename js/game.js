(function () {
  'use strict';

  const STORAGE_KEY = 'ren_run_save_v1';
  const LANE_WIDTH = 2.5;
  const BASE_SPEED = 24.0;
  const SPEED_SURGE_INTERVAL = 20.0;
  const SPEED_INCREMENT_PER_SURGE = 0.22;
  const MAX_SPEED_MULTIPLIER = 3.2;

  const JUMP_VELOCITY = 14.0;
  const GRAVITY = 36.5;
  const FAST_DROP_VELOCITY = -28.0;
  const SLIDE_BASE_DURATION = 0.68;

  class RenGame {
    constructor() {
      this.canvas = document.getElementById('gameCanvas');
      this.previewCanvas = document.getElementById('previewCanvas');
      this.audio = new window.RenAudio();
      this.renderer = new window.RenRenderer(this.canvas, this.previewCanvas);

      this.saved = this.loadSave();
      this.audio.setEnabled(this.saved.soundEnabled !== false);
      this.touchControlsEnabled = this.saved.touchControlsEnabled !== false;

      this.mode = 'menu';
      this.time = 0;
      this.runTime = 0;
      this.distance = 0;
      this.score = 0;
      this.coinsCollected = 0;

      this.speedTier = 1;
      this.speedMultiplier = 1.0;
      this.currentSpeed = BASE_SPEED;
      this.surgeFlashTimer = 0;
      this.shake = 0;

      this.nextObstacleId = 1;
      this.obstacles = [];
      this.coins = [];
      this.particles = [];
      this.nextSpawnZ = 34;

      this.ren = {
        lane: 0,
        x: 0,
        y: 0,
        vy: 0,
        isSliding: false,
        slideTimer: 0,
        stridePhase: 0,
        lastStepIndex: 0,
        tilt: 0,
        queuedAction: null,
        queuedTimer: 0
      };

      this.gear = Object.assign({
        hatStyle: 'cap',
        hatColor: '#ef4444',
        hatTrim: '#fbbf24',
        hatBadge: 'star',
        bagColor: '#92400e'
      }, this.saved.gear || {});

      this.bindUI();
      this.bindControls();
      this.syncMenuStats();
      this.syncCustomiserUI();
      this.syncAudioUI();
      this.syncTouchUI();

      this.seedInitialScenery();

      this.lastFrameTime = performance.now();
      requestAnimationFrame((ts) => this.loop(ts));
    }

    loadSave() {
      try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (raw) return JSON.parse(raw);
      } catch (_) {}
      return {
        bestScore: 0,
        totalCoins: 0,
        bestSpeedMultiplier: 1.0,
        soundEnabled: true,
        touchControlsEnabled: true,
        gear: null
      };
    }

    persistSave() {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify({
          bestScore: this.saved.bestScore || 0,
          totalCoins: this.saved.totalCoins || 0,
          bestSpeedMultiplier: this.saved.bestSpeedMultiplier || 1.0,
          soundEnabled: this.audio.enabled,
          touchControlsEnabled: this.touchControlsEnabled,
          gear: this.gear
        }));
      } catch (_) {}
    }

    bindUI() {
      this.elHud = document.getElementById('hud');
      this.elTouchControls = document.getElementById('touchControls');
      this.elStartScreen = document.getElementById('startScreen');
      this.elPauseScreen = document.getElementById('pauseScreen');
      this.elGameOverScreen = document.getElementById('gameOverScreen');

      this.elHudScore = document.getElementById('hudScore');
      this.elHudCoins = document.getElementById('hudCoins');
      this.elHudSpeedLevel = document.getElementById('hudSpeedLevel');
      this.elHudNextBoost = document.getElementById('hudNextBoost');
      this.elHudSpeedProgress = document.getElementById('hudSpeedProgress');

      this.elSurgeFlash = document.getElementById('speedSurgeFlash');
      this.elSurgeText = document.getElementById('surgeText');

      document.getElementById('btnStartGame').addEventListener('click', () => this.startGame());
      document.getElementById('btnRetry').addEventListener('click', () => this.startGame());
      document.getElementById('btnPause').addEventListener('click', () => this.togglePause());
      document.getElementById('btnResume').addEventListener('click', () => this.togglePause());
      document.getElementById('btnQuitToMenu').addEventListener('click', () => this.returnToMenu());
      document.getElementById('btnMenuFromOver').addEventListener('click', () => this.returnToMenu());

      const toggleSoundHandler = () => {
        this.audio.toggle();
        this.syncAudioUI();
        this.persistSave();
      };
      document.getElementById('btnAudioMenu').addEventListener('click', toggleSoundHandler);
      document.getElementById('btnAudioHud').addEventListener('click', toggleSoundHandler);

      const toggleTouchHandler = () => {
        this.touchControlsEnabled = !this.touchControlsEnabled;
        this.syncTouchUI();
        this.persistSave();
      };
      const btnToggleTouchHud = document.getElementById('btnToggleTouchHud');
      if (btnToggleTouchHud) btnToggleTouchHud.addEventListener('click', toggleTouchHandler);
      const btnTouchToggleMenu = document.getElementById('btnTouchToggleMenu');
      if (btnTouchToggleMenu) btnTouchToggleMenu.addEventListener('click', toggleTouchHandler);

      const toggleFullscreenHandler = () => this.toggleFullscreen();
      const btnFullscreenHud = document.getElementById('btnFullscreenHud');
      if (btnFullscreenHud) btnFullscreenHud.addEventListener('click', toggleFullscreenHandler);
      const btnFullscreenMenu = document.getElementById('btnFullscreenMenu');
      if (btnFullscreenMenu) btnFullscreenMenu.addEventListener('click', toggleFullscreenHandler);

      // Hat & Bag Customiser bindings
      document.getElementById('hatStyleGroup').addEventListener('click', (e) => {
        const btn = e.target.closest('[data-style]');
        if (!btn) return;
        this.gear.hatStyle = btn.dataset.style;
        this.syncCustomiserUI();
        this.persistSave();
        this.audio.playCoin();
      });

      document.getElementById('hatColorGroup').addEventListener('click', (e) => {
        const btn = e.target.closest('[data-color]');
        if (!btn) return;
        this.gear.hatColor = btn.dataset.color;
        this.syncCustomiserUI();
        this.persistSave();
      });

      document.getElementById('hatTrimGroup').addEventListener('click', (e) => {
        const btn = e.target.closest('[data-trim]');
        if (!btn) return;
        this.gear.hatTrim = btn.dataset.trim;
        this.syncCustomiserUI();
        this.persistSave();
      });

      document.getElementById('hatBadgeGroup').addEventListener('click', (e) => {
        const btn = e.target.closest('[data-badge]');
        if (!btn) return;
        this.gear.hatBadge = btn.dataset.badge;
        this.syncCustomiserUI();
        this.persistSave();
        this.audio.playCoin();
      });

      document.getElementById('bagColorGroup').addEventListener('click', (e) => {
        const btn = e.target.closest('[data-bag]');
        if (!btn) return;
        this.gear.bagColor = btn.dataset.bag;
        this.syncCustomiserUI();
        this.persistSave();
      });

      // Dual-Thumb touch controls
      this.elTouchControls.addEventListener('pointerdown', (e) => {
        const btn = e.target.closest('[data-action]');
        if (!btn) return;
        e.preventDefault();
        const act = btn.dataset.action;
        if (act === 'left') this.moveLeft();
        else if (act === 'right') this.moveRight();
        else if (act === 'jump') this.jump();
        else if (act === 'slide') this.slide();
      });

      window.addEventListener('resize', () => this.renderer.resize());
    }

    bindControls() {
      window.addEventListener('keydown', (e) => {
        if (e.repeat) return;
        const code = e.code;

        if (this.mode === 'menu') {
          if (code === 'Space' || code === 'Enter') {
            e.preventDefault();
            this.startGame();
          }
          return;
        }

        if (this.mode === 'gameover') {
          if (code === 'Space' || code === 'Enter') {
            e.preventDefault();
            this.startGame();
          } else if (code === 'Escape') {
            this.returnToMenu();
          }
          return;
        }

        if (code === 'Escape' || code === 'KeyP') {
          e.preventDefault();
          this.togglePause();
          return;
        }

        if (this.mode !== 'playing') return;

        if (code === 'ArrowLeft' || code === 'KeyA') {
          e.preventDefault();
          this.moveLeft();
        } else if (code === 'ArrowRight' || code === 'KeyD') {
          e.preventDefault();
          this.moveRight();
        } else if (code === 'ArrowUp' || code === 'KeyW' || code === 'Space') {
          e.preventDefault();
          this.jump();
        } else if (code === 'ArrowDown' || code === 'KeyS') {
          e.preventDefault();
          this.slide();
        }
      });

      // Touch / Pointer Swipe Controls on Canvas (Fast Subway Surfers style)
      let swipeStartX = 0;
      let swipeStartY = 0;
      let swiping = false;

      const onTouchStart = (clientX, clientY) => {
        if (this.mode !== 'playing') return;
        swipeStartX = clientX;
        swipeStartY = clientY;
        swiping = true;
      };

      const onTouchMove = (clientX, clientY) => {
        if (!swiping || this.mode !== 'playing') return;
        const dx = clientX - swipeStartX;
        const dy = clientY - swipeStartY;
        const dist = Math.hypot(dx, dy);
        if (dist < 22) return;

        swiping = false;
        if (Math.abs(dx) > Math.abs(dy)) {
          if (dx < 0) this.moveLeft();
          else this.moveRight();
        } else {
          if (dy < 0) this.jump();
          else this.slide();
        }
      };

      const onTouchEnd = () => {
        swiping = false;
      };

      this.canvas.addEventListener('touchstart', (e) => {
        if (e.touches.length > 0) {
          onTouchStart(e.touches[0].clientX, e.touches[0].clientY);
        }
      }, { passive: true });

      this.canvas.addEventListener('touchmove', (e) => {
        if (this.mode === 'playing') {
          e.preventDefault();
        }
        if (e.touches.length > 0) {
          onTouchMove(e.touches[0].clientX, e.touches[0].clientY);
        }
      }, { passive: false });

      this.canvas.addEventListener('touchend', onTouchEnd, { passive: true });
      this.canvas.addEventListener('touchcancel', onTouchEnd, { passive: true });

      this.canvas.addEventListener('pointerdown', (e) => {
        if (e.pointerType !== 'touch') {
          onTouchStart(e.clientX, e.clientY);
        }
      });

      window.addEventListener('pointermove', (e) => {
        if (e.pointerType !== 'touch') {
          onTouchMove(e.clientX, e.clientY);
        }
      });

      window.addEventListener('pointerup', (e) => {
        if (e.pointerType !== 'touch') {
          onTouchEnd();
        }
      });
    }

    syncAudioUI() {
      const on = this.audio.enabled;
      document.getElementById('audioLabelMenu').textContent = on ? 'ON' : 'OFF';
      document.getElementById('audioIconHud').innerHTML = on ? '&#128266;' : '&#128263;';
    }

    syncTouchUI() {
      const on = this.touchControlsEnabled;
      const label = document.getElementById('touchLabelMenu');
      if (label) label.textContent = on ? 'ON' : 'OFF';
      const icon = document.getElementById('touchIconHud');
      if (icon) icon.innerHTML = on ? '&#128170;' : '&#128070;';
      if (this.mode === 'playing') {
        this.elTouchControls.classList.toggle('hidden', !on);
      }
    }

    toggleFullscreen() {
      if (!document.fullscreenElement) {
        document.documentElement.requestFullscreen().catch(() => {});
      } else {
        document.exitFullscreen().catch(() => {});
      }
    }

    syncMenuStats() {
      document.getElementById('menuBestScore').textContent = Math.floor(this.saved.bestScore || 0).toLocaleString();
      document.getElementById('menuTotalCoins').textContent = Math.floor(this.saved.totalCoins || 0).toLocaleString();
      document.getElementById('menuBestTier').textContent = `x${(this.saved.bestSpeedMultiplier || 1).toFixed(2)}`;
    }

    syncCustomiserUI() {
      const toggleGroup = (id, attr, val) => {
        const container = document.getElementById(id);
        if (!container) return;
        container.querySelectorAll(`[data-${attr}]`).forEach((el) => {
          el.classList.toggle('active', el.dataset[attr] === val);
        });
      };
      toggleGroup('hatStyleGroup', 'style', this.gear.hatStyle);
      toggleGroup('hatColorGroup', 'color', this.gear.hatColor);
      toggleGroup('hatTrimGroup', 'trim', this.gear.hatTrim);
      toggleGroup('hatBadgeGroup', 'badge', this.gear.hatBadge);
      toggleGroup('bagColorGroup', 'bag', this.gear.bagColor);
    }

    seedInitialScenery() {
      this.obstacles = [
        { id: 1, lane: -1, x: -LANE_WIDTH, z: 24, type: 'low' },
        { id: 2, lane: 1, x: LANE_WIDTH, z: 36, type: 'full' },
        { id: 3, lane: 0, x: 0, z: 50, type: 'high' }
      ];
      this.coins = [
        { x: 0, y: 0.7, z: 16, phase: 0, collected: false },
        { x: 0, y: 0.7, z: 20, phase: 0.6, collected: false },
        { x: 0, y: 0.7, z: 24, phase: 1.2, collected: false }
      ];
    }

    startGame() {
      this.audio.init();
      this.mode = 'playing';
      this.runTime = 0;
      this.distance = 0;
      this.score = 0;
      this.coinsCollected = 0;

      this.speedTier = 1;
      this.speedMultiplier = 1.0;
      this.currentSpeed = BASE_SPEED;
      this.surgeFlashTimer = 0;
      this.shake = 0;

      this.ren.lane = 0;
      this.ren.x = 0;
      this.ren.y = 0;
      this.ren.vy = 0;
      this.ren.isSliding = false;
      this.ren.slideTimer = 0;
      this.ren.stridePhase = 0;
      this.ren.lastStepIndex = 0;
      this.ren.tilt = 0;
      this.ren.queuedAction = null;
      this.ren.queuedTimer = 0;

      this.obstacles = [];
      this.coins = [];
      this.particles = [];
      this.nextSpawnZ = 32;

      while (this.nextSpawnZ < 105) {
        this.spawnWave(this.nextSpawnZ);
      }

      this.elStartScreen.classList.add('hidden');
      this.elPauseScreen.classList.add('hidden');
      this.elGameOverScreen.classList.add('hidden');
      this.elSurgeFlash.classList.add('hidden');
      this.elHud.classList.remove('hidden');
      if (this.touchControlsEnabled) {
        this.elTouchControls.classList.remove('hidden');
      } else {
        this.elTouchControls.classList.add('hidden');
      }

      this.updateHUD();
    }

    togglePause() {
      if (this.mode === 'playing') {
        this.mode = 'paused';
        this.elPauseScreen.classList.remove('hidden');
      } else if (this.mode === 'paused') {
        this.mode = 'playing';
        this.elPauseScreen.classList.add('hidden');
        this.lastFrameTime = performance.now();
      }
    }

    returnToMenu() {
      this.mode = 'menu';
      this.elHud.classList.add('hidden');
      this.elTouchControls.classList.add('hidden');
      this.elPauseScreen.classList.add('hidden');
      this.elGameOverScreen.classList.add('hidden');
      this.elStartScreen.classList.remove('hidden');
      this.ren.lane = 0;
      this.ren.x = 0;
      this.ren.y = 0;
      this.ren.isSliding = false;
      this.seedInitialScenery();
      this.syncMenuStats();
    }

    moveLeft() {
      if (this.mode !== 'playing') return false;
      if (this.ren.lane > -1) {
        this.ren.lane -= 1;
        this.audio.playLaneSwitch(-1);
        this.emitBurst(this.ren.x, 0.25, 0, '#38bdf8', 5, 0.08);
        return true;
      }
      return false;
    }

    moveRight() {
      if (this.mode !== 'playing') return false;
      if (this.ren.lane < 1) {
        this.ren.lane += 1;
        this.audio.playLaneSwitch(1);
        this.emitBurst(this.ren.x, 0.25, 0, '#38bdf8', 5, 0.08);
        return true;
      }
      return false;
    }

    jump() {
      if (this.mode !== 'playing') return false;
      if (this.ren.y <= 0.04) {
        this.ren.y = 0.05;
        this.ren.vy = JUMP_VELOCITY;
        this.ren.isSliding = false;
        this.ren.slideTimer = 0;
        this.ren.queuedAction = null;
        this.audio.playJump();
        this.emitBurst(this.ren.x, 0.08, 0, '#cbd5e1', 8, 0.11);
        return true;
      }
      this.ren.queuedAction = 'jump';
      this.ren.queuedTimer = 0.18;
      return false;
    }

    slide() {
      if (this.mode !== 'playing') return false;
      if (this.ren.y > 0.08) {
        this.ren.vy = Math.min(this.ren.vy, FAST_DROP_VELOCITY);
        this.ren.queuedAction = 'slide';
        this.ren.queuedTimer = 0.35;
        this.audio.playFastDrop();
        return true;
      }
      this.activateSlide();
      return true;
    }

    activateSlide() {
      this.ren.isSliding = true;
      const speedScale = Math.max(0.72, 1 / Math.sqrt(this.speedMultiplier));
      this.ren.slideTimer = SLIDE_BASE_DURATION * speedScale;
      this.audio.playSlide();
      this.emitBurst(this.ren.x, 0.06, 0, '#fbbf24', 7, 0.09);
    }

    spawnWave(zBase) {
      const lanes = [-1, 0, 1];
      const shuffled = lanes.slice().sort(() => Math.random() - 0.5);
      const roll = Math.random();

      if (roll < 0.22) {
        this.addObstacle(shuffled[0], zBase, 'full');
        this.addObstacle(shuffled[1], zBase, 'full');
        this.addCoinLine(shuffled[2], zBase - 4, 5, 2.3, 0.72);
      } else if (roll < 0.46) {
        this.addObstacle(shuffled[0], zBase, 'high');
        this.addCoinLine(shuffled[0], zBase - 3, 4, 2.0, 0.55);
        this.addObstacle(shuffled[1], zBase, 'low');
        this.addCoinArc(shuffled[1], zBase);
        this.addObstacle(shuffled[2], zBase, 'full');
      } else if (roll < 0.68) {
        this.addObstacle(shuffled[0], zBase, 'high');
        this.addObstacle(shuffled[1], zBase, 'high');
        this.addObstacle(shuffled[2], zBase, 'low');
        this.addCoinLine(shuffled[0], zBase - 2, 3, 2.2, 0.55);
      } else if (roll < 0.86) {
        this.addObstacle(shuffled[0], zBase, 'low');
        this.addObstacle(shuffled[1], zBase, 'low');
        this.addCoinArc(shuffled[0], zBase);
        this.addCoinLine(shuffled[2], zBase - 3, 4, 2.2, 0.72);
      } else {
        const mainLane = shuffled[0];
        const followGap = Math.max(14.5, this.currentSpeed * 0.58);
        this.addObstacle(mainLane, zBase, 'low');
        this.addCoinArc(mainLane, zBase);
        this.addObstacle(mainLane, zBase + followGap, 'high');
        this.addCoinLine(mainLane, zBase + followGap - 2, 3, 2.0, 0.55);
        this.addObstacle(shuffled[1], zBase + followGap * 0.5, 'full');
        this.nextSpawnZ = zBase + followGap + this.computeWaveGap();
        return;
      }

      this.nextSpawnZ = zBase + this.computeWaveGap();
    }

    computeWaveGap() {
      const minGap = 15.5 + this.currentSpeed * 0.36;
      return minGap + Math.random() * 5.5;
    }

    addObstacle(lane, z, type) {
      this.obstacles.push({
        id: this.nextObstacleId++,
        lane,
        x: lane * LANE_WIDTH,
        z,
        type
      });
    }

    addCoinLine(lane, zStart, count, spacing, height = 0.72) {
      const x = lane * LANE_WIDTH;
      for (let i = 0; i < count; i++) {
        this.coins.push({
          x,
          y: height,
          z: zStart + i * spacing,
          phase: i * 0.45,
          collected: false
        });
      }
    }

    addCoinArc(lane, zCenter) {
      const x = lane * LANE_WIDTH;
      const offsets = [
        [-3.6, 0.85],
        [-1.8, 1.75],
        [0, 2.25],
        [1.8, 1.75],
        [3.6, 0.85]
      ];
      offsets.forEach(([dz, y], idx) => {
        this.coins.push({
          x,
          y,
          z: zCenter + dz,
          phase: idx * 0.5,
          collected: false
        });
      });
    }

    emitBurst(x, y, z, color, count = 8, size = 0.1) {
      for (let i = 0; i < count; i++) {
        this.particles.push({
          x: x + (Math.random() - 0.5) * 0.4,
          y: y + Math.random() * 0.25,
          z: z + (Math.random() - 0.5) * 0.4,
          vx: (Math.random() - 0.5) * 4.2,
          vy: 1.2 + Math.random() * 3.8,
          vz: -4 - Math.random() * 6,
          size,
          color,
          life: 0.32 + Math.random() * 0.22,
          maxLife: 0.54
        });
      }
    }

    triggerSpeedSurge(newTier) {
      this.speedTier = newTier;
      this.speedMultiplier = Math.min(
        MAX_SPEED_MULTIPLIER,
        +(1.0 + (newTier - 1) * SPEED_INCREMENT_PER_SURGE).toFixed(2)
      );
      this.currentSpeed = BASE_SPEED * this.speedMultiplier;
      this.surgeFlashTimer = 1.65;

      this.audio.playSpeedUp(newTier);
      this.emitBurst(this.ren.x, 0.9, 1.2, '#fbbf24', 18, 0.13);

      this.elSurgeText.textContent = `SPEED UP! x${this.speedMultiplier.toFixed(2)}`;
      this.elSurgeFlash.classList.remove('hidden');
      void this.elSurgeFlash.offsetWidth;
    }

    step(dt) {
      this.time += dt;

      if (this.mode === 'menu') {
        this.distance += 8.5 * dt;
        this.ren.stridePhase += 7.5 * dt;
        this.renderer.renderPreview(this.gear, this.time);
        return;
      }

      if (this.mode !== 'playing') {
        if (this.shake > 0) this.shake = Math.max(0, this.shake - dt * 3);
        this.updateParticles(dt);
        return;
      }

      this.runTime += dt;
      const expectedTier = Math.floor(this.runTime / SPEED_SURGE_INTERVAL) + 1;
      if (expectedTier > this.speedTier) {
        this.triggerSpeedSurge(expectedTier);
      }

      if (this.surgeFlashTimer > 0) {
        this.surgeFlashTimer -= dt;
        if (this.surgeFlashTimer <= 0) {
          this.elSurgeFlash.classList.add('hidden');
        }
      }
      if (this.shake > 0) {
        this.shake = Math.max(0, this.shake - dt * 3.5);
      }

      const dz = this.currentSpeed * dt;
      this.distance += dz;
      this.score += dz * 2.5 * this.speedMultiplier;

      const targetX = this.ren.lane * LANE_WIDTH;
      const lerpFactor = 1 - Math.exp(-19 * dt);
      this.ren.x += (targetX - this.ren.x) * lerpFactor;
      this.ren.tilt = (targetX - this.ren.x) * 0.085;

      if (this.ren.queuedTimer > 0) {
        this.ren.queuedTimer -= dt;
        if (this.ren.queuedTimer <= 0) this.ren.queuedAction = null;
      }

      if (this.ren.y > 0 || this.ren.vy !== 0) {
        this.ren.y += this.ren.vy * dt;
        this.ren.vy -= GRAVITY * dt;
        if (this.ren.y <= 0) {
          this.ren.y = 0;
          this.ren.vy = 0;
          if (this.ren.queuedAction === 'jump') {
            this.ren.queuedAction = null;
            this.jump();
          } else if (this.ren.queuedAction === 'slide') {
            this.ren.queuedAction = null;
            this.activateSlide();
          }
        }
      }

      if (this.ren.isSliding) {
        this.ren.slideTimer -= dt;
        if (Math.random() < 0.45) {
          this.particles.push({
            x: this.ren.x + (Math.random() - 0.5) * 0.35,
            y: 0.06,
            z: -0.2,
            vx: (Math.random() - 0.5) * 1.5,
            vy: 0.6 + Math.random() * 1.0,
            vz: -6,
            size: 0.065,
            color: '#fde047',
            life: 0.22,
            maxLife: 0.22
          });
        }
        if (this.ren.slideTimer <= 0) {
          this.ren.isSliding = false;
        }
      }

      this.ren.stridePhase += (10.5 * this.speedMultiplier) * dt;
      if (this.ren.y <= 0.02 && !this.ren.isSliding) {
        const stepIdx = Math.floor(this.ren.stridePhase / Math.PI);
        if (stepIdx !== this.ren.lastStepIndex) {
          this.ren.lastStepIndex = stepIdx;
          this.audio.playStep();
        }
      }

      this.nextSpawnZ -= dz;
      while (this.nextSpawnZ < 102) {
        this.spawnWave(this.nextSpawnZ);
      }

      for (let i = this.obstacles.length - 1; i >= 0; i--) {
        const obs = this.obstacles[i];
        obs.z -= dz;
        if (obs.z < -10) {
          this.obstacles.splice(i, 1);
          continue;
        }
        if (this.checkObstacleCollision(obs)) {
          return;
        }
      }

      const renCenterY = this.ren.y + (this.ren.isSliding ? 0.42 : 0.82);
      for (let i = this.coins.length - 1; i >= 0; i--) {
        const c = this.coins[i];
        c.z -= dz;
        if (c.z < -8 || c.collected) {
          if (c.z < -8) this.coins.splice(i, 1);
          continue;
        }
        if (
          Math.abs(c.z) < 1.05 &&
          Math.abs(c.x - this.ren.x) < 1.05 &&
          Math.abs(c.y - renCenterY) < 1.15
        ) {
          c.collected = true;
          this.coinsCollected += 1;
          this.score += 25 * this.speedMultiplier;
          this.audio.playCoin();
          this.emitBurst(c.x, c.y, c.z, '#facc15', 7, 0.09);
        }
      }

      this.updateParticles(dt);
      this.updateHUD();
    }

    checkObstacleCollision(obs) {
      if (Math.abs(this.ren.x - obs.x) >= 0.86) return false;

      const renBottom = this.ren.y;
      const renTop = this.ren.y + (this.ren.isSliding ? 0.72 : 1.48);

      if (obs.type === 'low') {
        if (Math.abs(obs.z) < 0.48 && renBottom < 0.96) {
          this.triggerGameOver('Ren tripped on a low barrier — jump over orange hurdles!');
          return true;
        }
      } else if (obs.type === 'high') {
        if (Math.abs(obs.z) < 0.52 && renTop > 1.18) {
          this.triggerGameOver('Ren clipped an overhead gate — slide under blue gates!');
          return true;
        }
      } else if (obs.type === 'full') {
        if (Math.abs(obs.z) < 1.58 && renBottom < 2.95) {
          this.triggerGameOver('Ren ran into a red carriage — switch lanes to dodge full blockers!');
          return true;
        }
      }
      return false;
    }

    triggerGameOver(reason) {
      this.mode = 'gameover';
      this.shake = 1.0;
      this.audio.playCrash();
      this.emitBurst(this.ren.x, this.ren.y + 0.8, 0.2, '#f43f5e', 24, 0.14);

      const finalScoreInt = Math.floor(this.score);
      const isNewRecord = finalScoreInt > (this.saved.bestScore || 0);
      if (isNewRecord) {
        this.saved.bestScore = finalScoreInt;
      }
      this.saved.totalCoins = (this.saved.totalCoins || 0) + this.coinsCollected;
      if (this.speedMultiplier > (this.saved.bestSpeedMultiplier || 1.0)) {
        this.saved.bestSpeedMultiplier = this.speedMultiplier;
      }
      this.persistSave();

      document.getElementById('newRecordBadge').classList.toggle('hidden', !isNewRecord);
      document.getElementById('crashReasonText').textContent = reason;
      document.getElementById('finalScore').textContent = finalScoreInt.toLocaleString();
      document.getElementById('finalCoins').textContent = this.coinsCollected.toLocaleString();
      document.getElementById('finalTime').textContent = `${this.runTime.toFixed(1)}s`;
      document.getElementById('finalSpeed').textContent = `x${this.speedMultiplier.toFixed(2)}`;

      this.elTouchControls.classList.add('hidden');
      this.elGameOverScreen.classList.remove('hidden');
    }

    updateParticles(dt) {
      for (let i = this.particles.length - 1; i >= 0; i--) {
        const pt = this.particles[i];
        pt.life -= dt;
        if (pt.life <= 0) {
          this.particles.splice(i, 1);
          continue;
        }
        pt.x += pt.vx * dt;
        pt.y += pt.vy * dt;
        pt.z += pt.vz * dt;
        pt.vy -= 9.5 * dt;
      }
    }

    updateHUD() {
      this.elHudScore.textContent = String(Math.floor(this.score)).padStart(6, '0');
      this.elHudCoins.textContent = String(this.coinsCollected);
      this.elHudSpeedLevel.textContent = `SPEED x${this.speedMultiplier.toFixed(2)}`;

      const cycleElapsed = this.runTime % SPEED_SURGE_INTERVAL;
      const remaining = Math.max(0, SPEED_SURGE_INTERVAL - cycleElapsed);
      if (this.speedMultiplier >= MAX_SPEED_MULTIPLIER) {
        this.elHudNextBoost.textContent = 'MAX OVERDRIVE!';
        this.elHudSpeedProgress.style.width = '100%';
      } else {
        this.elHudNextBoost.textContent = `Next boost: ${remaining.toFixed(1)}s`;
        this.elHudSpeedProgress.style.width = `${((cycleElapsed / SPEED_SURGE_INTERVAL) * 100).toFixed(1)}%`;
      }
    }

    getState() {
      return {
        mode: this.mode,
        time: this.time,
        runTime: this.runTime,
        distance: this.distance,
        score: Math.floor(this.score),
        coinsCollected: this.coinsCollected,
        speedTier: this.speedTier,
        speedMultiplier: this.speedMultiplier,
        currentSpeed: this.currentSpeed,
        surgeFlashTimer: this.surgeFlashTimer,
        shake: this.shake,
        ren: this.ren,
        gear: this.gear,
        obstacles: this.obstacles,
        coins: this.coins,
        particles: this.particles
      };
    }

    loop(timestamp) {
      const rawDt = (timestamp - this.lastFrameTime) / 1000;
      this.lastFrameTime = timestamp;
      const dt = Math.min(0.05, Math.max(0.001, rawDt || 0.016));

      this.step(dt);
      this.renderer.render(this.getState());

      requestAnimationFrame((ts) => this.loop(ts));
    }
  }

  window.addEventListener('DOMContentLoaded', () => {
    window.__REN_GAME__ = new RenGame();
  });
})();
