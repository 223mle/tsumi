// サーバーを立てず file: で使う。設定値・コメント・PDF 内の文字はすべてテキストとして扱う。
(() => {
  const $ = (s, root = document) => root.querySelector(s);
  const all = (s, root = document) => [...root.querySelectorAll(s)];
  const R = JSON.parse($('#review-data').textContent);
  const columns = R.columns;
  const {variants, runs} = JSON.parse($('#chart-data').textContent);
  const icons = {
    message: 'M5 4h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9l-6 4V6a2 2 0 0 1 2-2z',
    type: 'M4 8V5h16v3 M12 5v14 M9 19h6',
    copy: 'M9 9h12v12H9z M5 15H3V3h12v2',
    download: 'M12 3v12 M7 10l5 5 5-5 M4 15v5h16v-5',
    expand: 'M9 4H4v5 M15 4h5v5 M9 20H4v-5 M15 20h5v-5',
    close: 'M6 6l12 12 M18 6L6 18', prev: 'M15 5l-7 7 7 7', next: 'M9 5l7 7-7 7',
    trash: 'M3 6h18 M6 6l1 15h10l1-15 M9 6V3h6v3 M10 10v7 M14 10v7',
    check: 'M4 12l5 5L20 6'
  };
  function icon(name) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('viewBox', '0 0 24 24');
    const path = document.createElementNS(svg.namespaceURI, 'path');
    path.setAttribute('d', icons[name]);
    svg.append(path);
    return svg;
  }
  all('[data-icon]').forEach(el => el.prepend(icon(el.dataset.icon)));

  function make(tag, cls, text) {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    if (text != null) el.textContent = text;
    return el;
  }
  function button(text, cls, click, symbol) {
    const el = make('button', cls, text);
    if (symbol) el.prepend(icon(symbol));
    el.onclick = click;
    return el;
  }
  function select(label, choices, current, change) {
    const el = make('select');
    el.setAttribute('aria-label', label);
    choices.forEach((name, i) => el.add(new Option(name, i)));
    el.selectedIndex = current;
    el.onchange = () => change(el.selectedIndex);
    return el;
  }
  const pname = n => 'p' + String(n).padStart(2, '0');
  const title = c => [c.variant, c.label, c.tag].filter(Boolean).join('  ·  ');
  const pageOf = (c, n) => c.pages.find(p => p.page === n);
  const numbers = cols => [...new Set(cols.flatMap(c => c.pages.map(p => p.page)))].sort((a,b) => a-b);

  // 以前の比較ページと同じ保存キー。再実行した回の画像に古いコメントを付けない。
  const key = 'slide-compare|' + R.report_dir;
  const id = (c, n) => [c.variant, c.case, c.tag, c.run, ...(n ? [n] : [])].join('|');
  const bucket = n => n ? 'pages' : 'cols';
  let notes = { pages: {}, cols: {} }, local = true;
  function read() {
    if (!local) return;
    try {
      const saved = JSON.parse(localStorage.getItem(key));
      notes = { pages: saved?.pages || {}, cols: saved?.cols || {} };
    } catch { local = false; }
  }
  function save() {
    if (local) {
      try { localStorage.setItem(key, JSON.stringify(notes)); }
      catch { local = false; } // 次の入力でもメモリ上のコメントを残す
    }
    sync();
  }
  const note = (c, n) => notes[bucket(n)][id(c, n)] || '';
  function editor(c, n) {
    const el = make('textarea');
    const label = n ? pname(n) + ' へのコメント' : '資料全体へのコメント';
    el.setAttribute('aria-label', c.case_name + ' ' + title(c) + ' ' + label);
    el.dataset.key = id(c, n);
    el.dataset.bucket = bucket(n);
    el.value = note(c, n);
    el.oninput = () => {
      read(); // 他のタブの編集を取り込んでから、現在の1件だけを置き換える
      const data = notes[bucket(n)];
      if (el.value.trim()) data[el.dataset.key] = el.value;
      else delete data[el.dataset.key];
      save();
    };
    const wrapper = make('label', 'field');
    wrapper.append(make('span', '', n ? pname(n) + ' のコメント' : '資料全体のコメント'), el);
    el.placeholder = '気づいた点や修正案を入力';
    return wrapper;
  }
  function sync() {
    all('textarea[data-key]').forEach(t => {
      if (document.activeElement !== t) t.value = notes[t.dataset.bucket][t.dataset.key] || '';
    });
    all('[data-mark]').forEach(el => { el.hidden = !notes.pages[el.dataset.mark]; });
    all('[data-overall]').forEach(el => el.classList.toggle('marked', !!notes.cols[el.dataset.overall]));
    const total = entries().reduce((n, e) => n + e.pages.length + Number(!!e.overall), 0);
    $('#count').textContent = total;
    $('#save').disabled = $('#copy').disabled = !total;
    all('.storage').forEach(el => {
      if (el.textContent && el.classList.contains('warning') === !local) return;
      el.classList.toggle('warning', !local);
      el.replaceChildren(...(local ? [icon('check'), 'このブラウザーに自動保存'] : ['保存できません。閉じる前に JSON を保存してください。']));
    });
    $('#fallback').hidden = true;
    if (view === 'notes' && !viewer.open) renderNotes();
  }
  window.addEventListener('storage', e => {
    if (local && (e.key === key || e.key === null)) { read(); sync(); }
  });

  // 比較の初期表示は指定順の両端。全ページでは欠番も含めて横にそろえる。
  const cases = [...new Set(columns.map(c => c.case))];
  if (cases.length) {
    const versions = new Set(columns.map(c => c.variant));
    $('#scope').textContent = cases.length + ' 案件　/　' + versions.size + ' 版';
  }
  const forCase = code => columns.filter(c => c.case === code);
  const caseSelect = $('#case'), pageSelect = $('#page'), viewer = $('#viewer');
  let view = 'compare', group = [], pair = [], number = 1, inspect = false;
  cases.forEach(code => caseSelect.add(new Option(forCase(code)[0].case_name, code)));
  let side = 0;
  // 上段のページ移動で左右を再びそろえる。列ごとの移動はページの追加・分割を比べるため。
  const pageOverrides = new Map();
  function setSide(i) {
    side = i;
    all('#sides button').forEach((btn, k) => btn.setAttribute('aria-pressed', k === side));
    all('.panel').forEach((box, k) => box.classList.toggle('inactive', k !== side));
  }
  function changeCase() {
    side = 0;
    pageOverrides.clear();
    group = forCase(caseSelect.value);
    pair = group.length > 1 ? [group[0], group[group.length-1]] : group.slice();
    number = numbers(pair)[0] || 1;
    render();
  }
  caseSelect.onchange = changeCase;
  function switchView(name) {
    view = name;
    all('[data-view]').forEach(b => b.setAttribute('aria-pressed', b.dataset.view === name));
    $('#slides').hidden = !['compare','overview'].includes(name);
    $('#notes').hidden = name !== 'notes';
    $('#metrics').hidden = name !== 'metrics';
    if (name === 'notes') renderNotes();
    else if (!$('#slides').hidden) render();
  }
  all('[data-view]').forEach(b => b.onclick = () => {
    switchView(b.dataset.view);
    const main = $('main');
    if (main.getBoundingClientRect().top < $('header').getBoundingClientRect().bottom) main.scrollIntoView();
  });

  function render() {
    const comparison = view === 'compare';
    $('#empty').hidden = !!group.length;
    $('.toolbar').hidden = !group.length;
    $('#compare').hidden = $('#sides').hidden = !comparison;
    $('#overview').hidden = comparison;
    $('.pager').hidden = $('#type').hidden = !comparison || !numbers(pair).length;
    if (!comparison) { overview(); return; }
    const nums = numbers(pair);
    $('#align').hidden = !pageOverrides.size;
    if (!nums.includes(number)) number = nums[0] || 1;
    pageSelect.replaceChildren(...nums.map(n => new Option(n + ' / ' + nums[nums.length-1], n)));
    pageSelect.value = number;
    $('.pager [data-icon="prev"]').disabled = pageSelect.selectedIndex <= 0;
    $('.pager [data-icon="next"]').disabled = pageSelect.selectedIndex >= nums.length - 1;
    $('#compare').replaceChildren(...pair.map(panel));
    $('#sides').replaceChildren(...pair.map((c,i) =>
      button(c.variant + (c.tag ? ' ・ ' + c.tag : ''), '', () => setSide(i))));
    setSide(pair[side] ? side : 0);
  }
  function jump(n) {
    if (!n) return;
    pageOverrides.clear();
    number = n;
    render();
  }
  const move = d => jump(numbers(pair)[pageSelect.selectedIndex + d]);
  pageSelect.onchange = () => jump(+pageSelect.value);
  $('#align').onclick = () => jump(number);
  $('.pager [data-icon="prev"]').onclick = () => move(-1);
  $('.pager [data-icon="next"]').onclick = () => move(1);
  $('#type').onclick = () => {
    inspect = !inspect;
    $('#type').setAttribute('aria-pressed', inspect);
    render();
    if (inspect) $('.panel:not(.inactive) .preview').scrollIntoView({block:'start'});
  };

  function typography(p, paper) {
    $('.highlight', paper)?.remove();
    if (!p.type?.fonts.length) return make('p', 'muted', p.type ?
      'PDF から文字情報を抽出できませんでした。画像やアウトラインの文字は対象外です。' :
      '文字情報がありません。元の資料からレポートを作り直すと取得できます。');
    const { width, height, fonts } = p.type;
    const table = make('table', 'fonts');
    table.createCaption().textContent = 'PDF の文字情報（用紙 ' + width + ' × ' + height + ' pt）';
    const head = table.createTHead().insertRow();
    ['フォント名', 'サイズ', '文字数'].forEach(s => head.append(make('th', '', s)));
    const body = table.createTBody();
    // SVG の meet と画像の object-fit: contain をそろえ、余白や倍率にかかわらず同じ位置に描く。
    const overlay = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    overlay.setAttribute('class', 'highlight');
    overlay.setAttribute('viewBox', '0 0 ' + width + ' ' + height);
    overlay.setAttribute('aria-hidden', 'true');
    paper.append(overlay);
    function highlight(btn, font) {
      const show = btn.getAttribute('aria-pressed') !== 'true';
      all('button', table).forEach(b => b.setAttribute('aria-pressed', show && b === btn));
      overlay.replaceChildren();
      if (!show) return;
      for (const [x,y,w,h] of font.boxes) {
        const rect = document.createElementNS(overlay.namespaceURI, 'rect');
        for (const [k,v] of Object.entries({ x, y, width:w, height:h })) rect.setAttribute(k,v);
        overlay.append(rect);
      }
      if (!viewer.open) paper.scrollIntoView({block:'nearest'});
      else overlay.firstElementChild?.scrollIntoView({block:'nearest', inline:'nearest'});
    }
    for (const f of fonts) {
      const row = body.insertRow();
      row.insertCell().textContent = f.name;
      const btn = button(f.size + ' pt', '', () => highlight(btn, f));
      btn.setAttribute('aria-pressed', 'false');
      btn.setAttribute('aria-label', f.name + ' ' + f.size + ' pt の位置を表示');
      row.insertCell().append(btn);
      row.insertCell().textContent = f.chars.toLocaleString();
    }
    const box = make('div', 'font-box');
    box.append(make('p', 'muted', 'サイズを選ぶと、該当する文字の位置を示します。'), table,
      make('p', 'muted', 'サイズは 0.1 pt 単位。PPTX は PDF 変換後の値で、元の書体と異なる場合があります。'));
    return box;
  }

  function preview(c, n, compact = false) {
    const p = pageOf(c, n);
    if (!p) return make('div', 'preview missing', c.pages.length ? pname(n) + ' はありません' : '資料なし');
    const label = title(c) + ' ' + pname(n);
    const btn = button('', 'preview', () => openPage(c, p));
    btn.setAttribute('aria-label', label + ' を拡大');
    const img = make('img');
    img.alt = label;
    if (compact) img.loading = 'lazy';
    img.onerror = () => btn.replaceChildren(make('span', 'muted', '画像が見つかりません'));
    img.src = p.src;
    btn.append(img);
    if (compact) {
      const mark = make('span', 'mark', 'コメントあり');
      mark.dataset.mark = id(c, n);
      mark.hidden = !note(c, n);
      btn.append(mark);
    }
    return btn;
  }

  // 版の平均と混同しないよう、画像と同じ案件・版・回の記録だけを表示する。
  function runInfo(c, compact = false) {
    const line = make('div', 'run-info');
    line.title = '表示した回の記録です。「実行結果」の棒は集計対象の回の平均です。';
    if (c.pages.length) line.append(make('span', '', c.pages.length + 'ページ'));
    const run = runs.find(d => d.variant === c.variant && d.case === c.case && d.tag === c.tag);
    if (!run || c.status || !c.pages.length) return line;
    const add = (v, format) => {
      if (Number.isFinite(v)) line.append(make('span', '', format(v)));
    };
    add(run.wall_sec, v => Math.round(v).toLocaleString('ja-JP') + ' 秒');
    add(run.cost_usd, v => '$' + v.toFixed(2));
    if (!compact) {
      add(run.turns, v => v.toLocaleString('ja-JP') + ' ターン');
      add(run.output_tokens, v => '出力 ' + v.toLocaleString('ja-JP') + ' トークン');
    }
    return line;
  }

  function panel(c, index) {
    const box = make('article', 'panel');
    box.classList.toggle('latest', c.variant === variants[variants.length-1]);
    const head = make('div', 'panel-heading');
    const choice = select('比較する版 ' + (index+1), group.map(title), group.indexOf(c), i => {
      const other = pair.indexOf(group[i]);
      if (other >= 0) pair[other] = c;
      pair[index] = group[i];
      pageOverrides.clear();
      render();
      all('.panel-heading select')[index].focus();
    });
    choice.title = title(c);
    choice.disabled = group.length === 1;
    const n = pageOverrides.get(c) || number;
    const p = pageOf(c, n);
    const overall = button('資料全体', 'subtle', () => {
      const active = overall.getAttribute('aria-pressed') !== 'true' || !p;
      overall.setAttribute('aria-pressed', active);
      const field = editor(c, active ? null : n);
      input.replaceChildren(field);
      $('textarea', field).focus();
    }, 'message');
    overall.title = '資料全体へのコメント';
    overall.dataset.overall = id(c);
    overall.classList.toggle('marked', !!note(c));
    overall.setAttribute('aria-pressed', !p);
    overall.disabled = !c.pages.length;
    const input = make('div', 'input');
    head.append(choice, overall);
    const paper = preview(c, n);
    box.append(head, runInfo(c), paper);
    const info = make('div', 'info');
    if (pair.length > 1 && c.pages.length) {
      const page = select('この列だけ移動 ' + title(c), c.pages.map(x => pname(x.page)),
        c.pages.indexOf(p), i => {
          const chosen = c.pages[i].page;
          if (chosen === number) pageOverrides.delete(c);
          else pageOverrides.set(c, chosen);
          render();
          $('.info select', all('.panel')[index]).focus();
        });
      page.title = 'ページ構成が異なるとき、この列だけ移動';
      if (!p) {
        const missing = new Option(pname(n) + ' なし', '', true, true);
        missing.disabled = true;
        page.add(missing);
      }
      page.classList.toggle('changed', n !== number);
      info.append(page);
    }
    if (c.status) info.append(make('strong', 'warning', c.status));
    if (p) {
      const fonts = p.type?.fonts || [];
      const sizes = fonts.map(f => f.size);
      const chars = fonts.reduce((total, f) => total + f.chars, 0);
      const range = [...new Set([Math.min(...sizes), Math.max(...sizes)])].join(' – ');
      const text = sizes.length ? range + ' pt　' + chars.toLocaleString('ja-JP') + '字' : '文字情報なし';
      const summary = button(text, 'summary subtle', () => $('#type').click());
      summary.setAttribute('aria-pressed', inspect);
      summary.prepend(icon('type'));
      summary.title = 'PDF から抽出した文字のサイズと字数。空白や画像内の文字は含みません。';
      info.append(summary, button('拡大', 'subtle', () => openPage(c, p), 'expand'));
    }
    if (c.pages.length) input.append(editor(c, p?.page));
    box.append(info);
    if (inspect && p) box.append(typography(p, paper));
    box.append(input);
    return box;
  }

  function overview() {
    const grid = $('#overview');
    grid.replaceChildren();
    grid.style.setProperty('--cols', group.length);
    grid.append(make('div', 'corner', 'ページ'));
    group.forEach(c => {
      const h = make('div', 'column-title', title(c));
      h.append(runInfo(c, true));
      if (c.status || !c.pages.length) h.append(make('div', 'warning', [c.status, !c.pages.length && '資料なし'].filter(Boolean).join('・')));
      grid.append(h);
    });
    for (const n of numbers(group)) {
      const compare = button(pname(n), 'jump', () => {
        if (!pair.some(c => pageOf(c,n))) pair[pair.length-1] = group.find(c => pageOf(c,n));
        pageOverrides.clear();
        number = n;
        if (!pageOf(pair[side], n)) side = pair.findIndex(c => pageOf(c, n));
        switchView('compare');
        pageSelect.focus();
      });
      compare.title = 'このページを比較';
      grid.append(compare, ...group.map(c => preview(c, n, true)));
    }
  }

  // 拡大中も版・実行回・ページ番号でコメントを切り替える。
  let current, slide;
  const zoom = $('#zoom'), stage = $('.stage'), image = $('.stage img');
  function resize() {
    const paper = $('.paper', stage);
    // 画像に合わせて拡大する。スマートフォンでは上下の余白を拡大しない。
    const w = slide?.type?.width || image.naturalWidth;
    const h = slide?.type?.height || image.naturalHeight;
    if (!w || !h) return;
    const scale = Math.min(stage.clientWidth / w, stage.clientHeight / h) * zoom.value;
    paper.style.width = w * scale + 'px';
    paper.style.height = h * scale + 'px';
  }
  image.onload = resize;
  zoom.onchange = resize;
  new ResizeObserver(resize).observe(stage);
  function openPage(c, p) {
    current = c;
    slide = p;
    const index = c.pages.indexOf(p);
    $('#caption').textContent = c.case_name + '　' + pname(p.page);
    $('aside', viewer).scrollTop = 0;
    image.alt = title(c) + ' ' + pname(p.page);
    image.src = p.src;
    const choices = forCase(c.case).filter(col => pageOf(col, p.page));
    const version = $('#version');
    version.replaceChildren(...choices.map(col => new Option(title(col) + (col.status ? '（' + col.status + '）' : ''))));
    version.selectedIndex = choices.indexOf(c);
    version.onchange = () => {
      const col = choices[version.selectedIndex];
      openPage(col, pageOf(col, p.page));
    };
    $('#position').textContent = (index+1) + ' / ' + c.pages.length;
    $('#viewer [data-icon="prev"]').disabled = index === 0;
    $('#viewer [data-icon="next"]').disabled = index === c.pages.length-1;
    $('#editor').replaceChildren(editor(c, p.page));
    $('#inspection').replaceChildren(typography(p, $('.paper', stage)));
    if (!viewer.open) {
      zoom.value = '1';
      viewer.showModal();
    }
    resize();
    stage.scrollTo(0, 0);
  }
  function step(d) {
    const p = current.pages[current.pages.indexOf(slide) + d];
    if (!p) return;
    const typing = document.activeElement === $('#editor textarea');
    openPage(current, p);
    if (typing) $('#editor textarea').focus();
  }
  $('#viewer [data-icon="prev"]').onclick = () => step(-1);
  $('#viewer [data-icon="next"]').onclick = () => step(1);
  $('#viewer .close').onclick = () => viewer.close();
  viewer.onclose = () => { if (view === 'notes') renderNotes(); };
  viewer.onclick = e => { if (e.target === viewer) viewer.close(); };
  document.addEventListener('keydown', e => {
    if (e.isComposing || e.ctrlKey || e.metaKey || e.shiftKey || e.target.matches('select')) return;
    if (e.target === stage && zoom.value !== '1') return;
    if (!viewer.open && view !== 'compare') return;
    if (e.target.matches('textarea') && (!e.altKey || !viewer.open)) return;
    if (!['ArrowLeft','ArrowRight'].includes(e.key)) return;
    e.preventDefault();
    const d = e.key === 'ArrowRight' ? 1 : -1;
    if (viewer.open) step(d); else move(d);
  });

  // 書き出しは表示中の2列に限定しない。従来の feedback.json と同じ形式を保つ。
  function entries() {
    const out = [];
    for (const c of columns) {
      const {pages, status, ...meta} = c;
      const overall = note(c);
      const comments = pages.filter(p => note(c, p.page)).map(p => ({
        page: p.page, image: R.report_dir + '/' + p.src, comment: note(c, p.page)
      }));
      if (overall || comments.length) out.push({...meta, overall, pages: comments});
    }
    return out;
  }
  function renderNotes() {
    const list = $('#comments');
    list.replaceChildren();
    for (const c of columns) {
      function item(n) {
        const text = note(c, n);
        if (!text) return;
        const btn = button('', 'comment', () => {
          if (n) { openPage(c, pageOf(c,n)); return; }
          caseSelect.value = c.case;
          group = forCase(c.case);
          side = 0;
          pageOverrides.clear();
          pair = [c];
          if (group.length > 1) pair.push(group.find(col => col !== c));
          number = numbers(pair)[0] || 1;
          switchView('compare');
          $('.panel [data-overall]').click();
        });
        btn.append(make('strong', '', [c.case_name, title(c), n ? pname(n) : '資料全体'].join('　')), make('span', '', text), icon('next'));
        list.append(btn);
      }
      item(null);
      c.pages.forEach(p => item(p.page));
    }
    $('#clear').hidden = !list.childElementCount;
    if (!list.childElementCount) list.append(make('p', 'blank', '比較画面でページや資料全体にコメントを追加すると、ここでまとめて確認できます。'));
  }
  $('#clear').onclick = () => {
    if (!confirm('このレポートの全案件のコメントを削除します。元に戻せません。')) return;
    read();
    for (const c of columns) {
      delete notes.cols[id(c)];
      c.pages.forEach(p => delete notes.pages[id(c,p.page)]);
    }
    save();
  };
  function markdown() {
    const lines = ['# スライドのコメント（' + R.title + '）', '', '比較ページ: ' + R.report_dir + '/index.html', ''];
    for (const e of entries()) {
      lines.push('## ' + e.case_name + '（' + e.case + '） ' + title(e), '');
      if (e.run) lines.push('実行終了時刻　' + e.run, '');
      if (e.overall) lines.push('- 全体（' + e.sheets.join('、') + '）: ' + e.overall.replace(/\n/g, '\n  '));
      for (const p of e.pages) lines.push('- ' + pname(p.page) + '（' + p.image + '）: ' + p.comment.replace(/\n/g, '\n  '));
      lines.push('');
    }
    return lines.join('\n');
  }
  $('#copy').onclick = async () => {
    const md = markdown();
    try {
      await navigator.clipboard.writeText(md);
      $('#message').textContent = 'コメントを Markdown でコピーしました';
      setTimeout(() => { $('#message').textContent = ''; }, 3000);
    } catch {
      $('#fallback').hidden = false;
      const t = $('#fallback textarea');
      t.value = md;
      t.select();
    }
  };
  $('#fallback button').onclick = () => { $('#fallback').hidden = true; };
  $('#save').onclick = () => {
    const feedback = { title: R.title, report: R.report_dir + '/index.html', entries: entries() };
    const blob = new Blob([JSON.stringify(feedback, null, 1)], {type: 'application/json'});
    const a = make('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'feedback.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  read();
  changeCase();
  all('[data-view]').forEach(b => b.setAttribute('aria-pressed', b.dataset.view === view));
  sync();
})();
