// 時間・ターン・費用・出力トークンを、案件ごとに版の棒で並べる。
// 最新の版だけを強調色、最初の版（基準）を濃紺、間の版を灰色にする。目盛り線は引かず、棒の上に値を書く。
(() => {
  const D = JSON.parse(document.getElementById('chart-data').textContent);
  const NS = 'http://www.w3.org/2000/svg', tip = document.getElementById('tip');
  const V = D.variants, base = V[0], focus = V[V.length - 1];
  const M = [
    { key: 'wall_sec', name: '時間', unit: '秒', fmt: v => Math.round(v) + ' 秒', short: v => String(Math.round(v)), less: '短い', more: '長い' },
    { key: 'turns', name: 'ターン', unit: '回', fmt: v => Math.round(v) + ' ターン', short: v => String(Math.round(v)), less: '少ない', more: '多い' },
    { key: 'cost_usd', name: '費用', unit: 'ドル', fmt: v => '$' + v.toFixed(2), short: v => '$' + v.toFixed(2), less: '安い', more: '高い' },
    { key: 'output_tokens', name: '出力トークン', unit: 'トークン', fmt: v => Math.round(v).toLocaleString(), short: v => (v / 1000).toFixed(v < 10000 ? 1 : 0) + 'k', less: '少ない', more: '多い' },
  ];
  const el = (n, a, p) => { const e = document.createElementNS(NS, n); for (const k in a) e.setAttribute(k, a[k]); if (p) p.appendChild(e); return e; };
  const mk = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const role = v => v === focus ? 'focus' : v === base ? 'base' : 'other';
  const others = V.filter(v => v !== base && v !== focus);
  const color = v => role(v) === 'other' ? 'var(--other' + (others.indexOf(v) % 2 + 1) + ')' : 'var(--' + role(v) + ')';
  const vname = v => v + (D.labels[v] ? '（' + D.labels[v] + '）' : '');

  const leg = document.getElementById('legend');
  V.forEach(v => { const s = mk('span'), i = mk('i'); i.style.background = color(v); s.append(i, document.createTextNode(vname(v))); leg.appendChild(s); });

  const runs = (key, c, v) => D.runs.filter(d => d.case === c && d.variant === v && typeof d[key] === 'number');
  const mean = rs => rs.reduce((a, d) => a + d.value, 0) / rs.length;

  // 見出しは読み取れることを書く。基準と最新の両方がある案件の合計で比べる
  function headline(m) {
    if (V.length < 2) return m.name;
    const cs = D.cases.filter(c => runs(m.key, c, base).length && runs(m.key, c, focus).length);
    if (!cs.length) return m.name;
    const sum = v => cs.reduce((a, c) => a + mean(runs(m.key, c, v).map(d => ({ value: d[m.key] }))), 0);
    const b = sum(base), f = sum(focus), pct = Math.round((f / b - 1) * 100);
    const scope = cs.length === D.cases.length ? '' : '（' + cs.length + '案件）';
    if (pct === 0) return focus + ' の' + m.name + 'は ' + base + ' とほぼ同じ' + scope;
    return focus + ' の' + m.name + 'は ' + base + ' より ' + Math.abs(pct) + '% ' + (pct < 0 ? m.less : m.more) + scope;
  }

  function showTip(x, y, rows) {
    tip.replaceChildren(...rows); tip.style.display = 'block';
    tip.style.left = Math.min(x + 14, innerWidth - tip.offsetWidth - 8) + 'px';
    tip.style.top = Math.max(8, y - tip.offsetHeight - 12) + 'px';
  }

  const wrap = document.getElementById('charts');
  M.forEach(m => {
    const box = mk('div', 'chart');
    box.appendChild(mk('p', 'title', headline(m)));
    const sub = mk('p', 'metric'); sub.append(mk('b', null, m.name), document.createTextNode('、' + m.unit + '、案件ごとの平均（点は1回ずつ）'));
    box.appendChild(sub);
    const W = 480, H = 220, l = 4, r = 4, t = 18, b = 30, pw = W - l - r, ph = H - t - b;
    const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': headline(m) }, box);
    const all = D.runs.filter(d => typeof d[m.key] === 'number').map(d => d[m.key]);
    const top = Math.max(1, ...all) * 1.08, y = v => t + ph - ph * v / top;
    const gw = pw / D.cases.length, nv = V.length, gap = 3, bw = Math.min(40, (gw * 0.78 - (nv - 1) * gap) / nv);
    D.cases.forEach((c, ci) => {
      const gx = l + gw * ci + (gw - (bw * nv + gap * (nv - 1))) / 2;
      el('line', { x1: l + gw * ci + 6, x2: l + gw * (ci + 1) - 6, y1: y(0), y2: y(0), class: 'ax' }, svg);
      el('text', { x: l + gw * ci + gw / 2, y: H - 8, 'text-anchor': 'middle' }, svg).textContent = D.names[c] || c;
      V.forEach((v, vi) => {
        const rs = runs(m.key, c, v); if (!rs.length) return;
        const avg = rs.reduce((a, d) => a + d[m.key], 0) / rs.length, x = gx + vi * (bw + gap);
        const g = el('g', { class: 'bar', tabindex: 0 }, svg);
        el('rect', { x: x - gap / 2, y: t - 16, width: bw + gap, height: ph + 16, fill: 'transparent' }, g);
        el('rect', { class: 'm', x, y: y(avg), width: bw, height: Math.max(0, y(0) - y(avg)), fill: color(v) }, g);
        if (rs.length > 1) rs.forEach(d => el('circle', { class: 'dot', cx: x + bw / 2, cy: y(d[m.key]), r: 2.5 }, g));
        const hi = Math.min(y(avg), ...rs.map(d => y(d[m.key])));
        // 値を書くのは基準と最新の棒だけ。間の版の値はホバーで出す
        if (role(v) !== 'other') el('text', { x: x + bw / 2, y: hi - 4, 'text-anchor': 'middle', class: 'val' + (v === focus ? ' focus' : '') }, g).textContent = m.short(avg);
        const rows = () => {
          const out = [mk('b', null, m.fmt(avg) + (rs.length > 1 ? '（' + rs.length + '回の平均）' : ''))];
          const n = mk('div'), k = mk('span', 'k'); k.style.background = color(v);
          n.append(k, document.createTextNode(vname(v) + '・' + (D.names[c] || c))); out.push(n);
          if (rs.length > 1) out.push(mk('div', 'sub', '回ごと: ' + rs.map(d => d.tag + ' ' + m.fmt(d[m.key])).join('、')));
          return out;
        };
        g.addEventListener('pointermove', e => showTip(e.clientX, e.clientY, rows()));
        g.addEventListener('pointerleave', () => { tip.style.display = 'none'; });
        g.addEventListener('focus', () => { const bb = g.getBoundingClientRect(); showTip(bb.right, bb.top, rows()); });
        g.addEventListener('blur', () => { tip.style.display = 'none'; });
      });
    });
    wrap.appendChild(box);
  });
})();
