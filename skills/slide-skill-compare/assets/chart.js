// 案件ごとに各回を平均し、最初と最後の版に共通の案件だけで増減率を計算する。
(() => {
  const data = JSON.parse(document.getElementById('chart-data').textContent);
  const {variants, cases, names, labels, runs} = data;
  const first = variants[0], last = variants[variants.length - 1];
  const metrics = [
    {key: 'wall_sec', name: '時間', fmt: v => Math.round(v) + ' 秒', less: '短い', more: '長い'},
    {key: 'turns', name: 'ターン', fmt: v => +v.toFixed(1) + ' 回', less: '少ない', more: '多い'},
    {key: 'cost_usd', name: '費用', fmt: v => '$' + v.toFixed(2), less: '安い', more: '高い'},
    {key: 'output_tokens', name: '出力トークン', fmt: v => Math.round(v).toLocaleString('ja-JP'), less: '少ない', more: '多い'}
  ];
  const color = v => v === last ? 'var(--focus)' : v === first ? 'var(--base)' :
    variants.indexOf(v) % 2 ? 'var(--other1)' : 'var(--other2)';
  const label = v => v + (labels[v] ? '（' + labels[v] + '）' : '');
  function element(tag, cls, text) {
    const el = document.createElement(tag);
    el.className = cls;
    if (text != null) el.textContent = text;
    return el;
  }
  const legend = document.getElementById('legend');
  for (const v of variants) {
    const item = element('span', 'legend-item'), swatch = element('i', 'swatch');
    swatch.style.background = color(v);
    item.append(swatch, label(v));
    legend.append(item);
  }

  function headline(m, groups) {
    if (variants.length < 2) return m.name;
    const common = groups.filter(g => g.has(first) && g.has(last));
    if (!common.length) return m.name + 'を比べられる共通の案件がありません';
    const sum = v => common.reduce((total, g) => total + g.get(v).avg, 0);
    const before = sum(first), after = sum(last);
    const scope = common.length === cases.length ? '' : '（共通の' + common.length + '案件）';
    const subject = last + ' の' + m.name + 'は ';
    if (!before) return subject + m.fmt(after) + '、' + first + ' は ' + m.fmt(before) + scope;
    const pct = Math.round((after / before - 1) * 100);
    if (!pct) return subject + first + ' とほぼ同じ' + scope;
    return subject + first + ' より ' + Math.abs(pct) + '% ' + (pct < 0 ? m.less : m.more) + scope;
  }

  const tip = document.getElementById('tip');
  const hide = () => { tip.hidden = true; };
  document.addEventListener('keydown', e => { if (e.key === 'Escape') hide(); });
  document.addEventListener('scroll', hide, true);
  document.addEventListener('pointerdown', hide);
  function bar(m, c, v, stats, top) {
    const row = element('div', 'bar-row');
    const track = element('span', 'bar-track');
    const fill = element('span', 'bar-fill');
    fill.style.width = stats.avg / top * 100 + '%';
    fill.style.background = color(v);
    track.append(fill);
    if (stats.values.length > 1) {
      for (const d of stats.values) {
        const point = element('span', 'run-dot');
        point.style.left = d[m.key] / top * 100 + '%';
        track.append(point);
      }
    }
    const value = element('span', 'bar-value', m.fmt(stats.avg));
    if (v === last) value.classList.add('focus');
    row.append(element('span', 'bar-label', v), track, value);
    const title = names[c] + '　' + label(v) + '　' + m.fmt(stats.avg);
    const details = stats.values.map(d => d.tag + ' ' + m.fmt(d[m.key])).join('、');
    row.tabIndex = 0;
    row.setAttribute('role', 'group');
    row.setAttribute('aria-label', title + '　' + details);
    function show() {
      const box = row.getBoundingClientRect();
      tip.replaceChildren(element('b', '', title), element('div', '', details));
      tip.hidden = false;
      tip.style.left = Math.max(8, Math.min(box.left, innerWidth - tip.offsetWidth - 8)) + 'px';
      tip.style.top = (box.top > tip.offsetHeight + 12 ? box.top - tip.offsetHeight - 6 : box.bottom + 6) + 'px';
    }
    row.onpointerenter = row.onfocus = row.onclick = show;
    row.onpointerleave = row.onblur = hide;
    return row;
  }

  const charts = document.getElementById('charts');
  for (const [i, m] of metrics.entries()) {
    const valid = runs.filter(d => Number.isFinite(d[m.key]));
    const top = Math.max(0, ...valid.map(d => d[m.key])) || 1;
    const groups = cases.map(c => {
      const group = new Map();
      for (const v of variants) {
        const values = valid.filter(d => d.variant === v && d.case === c);
        if (values.length) group.set(v, {values, avg: values.reduce((n,d) => n + d[m.key], 0) / values.length});
      }
      return group;
    });
    const chart = element('section', 'chart');
    chart.append(element('p', 'exhibit', '図表 ' + (i + 1)), element('h3', 'title', headline(m, groups)));
    groups.forEach((group,i) => {
      if (!group.size) return;
      const section = element('div', 'case-group');
      section.append(element('h4', 'case-name', names[cases[i]]));
      for (const [v, stats] of group) section.append(bar(m, cases[i], v, stats, top));
      chart.append(section);
    });
    if (!valid.length) chart.append(element('p', 'muted', '記録なし'));
    charts.append(chart);
  }
})();
