#!/usr/bin/env python3
# /// script
# requires-python = ">=3.9"
# dependencies = ["pymupdf", "pillow"]
# ///
"""走らせた結果から、版ごとの資料を横に並べて見比べる HTML を作る。

  uv run report.py <slide-compare.json> [--out <フォルダ>] [--show v0:r1,v1:r1]

- 版と回を選んで同じページを比較。全ページの一覧、拡大、PDF の文字情報
- ページと資料全体へのコメントをブラウザーに保存し、Markdown / feedback.json で取り出す
- 時間・ターン・費用・出力トークンのグラフと全回の表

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
from pathlib import Path
from string import Template

import pymupdf
from PIL import Image, ImageDraw

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from typography import summarize_page  # noqa: E402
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
    with pymupdf.open(pdf) as d:
        render_pages(d, head)


def render_pages(d, head):
    per = COLS * 3
    pages = page_dir(head)
    shutil.rmtree(pages, ignore_errors=True)
    os.makedirs(pages)
    typography = {}
    for i, slide in enumerate(d):
        try:
            typography[i + 1] = summarize_page(slide)
        except Exception as ex:  # 文字を抽出できない資料も、画像は比較できるようにする
            print('%s p%d の文字情報を取得できない: %s' % (head, i + 1, ex), file=sys.stderr)
        z = PAGE_W / slide.rect.width
        slide.get_pixmap(matrix=pymupdf.Matrix(z, z)).save(os.path.join(pages, 'p%02d.png' % (i + 1)))
    Path(pages, 'typography.json').write_text(json.dumps(typography, ensure_ascii=False), encoding='utf-8')
    for start in range(0, len(d), per):
        idx = list(range(start, min(len(d), start + per)))
        rows = (len(idx) + COLS - 1) // COLS
        im = Image.new('RGB', (COLS * W, rows * H), 'white')
        dr = ImageDraw.Draw(im)
        for k, i in enumerate(idx):
            pix = d[i].get_pixmap(matrix=pymupdf.Matrix(2, 2))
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
        for d in json.loads(Path(arch).read_text(encoding='utf-8')):
            rows[(d['variant'], d['case'], d['tag'])] = d
    keep = ('variant', 'case', 'tag', 'finished_at', 'wall_sec', 'turns', 'cost_usd', 'output_tokens', 'skill_used', 'exit')
    for m in sorted(glob.glob(os.path.join(runs_dir(cfg), '*', '*', 'metrics.json'))):
        d = json.loads(Path(m).read_text(encoding='utf-8'))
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
    with open(arch, 'w', encoding='utf-8') as archive:
        json.dump([rows[k] for k in sorted(rows)], archive, ensure_ascii=False, indent=1)
    return rows


def images(out, v, case, tag):
    fs = sheet_files(os.path.join(out, 'img', '%s_%s_%s' % (v, case, tag)))
    return sorted((os.path.relpath(f, out) for f in fs), key=lambda p: int(p.rsplit('_', 1)[1].split('.')[0]))


def asset(name):
    return Path(ASSETS, name).read_text(encoding='utf-8')


def js_data(id_, obj):
    return '<script type="application/json" id="%s">%s</script>' % (id_, json.dumps(obj, ensure_ascii=False).replace('<', '\\u003c'))


def latest_tag(rows, v, case):
    """版と案件ごとに、最後に走らせた回（資料が無い回も含む）。"""
    cand = [d for (rv, rc, _), d in rows.items() if rv == v and rc == case]
    if not cand:
        return None
    return max(cand, key=lambda d: (d.get('finished_at') or '', natural(d['tag'])))['tag']


def natural(s):
    return [int(x) if x.isdigit() else x for x in re.split(r'(\d+)', s)]


def review_columns(cfg, rows, out, show):
    """表示順、ページ番号と実行時刻を保つ。未実行や資料なしでも列を詰めない。"""
    columns = []
    for case, details in cfg['cases'].items():
        seen = set()
        for variant, want in show:
            tag = want or latest_tag(rows, variant, case)
            if (variant, tag) in seen:
                continue
            seen.add((variant, tag))
            row = rows.get((variant, case, tag))
            col = dict(variant=variant, label=cfg.get('labels', {}).get(variant, ''), case=case,
                       case_name=details.get('name', case), tag=tag, run=(row or {}).get('finished_at') or '',
                       pages=[], sheets=[], status='')
            columns.append(col)
            if not row:
                col['status'] = '実行記録なし'
                continue
            if row.get('skill_used') is False:
                col['status'] = 'スキル未使用'
            elif row.get('exit'):
                col['status'] = '実行エラー'
            if row.get('deck') is False:
                continue
            col['sheets'] = [os.path.join(out, p) for p in images(out, variant, case, tag)]
            directory = Path(out, 'img', 'pages', '%s_%s_%s' % (variant, case, tag))
            path = directory / 'typography.json'
            info = json.loads(path.read_text(encoding='utf-8')) if path.exists() else {}
            for image in directory.glob('p*.png'):
                if image.stem[1:].isdigit():
                    n = int(image.stem[1:])
                    col['pages'].append(dict(page=n, src=image.relative_to(out).as_posix(), type=info.get(str(n))))
            col['pages'].sort(key=lambda p: p['page'])
    return columns


def page(cfg, rows, out, show):
    title = cfg.get('title', 'スライド生成レビュー')
    names = {c: data.get('name', c) for c, data in cfg['cases'].items()}
    variants = sorted({d['variant'] for d in rows.values() if d['case'] in names}, key=natural)
    used = [d for d in rows.values() if d.get('skill_used') is not False and d['case'] in names]
    charts = dict(variants=variants, labels=cfg.get('labels', {}), cases=list(names), names=names, runs=used)
    review = dict(title=title, report_dir=out, columns=review_columns(cfg, rows, out, show))
    records = []
    for v, case, tag in sorted(rows, key=lambda k: tuple(natural(x) for x in k)):
        d = rows[v, case, tag]
        values = [v, names.get(case, case), tag]
        for key, fmt in [('wall_sec', ',.0f'), ('turns', ',.0f'), ('cost_usd', ',.2f'), ('output_tokens', ',.0f')]:
            x = d.get(key)
            values.append(format(x, fmt) if isinstance(x, (int, float)) else '—')
        values.append({True: '使用', False: '未使用'}.get(d.get('skill_used'), '不明'))
        values.append('実行エラー' if d.get('exit') else {True: 'あり', False: 'なし'}.get(d.get('deck'), '不明'))
        records.append('<tr>' + ''.join('<td>%s</td>' % html.escape(x) for x in values) + '</tr>')
    return Template(asset('report.html')).substitute(
        title=html.escape(title), styles=asset('report.css') + asset('charts.css'),
        charts=js_data('chart-data', charts), review=js_data('review-data', review),
        count=len(used), records='\n'.join(records), chart_js=asset('chart.js'), review_js=asset('review.js'))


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
    variants = {d['variant'] for d in rows.values() if d['case'] in cfg['cases']}
    for x in (a.show.split(',') if a.show else sorted(variants, key=natural)):
        v, colon, tag = x.partition(':')
        if not NAME.match(v) or (colon and not NAME.match(tag)):
            sys.exit('--show は 版 か 版:回 をカンマで区切る（例 v0:r1,v1）: %r' % x)
        if not any(d['variant'] == v and (not tag or d['tag'] == tag) for d in rows.values()):
            print('--show の %s を走らせた記録が無い' % x, file=sys.stderr)
        show.append((v, tag or None))
    shutil.copyfile(Path(ASSETS, 'steps.jpg'), Path(out, 'img', 'steps.jpg'))
    html_text = page(cfg, rows, out, show)
    path = os.path.join(out, 'index.html')
    with open(path + '.tmp', 'w', encoding='utf-8') as f:
        f.write(html_text)
    os.replace(path + '.tmp', path)
    print(path)


if __name__ == '__main__':
    main()
