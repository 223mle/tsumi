// スライドを1ページずつ大きく開き、ページごとと版ごとにコメントを書く。コメントはブラウザーに保存し、Markdown か JSON で書き出す。
(() => {
  const R = JSON.parse(document.getElementById('review-data').textContent);
  const KEY = 'slide-compare|' + R.report_dir;
  const load = () => { try { return Object.assign({ pages: {}, cols: {} }, JSON.parse(localStorage.getItem(KEY)) || {}); } catch (e) { return { pages: {}, cols: {} }; } };
  let st = load(), saveOk = true;
  // 書くたびに保存済みを読み直して1件だけ変える（別のタブで書いたコメントを消さない）
  function put(kind, k, v) {
    const fresh = load();
    if (v.trim()) fresh[kind][k] = v; else delete fresh[kind][k];
    st = fresh;
    try { localStorage.setItem(KEY, JSON.stringify(st)); } catch (e) { st[kind][k] = v; saveOk = false; }
    refresh();
  }
  window.addEventListener('storage', e => { if (e.key === KEY) { st = load(); syncCols(); refresh(); } });
  const $ = (s, p = document) => p.querySelector(s);
  const mk = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const cols = [...document.querySelectorAll('.col[data-key]')].map(el => ({ el, key: el.dataset.key, pages: JSON.parse(el.dataset.pages) }));
  const colOf = key => cols.find(c => c.key === key);
  const meta = key => R.cols[key];
  const pname = n => 'p' + String(n).padStart(2, '0');
  // 同じ版・案件・回を走らせ直したら別のコメント欄にする（前の資料へのコメントを新しい資料に付けない）
  const ck = c => c.key + '|' + meta(c.key).run;
  const pk = (c, p) => ck(c) + '|' + p;

  // ライトボックス
  const lb = $('#lb'), img = $('#lb img'), cap = $('#lb .cap'), ta = $('#lb textarea');
  let cur = null, idx = 0;
  function open(col, i) { cur = col; idx = i; show(); lb.classList.add('on'); }
  function show() {
    const m = meta(cur.key), p = cur.pages[idx];
    img.src = p.src;
    cap.textContent = m.variant + (m.label ? '（' + m.label + '）' : '') + '・' + m.case_name + '・' + m.tag + '　' + pname(p.page) + '（' + (idx + 1) + '/' + cur.pages.length + '）';
    ta.value = st.pages[pk(cur, p.page)] || '';
  }
  function move(d) { const j = idx + d; if (j >= 0 && j < cur.pages.length) { idx = j; show(); } }
  function close() { lb.classList.remove('on'); cur = null; }
  ta.addEventListener('input', () => put('pages', pk(cur, cur.pages[idx].page), ta.value));
  $('#lb .prev').onclick = () => move(-1);
  $('#lb .next').onclick = () => move(1);
  $('#lb .close').onclick = close;
  lb.addEventListener('click', e => { if (e.target === lb || e.target.classList.contains('stage')) close(); });
  document.addEventListener('keydown', e => {
    if (!cur) return;
    const typing = document.activeElement === ta;
    if (e.key === 'Escape') { ta.blur(); close(); }
    if ((!typing || e.altKey) && e.key === 'ArrowRight') { e.preventDefault(); move(1); }
    if ((!typing || e.altKey) && e.key === 'ArrowLeft') { e.preventDefault(); move(-1); }
  });

  // 一覧画像のクリックで、押したページを開く
  document.querySelectorAll('.sheet img').forEach(im => {
    im.addEventListener('keydown', e => {
      if (e.key !== 'Enter') return;
      const col = colOf(im.closest('.col').dataset.key), i = col.pages.findIndex(p => p.page >= +im.dataset.start);
      if (i >= 0) open(col, i);
    });
    im.addEventListener('click', e => {
      const col = colOf(im.closest('.col').dataset.key), r = im.getBoundingClientRect();
      const rows = +im.dataset.rows, cell = Math.floor((e.clientY - r.top) / (r.height / rows)) * 2 + ((e.clientX - r.left) > r.width / 2 ? 1 : 0);
      const page = +im.dataset.start + cell;
      const i = col.pages.findIndex(p => p.page === page);
      if (i >= 0) open(col, i);
    });
  });

  // 版ごとの全体コメント
  function syncCols() { cols.forEach(c => { const t = $('.colfb', c.el); if (document.activeElement !== t) t.value = st.cols[ck(c)] || ''; }); }
  cols.forEach(c => { const t = $('.colfb', c.el); t.addEventListener('input', () => put('cols', ck(c), t.value)); });
  syncCols();

  // 印と一覧を描き直す
  function refresh() {
    cols.forEach(c => {
      c.el.querySelectorAll('.sheet').forEach(sh => {
        const im = $('img', sh), start = +im.dataset.start, rows = +im.dataset.rows;
        sh.querySelectorAll('.mark').forEach(m => m.remove());
        for (let k = 0; k < rows * 2; k++) {
          if (!st.pages[pk(c, start + k)]) continue;
          const m = mk('span', 'mark', 'FB');
          m.style.left = (k % 2 ? 50 : 0) + 1 + '%';
          m.style.top = Math.floor(k / 2) * 100 / rows + 1.5 + '%';
          sh.appendChild(m);
        }
      });
      const list = $('.fblist', c.el);
      list.replaceChildren();
      c.pages.forEach((p, i) => {
        const t = st.pages[pk(c, p.page)];
        if (!t) return;
        const li = mk('li'), a = mk('button', 'link', pname(p.page));
        a.onclick = () => open(c, i);
        li.append(a, document.createTextNode(' ' + t));
        list.appendChild(li);
      });
    });
    const n = entries().reduce((a, e) => a + e.pages.length + (e.overall ? 1 : 0), 0);
    $('#fbbar .count').textContent = saveOk ? 'FB ' + n + '件' : 'FB ' + n + '件（このブラウザーには保存できない。閉じる前に書き出す）';
  }

  // 書き出し
  function entries() {
    const out = [];
    cols.forEach(c => {
      const m = meta(c.key), pages = [];
      c.pages.forEach(p => { const t = st.pages[pk(c, p.page)]; if (t) pages.push({ page: p.page, image: R.report_dir + '/' + p.src, comment: t }); });
      const overall = st.cols[ck(c)] || '';
      if (pages.length || overall) out.push(Object.assign({}, m, { overall, pages }));
    });
    return out;
  }
  function markdown() {
    const L = ['# スライドの FB（' + R.title + '）', '', '比較ページ: ' + R.report_dir + '/index.html', ''];
    entries().forEach(e => {
      L.push('## ' + e.case_name + '（' + e.case + '）— ' + e.variant + (e.label ? '（' + e.label + '）' : '') + '・' + e.tag, '');
      if (e.overall) L.push('- 全体（' + e.sheets.join('、') + '）: ' + e.overall.replace(/\n/g, '\n  '));
      e.pages.forEach(p => L.push('- ' + pname(p.page) + '（' + p.image + '）: ' + p.comment.replace(/\n/g, '\n  ')));
      L.push('');
    });
    return L.join('\n');
  }
  $('#fbbar .copy').onclick = async () => {
    const md = markdown();
    try { await navigator.clipboard.writeText(md); flash('コピーした'); }
    catch (e) { const t = $('#fbbar textarea'); t.hidden = false; t.value = md; t.select(); flash('コピーできなかったので、下の欄から写す'); }
  };
  $('#fbbar .save').onclick = () => {
    const blob = new Blob([JSON.stringify({ title: R.title, report: R.report_dir + '/index.html', entries: entries() }, null, 1)], { type: 'application/json' });
    const a = mk('a'); a.href = URL.createObjectURL(blob); a.download = 'feedback.json'; a.click(); URL.revokeObjectURL(a.href);
  };
  $('#fbbar .clear').onclick = () => {
    if (!confirm('このページに出ている FB をすべて消します。')) return;
    const fresh = load();
    cols.forEach(c => { delete fresh.cols[ck(c)]; c.pages.forEach(p => delete fresh.pages[pk(c, p.page)]); });
    st = fresh;
    try { localStorage.setItem(KEY, JSON.stringify(st)); } catch (e) { saveOk = false; }
    syncCols(); refresh();
  };
  function flash(t) { const f = $('#fbbar .msg'); f.textContent = t; setTimeout(() => { f.textContent = ''; }, 3000); }
  refresh();
})();
