// Canvas renderer for Patang: dusk sky, rooftops, the guide string and your kite.

import { guideHeight } from './breath.js';

const TAU = Math.PI * 2;

function mulberry32(seed) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class Scene {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.pxPerSec = 90;
    this.kiteXFrac = 0.34;
    this.kiteY = null;
    this.trail = [];
    this.sparks = [];
    this.bursts = [];
    this.lanterns = [];
    this.nextLanternT = 0;
    this.farKites = [];
    const rnd = mulberry32(7);
    this.stars = Array.from({ length: 90 }, () => ({ x: rnd(), y: rnd() * 0.55, r: rnd() * 1.4 + 0.3, tw: rnd() * TAU }));
    this.roofs = [0, 1, 2].map((layer) => this.makeRoofs(mulberry32(11 + layer), layer));
    for (let i = 0; i < 5; i++) {
      this.farKites.push({ x: rnd(), y: 0.15 + rnd() * 0.3, hue: [12, 45, 330, 190, 95][i], s: 0.4 + rnd() * 0.4, ph: rnd() * TAU });
    }
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  makeRoofs(rnd, layer) {
    const blocks = [];
    let x = 0;
    while (x < 1.2) {
      const w = 0.03 + rnd() * 0.07;
      const h = (0.08 + rnd() * 0.12) * (1 + layer * 0.35);
      blocks.push({ x, w, h, tank: rnd() < 0.3, dome: rnd() < 0.08 && layer === 0, win: rnd() });
      x += w + rnd() * 0.01;
    }
    return blocks;
  }

  resize() {
    const dpr = window.devicePixelRatio || 1;
    const { clientWidth: w, clientHeight: h } = this.canvas;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.w = w;
    this.h = h;
  }

  // Height (0..1) to screen y inside the flying band.
  yFor(v) {
    const top = this.h * 0.12;
    const bottom = this.h * 0.68;
    return bottom - v * (bottom - top);
  }

  /**
   * Draw one frame.
   * @param {object} s  { t: game seconds, lagSec, lift (0..1|null), closeness, playing, rhythm }
   */
  draw(s, dt) {
    const { ctx, w, h } = this;
    const kiteX = w * this.kiteXFrac;
    this.drawSky(s.t);
    this.drawFarKites(s.t, dt);

    // Guide string: time maps to x, with the kite at (t - lag) and the "now" bead lag seconds ahead.
    const tAtKite = s.t - s.lagSec;
    const xForT = (tau) => kiteX + (tau - tAtKite) * this.pxPerSec;
    ctx.save();
    ctx.lineCap = 'round';
    const grad = ctx.createLinearGradient(0, 0, w, 0);
    grad.addColorStop(0, 'rgba(255,214,140,0.05)');
    grad.addColorStop(this.kiteXFrac, 'rgba(255,214,140,0.85)');
    grad.addColorStop(1, 'rgba(255,214,140,0.25)');
    ctx.strokeStyle = grad;
    ctx.lineWidth = 3;
    ctx.setLineDash([2, 9]);
    ctx.beginPath();
    for (let x = 0; x <= w; x += 6) {
      const tau = tAtKite + (x - kiteX) / this.pxPerSec;
      const y = this.yFor(guideHeight(tau, s.rhythm));
      if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();

    // Lanterns sit on the guide; fly through them to collect.
    if (s.playing) this.updateLanterns(s, xForT, kiteX, dt);
    for (const l of this.lanterns) this.drawLantern(xForT(l.t), this.yFor(guideHeight(l.t, s.rhythm)), l);

    // The "now" bead: where your breath is right now.
    const nowX = xForT(s.t);
    const nowY = this.yFor(guideHeight(s.t, s.rhythm));
    ctx.save();
    ctx.shadowColor = 'rgba(255,230,170,0.9)';
    ctx.shadowBlur = 18;
    ctx.fillStyle = '#ffe6aa';
    ctx.beginPath();
    ctx.arc(nowX, nowY, 6 + 2 * Math.sin(s.t * 3), 0, TAU);
    ctx.fill();
    ctx.restore();

    this.drawRoofs(s.t);

    // Kite follows your chest movement.
    const targetY = s.lift === null ? this.yFor(0.45 + 0.04 * Math.sin(s.t * 1.3)) : this.yFor(s.lift);
    this.kiteY = this.kiteY === null ? targetY : this.kiteY + (targetY - this.kiteY) * Math.min(1, dt * 8);
    const sway = Math.sin(s.t * 1.7) * 6;
    this.trail.push({ x: kiteX, y: this.kiteY });
    if (this.trail.length > 40) this.trail.shift();
    this.drawString(kiteX + sway, this.kiteY);
    this.drawKite(kiteX + sway, this.kiteY, s.t, s.closeness, s.lift === null);
    if (s.playing && s.closeness > 0.99 && Math.random() < 0.5) {
      this.sparks.push({ x: kiteX + sway, y: this.kiteY + 30, vx: -60 - Math.random() * 60, vy: 20 + Math.random() * 40, life: 1 });
    }
    this.drawSparks(dt);
    this.drawBursts(dt);
  }

  drawSky(t) {
    const { ctx, w, h } = this;
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#1b1033');
    g.addColorStop(0.45, '#4a1f5c');
    g.addColorStop(0.75, '#c4513f');
    g.addColorStop(1, '#f3a24a');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    for (const s of this.stars) {
      ctx.globalAlpha = 0.35 + 0.35 * Math.sin(t * 1.5 + s.tw);
      ctx.fillStyle = '#fff4e0';
      ctx.beginPath();
      ctx.arc(s.x * w, s.y * h, s.r, 0, TAU);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    // Setting sun behind the city.
    const sun = ctx.createRadialGradient(w * 0.78, h * 0.78, 10, w * 0.78, h * 0.78, h * 0.45);
    sun.addColorStop(0, 'rgba(255,220,140,0.9)');
    sun.addColorStop(0.25, 'rgba(255,170,90,0.35)');
    sun.addColorStop(1, 'rgba(255,140,80,0)');
    ctx.fillStyle = sun;
    ctx.fillRect(0, 0, w, h);
  }

  drawFarKites(t) {
    const { ctx, w, h } = this;
    for (const k of this.farKites) {
      const x = ((k.x + t * 0.004 * k.s) % 1.1) * w;
      const y = (k.y + 0.015 * Math.sin(t * 0.8 + k.ph)) * h;
      const s = 10 * k.s;
      ctx.fillStyle = `hsla(${k.hue},70%,60%,0.45)`;
      ctx.beginPath();
      ctx.moveTo(x, y - s); ctx.lineTo(x + s * 0.8, y); ctx.lineTo(x, y + s); ctx.lineTo(x - s * 0.8, y);
      ctx.closePath();
      ctx.fill();
    }
  }

  drawRoofs(t) {
    const { ctx, w, h } = this;
    const colors = ['#2a1238', '#1e0c2a', '#12061b'];
    this.roofs.forEach((blocks, layer) => {
      const speed = [6, 12, 22][layer];
      const off = (t * speed) % (w * 1.2);
      ctx.fillStyle = colors[layer];
      for (const b of blocks) {
        for (const shift of [0, w * 1.2]) {
          const x = b.x * w - off + shift;
          if (x > w || x + b.w * w < 0) continue;
          const bh = b.h * h;
          const y = h - bh;
          ctx.fillRect(x, y, b.w * w, bh);
          if (b.tank) ctx.fillRect(x + b.w * w * 0.2, y - 10, b.w * w * 0.25, 10);
          if (b.dome) { ctx.beginPath(); ctx.arc(x + b.w * w / 2, y, b.w * w * 0.3, Math.PI, 0); ctx.fill(); }
          if (layer === 2 && b.win > 0.4) {
            ctx.fillStyle = 'rgba(255,190,90,0.55)';
            ctx.fillRect(x + b.w * w * 0.3, y + bh * 0.3, 5, 7);
            ctx.fillStyle = colors[layer];
          }
        }
      }
    });
  }

  drawString(x, y) {
    const { ctx, w, h } = this;
    ctx.save();
    ctx.strokeStyle = 'rgba(255,240,220,0.7)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(x, y + 26);
    ctx.quadraticCurveTo(x - w * 0.05, (y + h) / 2 + 40, w * 0.08, h);
    ctx.stroke();
    ctx.restore();
  }

  drawKite(x, y, t, c, idle) {
    const { ctx } = this;
    const s = 34;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(Math.sin(t * 2.1) * 0.08);
    ctx.shadowColor = c > 0.99 ? 'rgba(255,220,120,0.95)' : 'rgba(0,0,0,0.3)';
    ctx.shadowBlur = c > 0.99 ? 28 : 8;
    // Body in two colours, like a classic paper patang.
    ctx.fillStyle = '#ff5a5f';
    ctx.beginPath(); ctx.moveTo(0, -s); ctx.lineTo(s * 0.85, 0); ctx.lineTo(0, s); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#ffd23f';
    ctx.beginPath(); ctx.moveTo(0, -s); ctx.lineTo(-s * 0.85, 0); ctx.lineTo(0, s); ctx.closePath(); ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#2b7a78';
    ctx.beginPath(); ctx.arc(0, 0, s * 0.22, 0, TAU); ctx.fill();
    ctx.strokeStyle = 'rgba(60,30,20,0.6)';
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(0, -s); ctx.lineTo(0, s); ctx.moveTo(-s * 0.85, 0);
    ctx.quadraticCurveTo(0, -s * 0.35, s * 0.85, 0); ctx.stroke();
    // Tail.
    ctx.fillStyle = '#ffd23f';
    ctx.beginPath(); ctx.moveTo(0, s); ctx.lineTo(-8, s + 16); ctx.lineTo(8, s + 16); ctx.closePath(); ctx.fill();
    ctx.restore();
    if (idle) {
      ctx.fillStyle = 'rgba(255,255,255,0.7)';
      ctx.font = '600 13px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('waiting for your breath…', x, y - s - 14);
    }
  }

  updateLanterns(s, xForT, kiteX, dt) {
    if (s.t + 6 > this.nextLanternT) {
      this.nextLanternT = Math.max(this.nextLanternT, s.t) + 2.5;
      this.lanterns.push({ t: this.nextLanternT + 6, got: false, missed: false, glow: 0 });
    }
    for (const l of this.lanterns) {
      const x = xForT(l.t);
      if (!l.got && !l.missed && Math.abs(x - kiteX) < 18) {
        const ly = this.yFor(guideHeight(l.t, s.rhythm));
        if (Math.abs(ly - this.kiteY) < 46) {
          l.got = true;
          this.onLantern && this.onLantern();
          this.burst(kiteX, ly, '#ffd27a', 18);
        } else {
          l.missed = true;
        }
      }
      if (l.got) l.glow = Math.min(1, l.glow + dt * 3);
    }
    this.lanterns = this.lanterns.filter((l) => xForT(l.t) > -40);
  }

  drawLantern(x, y, l) {
    if (l.got && l.glow >= 1) return;
    const { ctx } = this;
    ctx.save();
    ctx.globalAlpha = l.got ? 1 - l.glow : l.missed ? 0.3 : 1;
    ctx.shadowColor = 'rgba(255,190,80,0.9)';
    ctx.shadowBlur = 16;
    ctx.fillStyle = '#ffb347';
    ctx.beginPath();
    ctx.ellipse(x, y, 8, 11, 0, 0, TAU);
    ctx.fill();
    ctx.fillStyle = '#7a2e1d';
    ctx.fillRect(x - 5, y - 13, 10, 3);
    ctx.restore();
  }

  burst(x, y, color, n = 30, label = null) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU;
      const v = 60 + Math.random() * 160;
      this.sparks.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 1, color });
    }
    if (label) this.bursts.push({ x, y: y - 50, text: label, life: 1.6 });
  }

  drawSparks(dt) {
    const { ctx } = this;
    for (const p of this.sparks) {
      p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 40 * dt; p.life -= dt * 1.2;
      ctx.globalAlpha = Math.max(0, p.life);
      ctx.fillStyle = p.color || '#ffe0a0';
      ctx.fillRect(p.x, p.y, 2.5, 2.5);
    }
    ctx.globalAlpha = 1;
    this.sparks = this.sparks.filter((p) => p.life > 0);
  }

  drawBursts(dt) {
    const { ctx } = this;
    for (const b of this.bursts) {
      b.life -= dt;
      b.y -= dt * 20;
      ctx.globalAlpha = Math.max(0, Math.min(1, b.life));
      ctx.fillStyle = '#fff3d6';
      ctx.font = '800 34px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(b.text, b.x, b.y);
    }
    ctx.globalAlpha = 1;
    this.bursts = this.bursts.filter((b) => b.life > 0);
  }
}
