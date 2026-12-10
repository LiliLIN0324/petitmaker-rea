/* 谷地工坊 Agent 复刻 —— 等距渲染器
   自写投影 + 画家算法，不依赖任何 3D 库。 */
(function () {
  const W = World.W;
  const H = World.H;
  const T = World.T;

  const COLORS = {
    grass: [163, 209, 132],
    grassSide: [126, 176, 99],
    sand: [240, 221, 174],
    sandSide: [214, 190, 140],
    water: [124, 200, 224],
    waterDeep: [92, 172, 205],
    waterSide: [96, 172, 201],
    road: [230, 206, 162],
    roadSide: [198, 172, 129],
    field: [200, 216, 118],
    fieldSide: [168, 186, 88],
    stone: [196, 190, 168],
    stoneSide: [162, 156, 134],
  };

  const OBJECT_LABEL = {
    pine: '松树', tree: '阔叶树', house: '房屋', lamp: '路灯',
    windmill: '风车', flower: '花丛', rock: '石头',
    table: '桌子', chair: '椅子', bed: '床', cabinet: '柜子',
  };

  function hash(x, y) {
    let h = Math.imul(x * 374761393 + y * 668265263, 1274126177);
    h = (h ^ (h >>> 13)) >>> 0;
    return h / 4294967295;
  }

  function rgba(c, k, a) {
    return `rgba(${Math.round(c[0] * k)},${Math.round(c[1] * k)},${Math.round(c[2] * k)},${a == null ? 1 : a})`;
  }

  function Renderer(canvas) {
    const ctx = canvas.getContext('2d');
    const cam = { yaw: -0.62, pitch: 0.96, scale: 24, ox: 0, oy: 0 };
    const goal = { yaw: -0.62, pitch: 0.96, scale: 24, ox: 0, oy: 0 };
    let world = null;
    let dpr = 1;
    let cw = 0;
    let ch = 0;
    let zones = [];
    let layers = { grid: false, objects: true, zones: true, labels: true };
    let scene = 'day';
    let hover = null;
    let ghost = null;
    let puffs = [];
    let anim = null;
    let time = 0;
    let needs = true;
    let lastFrame = 0;
    let quality = 'high';
    let cellNums = false;

    function resize() {
      const rect = canvas.getBoundingClientRect();
      const cap = quality === 'low' ? 1 : quality === 'mid' ? 1.5 : 2;
      dpr = Math.min(cap, window.devicePixelRatio || 1);
      cw = rect.width;
      ch = rect.height;
      canvas.width = Math.max(1, Math.round(cw * dpr));
      canvas.height = Math.max(1, Math.round(ch * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      needs = true;
    }

    const cx = W / 2;
    const cy = H / 2;

    function project(x, y, z) {
      const dx = x - cx;
      const dy = y - cy;
      const c = Math.cos(cam.yaw);
      const s = Math.sin(cam.yaw);
      const rx = dx * c - dy * s;
      const ry = dx * s + dy * c;
      return {
        x: cam.ox + rx * cam.scale,
        y: cam.oy + ry * cam.scale * Math.sin(cam.pitch) - z * cam.scale * Math.cos(cam.pitch),
        ry,
      };
    }

    function topZ(x, y) {
      const h = World.heightAt(world, x, y);
      const t = World.typeAt(world, x, y);
      if (h < 0) return -0.04;
      if (t === T.WATER) return h - 0.07;
      return h;
    }

    function fit(pad) {
      const p = pad == null ? 0.82 : pad;
      // 用陆地包围盒取景，海面自然铺出画面
      let x0 = W;
      let y0 = H;
      let x1 = 0;
      let y1 = 0;
      for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
          if (World.heightAt(world, x, y) < 0) continue;
          if (x < x0) x0 = x;
          if (x > x1) x1 = x;
          if (y < y0) y0 = y;
          if (y > y1) y1 = y;
        }
      }
      x0 -= 1.5; y0 -= 1.5; x1 += 2.5; y1 += 2.5;
      const pts = [];
      for (const [x, y] of [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]) {
        for (const z of [0, 3]) pts.push(project(x, y, z));
      }
      const minX = Math.min(...pts.map((q) => q.x));
      const maxX = Math.max(...pts.map((q) => q.x));
      const minY = Math.min(...pts.map((q) => q.y));
      const maxY = Math.max(...pts.map((q) => q.y));
      // 反算到「scale = 1」的屏幕空间，再求目标缩放
      const unitW = Math.max(1, (maxX - minX) / cam.scale);
      const unitH = Math.max(1, (maxY - minY) / cam.scale);
      const centerUx = ((minX + maxX) / 2 - cam.ox) / cam.scale;
      const centerUy = ((minY + maxY) / 2 - cam.oy) / cam.scale;
      goal.scale = Math.min((cw * p) / unitW, (ch * p) / unitH);
      goal.ox = cw / 2 - centerUx * goal.scale;
      goal.oy = ch / 2 - centerUy * goal.scale;
    }

    function setScene(name) {
      scene = name;
      needs = true;
    }

    function setLayers(patch) {
      Object.assign(layers, patch);
      needs = true;
    }

    function setZones(z) {
      zones = z || [];
      needs = true;
    }

    let motion = true;
    function setMotion(on) { motion = !!on; if (!motion) puffs = []; }

    /* 画质档（ASST-31 的画质分类）：high 全画、mid 去影子、low 连描边与飘动一起省 */
    function setQuality(q) {
      quality = ['high', 'mid', 'low'].indexOf(q) >= 0 ? q : 'high';
      puffs = [];
      resize();
      needs = true;
    }
    function getQuality() { return quality; }

    /* 区块编号：每 5 格标一次坐标，方便对着规格说「第 15,10 格」 */
    function setCellNums(on) { cellNums = !!on; needs = true; }

    function drawCellNums() {
      if (!cellNums) return;
      ctx.save();
      ctx.font = `${Math.max(9, Math.round(cam.scale * 0.28))}px ui-sans-serif, system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (let y = 5; y < World.H; y += 5) {
        for (let x = 5; x < World.W; x += 5) {
          const z = topZ(x, y);
          if (z < 0) continue;
          const p = project(x + 0.5, y + 0.5, z + 0.02);
          ctx.fillStyle = scene === 'night' ? 'rgba(255,255,255,0.5)' : 'rgba(67,65,63,0.35)';
          ctx.fillText(`${x},${y}`, p.x, p.y);
        }
      }
      ctx.restore();
    }

    function addPuff(x, y, kind) {
      if (!motion) return;
      const z = topZ(x, y) + 0.05;
      puffs.push({ x, y, z, t: 0, life: 0.75, kind: kind || 'dust' });
    }

    function burst(cells, kind) {
      const step = Math.max(1, Math.floor(cells.length / 10));
      for (let i = 0; i < cells.length; i += step) puffAt(cells[i], kind);
    }

    function puffAt(c, kind) {
      const x = Array.isArray(c) ? c[0] : c.x;
      const y = Array.isArray(c) ? c[1] : c.y;
      addPuff(x, y, kind);
    }

    /* ---------- 地形绘制 ---------- */

    function tileKind(x, y) {
      const h = World.heightAt(world, x, y);
      const t = World.typeAt(world, x, y);
      if (h < 0) return 'waterDeep';
      if (t === T.WATER) return 'water';
      if (t === T.SAND) return 'sand';
      if (t === T.ROAD) return 'road';
      if (t === T.FIELD) return 'field';
      if (t === T.STONE) return 'stone';
      return 'grass';
    }

    function drawSea() {
      const z = -0.05;
      const p0 = project(0, 0, z);
      const p1 = project(W, 0, z);
      const p2 = project(W, H, z);
      const p3 = project(0, H, z);
      const c = project(cx, cy, z);
      const g = ctx.createRadialGradient(c.x, c.y, cam.scale * 2.5, c.x, c.y, cam.scale * 15.5);
      if (scene === 'night') {
        g.addColorStop(0, 'rgba(92,132,150,0.98)');
        g.addColorStop(0.7, 'rgba(84,124,142,0.96)');
        g.addColorStop(1, 'rgba(84,124,142,0)');
      } else if (scene === 'dusk') {
        g.addColorStop(0, 'rgba(150,196,204,0.98)');
        g.addColorStop(0.7, 'rgba(146,190,200,0.96)');
        g.addColorStop(1, 'rgba(146,190,200,0)');
      } else {
        g.addColorStop(0, 'rgba(124,200,224,0.98)');
        g.addColorStop(0.7, 'rgba(120,196,221,0.95)');
        g.addColorStop(1, 'rgba(120,196,221,0)');
      }
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      ctx.lineTo(p1.x, p1.y);
      ctx.lineTo(p2.x, p2.y);
      ctx.lineTo(p3.x, p3.y);
      ctx.closePath();
      ctx.fillStyle = g;
      ctx.fill();
      ctx.clip();

      // 水面上的手绘波纹
      ctx.strokeStyle = scene === 'night' ? 'rgba(210,230,235,0.1)' : 'rgba(255,255,255,0.24)';
      ctx.lineWidth = 1.4;
      const step = Math.max(18, cam.scale * 0.9);
      for (let y = -step; y < ch + step; y += step) {
        ctx.beginPath();
        for (let x = -20; x < cw + 20; x += 12) {
          const yy = y + Math.sin(x * 0.03 + time * 0.8 + y) * 2.4;
          if (x < 0) ctx.moveTo(x, yy);
          else ctx.lineTo(x, yy);
        }
        ctx.stroke();
      }
      ctx.restore();

      // 浅滩：贴着陆地的一圈海水更亮
      for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
          if (World.heightAt(world, x, y) >= 0) continue;
          let near = false;
          for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            if (World.heightAt(world, x + dx, y + dy) >= 0) near = true;
          }
          if (!near) continue;
          const q = [
            project(x, y, z), project(x + 1, y, z), project(x + 1, y + 1, z), project(x, y + 1, z),
          ];
          ctx.beginPath();
          ctx.moveTo(q[0].x, q[0].y);
          for (let i = 1; i < 4; i++) ctx.lineTo(q[i].x, q[i].y);
          ctx.closePath();
          ctx.fillStyle = scene === 'night' ? 'rgba(132,176,186,0.55)' : 'rgba(168,226,238,0.6)';
          ctx.fill();
        }
      }
    }

    function drawTile(x, y) {
      const z = topZ(x, y);
      const t = World.typeAt(world, x, y);
      const kind = tileKind(x, y);
      if (kind === 'waterDeep') return;
      const base = COLORS[kind];
      const side = COLORS[kind + 'Side'] || COLORS.waterSide;
      const jitter = 1 + (hash(x, y) - 0.5) * 0.07;

      // 侧壁：邻格更低才画
      const edges = [
        { dx: 0, dy: 1, quad: [[x, y + 1], [x + 1, y + 1]], light: 0.78 },
        { dx: 1, dy: 0, quad: [[x + 1, y], [x + 1, y + 1]], light: 0.88 },
        { dx: 0, dy: -1, quad: [[x, y], [x + 1, y]], light: 0.92 },
        { dx: -1, dy: 0, quad: [[x, y], [x, y + 1]], light: 0.84 },
      ];
      for (const e of edges) {
        const nh = World.heightAt(world, x + e.dx, y + e.dy);
        const nz = nh < 0 ? -0.04 : World.typeAt(world, x + e.dx, y + e.dy) === T.WATER ? nh - 0.14 : nh;
        if (nz >= z - 0.02) continue;
        const a = project(e.quad[0][0], e.quad[0][1], z);
        const b = project(e.quad[1][0], e.quad[1][1], z);
        const c = project(e.quad[1][0], e.quad[1][1], nz);
        const d = project(e.quad[0][0], e.quad[0][1], nz);
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.lineTo(c.x, c.y);
        ctx.lineTo(d.x, d.y);
        ctx.closePath();
        ctx.fillStyle = rgba(side, e.light * jitter);
        ctx.fill();
      }

      // 顶面
      const p0 = project(x, y, z);
      const p1 = project(x + 1, y, z);
      const p2 = project(x + 1, y + 1, z);
      const p3 = project(x, y + 1, z);
      const isWater = kind === 'water' || kind === 'waterDeep';
      const ripple = isWater ? Math.sin((x * 1.7 + y * 2.3) * 0.7 + time * 1.4) * 0.05 : 0;
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      ctx.lineTo(p1.x, p1.y);
      ctx.lineTo(p2.x, p2.y);
      ctx.lineTo(p3.x, p3.y);
      ctx.closePath();
      ctx.fillStyle = rgba(base, (isWater ? 1 : jitter) + ripple);
      ctx.fill();

      // 顶面纹理
      if (kind === 'grass') {
        if (hash(x, y) > 0.62) {
          const q = project(x + 0.28 + hash(y, x) * 0.4, y + 0.3, z);
          ctx.fillStyle = 'rgba(96,150,74,0.26)';
          ctx.fillRect(q.x - 1, q.y - 1, 2.4, 2.4);
        }
        if (hash(x + 7, y + 3) > 0.86) {
          const q = project(x + 0.6, y + 0.62, z);
          ctx.fillStyle = 'rgba(180,220,140,0.4)';
          ctx.fillRect(q.x - 1, q.y - 2, 1.6, 3);
        }
      } else if (kind === 'sand') {
        if (hash(x, y) > 0.78) {
          const q = project(x + 0.5, y + 0.5, z);
          ctx.fillStyle = 'rgba(190,158,100,0.22)';
          ctx.fillRect(q.x - 1, q.y - 1, 2, 2);
        }
      } else if (kind === 'field') {
        ctx.strokeStyle = 'rgba(110,130,50,0.32)';
        ctx.lineWidth = 0.8;
        for (let k = 1; k < 4; k++) {
          const a = project(x + 0.2, y + k / 4, z);
          const b = project(x + 0.8, y + k / 4, z);
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
          ctx.stroke();
        }
      } else if (kind === 'road') {
        ctx.strokeStyle = 'rgba(160,128,86,0.22)';
        ctx.lineWidth = 0.8;
        const a = project(x + 0.5, y + 0.08, z);
        const b = project(x + 0.5, y + 0.92, z);
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      } else if (kind === 'water' || kind === 'waterDeep') {
        const wob = Math.sin(time * 1.8 + x * 0.9 + y * 0.6);
        if (wob > 0.55) {
          const a = project(x + 0.24, y + 0.52, z);
          const b = project(x + 0.62, y + 0.52, z);
          ctx.strokeStyle = 'rgba(255,255,255,0.42)';
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
          ctx.stroke();
        }
      }

      // 木栈道
      if (World.at(world, x, y) >= 0 && world.pier[World.idx(x, y)]) {
        const dz = 0.34;
        const a = project(x + 0.06, y + 0.06, dz);
        const b = project(x + 0.94, y + 0.06, dz);
        const c = project(x + 0.94, y + 0.94, dz);
        const d = project(x + 0.06, y + 0.94, dz);
        ctx.fillStyle = '#B98A58';
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.lineTo(c.x, c.y);
        ctx.lineTo(d.x, d.y);
        ctx.fill();
        ctx.strokeStyle = 'rgba(110,74,40,0.35)';
        ctx.lineWidth = 1;
        for (let k = 1; k < 3; k++) {
          const s = project(x + 0.06, y + 0.06 + (k * 0.88) / 3, dz);
          const e = project(x + 0.94, y + 0.06 + (k * 0.88) / 3, dz);
          ctx.beginPath();
          ctx.moveTo(s.x, s.y);
          ctx.lineTo(e.x, e.y);
          ctx.stroke();
        }
      }

      // 网格
      if (layers.grid) {
        ctx.strokeStyle = 'rgba(70,60,40,0.13)';
        ctx.lineWidth = 0.6;
        ctx.beginPath();
        ctx.moveTo(p0.x, p0.y);
        ctx.lineTo(p1.x, p1.y);
        ctx.lineTo(p2.x, p2.y);
        ctx.lineTo(p3.x, p3.y);
        ctx.closePath();
        ctx.stroke();
      }
    }

    /* ---------- 物件 ---------- */

    function poly(points, fill, stroke) {
      ctx.beginPath();
      ctx.moveTo(points[0].x, points[0].y);
      for (let i = 1; i < points.length; i++) ctx.lineTo(points[i].x, points[i].y);
      ctx.closePath();
      ctx.fillStyle = fill;
      ctx.fill();
      if (stroke) {
        ctx.strokeStyle = stroke;
        ctx.lineWidth = 1;
        ctx.stroke();
      }
    }

    function box(x, y, z, w, d, h, color, shade) {
      const s = shade == null ? 1 : shade;
      const x0 = x;
      const x1 = x + w;
      const y0 = y;
      const y1 = y + d;
      const z0 = z;
      const z1 = z + h;
      const top = [project(x0, y0, z1), project(x1, y0, z1), project(x1, y1, z1), project(x0, y1, z1)];
      const south = [project(x0, y1, z1), project(x1, y1, z1), project(x1, y1, z0), project(x0, y1, z0)];
      const east = [project(x1, y0, z1), project(x1, y1, z1), project(x1, y1, z0), project(x1, y0, z0)];
      poly(south, rgba(color, 0.74 * s));
      poly(east, rgba(color, 0.86 * s));
      poly(top, rgba(color, 1 * s), 'rgba(60,50,30,0.13)');
    }

    function pyramid(x, y, z, w, d, h, color) {
      const x0 = x;
      const x1 = x + w;
      const y0 = y;
      const y1 = y + d;
      const z0 = z;
      const z1 = z + h;
      const apex = project((x0 + x1) / 2, (y0 + y1) / 2, z1);
      poly([project(x0, y0, z0), project(x1, y0, z0), apex], rgba(color, 1.02));
      poly([project(x1, y0, z0), project(x1, y1, z0), apex], rgba(color, 0.78));
      poly([project(x1, y1, z0), project(x0, y1, z0), apex], rgba(color, 0.7));
      poly([project(x0, y1, z0), project(x0, y0, z0), apex], rgba(color, 0.9));
    }

    function shadow(x, y, z, r) {
      if (quality === 'low') return;
      const p = project(x, y, z);
      ctx.save();
      ctx.globalAlpha = (scene === 'night' ? 0.14 : 0.2) * (quality === 'mid' ? 0.6 : 1);
      ctx.fillStyle = '#3d4a2a';
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, r * cam.scale * 0.9, r * cam.scale * 0.45 * Math.sin(cam.pitch), 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    function drawObject(o) {
      const z = topZ(o.x, o.y);
      const wob = quality === 'low' ? 0 : Math.sin(time * 1.3 + o.x * 0.7) * 0.012;
      if (o.type === 'pine' || o.type === 'tree') {
        shadow(o.x + 0.5, o.y + 0.5, z, 0.36);
        box(o.x + 0.43, o.y + 0.43, z, 0.14, 0.14, 0.34, [116, 82, 52]);
        if (o.type === 'pine') {
          box(o.x + 0.17, o.y + 0.17, z + 0.3 + wob, 0.66, 0.66, 0.4, [56, 126, 70]);
          box(o.x + 0.28, o.y + 0.28, z + 0.66 + wob, 0.44, 0.44, 0.34, [72, 150, 82]);
          box(o.x + 0.39, o.y + 0.39, z + 0.96 + wob, 0.22, 0.22, 0.26, [96, 176, 98]);
        } else {
          box(o.x + 0.14, o.y + 0.14, z + 0.34 + wob, 0.72, 0.72, 0.5, [100, 178, 90], 1);
          box(o.x + 0.29, o.y + 0.24, z + 0.8 + wob, 0.42, 0.5, 0.26, [124, 199, 104]);
        }
      } else if (o.type === 'house') {
        /* 2×2 占地：墙体和屋顶都按 2×2 的矩形居中（ASST-35） */
        shadow(o.x + 1, o.y + 1, z, 0.62);
        const c = o.rot % 2 === 1 ? [242, 226, 190] : [245, 235, 206];
        box(o.x + 0.22, o.y + 0.22, z, 1.56, 1.56, 0.56, c);
        box(o.x + 0.2, o.y + 0.2, z + 0.56, 1.6, 1.6, 0.06, [214, 196, 158]);
        pyramid(o.x + 0.14, o.y + 0.14, z + 0.6, 1.72, 1.72, 0.62, o.rot % 2 === 1 ? [188, 108, 84] : [201, 123, 90]);
        box(o.x + 0.78, o.y + 1.44, z + 0.02, 0.44, 0.12, 0.4, [124, 92, 58]);
        box(o.x + 1.34, o.y + 0.7, z + 0.2, 0.12, 0.34, 0.26, [122, 160, 172]);
        box(o.x + 0.36, o.y + 0.7, z + 0.2, 0.12, 0.34, 0.26, [122, 160, 172]);
      } else if (o.type === 'lamp') {
        shadow(o.x + 0.5, o.y + 0.5, z, 0.16);
        box(o.x + 0.45, o.y + 0.45, z, 0.1, 0.1, 0.92, [92, 78, 58]);
        const p = project(o.x + 0.5, o.y + 0.5, z + 0.98);
        if (scene === 'night' || scene === 'dusk') {
          const g = ctx.createRadialGradient(p.x, p.y, 1, p.x, p.y, cam.scale * 0.9);
          g.addColorStop(0, 'rgba(255,214,126,0.55)');
          g.addColorStop(1, 'rgba(255,214,126,0)');
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(p.x, p.y, cam.scale * 0.9, 0, Math.PI * 2);
          ctx.fill();
        }
        box(o.x + 0.4, o.y + 0.4, z + 0.92, 0.2, 0.2, 0.16, [255, 216, 130]);
      } else if (o.type === 'windmill') {
        shadow(o.x + 0.75, o.y + 0.75, z, 0.55);
        box(o.x + 0.32, o.y + 0.32, z, 0.9, 0.9, 1.2, [240, 226, 195]);
        pyramid(o.x + 0.26, o.y + 0.26, z + 1.2, 1.02, 1.02, 0.44, [178, 112, 88]);
        const hub = project(o.x + 0.78, o.y + 0.78, z + 1.42);
        const r = cam.scale * 0.62;
        const a0 = time * 1.6;
        ctx.save();
        ctx.translate(hub.x, hub.y);
        for (let i = 0; i < 4; i++) {
          const a = a0 + (i * Math.PI) / 2;
          ctx.save();
          ctx.rotate(a);
          ctx.fillStyle = 'rgba(252,246,222,0.95)';
          ctx.strokeStyle = 'rgba(120,96,60,0.5)';
          ctx.lineWidth = 0.8;
          ctx.beginPath();
          ctx.rect(2, -r * 0.06, r, r * 0.13);
          ctx.fill();
          ctx.stroke();
          ctx.restore();
        }
        ctx.beginPath();
        ctx.arc(0, 0, cam.scale * 0.06, 0, Math.PI * 2);
        ctx.fillStyle = '#7a6340';
        ctx.fill();
        ctx.restore();
      } else if (o.type === 'flower') {
        const c = ['#E58FA6', '#F3C969', '#E8E2F0'][Math.floor(hash(o.x, o.y) * 3)];
        const p = project(o.x + 0.5, o.y + 0.5, z + 0.06);
        ctx.fillStyle = c;
        for (let i = 0; i < 3; i++) {
          const dx = (hash(o.x + i, o.y) - 0.5) * cam.scale * 0.38;
          const dy = (hash(o.x, o.y + i) - 0.5) * cam.scale * 0.2;
          ctx.beginPath();
          ctx.arc(p.x + dx, p.y + dy, Math.max(1.2, cam.scale * 0.055), 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (o.type === 'rock') {
        box(o.x + 0.3, o.y + 0.4, z, 0.4, 0.3, 0.22, [170, 164, 148]);
      } else if (o.type === 'table') {
        /* 桌子：一张板 + 四条腿，木色偏暖（家具套件的焦点件） */
        shadow(o.x + 0.5, o.y + 0.5, z, 0.22);
        const wood = o.rot % 2 === 1 ? [190, 152, 108] : [201, 166, 120];
        box(o.x + 0.14, o.y + 0.14, z + 0.22, 0.72, 0.72, 0.1, wood);
        [[0.18, 0.18], [0.66, 0.18], [0.18, 0.66], [0.66, 0.66]].forEach(([dx, dy]) => {
          box(o.x + dx, o.y + dy, z, 0.12, 0.12, 0.24, [150, 116, 78]);
        });
      } else if (o.type === 'chair') {
        /* 椅子：坐面 + 靠背；rot 决定靠背朝哪边 */
        const back = [[0, -0.16], [0, 0.16], [0.16, 0], [-0.16, 0]][o.rot % 4];
        box(o.x + 0.3, o.y + 0.3, z + 0.16, 0.4, 0.4, 0.08, [206, 176, 132]);
        [[0.32, 0.32], [0.6, 0.32], [0.32, 0.6], [0.6, 0.6]].forEach(([dx, dy]) => {
          box(o.x + dx, o.y + dy, z, 0.08, 0.08, 0.18, [154, 120, 82]);
        });
        box(o.x + 0.3 + back[0], o.y + 0.3 + back[1], z + 0.24, 0.4, 0.4, 0.3, [188, 154, 110]);
      } else if (o.type === 'bed') {
        /* 床：床架 + 被面 + 一只枕头 */
        shadow(o.x + 0.5, o.y + 0.5, z, 0.26);
        box(o.x + 0.1, o.y + 0.2, z, 0.8, 0.62, 0.12, [168, 130, 92]);
        box(o.x + 0.16, o.y + 0.26, z + 0.12, 0.68, 0.5, 0.12, [246, 240, 222]);
        box(o.x + 0.2, o.y + 0.32, z + 0.24, 0.28, 0.2, 0.1, [236, 214, 190]);
      } else if (o.type === 'cabinet') {
        /* 柜子：一高一矮两块，配两扇门缝 */
        box(o.x + 0.24, o.y + 0.3, z, 0.52, 0.38, 0.56, [176, 136, 94]);
        box(o.x + 0.26, o.y + 0.32, z + 0.56, 0.48, 0.34, 0.06, [204, 172, 128]);
        box(o.x + 0.47, o.y + 0.3, z + 0.08, 0.04, 0.38, 0.48, [146, 108, 72]);
      }
    }

    /* ---------- 助手的区域（ASST-11）：整笔编辑不许出这个框 ---------- */

    let region = null;
    function setRegion(r) { region = r || null; needs = true; }

    function drawRegion() {
      if (!region || !region.w || !region.h) return;
      const z = topZ(region.x, region.y) + 0.07;
      const pts = [
        project(region.x, region.y, z),
        project(region.x + region.w, region.y, z),
        project(region.x + region.w, region.y + region.h, z),
        project(region.x, region.y + region.h, z),
      ];
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < 4; i++) ctx.lineTo(pts[i].x, pts[i].y);
      ctx.closePath();
      ctx.fillStyle = 'rgba(139,198,197,0.20)';
      ctx.fill();
      ctx.setLineDash([]);
      ctx.lineWidth = 6;
      ctx.strokeStyle = 'rgba(255,253,242,0.9)';
      ctx.stroke();
      ctx.setLineDash([9, 6]);
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(74,140,139,0.95)';
      ctx.stroke();
      const c = project(region.x + region.w / 2, region.y, z);
      ctx.setLineDash([]);
      ctx.font = '600 11px ' + getComputedStyle(document.body).fontFamily;
      const label = '助手区域';
      const tw = ctx.measureText(label).width + 16;
      ctx.fillStyle = 'rgba(74,140,139,0.94)';
      roundRect(c.x - tw / 2, c.y - 26, tw, 19, 9);
      ctx.fill();
      ctx.fillStyle = '#FFFDF2';
      ctx.fillText(label, c.x - tw / 2 + 8, c.y - 13);
      ctx.restore();
    }

    function drawZones() {
      if (!layers.zones || !zones.length) return;
      const boxes = [];
      for (const zn of zones) {
        if (!zn || zn.x === undefined || zn.y === undefined || !zn.w || !zn.h) continue;
        const z = topZ(zn.x, zn.y) + 0.04;
        const pts = [
          project(zn.x, zn.y, z),
          project(zn.x + zn.w, zn.y, z),
          project(zn.x + zn.w, zn.y + zn.h, z),
          project(zn.x, zn.y + zn.h, z),
        ];
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        for (let i = 1; i < 4; i++) ctx.lineTo(pts[i].x, pts[i].y);
        ctx.closePath();
        /* 按标注的类目换画法：路线画成走线、入口实一点、焦点只钉一个点（ASST-21） */
        const zkind = zn.kind || 'zone';
        if (zkind !== 'chip') {
          ctx.fillStyle = hexA(zn.color, zkind === 'route' ? 0.12 : zkind === 'entrance' ? 0.32 : 0.24);
          ctx.fill();
        }
        // 先垫一圈浅色，再画虚线：浅色底上看不清虚实线
        if (zkind !== 'chip') {
          ctx.setLineDash([]);
          ctx.lineJoin = 'round';
          ctx.lineWidth = 4;
          ctx.strokeStyle = 'rgba(255,253,242,0.85)';
          ctx.stroke();
          ctx.setLineDash(zkind === 'route' ? [10, 7] : [6, 5]);
          ctx.lineWidth = zkind === 'entrance' ? 3 : 2;
          ctx.strokeStyle = hexA(zn.color, 0.95);
          ctx.stroke();
        }
        if (zkind === 'entrance') {
          /* 门口：短横杠标出开口方向 */
          const mid = { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 };
          ctx.setLineDash([]);
          ctx.lineWidth = 5;
          ctx.strokeStyle = hexA(zn.color, 1);
          ctx.beginPath();
          ctx.moveTo(mid.x - 12, mid.y);
          ctx.lineTo(mid.x + 12, mid.y);
          ctx.stroke();
        }
        ctx.restore();

        if (zkind === 'chip') {
          const c = project(zn.x + zn.w / 2, zn.y + zn.h / 2, z);
          ctx.save();
          ctx.beginPath();
          ctx.arc(c.x, c.y, 7, 0, Math.PI * 2);
          ctx.fillStyle = hexA(zn.color, 0.95);
          ctx.fill();
          ctx.lineWidth = 3;
          ctx.strokeStyle = 'rgba(255,253,242,0.9)';
          ctx.stroke();
          ctx.restore();
        }

        if (layers.labels) {
          const c = project(zn.x + zn.w / 2, zn.y + zn.h / 2, z);
          ctx.save();
          ctx.font = '600 11px ' + getComputedStyle(document.body).fontFamily;
          const label = zn.label;
          const tw = ctx.measureText(label).width + 14;
          let bx = c.x - tw / 2;
          let by = c.y - 24;
          for (const b of boxes) {
            if (Math.abs(b.cx - c.x) < (b.tw + tw) / 2 + 6 && Math.abs(b.by - by) < 20) by = b.by - 21;
          }
          boxes.push({ cx: c.x, by, tw });
          ctx.fillStyle = 'rgba(255,253,242,0.94)';
          roundRect(bx, by, tw, 19, 9);
          ctx.fill();
          ctx.strokeStyle = hexA(zn.color, 0.7);
          ctx.lineWidth = 1;
          roundRect(bx, by, tw, 19, 9);
          ctx.stroke();
          ctx.fillStyle = '#463c2b';
          ctx.fillText(label, bx + 7, by + 13);
          ctx.restore();
        }
      }
    }

    function hexA(hex, a) {
      const n = parseInt(String(hex || '#B99A6A').slice(1), 16) || 0xb99a6a;
      return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
    }

    function roundRect(x, y, w, h, r) {
      ctx.beginPath();
      ctx.moveTo(x + r, y);
      ctx.arcTo(x + w, y, x + w, y + h, r);
      ctx.arcTo(x + w, y + h, x, y + h, r);
      ctx.arcTo(x, y + h, x, y, r);
      ctx.arcTo(x, y, x + w, y, r);
      ctx.closePath();
    }

    /* ---------- 交互辅助 ---------- */

    function hitTest(px, py) {
      let best = null;
      const order = cellOrder();
      for (let i = order.length - 1; i >= 0; i--) {
        const c = order[i];
        const z = topZ(c.x, c.y);
        const pts = [
          project(c.x, c.y, z),
          project(c.x + 1, c.y, z),
          project(c.x + 1, c.y + 1, z),
          project(c.x, c.y + 1, z),
        ];
        if (pointInPoly(px, py, pts)) {
          if (!best || World.heightAt(world, c.x, c.y) > World.heightAt(world, best.x, best.y)) best = c;
        }
      }
      return best;
    }

    function pointInPoly(px, py, pts) {
      let inside = false;
      for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
        const xi = pts[i].x;
        const yi = pts[i].y;
        const xj = pts[j].x;
        const yj = pts[j].y;
        if (yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) inside = !inside;
      }
      return inside;
    }

    let orderCache = null;
    let orderVersion = -1;
    let orderCam = '';

    function cellOrder() {
      const key = [cam.yaw, world.version].join('|');
      if (orderCache && orderCam === key) return orderCache;
      const arr = [];
      for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
          const ry = (x - cx) * Math.sin(cam.yaw) + (y - cy) * Math.cos(cam.yaw);
          arr.push({ x, y, d: ry + (World.heightAt(world, x, y) || 0) * 0.45 });
        }
      }
      arr.sort((a, b) => a.d - b.d);
      orderCache = arr;
      orderCam = key;
      orderVersion = world.version;
      return arr;
    }

    /* ---------- 主绘制 ---------- */

    function frame(ts) {
      const dt = Math.min(0.05, (ts - lastFrame) / 1000 || 0.016);
      lastFrame = ts;
      time += dt;

      let moving = false;
      for (const k of ['yaw', 'pitch', 'scale', 'ox', 'oy']) {
        const d = goal[k] - cam[k];
        if (Math.abs(d) > 0.0005) {
          cam[k] += d * Math.min(1, dt * 9);
          moving = true;
        } else cam[k] = goal[k];
      }

      if (puffs.length) {
        for (const p of puffs) p.t += dt;
        puffs = puffs.filter((p) => p.t < p.life);
        needs = true;
      }

      if (moving || needs || hasLiveAnim()) {
        draw();
        needs = false;
      }
      requestAnimationFrame(frame);
    }

    function hasLiveAnim() {
      return scene !== null && (world && world.objects.some((o) => o.type === 'windmill')) || puffs.length > 0;
    }

    function draw() {
      if (!world) return;
      // 天空
      const sky = ctx.createLinearGradient(0, 0, 0, ch);
      if (scene === 'dusk') {
        sky.addColorStop(0, '#F6E3C0');
        sky.addColorStop(0.55, '#EADFC4');
        sky.addColorStop(1, '#BFD4D8');
      } else if (scene === 'night') {
        sky.addColorStop(0, '#3C4756');
        sky.addColorStop(0.6, '#55636C');
        sky.addColorStop(1, '#7C8B84');
      } else {
        sky.addColorStop(0, '#F8F4D8');
        sky.addColorStop(0.5, '#F1EFD9');
        sky.addColorStop(1, '#D9EBEA');
      }
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, cw, ch);

      // 背景网格
      ctx.save();
      ctx.strokeStyle = scene === 'night' ? 'rgba(255,255,255,0.05)' : 'rgba(120,110,80,0.07)';
      ctx.lineWidth = 1;
      const gs = 48;
      const off = (time * 2) % gs;
      for (let x = -gs + off; x < cw; x += gs) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, ch);
        ctx.stroke();
      }
      for (let y = -gs + off; y < ch; y += gs) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(cw, y);
        ctx.stroke();
      }
      ctx.restore();

      drawSea();

      // 岛影
      const c = project(cx, cy, 0);
      ctx.save();
      ctx.globalAlpha = scene === 'night' ? 0.16 : 0.18;
      ctx.fillStyle = '#5B6B4A';
      ctx.beginPath();
      ctx.ellipse(c.x, c.y + cam.scale * 1.4, cam.scale * 11, cam.scale * 5.4, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      const order = cellOrder();
      for (const cell of order) drawTile(cell.x, cell.y);

      if (layers.objects) {
        for (const cell of order) {
          const objs = world.objects.filter((o) => !o.dead && o.x === cell.x && o.y === cell.y);
          if (objs.length) objs.forEach(drawObject);
        }
      }

      drawZones();
      drawRegion();
      drawPuffs();
      drawCellNums();

      if (hover) {
        const z = topZ(hover.x, hover.y) + 0.02;
        const pts = [
          project(hover.x, hover.y, z),
          project(hover.x + 1, hover.y, z),
          project(hover.x + 1, hover.y + 1, z),
          project(hover.x, hover.y + 1, z),
        ];
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        for (let i = 1; i < 4; i++) ctx.lineTo(pts[i].x, pts[i].y);
        ctx.closePath();
        ctx.fillStyle = 'rgba(255,255,255,0.18)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.92)';
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.restore();
      }

      if (scene === 'night') {
        ctx.save();
        ctx.globalCompositeOperation = 'multiply';
        ctx.fillStyle = 'rgba(120,140,165,0.45)';
        ctx.fillRect(0, 0, cw, ch);
        ctx.restore();
      } else if (scene === 'dusk') {
        ctx.save();
        ctx.fillStyle = 'rgba(255,176,96,0.12)';
        ctx.fillRect(0, 0, cw, ch);
        ctx.restore();
      }

      // 四周留白，让海水像褪进纸里
      const vg = ctx.createRadialGradient(cw / 2, ch / 2, Math.min(cw, ch) * 0.44, cw / 2, ch / 2, Math.max(cw, ch) * 0.82);
      vg.addColorStop(0, 'rgba(251,247,221,0)');
      vg.addColorStop(1, scene === 'night' ? 'rgba(30,38,48,0.45)' : 'rgba(251,247,221,0.72)');
      ctx.fillStyle = vg;
      ctx.fillRect(0, 0, cw, ch);
    }

    function drawPuffs() {
      for (const p of puffs) {
        const k = p.t / p.life;
        const pos = project(p.x + 0.5, p.y + 0.5, p.z + k * 0.5);
        ctx.save();
        ctx.globalAlpha = (1 - k) * 0.5;
        ctx.fillStyle = p.kind === 'water' ? '#BFE6F2' : p.kind === 'green' ? '#DDEBB4' : '#FFF6D8';
        ctx.beginPath();
        ctx.arc(pos.x, pos.y, cam.scale * (0.12 + k * 0.4), 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }

    function snapshotThumb(w, h) {
      const off = document.createElement('canvas');
      off.width = w;
      off.height = h;
      const octx = off.getContext('2d');
      const prevCam = { ...cam };
      const prevGoal = { ...goal };
      const prevLabels = layers.labels;
      const prevZones = layers.zones;
      layers.labels = false;
      layers.zones = false;
      fit(1.12);
      cam.scale = goal.scale;
      cam.ox = goal.ox;
      cam.oy = goal.oy;
      draw();
      const bg = octx.createLinearGradient(0, 0, 0, h);
      bg.addColorStop(0, '#F3EFD3');
      bg.addColorStop(1, '#CFE8E4');
      octx.fillStyle = bg;
      octx.fillRect(0, 0, w, h);
      const ar = w / h;
      let sw = canvas.width;
      let sh = sw / ar;
      if (sh > canvas.height) { sh = canvas.height; sw = sh * ar; }
      const sx = (canvas.width - sw) / 2;
      const sy = (canvas.height - sh) * 0.46;
      octx.drawImage(canvas, sx, sy, sw, sh, 0, 0, w, h);
      layers.labels = prevLabels;
      layers.zones = prevZones;
      Object.assign(cam, prevCam);
      Object.assign(goal, prevGoal);
      draw();
      return off.toDataURL('image/png');
    }

    /* 给助手看的干净图（ASST-39）：俯视、只画地面，不带物件也不带标注；
       草地按层高深浅分开，层与层之间压一道浅线，模型能看出台地在哪 */
    function snapshotClean(opts) {
      const o = opts || {};
      const size = Math.max(96, o.size || 512);
      const mode = o.mode === 'ground' ? 'ground' : 'layer';
      const off = document.createElement('canvas');
      off.width = size;
      off.height = size;
      const g = off.getContext('2d');
      g.fillStyle = '#F3EFD3';
      g.fillRect(0, 0, size, size);
      if (!world) return off.toDataURL('image/png');
      const cs = size / Math.max(W, H);
      let top = 0;
      for (let i = 0; i < world.height.length; i++) top = Math.max(top, world.height[i]);
      const shade = (h) => (mode === 'ground' ? 1 : 0.8 + ((h + 1) / Math.max(3, top + 1)) * 0.4);
      for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
          const h = World.heightAt(world, x, y);
          const tp = World.typeAt(world, x, y);
          let c = COLORS.grass;
          if (h < 0) c = COLORS.waterDeep;
          else if (tp === T.WATER) c = COLORS.water;
          else if (tp === T.SAND) c = COLORS.sand;
          else if (tp === T.ROAD) c = COLORS.road;
          else if (tp === T.FIELD) c = COLORS.field;
          else if (tp === T.STONE) c = COLORS.stone;
          g.fillStyle = rgba(c, shade(h), 1);
          g.fillRect(Math.round(x * cs), Math.round(y * cs), Math.ceil(cs), Math.ceil(cs));
        }
      }
      if (mode === 'layer') {
        g.strokeStyle = 'rgba(70,60,43,0.2)';
        g.lineWidth = 1;
        for (let y = 0; y < H; y++) {
          for (let x = 0; x < W; x++) {
            const h = World.heightAt(world, x, y);
            if (x + 1 < W && World.heightAt(world, x + 1, y) !== h) {
              g.beginPath();
              g.moveTo((x + 1) * cs, y * cs);
              g.lineTo((x + 1) * cs, (y + 1) * cs);
              g.stroke();
            }
            if (y + 1 < H && World.heightAt(world, x, y + 1) !== h) {
              g.beginPath();
              g.moveTo(x * cs, (y + 1) * cs);
              g.lineTo((x + 1) * cs, (y + 1) * cs);
              g.stroke();
            }
          }
        }
      }
      return off.toDataURL('image/png');
    }

    function resizeTo(w, h) {
      resize();
      fit(0.84);
      goal.ox = cw / 2 + (goal.ox - cw / 2);
      draw();
    }

    function zoomAt(factor, px, py) {
      const before = { x: (px - cam.ox) / cam.scale, y: (py - cam.oy) / cam.scale };
      goal.scale = Math.max(10, Math.min(70, goal.scale * factor));
      const after = { x: (px - cam.ox) / goal.scale, y: (py - cam.oy) / goal.scale };
      goal.ox += (before.x - after.x) * goal.scale;
      goal.oy += (before.y - after.y) * goal.scale;
    }

    function setView(mode) {
      if (mode === '3d') {
        goal.pitch = 0.62;
        goal.yaw = -0.62;
        goal.scale = Math.min(34, Math.max(18, cam.scale * 1.02));
      } else {
        goal.pitch = 1.06;
        goal.yaw = 0;
        goal.scale = Math.min(40, Math.max(16, cam.scale * 0.98));
      }
      goal.ox = cw / 2;
      goal.oy = ch / 2 + cam.scale * 1.2;
    }

    function spin(delta) {
      goal.yaw += delta;
    }

    function tick(dt) {
      time += dt;
      needs = true;
    }

    function attach(nativeCanvas, onFrame) {
      canvas = nativeCanvas;
      const loop = (ts) => {
        const dt = Math.min(0.05, (ts - lastFrame) / 1000 || 0.016);
        lastFrame = ts;
        time += dt;
        let moving = false;
        for (const k of ['yaw', 'pitch', 'scale', 'ox', 'oy']) {
          const d = goal[k] - cam[k];
          if (Math.abs(d) > 0.0004) {
            cam[k] += d * Math.min(1, dt * 9);
            moving = true;
          } else cam[k] = goal[k];
        }
        if (puffs.length) {
          for (const p of puffs) p.t += dt;
          puffs = puffs.filter((p) => p.t < p.life);
          needs = true;
        }
        if (moving) needs = true;
        if (needs) {
          draw();
          needs = false;
        }
        requestAnimationFrame(loop);
      };
      requestAnimationFrame(loop);
    }

    return {
      canvas: () => canvas,
      attach,
      resize,
      fit,
      draw,
      setWorld: (w0) => { world = w0; orderCache = null; },
      setScene,
      setLayers,
      setZones,
      getZones: () => zones,
      setRegion,
      addPuff,
      setMotion,
      setQuality,
      getQuality,
      setCellNums,
      burst,
      hitTest,
      zoomAt,
      setView,
      spin,
      snapshotThumb,
      snapshotClean,
      project,
      goal,
      cam,
      invalidate: () => { needs = true; },
      setHover: (h) => { hover = h; needs = true; },
      setGhost: (g) => { ghost = g; },
      getScene: () => scene,
    };
  }

  window.Renderer = Renderer;
  window.OBJECT_LABEL = OBJECT_LABEL;
})();
