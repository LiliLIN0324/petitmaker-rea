/* 谷地工坊 Agent 复刻 —— 世界模型
   纯数据层：地形网格 + 物件 + 快照撤销，不依赖 DOM。 */
(function () {
  const W = 38;
  const H = 38;

  const T = { GRASS: 0, SAND: 1, WATER: 2, ROAD: 3, FIELD: 4, STONE: 5 };

  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function hash01(x, y) {
    let h = Math.imul(x * 374761393 + y * 668265263, 1274126177);
    h = (h ^ (h >>> 13)) >>> 0;
    return h / 4294967295;
  }

  function makeWorld(seed) {
    const w = {
      w: W,
      h: H,
      height: new Int8Array(W * H).fill(-1),
      type: new Uint8Array(W * H).fill(T.WATER),
      pier: new Uint8Array(W * H),
      objects: [],
      version: 0,
      userEdits: 0,
    };
    generate(w, seed);
    return w;
  }

  const idx = (x, y) => y * W + x;
  const inside = (x, y) => x >= 0 && y >= 0 && x < W && y < H;
  const at = (w, x, y) => (inside(x, y) ? idx(x, y) : -1);
  const heightAt = (w, x, y) => (inside(x, y) ? w.height[idx(x, y)] : -1);
  const typeAt = (w, x, y) => (inside(x, y) ? w.type[idx(x, y)] : T.WATER);
  const isLand = (w, x, y) => heightAt(w, x, y) >= 0;

  function generate(w, seed) {
    const s = (seed === undefined || seed === null) ? 20261209 : (seed >>> 0);
    const rnd = mulberry32(s);
    /* 换个种子：山的重心、海湾位置、岛形都在附近挪一点，看上去是另一座岛，规则还是一套 */
    const cx = 19 + (rnd() - 0.5) * 3;
    const cy = 19 + (rnd() - 0.5) * 3;
    const m1x = 12 + (rnd() - 0.5) * 6;
    const m1y = 12 + (rnd() - 0.5) * 6;
    const m1h = 3.0 + rnd() * 1.2;
    const m2x = 27 + (rnd() - 0.5) * 6;
    const m2y = 13 + (rnd() - 0.5) * 6;
    const bayx = 29 + (rnd() - 0.5) * 4;
    const bayy = 28 + (rnd() - 0.5) * 4;
    w.seed = s;

    // 岛屿轮廓：椭圆 + 两层角度噪声，东南留一个海湾
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const dx = (x + 0.5 - cx) / 15.6;
        const dy = (y + 0.5 - cy) / 13.8;
        const ang = Math.atan2(dy, dx);
        const wobble =
          0.05 * Math.sin(ang * 3 + 1.2) +
          0.035 * Math.sin(ang * 5 - 0.6) +
          0.025 * Math.sin(ang * 9 + 2.1);
        const d = Math.hypot(dx, dy) + wobble;
        const bay = Math.exp(-(((x - bayx) ** 2) / 26 + ((y - bayy) ** 2) / 20)) * 0.9;
        const i = idx(x, y);
        if (d + bay * 0.55 > 1) {
          w.height[i] = -1;
          w.type[i] = T.WATER;
        } else {
          w.height[i] = 0;
          w.type[i] = d > 0.84 + 0.03 * Math.sin(ang * 7) ? T.SAND : T.GRASS;
        }
      }
    }

    // 两座山：西北主山、东北矮丘；先算连续高度，再平滑成台地
    const raw = new Float32Array(W * H);
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const i = idx(x, y);
        if (w.height[i] < 0) continue;
        const g1 = Math.exp(-(((x - m1x) ** 2) / 46 + ((y - m1y) ** 2) / 38)) * m1h;
        const g2 = Math.exp(-(((x - m2x) ** 2) / 30 + ((y - m2y) ** 2) / 26)) * 2.2;
        const g3 = Math.exp(-(((x - 21) ** 2) / 26 + ((y - 31) ** 2) / 20)) * 1.1;
        raw[i] = g1 + g2 + g3 + (rnd() - 0.5) * 0.22;
      }
    }
    // 一次 3×3 平滑，山体有台地感但不至于变成一堵墙
    for (let pass = 0; pass < 1; pass++) {
      const copy = Float32Array.from(raw);
      for (let y = 1; y < H - 1; y++) {
        for (let x = 1; x < W - 1; x++) {
          const i = idx(x, y);
          if (w.height[i] < 0) continue;
          let sum = 0;
          let n = 0;
          for (let dy = -1; dy <= 1; dy++) {
            for (let dx = -1; dx <= 1; dx++) {
              const j = idx(x + dx, y + dy);
              if (w.height[j] < 0) continue;
              sum += copy[j];
              n++;
            }
          }
          raw[i] = sum / Math.max(1, n);
        }
      }
    }
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const i = idx(x, y);
        if (w.height[i] < 0) continue;
        w.height[i] = Math.max(0, Math.min(3, Math.round(raw[i] * 1.02)));
      }
    }

    // 山体保持草色，只有最高的零散地块露出石头
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const i = idx(x, y);
        if (w.height[i] >= 3 && hash01(x, y) > 0.55) w.type[i] = T.STONE;
      }
    }

    // 水塘 + 蜿蜒的溪流
    const pond = { x: 11, y: 25, rx: 3.1, ry: 2.4 };
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const i = idx(x, y);
        if (w.height[i] < 0) continue;
        const wob = 1 + 0.12 * Math.sin(y * 1.7 + x);
        const d = ((x + 0.5 - pond.x) / pond.rx) ** 2 + ((y + 0.5 - pond.y) / pond.ry) ** 2;
        if (d < wob) {
          w.height[i] = 0;
          w.type[i] = T.WATER;
        }
      }
    }
    for (let sy = 10; sy <= 22; sy++) {
      const sx = Math.round(15 - (sy - 10) * 0.3 + Math.sin((sy - 10) * 0.85) * 1.3);
      for (const ox of [0, 1]) {
        const i = at(w, sx + ox, sy);
        if (i < 0) continue;
        w.height[i] = Math.min(w.height[i], 0);
        w.type[i] = T.WATER;
        w.pier[i] = 0;
      }
    }

    // 东南村庄：先抹平一块地
    for (let y = 19; y <= 27; y++) {
      for (let x = 21; x <= 30; x++) {
        const i = at(w, x, y);
        if (i < 0 || w.height[i] < 0 || w.type[i] === T.WATER) continue;
        w.height[i] = 0;
        if (w.type[i] !== T.SAND) w.type[i] = T.GRASS;
      }
    }
    // 村中广场与主路
    for (let x = 21; x <= 28; x++) setType(w, x, 24, T.ROAD);
    for (let y = 21; y <= 27; y++) setType(w, 25, y, T.ROAD);
    for (const [x, y] of [[22, 22], [23, 22], [26, 22], [27, 22], [22, 26], [23, 26], [26, 26], [27, 26]]) {
      setType(w, x, y, T.ROAD);
    }

    // 西侧梯田
    for (let y = 28; y <= 32; y++) {
      for (let x = 5; x <= 10; x++) {
        const i = at(w, x, y);
        if (i < 0 || w.height[i] !== 0 || w.type[i] === T.WATER || w.type[i] === T.SAND) continue;
        if ((x + y) % 2 === 0) setType(w, x, y, T.FIELD);
      }
    }

    // 房屋
    const houses = [
      [22, 21, 0], [27, 21, 1], [22, 27, 0], [28, 26, 1],
    ];
    for (const [x, y, rot] of houses) addObject(w, { type: 'house', x, y, rot });
    addObject(w, { type: 'windmill', x: 17, y: 29, rot: 0 });
    // 码头
    for (let y = 29; y <= 32; y++) {
      const i = at(w, 27, y);
      if (i >= 0 && w.type[i] === T.WATER) {
        w.pier[i] = 1;
        w.height[i] = 0;
      }
    }

    // 树与灯
    const trees = [
      [8, 16], [9, 17], [7, 18], [10, 20], [8, 21], [15, 21], [17, 18],
      [18, 14], [20, 12], [22, 10], [24, 9], [26, 11], [28, 9], [30, 12],
      [31, 16], [30, 19], [33, 22], [31, 24], [14, 27], [16, 31], [20, 32],
      [23, 31], [29, 30], [32, 27], [34, 19], [6, 23], [6, 13], [11, 7],
      [17, 6], [23, 6], [29, 6], [33, 8], [34, 25], [18, 26],
    ];
    for (const [x, y] of trees) {
      if (typeAt(w, x, y) === T.GRASS && heightAt(w, x, y) >= 0) addObject(w, { type: 'pine', x, y, rot: 0 });
    }
    for (const [x, y] of [[21, 24], [26, 23], [25, 27], [28, 24], [19, 24], [30, 20], [14, 24]]) {
      addObject(w, { type: 'lamp', x, y, rot: 0 });
    }
    for (const [x, y] of [[12, 30], [13, 30], [12, 31], [20, 20], [19, 20], [8, 20], [9, 20], [30, 15], [31, 15]]) {
      if (heightAt(w, x, y) === 0) addObject(w, { type: 'flower', x, y, rot: 0 });
    }

    w.version++;
  }

  function setType(w, x, y, t) {
    const i = at(w, x, y);
    if (i < 0) return;
    w.type[i] = t;
    if (t === T.WATER) {
      w.height[i] = 0;
      w.pier[i] = 0;
    }
    w.version++;
  }

  function setHeight(w, x, y, h) {
    const i = at(w, x, y);
    if (i < 0) return;
    w.height[i] = h;
    if (h < 0) w.type[i] = T.WATER;
    w.version++;
  }

  /* 命中按占地算：2×2 的房子，四格都算被它站着（否则灯会被种进屋里） */
  function objectAt(w, x, y) {
    return w.objects.find((o) => {
      if (o.dead) return false;
      const s = o.type === 'house' ? 2 : 1;
      return x >= o.x && x < o.x + s && y >= o.y && y < o.y + s;
    });
  }

  function footprintFree(w, o) {
    const size = o.type === 'house' ? 2 : 1;
    for (let dy = 0; dy < size; dy++) {
      for (let dx = 0; dx < size; dx++) {
        const x = o.x + dx;
        const y = o.y + dy;
        if (!isLand(w, x, y)) return false;
        if (typeAt(w, x, y) === T.WATER) return false;
        if (objectAt(w, x, y)) return false;
        if (heightAt(w, x, y) !== heightAt(w, o.x, o.y)) return false;
      }
    }
    return true;
  }

  /* 占地矩形（ASST-35）：物件、地貌都用同一个矩形——格子整数起步、中心在矩形正中。
     画的时候（render.drawObject）只读这里的 cx / cy，别再另外算一遍偏移。 */
  function footprintOf(o) {
    const two = o.type === 'house';
    const w = two ? 2 : 1;
    const h = two ? 2 : 1;
    return { x: o.x, y: o.y, w, h, cx: o.x + w / 2, cy: o.y + h / 2 };
  }

  /* 几何自检：占地是不是整数格、中心是不是矩形正中、有没有压到别的格子、水面是不是都在 0 层 */
  /* 占地自检时忽略自己（已落地的物件当然压着自己那几格） */
  function freeOfOthers(w, o) {
    const f = footprintOf(o);
    for (let dy = 0; dy < f.h; dy++) {
      for (let dx = 0; dx < f.w; dx++) {
        const x = f.x + dx;
        const y = f.y + dy;
        if (!isLand(w, x, y)) return false;
        if (typeAt(w, x, y) === T.WATER) return false;
        if (heightAt(w, x, y) !== heightAt(w, o.x, o.y)) return false;
        const taken = w.objects.some((q) => {
          if (q === o || q.dead) return false;
          const s = q.type === 'house' ? 2 : 1;
          return x >= q.x && x < q.x + s && y >= q.y && y < q.y + s;
        });
        if (taken) return false;
      }
    }
    return true;
  }

  function geomAudit(w) {
    const bad = [];
    for (const o of w.objects.filter((q) => !q.dead)) {
      const f = footprintOf(o);
      if (f.x !== o.x || f.y !== o.y || (f.w !== 1 && f.w !== 2) || f.w !== f.h) {
        bad.push({ kind: 'footprint', id: o.id, msg: '占地不是从整数格起的方阵' });
      }
      if (f.cx !== o.x + f.w / 2 || f.cy !== o.y + f.h / 2) {
        bad.push({ kind: 'center', id: o.id, msg: '中心不在矩形正中' });
      }
      if (!freeOfOthers(w, o)) bad.push({ kind: 'illegal', id: o.id, msg: '占地被占或不在同一层' });
    }
    let raised = 0;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const i = at(w, x, y);
        /* 水面正常在 -1 层（湖底）；码头那几格抬到 0 层。抬得比地面还高就是没对齐 */
        if (i >= 0 && w.type[i] === T.WATER && w.height[i] > 0) raised++;
      }
    }
    if (raised) bad.push({ kind: 'water', msg: `${raised} 格水面抬得比地面高（平台没和格子对齐）` });
    return bad;
  }

  function addObject(w, o) {
    const obj = { rot: 0, ...o, id: 'o' + Math.random().toString(36).slice(2, 8) };
    if (!footprintFree(w, obj)) return false;
    w.objects.push(obj);
    w.version++;
    return true;
  }

  /* ---------- 快照撤销 ---------- */

  function snapshot(w, label, by) {
    return {
      height: Array.from(w.height),
      type: Array.from(w.type),
      pier: Array.from(w.pier),
      objects: JSON.parse(JSON.stringify(w.objects)),
      label: label || '编辑',
      by: by || 'user',
      job: null,
    };
  }

  function restore(w, s) {
    w.height.set(s.height);
    w.type.set(s.type);
    w.pier.set(s.pier);
    w.objects = JSON.parse(JSON.stringify(s.objects));
    w.version++;
  }

  /* ---------- 存档 ---------- */

  function saveState(w) {
    return {
      v: 1,
      height: Array.from(w.height),
      type: Array.from(w.type),
      pier: Array.from(w.pier),
      objects: JSON.parse(JSON.stringify(w.objects.filter((o) => !o.dead))),
    };
  }

  function loadState(data) {
    const w = makeWorld();
    if (!data || data.v !== 1 || !Array.isArray(data.height) || data.height.length !== W * H) return w;
    try {
      w.height.set(data.height);
      w.type.set(data.type);
      w.pier.set(data.pier || new Array(W * H).fill(0));
      w.objects = Array.isArray(data.objects) ? data.objects : [];
      dropOverlaps(w);
      w.version++;
    } catch (e) { /* 存档坏了就回到默认岛 */ }
    return w;
  }

  /* 老岛整理：①房子 2×2 底下压平到同一层（早先的生成器会把房子摆到半坡上）
     ②叠在别人占地里的装饰件收进待删。只动装饰件和房子脚下的高度，别的一律不碰。 */
  function dropOverlaps(w) {
    const kept = [];
    const DECOR = { lamp: 1, pine: 1, flower: 1, rock: 1, tree: 1 };
    for (const o of w.objects) {
      if (o.dead) continue;
      const s = o.type === 'house' ? 2 : 1;
      if (o.type === 'house') {
        let top = -9;
        for (let dy = 0; dy < s; dy++) {
          for (let dx = 0; dx < s; dx++) {
            const i = at(w, o.x + dx, o.y + dy);
            if (i < 0 || w.type[i] === T.WATER) continue;
            top = Math.max(top, w.height[i]);
          }
        }
        if (top > -9) {
          for (let dy = 0; dy < s; dy++) {
            for (let dx = 0; dx < s; dx++) {
              const i = at(w, o.x + dx, o.y + dy);
              if (i >= 0 && w.type[i] !== T.WATER) w.height[i] = top;
            }
          }
        }
      }
      const hit = kept.some((k) => {
        const ks = k.type === 'house' ? 2 : 1;
        return o.x < k.x + ks && o.x + s > k.x && o.y < k.y + ks && o.y + s > k.y;
      });
      if (hit && DECOR[o.type]) { o.dead = true; o.overlapDropped = true; continue; }
      kept.push(o);
    }
  }

  /* ---------- 分享链接：把整座岛压成一段 base64，塞进网址的 # ---------- */

  const OBJ_CODES = ['pine', 'house', 'lamp', 'flower', 'rock', 'windmill', 'tree', 'table', 'chair', 'bed', 'cabinet'];

  function toB64Url(bytes) {
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) {
      s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    }
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function fromB64Url(str) {
    const s = String(str || '').replace(/-/g, '+').replace(/_/g, '/');
    const pad = s.length % 4 ? '='.repeat(4 - (s.length % 4)) : '';
    const raw = atob(s + pad);
    const out = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
    return out;
  }

  function packWorld(w) {
    const n = W * H;
    const objs = w.objects.filter((o) => !o.dead).slice(0, 240);
    const pierBytes = Math.ceil(n / 8);
    const buf = new Uint8Array(2 + n * 2 + pierBytes + 1 + objs.length * 4);
    let p = 0;
    buf[p++] = 0x50; // 'P'
    buf[p++] = 1;
    for (let i = 0; i < n; i++) buf[p++] = Math.max(0, Math.min(4, w.height[i] + 1));
    for (let i = 0; i < n; i++) buf[p++] = Math.max(0, Math.min(5, w.type[i] || 0));
    for (let i = 0; i < n; i += 8) {
      let b = 0;
      for (let k = 0; k < 8 && i + k < n; k++) if (w.pier[i + k]) b |= 1 << k;
      buf[p++] = b;
    }
    buf[p++] = objs.length;
    objs.forEach((o) => {
      buf[p++] = Math.max(0, OBJ_CODES.indexOf(o.type));
      buf[p++] = o.x & 255;
      buf[p++] = o.y & 255;
      buf[p++] = ((o.rot || 0) & 3) | (o.pier ? 4 : 0);
    });
    return toB64Url(buf.subarray(0, p));
  }

  /* 解坏了就返回 null，让调用方回到默认岛，不要半张岛 */
  function unpackWorld(str) {
    try {
      const buf = fromB64Url(str);
      const n = W * H;
      if (buf[0] !== 0x50 || buf[1] !== 1) return null;
      const pierBytes = Math.ceil(n / 8);
      if (buf.length < 2 + n * 2 + pierBytes) return null;
      let p = 2;
      const height = new Array(n);
      for (let i = 0; i < n; i++) height[i] = buf[p++] - 1;
      const type = new Array(n);
      for (let i = 0; i < n; i++) type[i] = buf[p++];
      const pier = new Array(n).fill(0);
      for (let i = 0; i < n; i += 8) {
        const b = buf[p++];
        for (let k = 0; k < 8 && i + k < n; k++) pier[i + k] = (b >> k) & 1;
      }
      const count = buf[p++];
      const objects = [];
      for (let k = 0; k < count; k++) {
        const code = buf[p++];
        const x = buf[p++];
        const y = buf[p++];
        const meta = buf[p++];
        const t = OBJ_CODES[code];
        if (!t) continue;
        objects.push({ type: t, x, y, rot: meta & 3, pier: (meta & 4) ? 1 : 0, id: 'oL' + k });
      }
      return { height, type, pier, objects };
    } catch (e) {
      return null;
    }
  }

  /* ---------- 地图阅读 ---------- */

  function shoreCells(w) {
    const out = [];
    for (let y = 1; y < H - 1; y++) {
      for (let x = 1; x < W - 1; x++) {
        if (heightAt(w, x, y) < 0) continue;
        if (typeAt(w, x, y) === T.WATER) continue;
        let near = false;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          if (typeAt(w, x + dx, y + dy) === T.WATER && heightAt(w, x + dx, y + dy) >= 0) near = true;
        }
        if (near) out.push([x, y]);
      }
    }
    return out;
  }

  function flatAreas(w, sizeW, sizeH) {
    const res = [];
    for (let y = 1; y < H - sizeH; y++) {
      for (let x = 1; x < W - sizeW; x++) {
        let ok = true;
        let h0 = null;
        for (let dy = 0; dy < sizeH && ok; dy++) {
          for (let dx = 0; dx < sizeW && ok; dx++) {
            const i = at(w, x + dx, y + dy);
            if (i < 0) ok = false;
            else if (w.height[i] < 0 || w.type[i] === T.WATER || w.type[i] === T.SAND) ok = false;
            else if (objectAt(w, x + dx, y + dy)) ok = false;
            else if (h0 === null) h0 = w.height[i];
            else if (w.height[i] !== h0) ok = false;
          }
        }
        if (ok) res.push({ x, y, w: sizeW, h: sizeH, z: h0 });
      }
    }
    return res;
  }

  function hillPeak(w) {
    let best = { x: 12, y: 12, z: 0 };
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const h = heightAt(w, x, y);
        if (h > best.z) best = { x, y, z: h };
      }
    }
    return best;
  }

  function findPond(w) {
    const cells = [];
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        if (typeAt(w, x, y) === T.WATER && heightAt(w, x, y) >= 0) cells.push([x, y]);
      }
    }
    if (!cells.length) return { x: 11, y: 25 };
    const cx = cells.reduce((s, c) => s + c[0], 0) / cells.length;
    const cy = cells.reduce((s, c) => s + c[1], 0) / cells.length;
    cells.sort((a, b) => (Math.abs(a[0] - cx) + Math.abs(a[1] - cy)) - (Math.abs(b[0] - cx) + Math.abs(b[1] - cy)));
    return { x: cells[0][0], y: cells[0][1] };
  }

  function stats(w) {
    let land = 0;
    let water = 0;
    let raised = 0;
    for (let i = 0; i < w.height.length; i++) {
      if (w.height[i] >= 0) land++;
      if (w.type[i] === T.WATER) water++;
      if (w.height[i] > 0) raised++;
    }
    return { land, water, raised, objects: w.objects.filter((o) => !o.dead).length };
  }

  function regionName(x, y) {
    const ns = y < 14 ? '北' : y > 25 ? '南' : '';
    const ew = x < 14 ? '西' : x > 26 ? '东' : '';
    if (!ns && !ew) return '中部';
    return (ew || '中') + (ns || '') + '侧';
  }

  /* ---------- 执行智能体操作 ---------- */

  function applyOps(w, ops) {
    const result = { tiles: 0, objects: 0, cleared: 0, refused: [], touches: [] };
    for (const op of ops) {
      if (op.t === 'raise' || op.t === 'lower' || op.t === 'water') {
        for (const [x, y] of op.cells) {
          const i = at(w, x, y);
          if (i < 0) continue;
          if (op.t === 'raise') {
            if (w.height[i] < 0) { pushRefused(result, '规则 · 地基', '水面上不能堆山'); continue; }
            if (w.type[i] === T.WATER) { pushRefused(result, '规则 · 水系', '水面要先把水抽干才能堆山'); continue; }
            if (w.height[i] >= 3) { pushRefused(result, '规则 · 高差', '这里已经是最高一层'); continue; }
            w.height[i] += 1;
            if (w.type[i] === T.ROAD || w.type[i] === T.FIELD) w.type[i] = T.GRASS;
            result.tiles++;
          } else if (op.t === 'lower') {
            if (w.height[i] <= 0) { pushRefused(result, '规则 · 高差', '这里没有可以削掉的高度'); continue; }
            w.height[i] -= 1;
            result.tiles++;
          } else {
            if (w.height[i] < 0) { pushRefused(result, '规则 · 地基', '这里已经是水面'); continue; }
            if (objectAt(w, x, y)) { pushRefused(result, '规则 · 摆放', '水面上有物件，先挪走'); continue; }
            /* 岸线（ASST-37）：高处的格子要挨着已有水面才挖，悬空的一格留出去 */
            if (w.height[i] > 0) {
              const nearWater = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => {
                const j = at(w, x + dx, y + dy);
                return j >= 0 && w.type[j] === T.WATER;
              });
              if (!nearWater) { pushRefused(result, '规则 · 岸线', '这一格悬在岸上，先挨着水面再往里挖'); continue; }
            }
            w.height[i] = 0;
            w.type[i] = T.WATER;
            w.pier[i] = 0;
            result.tiles++;
          }
        }
      } else if (op.t === 'road' || op.t === 'field') {
        for (const [x, y] of op.cells) {
          const i = at(w, x, y);
          if (i < 0) continue;
          if (w.height[i] < 0) {
            if (op.t === 'road' && op.pier) {
              w.height[i] = 0;
              w.type[i] = T.ROAD;
              w.pier[i] = 1;
              result.tiles++;
            } else {
              pushRefused(result, '规则 · 地基', '路要铺在陆地上');
            }
            continue;
          }
          if (w.type[i] === T.WATER && !op.pier) {
            pushRefused(result, '规则 · 地基', op.t === 'road' ? '路要铺在陆地上' : '农田不能开在水里');
            continue;
          }
          if (objectAt(w, x, y)) { pushRefused(result, '规则 · 摆放', '这里有物件挡着'); continue; }
          if (op.t === 'road') {
            if (op.pier) { w.pier[i] = 1; w.height[i] = 0; }
            w.type[i] = T.ROAD;
          } else {
            if (w.height[i] !== 0) { pushRefused(result, '规则 · 高差', '农田要开在平地上'); continue; }
            w.type[i] = T.FIELD;
          }
          result.tiles++;
        }
      } else if (op.t === 'clear') {
        for (const [x, y] of op.cells) {
          const i = at(w, x, y);
          if (i < 0) continue;
          if (w.height[i] < 0) continue;
          if (w.height[i] > 0) { w.height[i] = 0; result.tiles++; }
          if (w.type[i] === T.ROAD || w.type[i] === T.FIELD) { w.type[i] = T.GRASS; result.tiles++; }
          const objs = w.objects.filter((o) => !o.dead && o.x === x && o.y === y);
          for (const o of objs) { o.dead = true; result.cleared++; }
        }
        w.objects = w.objects.filter((o) => !o.dead);
      } else if (op.t === 'objects') {
        const cells = op.cells || [];
        for (const c of cells) {
          const x = Array.isArray(c) ? c[0] : c.x;
          const y = Array.isArray(c) ? c[1] : c.y;
          const rot = Array.isArray(c) && c.length > 2 ? c[2] : op.rot || 0;
          const o = { type: op.kind, x, y, rot };
          if (addObject(w, o)) result.objects++;
          else pushRefused(result, '规则 · 摆放', '这块地放不下' + labelOf(op.kind));
        }
      }
    }
    w.version++;
    return result;
  }

  function pushRefused(result, rule, msg) {
    if (result.refused.length < 3) result.refused.push({ rule, msg });
  }

  function labelOf(kind) {
    return {
      pine: '松树', tree: '树', house: '房屋', lamp: '路灯', windmill: '风车', flower: '花丛', rock: '石头',
      table: '桌子', chair: '椅子', bed: '床', cabinet: '柜子',
    }[kind] || '物件';
  }

  window.World = {
    W, H, T, idx, inside, at, heightAt, typeAt, isLand,
    makeWorld, addObject, objectAt, setType, setHeight,
    snapshot, restore, shoreCells, flatAreas, hillPeak, findPond, stats, regionName,
    applyOps, labelOf, footprintFree, footprintOf, geomAudit, saveState, loadState, packWorld, unpackWorld,
  };
})();

