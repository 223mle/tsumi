#!/usr/bin/env python3
# /// script
# requires-python = ">=3.9"
# dependencies = ["pymupdf", "pillow"]
# ///
"""走らせた結果から、版ごとの資料を横に並べて見比べる HTML を作る。

  uv run report.py <slide-compare.json> [--out <フォルダ>] [--show v0:r1,v1:r1]

- グラフ: 時間・ターン・費用・出力トークンを、案件ごとに版の棒で並べる。棒は平均、点は1回ずつの値。ホバーで数値
- 表: 走らせた全部の時間・ターン・費用・出力トークン・スキルを読んだか
- 案件ごとに、--show の版と回を列に並べ、資料の各ページを2列の一覧画像で見せる
- 一覧画像のページをクリックすると、そのページを大きく開き、横にコメントを書ける。版の列ごとに全体へのコメントも書ける
- コメントはブラウザーに保存し、「FB をコピー」（Markdown）か「FB を書き出す」（feedback.json）で取り出す

<out>/metrics_archive.json と <out>/img/ に数字と画像を写しておくので、runs を消しても前の版を並べられる。
資料は設定の deck の glob で探す。PDF ならそのまま、PPTX なら soffice で PDF にする。
"""
import argparse
import glob
import html
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile

import fitz
from PIL import Image, ImageDraw

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from run import NAME, load, rel, runs_dir  # noqa: E402

COLS, W, H = 2, 960, 540
PAGE_W = 1600
ASSETS = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'assets')


def find_deck(cfg, run):
    for pat in cfg['deck']:
        hits = sorted(f for f in glob.glob(os.path.join(run, pat), recursive=True) if os.path.isfile(f))
        if hits:
            return hits[0]
    return None


def to_pdf(path, run):
    """PDF はそのまま。PPTX は soffice で <run>/_deck/ に PDF にする（前に作ったものが新しければ使い回す）。"""
    if path.lower().endswith('.pdf'):
        return path
    outdir = os.path.join(run, '_deck')
    pdf = os.path.join(outdir, os.path.splitext(os.path.basename(path))[0] + '.pdf')
    if os.path.exists(pdf) and os.path.getmtime(pdf) >= os.path.getmtime(path):
        return pdf
    soffice = shutil.which('soffice') or shutil.which('libreoffice')
    if not soffice:
        print('soffice が無いので PPTX を画像にできない: %s' % path, file=sys.stderr)
        return None
    os.makedirs(outdir, exist_ok=True)
    if os.path.exists(pdf):
        os.remove(pdf)  # 変換に失敗したとき、前の PDF を使わない
    p = subprocess.run([soffice, '--headless', '--convert-to', 'pdf', '--outdir', outdir, path], capture_output=True, text=True)
    if p.returncode or not os.path.exists(pdf):
        print('PPTX を PDF にできなかった: %s\n%s' % (path, (p.stderr or p.stdout).strip()), file=sys.stderr)
        return None
    return pdf


