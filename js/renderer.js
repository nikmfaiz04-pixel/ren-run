(function () {
  'use strict';

  function shadeHex(hex, percent) {
    const clean = (hex || '#888888').replace('#', '');
    const num = parseInt(clean.length === 3
      ? clean.split('').map((c) => c + c).join('')
      : clean, 16);
    const r = Math.min(255, Math.max(0, ((num >> 16) & 255) + Math.round(2.55 * percent)));
    const g = Math.min(255, Math.max(0, ((num >> 8) & 255) + Math.round(2.55 * percent)));
    const b = Math.min(255, Math.max(0, (num & 255) + Math.round(2.55 * percent)));
    return `rgb(${r}, ${g}, ${b})`;
  }

  class RenRenderer {
    constructor(canvas, previewCanvas) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.previewCanvas = previewCanvas;
      this.previewCtx = previewCanvas ? previewCanvas.getContext('2d') : null;

      this.width = 1280;
      this.height = 720;
      this.dpr = Math.min(window.devicePixelRatio || 1, 2);

      this.camX = 0;
      this.camY = 4.35;
      this.camZ = -7.4;
      this.pitch = -0.22;
      this.cosP = Math.cos(this.pitch);
      this.sinP = Math.sin(this.pitch);
      this.fovBoost = 0;

      this.resize();
    }

    resize() {
      this.dpr = Math.min(window.devicePixelRatio || 1, 2);
      const rect = this.canvas.getBoundingClientRect();
      this.width = Math.max(320, rect.width || window.innerWidth);
      this.height = Math.max(240, rect.height || window.innerHeight);
      this.canvas.width = Math.round(this.width * this.dpr);
      this.canvas.height = Math.round(this.height * this.dpr);
      this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

      if (this.previewCanvas && this.previewCtx) {
        const pw = 220;
        const ph = 185;
        this.previewCanvas.width = Math.round(pw * this.dpr);
        this.previewCanvas.height = Math.round(ph * this.dpr);
        this.previewCtx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      }
    }

    project(x, y, z) {
      const dx = x - this.camX;
      const dy = y - this.camY;
      const dz = z - this.camZ;

      const ry = dy * this.cosP - dz * this.sinP;
      const rz = dy * this.sinP + dz * this.cosP;
      if (rz <= 0.18) return null;

      const minDim = Math.min(this.width, this.height);
      const focal = minDim * (0.94 - this.fovBoost * 0.1);
      const cx = this.width * 0.5;
      const cy = this.height * 0.45;

      return {
        x: cx + (dx / rz) * focal,
        y: cy - (ry / rz) * focal,
        scale: focal / rz,
        rz
      };
    }

    drawQuad(ctx, p1, p2, p3, p4, fill, stroke) {
      if (!p1 || !p2 || !p3 || !p4) return;
      ctx.beginPath();
      ctx.moveTo(p1.x, p1.y);
      ctx.lineTo(p2.x, p2.y);
      ctx.lineTo(p3.x, p3.y);
      ctx.lineTo(p4.x, p4.y);
      ctx.closePath();
      if (fill) {
        ctx.fillStyle = fill;
        ctx.fill();
      }
      if (stroke) {
        ctx.strokeStyle = stroke;
        ctx.lineWidth = 1;
        ctx.stroke();
      }
    }

    drawBox3D(x, y, z, w, h, d, baseColor, opts = {}) {
      const ctx = this.ctx;
      const hw = w * 0.5;
      const hd = d * 0.5;
      const x0 = x - hw;
      const x1 = x + hw;
      const y0 = y;
      const y1 = y + h;
      const z0 = z - hd;
      const z1 = z + hd;

      const fbl = this.project(x0, y0, z0);
      const fbr = this.project(x1, y0, z0);
      const ftl = this.project(x0, y1, z0);
      const ftr = this.project(x1, y1, z0);

      const bbl = this.project(x0, y0, z1);
      const bbr = this.project(x1, y0, z1);
      const btl = this.project(x0, y1, z1);
      const btr = this.project(x1, y1, z1);

      if (!fbl || !fbr || !ftl || !ftr) return;

      const topColor = opts.topColor || shadeHex(baseColor, 20);
      const frontColor = opts.frontColor || baseColor;
      const sideColor = opts.sideColor || shadeHex(baseColor, -18);
      const stroke = opts.stroke || 'rgba(15, 23, 42, 0.35)';

      // Side face (only the camera-facing side is visible)
      if (x > this.camX + hw * 0.1 && bbl && btl) {
        this.drawQuad(ctx, bbl, fbl, ftl, btl, sideColor, stroke);
      } else if (x < this.camX - hw * 0.1 && bbr && btr) {
        this.drawQuad(ctx, fbr, bbr, btr, ftr, sideColor, stroke);
      }

      // Top face (visible when camera is higher than top or pitched down)
      if (btl && btr && y1 < this.camY + 1.5) {
        this.drawQuad(ctx, ftl, ftr, btr, btl, topColor, stroke);
      }

      // Front face (facing camera at z0)
      this.drawQuad(ctx, fbl, fbr, ftr, ftl, frontColor, stroke);

      return { fbl, fbr, ftl, ftr };
    }

    render(state) {
      const ctx = this.ctx;
      const w = this.width;
      const h = this.height;

      // Smooth camera tracking
      const targetCamX = state.ren.x * 0.42;
      this.camX += (targetCamX - this.camX) * 0.16;
      const shakeX = state.shake > 0 ? (Math.random() - 0.5) * state.shake * 0.35 : 0;
      const shakeY = state.shake > 0 ? (Math.random() - 0.5) * state.shake * 0.25 : 0;
      this.camX += shakeX;
      this.camY = 4.35 + shakeY;
      this.fovBoost += ((state.surgeFlashTimer > 0 ? 1 : 0) - this.fovBoost) * 0.1;

      // 1. Dynamic Sky & Horizon Backdrop (shifts color slightly with speed tier)
      this.drawBackdrop(ctx, w, h, state);

      // 2. Track & Scrolling Side Scenery
      this.drawTrack(ctx, state);
      this.drawSideScenery(state);

      // 3. Sort world entities back-to-front (Painter's Algorithm)
      const renderQueue = [];

      for (const obs of state.obstacles) {
        if (obs.z > -6 && obs.z < 98) {
          renderQueue.push({ z: obs.z, kind: 'obstacle', item: obs });
        }
      }
      for (const coin of state.coins) {
        if (!coin.collected && coin.z > -5 && coin.z < 95) {
          renderQueue.push({ z: coin.z, kind: 'coin', item: coin });
        }
      }
      renderQueue.push({ z: 0, kind: 'ren', item: state.ren });

      renderQueue.sort((a, b) => b.z - a.z);

      for (const entry of renderQueue) {
        if (entry.kind === 'obstacle') {
          this.drawObstacle(entry.item, state.time);
        } else if (entry.kind === 'coin') {
          this.drawCoin(entry.item, state.time);
        } else if (entry.kind === 'ren') {
          this.drawRenInWorld(state);
        }
      }

      // 4. Particles & Speed Wind Streaks
      this.drawParticles(ctx, state);
      if (state.speedMultiplier > 1.15 || state.surgeFlashTimer > 0) {
        this.drawSpeedLines(ctx, w, h, state);
      }
    }

    drawBackdrop(ctx, w, h, state) {
      const tierPhase = (state.speedTier - 1) % 4;
      const palettes = [
        ['#0f172a', '#1e1b4b', '#fb923c'], // Sunset metro-temple
        ['#090d1f', '#311042', '#f43f5e'], // Neon dusk
        ['#041f2e', '#0f3f5c', '#22d3ee'], // Cyber midnight
        ['#1c1008', '#451a03', '#fbbf24']  // Golden overdrive
      ];
      const [topCol, midCol, glowCol] = palettes[tierPhase];

      const skyGrad = ctx.createLinearGradient(0, 0, 0, h * 0.56);
      skyGrad.addColorStop(0, topCol);
      skyGrad.addColorStop(0.68, midCol);
      skyGrad.addColorStop(1, glowCol);
      ctx.fillStyle = skyGrad;
      ctx.fillRect(0, 0, w, h * 0.58);

      // Stylized sun / moon disc on horizon
      const horizonP = this.project(0, 4, 110);
      const sunX = horizonP ? horizonP.x : w * 0.5;
      const sunY = h * 0.31;
      const sunR = Math.min(w, h) * 0.11;
      const sunGrad = ctx.createRadialGradient(sunX, sunY, sunR * 0.1, sunX, sunY, sunR * 1.8);
      sunGrad.addColorStop(0, '#fef08a');
      sunGrad.addColorStop(0.45, glowCol);
      sunGrad.addColorStop(1, 'rgba(251, 146, 60, 0)');
      ctx.fillStyle = sunGrad;
      ctx.beginPath();
      ctx.arc(sunX, sunY, sunR * 1.8, 0, Math.PI * 2);
      ctx.fill();

      // Distant temple/city silhouettes
      ctx.fillStyle = '#0b1120';
      const silBaseY = h * 0.45;
      const blocks = [
        [-0.46, 48, 42], [-0.37, 75, 34], [-0.28, 56, 48], [-0.19, 90, 30],
        [-0.11, 44, 38], [0.09, 52, 40], [0.18, 86, 32], [0.27, 62, 46],
        [0.36, 72, 34], [0.45, 45, 44]
      ];
      for (const [rx, bh, bw] of blocks) {
        const bx = w * 0.5 + rx * w - this.camX * 12;
        ctx.fillRect(bx, silBaseY - bh, bw, bh + 30);
        // Pagoda / temple roof flair on taller towers
        if (bh > 65) {
          ctx.beginPath();
          ctx.moveTo(bx - 8, silBaseY - bh);
          ctx.lineTo(bx + bw * 0.5, silBaseY - bh - 16);
          ctx.lineTo(bx + bw + 8, silBaseY - bh);
          ctx.closePath();
          ctx.fill();
        }
      }

      // Ground plane fill below horizon
      const groundGrad = ctx.createLinearGradient(0, h * 0.43, 0, h);
      groundGrad.addColorStop(0, '#0f172a');
      groundGrad.addColorStop(1, '#050811');
      ctx.fillStyle = groundGrad;
      ctx.fillRect(0, h * 0.43, w, h * 0.57);
    }

    drawTrack(ctx, state) {
      const zNear = -6;
      const zFar = 96;
      const trackHalf = 4.05;
      const curbOuter = 4.65;

      // Main road deck
      const pNL = this.project(-trackHalf, 0, zNear);
      const pNR = this.project(trackHalf, 0, zNear);
      const pFR = this.project(trackHalf, 0, zFar);
      const pFL = this.project(-trackHalf, 0, zFar);
      this.drawQuad(ctx, pNL, pNR, pFR, pFL, '#1e293b');

      // Raised side curbs (left & right)
      for (const side of [-1, 1]) {
        const xIn = side * trackHalf;
        const xOut = side * curbOuter;
        const c1 = this.project(xIn, 0.28, zNear);
        const c2 = this.project(xOut, 0.28, zNear);
        const c3 = this.project(xOut, 0.28, zFar);
        const c4 = this.project(xIn, 0.28, zFar);
        this.drawQuad(ctx, c1, c2, c3, c4, '#334155');
      }

      // Scrolling stone/rail sleepers across the 3 lanes
      const spacing = 4.5;
      const offset = state.distance % spacing;
      for (let z = zFar - offset; z >= zNear; z -= spacing) {
        const s1 = this.project(-trackHalf + 0.1, 0.01, z);
        const s2 = this.project(trackHalf - 0.1, 0.01, z);
        const s3 = this.project(trackHalf - 0.1, 0.01, z + 0.55);
        const s4 = this.project(-trackHalf + 0.1, 0.01, z + 0.55);
        this.drawQuad(ctx, s1, s2, s3, s4, 'rgba(15, 23, 42, 0.48)');
      }

      // 3-lane glowing divider lines (between Left/Center at x = -1.3, Center/Right at x = +1.3)
      for (const divX of [-1.3, 1.3]) {
        const d1 = this.project(divX - 0.06, 0.02, zNear);
        const d2 = this.project(divX + 0.06, 0.02, zNear);
        const d3 = this.project(divX + 0.06, 0.02, zFar);
        const d4 = this.project(divX - 0.06, 0.02, zFar);
        this.drawQuad(ctx, d1, d2, d3, d4, 'rgba(56, 189, 248, 0.35)');
      }

      // Subtle center-of-lane guide rails (at x = -2.5, 0, +2.5)
      for (const laneX of [-2.5, 0, 2.5]) {
        for (const railOff of [-0.48, 0.48]) {
          const rx = laneX + railOff;
          const r1 = this.project(rx - 0.03, 0.02, zNear);
          const r2 = this.project(rx + 0.03, 0.02, zNear);
          const r3 = this.project(rx + 0.03, 0.02, zFar);
          const r4 = this.project(rx - 0.03, 0.02, zFar);
          this.drawQuad(ctx, r1, r2, r3, r4, 'rgba(148, 163, 184, 0.22)');
        }
      }
    }

    drawSideScenery(state) {
      const ctx = this.ctx;
      const period = 18;
      const offset = state.distance % period;

      for (let z = 92 - offset; z >= -2; z -= period) {
        for (const side of [-1, 1]) {
          const px = side * 5.35;
          // Temple-street pillar
          this.drawBox3D(px, 0, z, 0.55, 4.4, 0.55, '#991b1b', {
            topColor: '#dc2626'
          });
          // Pillar cap
          this.drawBox3D(px, 4.4, z, 0.85, 0.28, 0.85, '#1e293b');
          // Hanging warm lantern glow
          const lanternX = px - side * 0.55;
          const lp = this.project(lanternX, 3.65, z);
          if (lp) {
            const rad = Math.max(2.5, lp.scale * 0.24);
            ctx.fillStyle = 'rgba(251, 191, 36, 0.32)';
            ctx.beginPath();
            ctx.arc(lp.x, lp.y, rad * 2.1, 0, Math.PI * 2);
            ctx.fill();

            ctx.fillStyle = '#fde047';
            ctx.beginPath();
            ctx.arc(lp.x, lp.y, rad, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }
    }

    drawObstacle(obs, time) {
      const ctx = this.ctx;
      const x = obs.x;
      const z = obs.z;

      // Ground shadow
      const sh1 = this.project(x - 1.05, 0.02, z - 0.9);
      const sh2 = this.project(x + 1.05, 0.02, z - 0.9);
      const sh3 = this.project(x + 1.05, 0.02, z + 0.9);
      const sh4 = this.project(x - 1.05, 0.02, z + 0.9);
      this.drawQuad(ctx, sh1, sh2, sh3, sh4, 'rgba(0, 0, 0, 0.38)');

      if (obs.type === 'low') {
        // LOW HURDLE: Jump over! (y: 0 -> 1.12)
        this.drawBox3D(x - 0.88, 0, z, 0.22, 1.12, 0.45, '#475569');
        this.drawBox3D(x + 0.88, 0, z, 0.22, 1.12, 0.45, '#475569');
        const bar = this.drawBox3D(x, 0.38, z, 2.05, 0.68, 0.5, '#f97316', {
          topColor: '#fbbf24'
        });
        // Hazard stripes & UP chevron hint
        if (bar) {
          const midX = (bar.ftl.x + bar.ftr.x) * 0.5;
          const midY = (bar.ftl.y + bar.fbl.y) * 0.5;
          const hSpan = Math.abs(bar.fbl.y - bar.ftl.y);
          if (hSpan > 8) {
            ctx.strokeStyle = '#fef08a';
            ctx.lineWidth = Math.max(1.5, hSpan * 0.14);
            ctx.beginPath();
            ctx.moveTo(midX - hSpan * 0.35, midY + hSpan * 0.12);
            ctx.lineTo(midX, midY - hSpan * 0.18);
            ctx.lineTo(midX + hSpan * 0.35, midY + hSpan * 0.12);
            ctx.stroke();
          }
        }
      } else if (obs.type === 'high') {
        // HIGH GATE: Slide under! (open from y = 0 to y = 1.25; beam from y = 1.25 to 2.75)
        this.drawBox3D(x - 0.98, 0, z, 0.2, 2.75, 0.48, '#334155');
        this.drawBox3D(x + 0.98, 0, z, 0.2, 2.75, 0.48, '#334155');
        const beam = this.drawBox3D(x, 1.25, z, 2.2, 1.45, 0.58, '#0284c7', {
          topColor: '#38bdf8'
        });
        // Glowing bottom caution trim + DOWN arrow so player knows to SLIDE
        this.drawBox3D(x, 1.22, z - 0.02, 2.22, 0.16, 0.6, '#fbbf24');
        if (beam) {
          const midX = (beam.ftl.x + beam.ftr.x) * 0.5;
          const midY = (beam.ftl.y + beam.fbl.y) * 0.5;
          const hSpan = Math.abs(beam.fbl.y - beam.ftl.y);
          if (hSpan > 10) {
            ctx.strokeStyle = '#fef08a';
            ctx.lineWidth = Math.max(1.8, hSpan * 0.1);
            ctx.beginPath();
            ctx.moveTo(midX - hSpan * 0.24, midY - hSpan * 0.08);
            ctx.lineTo(midX, midY + hSpan * 0.16);
            ctx.lineTo(midX + hSpan * 0.24, midY - hSpan * 0.08);
            ctx.stroke();
          }
        }
      } else if (obs.type === 'full') {
        // FULL TRAM / PILLAR BLOCKER: Must switch lanes! (y: 0 -> 3.05)
        const body = this.drawBox3D(x, 0, z, 2.05, 2.95, 3.1, '#be123c', {
          topColor: '#e11d48',
          sideColor: '#881337'
        });
        // Roof & bumper trim
        this.drawBox3D(x, 2.95, z, 1.75, 0.18, 2.7, '#cbd5e1');
        this.drawBox3D(x, 0.15, z - 1.56, 1.9, 0.28, 0.1, '#fbbf24');
        // Illuminated windshield on front face
        if (body) {
          const w1 = this.project(x - 0.75, 1.65, z - 1.57);
          const w2 = this.project(x + 0.75, 1.65, z - 1.57);
          const w3 = this.project(x + 0.75, 2.55, z - 1.57);
          const w4 = this.project(x - 0.75, 2.55, z - 1.57);
          const pulse = 0.78 + Math.sin(time * 6 + obs.id) * 0.12;
          this.drawQuad(ctx, w1, w2, w3, w4, `rgba(186, 230, 253, ${pulse})`);
        }
      }
    }

    drawCoin(coin, time) {
      const ctx = this.ctx;
      const bob = Math.sin(time * 5 + coin.phase) * 0.12;
      const p = this.project(coin.x, coin.y + bob, coin.z);
      if (!p) return;

      // Ground halo
      const gp = this.project(coin.x, 0.03, coin.z);
      if (gp) {
        ctx.fillStyle = 'rgba(251, 191, 36, 0.22)';
        ctx.beginPath();
        ctx.ellipse(gp.x, gp.y, Math.max(2, gp.scale * 0.32), Math.max(1, gp.scale * 0.14), 0, 0, Math.PI * 2);
        ctx.fill();
      }

      const spinWidth = Math.max(0.24, Math.abs(Math.cos(time * 4.5 + coin.phase)));
      const rx = Math.max(2.5, p.scale * 0.34 * spinWidth);
      const ry = Math.max(2.5, p.scale * 0.34);

      // Rim edge
      ctx.fillStyle = '#b45309';
      ctx.beginPath();
      ctx.ellipse(p.x + Math.max(1, p.scale * 0.05), p.y, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();

      // Bright gold coin face
      ctx.fillStyle = '#facc15';
      ctx.strokeStyle = '#fef08a';
      ctx.lineWidth = Math.max(1, p.scale * 0.04);
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    drawRenInWorld(state) {
      const ctx = this.ctx;
      const ren = state.ren;
      const gear = state.gear;

      // Ground shadow right beneath Ren at y = 0
      const shadowScale = Math.max(0.45, 1 - ren.y * 0.15);
      const sp = this.project(ren.x, 0.03, 0);
      if (sp) {
        ctx.fillStyle = 'rgba(0, 0, 0, 0.48)';
        ctx.beginPath();
        ctx.ellipse(
          sp.x,
          sp.y,
          sp.scale * 0.62 * shadowScale,
          sp.scale * 0.26 * shadowScale,
          0,
          0,
          Math.PI * 2
        );
        ctx.fill();
      }

      const anchor = this.project(ren.x, ren.y, 0);
      if (!anchor) return;

      ctx.save();
      ctx.translate(anchor.x, anchor.y);
      ctx.rotate(ren.tilt);

      const u = anchor.scale;
      this.drawRenCharacter2D(ctx, u, {
        stridePhase: ren.stridePhase,
        isJumping: ren.y > 0.08,
        isSliding: ren.isSliding,
        vy: ren.vy,
        frontView: false,
        gear
      });

      ctx.restore();
    }

    renderPreview(gear, time) {
      if (!this.previewCtx) return;
      const ctx = this.previewCtx;
      const w = 220;
      const h = 185;
      ctx.clearRect(0, 0, w, h);

      // Pedestal spotlight
      const glow = ctx.createRadialGradient(w * 0.5, h * 0.82, 6, w * 0.5, h * 0.82, 74);
      glow.addColorStop(0, 'rgba(34, 211, 238, 0.38)');
      glow.addColorStop(1, 'rgba(15, 23, 42, 0)');
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, w, h);

      ctx.fillStyle = '#1e293b';
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.5)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(w * 0.5, h * 0.84, 52, 13, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      const bob = Math.abs(Math.sin(time * 4.2)) * 4;
      ctx.save();
      ctx.translate(w * 0.5, h * 0.82 - bob);
      this.drawRenCharacter2D(ctx, 82, {
        stridePhase: time * 6.5,
        isJumping: false,
        isSliding: false,
        vy: 0,
        frontView: true,
        gear
      });
      ctx.restore();
    }

    drawRenCharacter2D(ctx, u, state) {
      const { stridePhase, isJumping, isSliding, frontView, gear } = state;
      const hatColor = gear.hatColor || '#ef4444';
      const trimColor = gear.hatTrim || '#fbbf24';
      const bagColor = gear.bagColor || '#92400e';
      const jacketColor = '#2563eb';
      const pantsColor = '#1e293b';
      const skinColor = '#f1c27d';

      if (isSliding) {
        ctx.fillStyle = pantsColor;
        this.roundRect(ctx, -0.34 * u, -0.24 * u, 0.32 * u, 0.18 * u, 0.07 * u);
        ctx.fill();
        this.roundRect(ctx, 0.02 * u, -0.2 * u, 0.34 * u, 0.16 * u, 0.07 * u);
        ctx.fill();

        ctx.fillStyle = '#f8fafc';
        this.roundRect(ctx, -0.42 * u, -0.22 * u, 0.16 * u, 0.14 * u, 0.05 * u);
        ctx.fill();
        this.roundRect(ctx, 0.28 * u, -0.19 * u, 0.16 * u, 0.13 * u, 0.05 * u);
        ctx.fill();

        ctx.save();
        ctx.translate(0, -0.22 * u);
        ctx.rotate(-0.32);

        ctx.fillStyle = jacketColor;
        this.roundRect(ctx, -0.26 * u, -0.36 * u, 0.52 * u, 0.36 * u, 0.12 * u);
        ctx.fill();

        ctx.strokeStyle = shadeHex(bagColor, -12);
        ctx.lineWidth = 0.075 * u;
        ctx.beginPath();
        ctx.moveTo(-0.18 * u, -0.34 * u);
        ctx.lineTo(0.22 * u, -0.05 * u);
        ctx.stroke();

        this.drawCrossbodySatchel(ctx, 0.2 * u, -0.14 * u, u * 0.92, bagColor);

        ctx.strokeStyle = shadeHex(jacketColor, -10);
        ctx.lineWidth = 0.11 * u;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(-0.22 * u, -0.26 * u);
        ctx.lineTo(-0.34 * u, -0.48 * u);
        ctx.lineTo(-0.16 * u, -0.62 * u);
        ctx.stroke();

        this.drawRenHeadAndHat(ctx, 0, -0.54 * u, u * 0.95, frontView, gear, hatColor, trimColor, skinColor);
        ctx.restore();
        return;
      }

      const legSwing = isJumping ? 0.45 : Math.sin(stridePhase);
      const armSwing = isJumping ? -0.55 : -Math.sin(stridePhase);
      const bodyBounce = isJumping ? 0 : Math.abs(Math.cos(stridePhase)) * 0.055 * u;

      const leftLift = Math.max(0, legSwing) * 0.14 * u;
      const rightLift = Math.max(0, -legSwing) * 0.14 * u;

      ctx.fillStyle = pantsColor;
      this.roundRect(ctx, -0.21 * u, -0.34 * u - leftLift, 0.16 * u, 0.26 * u, 0.06 * u);
      ctx.fill();
      ctx.fillStyle = '#f8fafc';
      this.roundRect(ctx, -0.23 * u, -0.12 * u - leftLift, 0.2 * u, 0.11 * u, 0.045 * u);
      ctx.fill();
      ctx.fillStyle = '#ef4444';
      ctx.fillRect(-0.23 * u, -0.04 * u - leftLift, 0.2 * u, 0.03 * u);

      ctx.fillStyle = shadeHex(pantsColor, -8);
      this.roundRect(ctx, 0.05 * u, -0.34 * u - rightLift, 0.16 * u, 0.26 * u, 0.06 * u);
      ctx.fill();
      ctx.fillStyle = '#f8fafc';
      this.roundRect(ctx, 0.03 * u, -0.12 * u - rightLift, 0.2 * u, 0.11 * u, 0.045 * u);
      ctx.fill();
      ctx.fillStyle = '#ef4444';
      ctx.fillRect(0.03 * u, -0.04 * u - rightLift, 0.2 * u, 0.03 * u);

      ctx.save();
      ctx.translate(0, -bodyBounce);

      const leftArmY = -0.62 * u + armSwing * 0.09 * u;
      const rightArmY = -0.62 * u - armSwing * 0.09 * u;

      for (const [ax, ay, handOff] of [[-0.31 * u, leftArmY, armSwing], [0.19 * u, rightArmY, -armSwing]]) {
        ctx.fillStyle = shadeHex(jacketColor, -12);
        this.roundRect(ctx, ax, ay, 0.12 * u, 0.28 * u, 0.06 * u);
        ctx.fill();
        ctx.fillStyle = skinColor;
        ctx.beginPath();
        ctx.arc(ax + 0.06 * u, ay + 0.27 * u + handOff * 0.03 * u, 0.055 * u, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.fillStyle = jacketColor;
      this.roundRect(ctx, -0.25 * u, -0.76 * u, 0.5 * u, 0.45 * u, 0.12 * u);
      ctx.fill();

      ctx.fillStyle = '#f8fafc';
      if (frontView) {
        this.roundRect(ctx, -0.09 * u, -0.74 * u, 0.18 * u, 0.38 * u, 0.04 * u);
        ctx.fill();
      } else {
        ctx.fillStyle = shadeHex(jacketColor, 18);
        this.roundRect(ctx, -0.17 * u, -0.76 * u, 0.34 * u, 0.13 * u, 0.06 * u);
        ctx.fill();
      }

      ctx.strokeStyle = shadeHex(bagColor, -15);
      ctx.lineWidth = 0.085 * u;
      ctx.lineCap = 'butt';
      ctx.beginPath();
      ctx.moveTo(-0.19 * u, -0.75 * u);
      ctx.lineTo(0.23 * u, -0.35 * u);
      ctx.stroke();

      ctx.strokeStyle = shadeHex(bagColor, 22);
      ctx.lineWidth = 0.02 * u;
      ctx.beginPath();
      ctx.moveTo(-0.19 * u, -0.75 * u);
      ctx.lineTo(0.23 * u, -0.35 * u);
      ctx.stroke();

      const bagBounce = Math.abs(legSwing) * 0.035 * u;
      this.drawCrossbodySatchel(ctx, 0.23 * u, -0.42 * u - bagBounce, u, bagColor);

      this.drawRenHeadAndHat(ctx, 0, -0.98 * u, u, frontView, gear, hatColor, trimColor, skinColor);

      ctx.restore();
    }

    drawCrossbodySatchel(ctx, cx, cy, u, bagColor) {
      const bw = 0.24 * u;
      const bh = 0.22 * u;
      ctx.fillStyle = bagColor;
      ctx.strokeStyle = 'rgba(0,0,0,0.45)';
      ctx.lineWidth = Math.max(1, 0.02 * u);
      this.roundRect(ctx, cx - bw * 0.5, cy - bh * 0.3, bw, bh, 0.05 * u);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = shadeHex(bagColor, 16);
      this.roundRect(ctx, cx - bw * 0.52, cy - bh * 0.32, bw * 1.04, bh * 0.48, 0.045 * u);
      ctx.fill();

      ctx.fillStyle = '#fbbf24';
      ctx.fillRect(cx - 0.03 * u, cy + 0.01 * u, 0.06 * u, 0.055 * u);
    }

    drawRenHeadAndHat(ctx, hx, hy, u, frontView, gear, hatColor, trimColor, skinColor) {
      ctx.fillStyle = skinColor;
      this.roundRect(ctx, hx - 0.21 * u, hy - 0.18 * u, 0.42 * u, 0.36 * u, 0.15 * u);
      ctx.fill();

      ctx.beginPath();
      ctx.arc(hx - 0.22 * u, hy + 0.01 * u, 0.048 * u, 0, Math.PI * 2);
      ctx.arc(hx + 0.22 * u, hy + 0.01 * u, 0.048 * u, 0, Math.PI * 2);
      ctx.fill();

      if (frontView) {
        ctx.fillStyle = '#0f172a';
        ctx.beginPath();
        ctx.arc(hx - 0.08 * u, hy - 0.01 * u, 0.032 * u, 0, Math.PI * 2);
        ctx.arc(hx + 0.08 * u, hy - 0.01 * u, 0.032 * u, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = '#1e293b';
        ctx.lineWidth = 0.026 * u;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(hx - 0.13 * u, hy - 0.07 * u);
        ctx.lineTo(hx - 0.04 * u, hy - 0.055 * u);
        ctx.moveTo(hx + 0.04 * u, hy - 0.055 * u);
        ctx.lineTo(hx + 0.13 * u, hy - 0.07 * u);
        ctx.stroke();

        ctx.strokeStyle = '#7c2d12';
        ctx.lineWidth = 0.024 * u;
        ctx.beginPath();
        ctx.arc(hx, hy + 0.05 * u, 0.065 * u, 0.15 * Math.PI, 0.85 * Math.PI);
        ctx.stroke();
      } else {
        ctx.fillStyle = '#1e293b';
        this.roundRect(ctx, hx - 0.19 * u, hy - 0.08 * u, 0.38 * u, 0.15 * u, 0.05 * u);
        ctx.fill();
      }

      const style = gear.hatStyle || 'cap';
      const hatBaseY = hy - 0.11 * u;

      if (style === 'cap') {
        ctx.fillStyle = hatColor;
        ctx.beginPath();
        ctx.arc(hx, hatBaseY, 0.23 * u, Math.PI, 0);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = trimColor;
        this.roundRect(ctx, hx - 0.235 * u, hatBaseY - 0.045 * u, 0.47 * u, 0.055 * u, 0.02 * u);
        ctx.fill();

        ctx.fillStyle = shadeHex(hatColor, -18);
        if (frontView) {
          ctx.beginPath();
          ctx.ellipse(hx + 0.03 * u, hatBaseY + 0.01 * u, 0.27 * u, 0.065 * u, 0.05, 0, Math.PI);
          ctx.fill();
        } else {
          ctx.fillStyle = '#0f172a';
          this.roundRect(ctx, hx - 0.08 * u, hatBaseY - 0.04 * u, 0.16 * u, 0.045 * u, 0.02 * u);
          ctx.fill();
        }

        ctx.fillStyle = trimColor;
        ctx.beginPath();
        ctx.arc(hx, hatBaseY - 0.23 * u, 0.03 * u, 0, Math.PI * 2);
        ctx.fill();
      } else if (style === 'bucket') {
        ctx.fillStyle = shadeHex(hatColor, -14);
        ctx.beginPath();
        ctx.moveTo(hx - 0.32 * u, hatBaseY + 0.04 * u);
        ctx.lineTo(hx - 0.22 * u, hatBaseY - 0.05 * u);
        ctx.lineTo(hx + 0.22 * u, hatBaseY - 0.05 * u);
        ctx.lineTo(hx + 0.32 * u, hatBaseY + 0.04 * u);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = hatColor;
        ctx.beginPath();
        ctx.moveTo(hx - 0.22 * u, hatBaseY - 0.04 * u);
        ctx.lineTo(hx - 0.18 * u, hatBaseY - 0.22 * u);
        ctx.lineTo(hx + 0.18 * u, hatBaseY - 0.22 * u);
        ctx.lineTo(hx + 0.22 * u, hatBaseY - 0.04 * u);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = trimColor;
        ctx.fillRect(hx - 0.215 * u, hatBaseY - 0.09 * u, 0.43 * u, 0.048 * u);
      } else if (style === 'fedora') {
        ctx.fillStyle = shadeHex(hatColor, -16);
        ctx.beginPath();
        ctx.ellipse(hx, hatBaseY, 0.36 * u, 0.07 * u, 0, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = hatColor;
        ctx.beginPath();
        ctx.moveTo(hx - 0.21 * u, hatBaseY);
        ctx.lineTo(hx - 0.16 * u, hatBaseY - 0.23 * u);
        ctx.lineTo(hx, hatBaseY - 0.19 * u);
        ctx.lineTo(hx + 0.16 * u, hatBaseY - 0.23 * u);
        ctx.lineTo(hx + 0.21 * u, hatBaseY);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = trimColor;
        ctx.fillRect(hx - 0.205 * u, hatBaseY - 0.055 * u, 0.41 * u, 0.05 * u);
      } else if (style === 'beanie') {
        ctx.fillStyle = hatColor;
        ctx.beginPath();
        ctx.arc(hx, hatBaseY + 0.01 * u, 0.235 * u, Math.PI, 0);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = trimColor;
        this.roundRect(ctx, hx - 0.25 * u, hatBaseY - 0.06 * u, 0.5 * u, 0.095 * u, 0.04 * u);
        ctx.fill();

        ctx.fillStyle = trimColor;
        ctx.beginPath();
        ctx.arc(hx, hatBaseY - 0.25 * u, 0.065 * u, 0, Math.PI * 2);
        ctx.fill();
      } else if (style === 'kasa') {
        ctx.fillStyle = hatColor;
        ctx.beginPath();
        ctx.moveTo(hx - 0.42 * u, hatBaseY + 0.03 * u);
        ctx.lineTo(hx, hatBaseY - 0.25 * u);
        ctx.lineTo(hx + 0.42 * u, hatBaseY + 0.03 * u);
        ctx.closePath();
        ctx.fill();

        ctx.strokeStyle = trimColor;
        ctx.lineWidth = 0.035 * u;
        ctx.beginPath();
        ctx.moveTo(hx - 0.41 * u, hatBaseY + 0.025 * u);
        ctx.lineTo(hx + 0.41 * u, hatBaseY + 0.025 * u);
        ctx.stroke();
      }

      this.drawHatEmblem(ctx, hx, hatBaseY - 0.125 * u, u, gear.hatBadge || 'star', trimColor);
    }

    drawHatEmblem(ctx, ex, ey, u, badge, trimColor) {
      ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
      ctx.strokeStyle = trimColor;
      ctx.lineWidth = Math.max(1, 0.016 * u);
      ctx.beginPath();
      ctx.arc(ex, ey, 0.068 * u, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#fef08a';
      ctx.font = `900 ${Math.max(8, Math.round(0.095 * u))}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const symbolMap = {
        star: '\u2605',
        bolt: '\u26A1',
        ren: 'R',
        crown: '\u265B'
      };
      ctx.fillText(symbolMap[badge] || '\u2605', ex, ey + 0.005 * u);
    }

    roundRect(ctx, x, y, w, h, r) {
      const rad = Math.min(r, Math.abs(w) * 0.5, Math.abs(h) * 0.5);
      ctx.beginPath();
      ctx.moveTo(x + rad, y);
      ctx.arcTo(x + w, y, x + w, y + h, rad);
      ctx.arcTo(x + w, y + h, x, y + h, rad);
      ctx.arcTo(x, y + h, x, y, rad);
      ctx.arcTo(x, y, x + w, y, rad);
      ctx.closePath();
    }

    drawParticles(ctx, state) {
      for (const pt of state.particles) {
        const p = this.project(pt.x, pt.y, pt.z);
        if (!p) continue;
        const alpha = Math.max(0, pt.life / pt.maxLife);
        ctx.globalAlpha = alpha;
        ctx.fillStyle = pt.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, Math.max(1.5, p.scale * pt.size), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }

    drawSpeedLines(ctx, w, h, state) {
      const intensity = Math.min(1, (state.speedMultiplier - 1) * 0.7 + (state.surgeFlashTimer > 0 ? 0.55 : 0));
      if (intensity <= 0.02) return;

      const count = Math.floor(14 * intensity);
      ctx.strokeStyle = `rgba(226, 232, 240, ${0.22 * intensity})`;
      ctx.lineWidth = 2;
      const cx = w * 0.5;
      const cy = h * 0.42;

      for (let i = 0; i < count; i++) {
        const angle = ((i * 137.5 + Math.floor(state.time * 28) * 19) % 360) * (Math.PI / 180);
        const r1 = Math.min(w, h) * (0.36 + ((i * 29) % 18) * 0.01);
        const r2 = r1 + 55 + intensity * 75;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(angle) * r1, cy + Math.sin(angle) * r1);
        ctx.lineTo(cx + Math.cos(angle) * r2, cy + Math.sin(angle) * r2);
        ctx.stroke();
      }
    }
  }

  window.RenRenderer = RenRenderer;
})();