def sheets(pdf, head):
    """PDF を、ページ番号つきの一覧画像（2列×3行）と、1ページずつの画像にする。"""
    d = fitz.open(pdf)
    per = COLS * 3
    pages = page_dir(head)
    shutil.rmtree(pages, ignore_errors=True)
    os.makedirs(pages)
    for i in range(len(d)):
        z = PAGE_W / d[i].rect.width
        d[i].get_pixmap(matrix=fitz.Matrix(z, z)).save(os.path.join(pages, 'p%02d.png' % (i + 1)))
    for start in range(0, len(d), per):
        idx = list(range(start, min(len(d), start + per)))
        rows = (len(idx) + COLS - 1) // COLS
        im = Image.new('RGB', (COLS * W, rows * H), 'white')
        dr = ImageDraw.Draw(im)
        for k, i in enumerate(idx):
            pix = d[i].get_pixmap(matrix=fitz.Matrix(2, 2))
            pi = Image.frombytes('RGB', (pix.width, pix.height), pix.samples)
            pi.thumbnail((W - 8, H - 8), Image.LANCZOS)  # 縦横比を保つ（4:3 のページを横に伸ばさない）
            x, y = (k % COLS) * W, (k // COLS) * H
            im.paste(pi, (x + 4 + (W - 8 - pi.width) // 2, y + 4 + (H - 8 - pi.height) // 2))
            dr.rectangle([x + 4, y + 4, x + W - 4, y + H - 4], outline='gray')
            dr.text((x + 10, y + 10), 'p%02d' % (i + 1), fill='red')
        im.save('%s_%d.png' % (head, start // per + 1))


def page_dir(head):
    return os.path.join(os.path.dirname(head), 'pages', os.path.basename(head))


def crop_pages(head):
    """1ページずつの画像が無い前の版は、一覧画像から切り出す。空の枠は飛ばす。"""
    pages = page_dir(head)
    if os.path.isdir(pages):
        return
    os.makedirs(pages)
    for f in sorted(sheet_files(head), key=lambda p: int(p.rsplit('_', 1)[1].split('.')[0])):
        n = int(f.rsplit('_', 1)[1].split('.')[0])
        im = Image.open(f).convert('RGB')
        for k in range((im.height // H) * COLS):
            x, y = (k % COLS) * W, (k // COLS) * H
            cell = im.crop((x + 5, y + 5, x + W - 5, y + H - 5))
            if cell.convert('L').getextrema()[0] > 250:
                continue
            cell.save(os.path.join(pages, 'p%02d.png' % ((n - 1) * COLS * 3 + k + 1)))


def drop_images(head):
    for f in sheet_files(head):
        os.remove(f)
    shutil.rmtree(page_dir(head), ignore_errors=True)


def sheet_files(head):
    return glob.glob(head + '_[0-9]*.png')


def collect(cfg, out):
    rows = {}
    arch = os.path.join(out, 'metrics_archive.json')
    if os.path.exists(arch):
        for d in json.load(open(arch, encoding='utf-8')):
            rows[(d['variant'], d['case'], d['tag'])] = d
    keep = ('variant', 'case', 'tag', 'finished_at', 'wall_sec', 'turns', 'cost_usd', 'output_tokens', 'skill_used', 'exit')
    for m in sorted(glob.glob(os.path.join(runs_dir(cfg), '*', '*', 'metrics.json'))):
        d = json.load(open(m, encoding='utf-8'))
        key = (d['variant'], d['case'], d['tag'])
        if not all(NAME.match(x) for x in key):
            continue
        run = os.path.dirname(m)
        row = {k: d.get(k) for k in keep}
        head = os.path.join(out, 'img', '%s_%s_%s' % key)
        deck = find_deck(cfg, run)
        pdf = to_pdf(deck, run) if deck else None
        tmp = tempfile.mkdtemp(dir=os.path.join(out, 'img'))
        try:
            if not pdf:
                raise RuntimeError('資料が見つからない' if not deck else '資料を PDF にできない')
            tmp_head = os.path.join(tmp, os.path.basename(head))
            sheets(pdf, tmp_head)
            drop_images(head)  # 描けたときだけ前の画像と差し替える
            for f in sheet_files(tmp_head):
                os.replace(f, os.path.join(out, 'img', os.path.basename(f)))
            os.makedirs(os.path.dirname(page_dir(head)), exist_ok=True)
            os.replace(page_dir(tmp_head), page_dir(head))
            row['deck'] = True
        except Exception as ex:  # noqa: BLE001  1回の失敗で全体を止めない
            had = bool(sheet_files(head))
            drop_images(head)
            print('%s: %s%s' % (ex, run, '（前に作った画像は消した）' if had else ''), file=sys.stderr)  # 失敗した回に前の回の資料を見せない
            row['deck'] = False
        finally:
            shutil.rmtree(tmp, ignore_errors=True)
        rows[key] = row
    for d in glob.glob(os.path.join(runs_dir(cfg), '*', '*')):
        if not os.path.isdir(d) or os.path.exists(os.path.join(d, 'metrics.json')):
            continue
        v, (case, _, tag) = os.path.basename(os.path.dirname(d)), os.path.basename(d).partition('_')
        if (v, case, tag) in rows:  # 走らせ直しの途中か、途中で止まった回。前の回の数字と画像は見せない
            del rows[(v, case, tag)]
            drop_images(os.path.join(out, 'img', '%s_%s_%s' % (v, case, tag)))
            print('走っている途中か、途中で止まった回なので外した: %s' % d, file=sys.stderr)
    for v, case, tag in rows:
        head = os.path.join(out, 'img', '%s_%s_%s' % (v, case, tag))
        if sheet_files(head):
            crop_pages(head)
    json.dump(sorted(rows.values(), key=lambda d: (d['variant'], d['case'], d['tag'])),
              open(arch, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    return rows


def images(out, v, case, tag):
    fs = sheet_files(os.path.join(out, 'img', '%s_%s_%s' % (v, case, tag)))
    return sorted((os.path.relpath(f, out) for f in fs), key=lambda p: int(p.rsplit('_', 1)[1].split('.')[0]))


def asset(name):
    return open(os.path.join(ASSETS, name), encoding='utf-8').read()


def js_data(id_, obj):
    return '<script type="application/json" id="%s">%s</script>' % (id_, json.dumps(obj, ensure_ascii=False).replace('</', '<\\/'))


def latest_tag(rows, v, case):
    """版と案件ごとに、最後に走らせた回（資料が無い回も含む）。"""
    cand = [d for (rv, rc, _), d in rows.items() if rv == v and rc == case]
    if not cand:
        return None
    return max(cand, key=lambda d: (d.get('finished_at') or '', natural(d['tag'])))['tag']


def natural(s):
    return [int(x) if x.isdigit() else x for x in re.split(r'(\d+)', s)]


def page(cfg, rows, out, show):
    cases = cfg['cases']
    names = {c: cases[c].get('name', c) for c in cases}
    labels = cfg.get('labels', {})
    order = list(cases)
    e = html.escape
    used = [d for d in rows.values() if d.get('skill_used') is not False and d['case'] in cases]
    variants = sorted({d['variant'] for d in rows.values()}, key=natural)
    h = ['<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>%s</title><style>%s</style>' % (e(cfg.get('title', 'スライド生成の比較')), asset('report.css')),
         '<h1>%s</h1>' % e(cfg.get('title', 'スライド生成の比較')),
         '<p class="lede">%s</p>' % e('、'.join('%s＝%s' % (v, labels[v]) for v in variants if v in labels) + '。')
         if any(v in labels for v in variants) else '',
         '<h2>時間と費用</h2>'
         '<p class="note">最新の版を青、最初の版を濃紺、間の版を灰色で示す。見出しは、最初と最新の版がそろう案件の合計で比べた差。'
         '棒にカーソルを当てると、回ごとの値が出る。</p>'
         '<div class="legend" id="legend"></div><div class="charts" id="charts"></div>'
         '<p class="source">出所: claude -p の実行記録 %d 回（スキルを読まなかった回は除く）</p>' % len(used),
         '<details><summary>表で見る</summary>',
         '<table><tr><th>版</th><th>資料</th><th>回</th><th>時間（秒）</th><th>ターン</th><th>費用（$）</th>'
         '<th>出力トークン</th><th>スキル</th><th>資料</th></tr>']
    num = lambda x, f: (f % x) if isinstance(x, (int, float)) else '-'
    for d in sorted(rows.values(), key=lambda d: (d['variant'], order.index(d['case']) if d['case'] in order else 99, d['tag'])):
        h.append('<tr><td>%s</td><td>%s</td><td>%s</td><td>%s</td><td>%s</td><td>%s</td><td>%s</td><td>%s</td><td>%s</td></tr>' % (
            e(d['variant']), e(names.get(d['case'], d['case'])), e(d['tag']), num(d.get('wall_sec'), '%d'),
            num(d.get('turns'), '%d'), num(d.get('cost_usd'), '%.2f'), num(d.get('output_tokens'), '%d'),
            {True: '読んだ', False: '<b>読まない</b>'}.get(d.get('skill_used'), '-'),
            {True: 'できた', False: '<b>なし</b>'}.get(d.get('deck'), '-')))
    h.append('</table></details>')
    data = {'variants': variants, 'labels': labels, 'cases': order, 'names': names, 'runs': used}
    h.append(js_data('chart-data', data))
    h.append('<h2>スライド</h2><p>一覧画像のページをクリックすると、そのページが大きく開き、横にコメントを書ける'
             '（← → でページを移る。入力中は Alt+← →。Esc で閉じる）。各列の上の欄には、その版の資料全体へのコメントを書く。'
             'コメントはこのブラウザーに保存される。上の「FB をコピー」で Markdown を、「FB を書き出す」で feedback.json を取り出し、Claude に渡す。</p>'
             '<div id="fbbar"><span class="count"></span><button class="copy primary">FB をコピー</button>'
             '<button class="save">FB を書き出す</button><button class="clear">FB を消す</button>'
             '<span class="msg"></span><textarea hidden readonly></textarea></div>')
    colmeta = {}
    role = lambda v: '' if not variants else 'focus' if v == variants[-1] else 'base' if v == variants[0] else ''
    for case in order:
        h.append('<h3>%s</h3><div class="row">' % e(names[case]))
        for v, want in show:
            tag = want or latest_tag(rows, v, case)
            if not tag:
                h.append('<div class="col"><h4 class="%s">%s（%s）</h4><p class="none">資料なし</p></div>' % (
                    role(v), e(v), e(labels.get(v, v))))
                continue
            key = '%s|%s|%s' % (v, case, tag)
            colmeta[key] = {'variant': v, 'label': labels.get(v, ''), 'case': case, 'case_name': names[case], 'tag': tag}
            imgs = images(out, v, case, tag)
            pdir = os.path.join(out, 'img', 'pages', '%s_%s_%s' % (v, case, tag))
            pages = sorted(({'page': int(os.path.basename(f)[1:-4]), 'src': os.path.relpath(f, out)}
                            for f in glob.glob(os.path.join(pdir, 'p*.png'))), key=lambda x: x['page'])
            colmeta[key]['run'] = (rows.get((v, case, tag)) or {}).get('finished_at') or ''
            colmeta[key]['sheets'] = [os.path.join(out, p) for p in imgs]
            body = ''
            for p in imgs:
                n = int(p.rsplit('_', 1)[1].split('.')[0])
                rows_n = Image.open(os.path.join(out, p)).height // H
                body += ('<div class="sheet"><img src="%s" alt="%s %s の一覧 %d（Enter で最初のページを開く）" tabindex="0" '
                         'data-start="%d" data-rows="%d"></div>') % (e(p), e(v), e(names[case]), n, (n - 1) * COLS * 3 + 1, rows_n)
            h.append('<div class="col" data-key="%s" data-pages="%s"><h4 class="%s">%s（%s・%s）</h4>'
                     '<textarea class="colfb" placeholder="この版の資料全体へのコメント"></textarea><ul class="fblist"></ul>%s</div>' % (
                         e(key), e(json.dumps(pages)), role(v), e(v), e(labels.get(v, v)), e(tag), body or '<p class="none">資料なし</p>'))
        h.append('</div>')
    h.append(js_data('review-data', {'title': cfg.get('title', 'スライド生成の比較'), 'report_dir': out, 'cols': colmeta}))
    h.append('<div id="tip" role="tooltip"></div>'
             '<div id="lb"><div class="stage"><img alt=""></div><div class="side"><div class="cap"></div>'
             '<textarea placeholder="このページへのコメント"></textarea>'
             '<div class="nav"><button class="prev">← 前</button><button class="next">次 →</button><button class="close">閉じる</button></div>'
             '<div class="hint">入力は自動で保存される。入力中のページ移動は Alt+← →</div></div></div>')
    h.append('<script>%s</script><script>%s</script>' % (asset('chart.js'), asset('review.js')))
    return '\n'.join(h)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('config')
    ap.add_argument('--out', help='既定は設定の report（無ければ設定のフォルダの report）')
    ap.add_argument('--show', help='列に並べる版と回。例 v0:r1,v1。回を省くと案件ごとに最後に走らせた回。既定は全部の版')
    a = ap.parse_args()
    cfg = load(a.config)
    out = os.path.abspath(a.out) if a.out else rel(cfg, cfg.get('report', 'report'))
    os.makedirs(os.path.join(out, 'img'), exist_ok=True)
    rows = collect(cfg, out)
    show = []
    for x in (a.show.split(',') if a.show else sorted({d['variant'] for d in rows.values()})):
        v, colon, tag = x.partition(':')
        if not NAME.match(v) or (colon and not NAME.match(tag)):
            sys.exit('--show は 版 か 版:回 をカンマで区切る（例 v0:r1,v1）: %r' % x)
        if not any(d['variant'] == v and (not tag or d['tag'] == tag) for d in rows.values()):
            print('--show の %s を走らせた記録が無い' % x, file=sys.stderr)
        show.append((v, tag or None))
    html_text = page(cfg, rows, out, show)
    path = os.path.join(out, 'index.html')
    with open(path + '.tmp', 'w', encoding='utf-8') as f:
        f.write(html_text)
    os.replace(path + '.tmp', path)
    print(path)


if __name__ == '__main__':
    main()
