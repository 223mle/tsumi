#!/usr/bin/env python3
"""スライド生成スキルの版を、架空案件で claude -p に走らせ、時間・費用・作った資料を記録する。

  python3 run.py <slide-compare.json> <版> <案件[,案件…]|all> [--tag r1] [--model …]

案件を複数渡すと並行して走らせる。結果は <runs>/<版>/<案件>-<回>/ に置く。
  metrics.json  時間・ターン・費用・トークン・スキルを読んだか・使った道具
  log.jsonl     claude -p の stream-json
<runs> は $SLIDE_COMPARE_RUNS か ~/.cache/deck-drafts/<設定の name>。同じ版・案件・回が既にあれば止まる（--force で消して走らせ直す）。
"""
import argparse
import datetime
import json
import os
import re
import shutil
import subprocess
import sys
import time
from concurrent.futures import ThreadPoolExecutor


NAME = re.compile(r'^[A-Za-z0-9][A-Za-z0-9.-]*$')  # 版・案件・回の名前。画像のファイル名を _ で区切るので _ は使わない


def check_name(kind, x):
    if not NAME.match(x):
        sys.exit('%sの名前に使えるのは英数字・ピリオド・ハイフンだけ（先頭は英数字）: %r' % (kind, x))
    return x


def load(path):
    path = os.path.abspath(path)
    cfg = json.load(open(path, encoding='utf-8'))
    cfg['_dir'] = os.path.dirname(path)
    for k in ('name', 'variants', 'place', 'fixtures', 'deck', 'cases'):
        if k not in cfg:
            sys.exit('設定に %s が無い: %s' % (k, path))
    if not all(isinstance(p, list) and len(p) == 2 and all(isinstance(x, str) for x in p) for p in cfg.get('rewrite', [])):
        sys.exit('設定の rewrite は [置き換える語, 置き換え後の語] の配列にする')
    if not isinstance(cfg['deck'], list) or not all(isinstance(x, str) for x in cfg['deck']):
        sys.exit('設定の deck は glob の文字列の配列にする（例 ["work/**/*.pptx"]）')
    check_name('設定の name', cfg['name'])
    for c in cfg['cases']:
        check_name('案件', c)
    cfg.setdefault('skill', skill_name(cfg))
    return cfg


def skill_name(cfg):
    """比べるスキルの名前。place の行き先の .claude/skills/<名前> から取る。"""
    for dst in cfg['place'].values():
        m = re.search(r'\.claude/skills/([^/]+)', dst)
        if m:
            return m.group(1)
    return None


def runs_dir(cfg):
    d = os.environ.get('SLIDE_COMPARE_RUNS') or os.path.join(os.path.expanduser('~/.cache/deck-drafts'), cfg['name'])
    return os.path.realpath(d)


def inside_project(path):
    """path の上に .git か CLAUDE.md があれば、その場所を返す。"""
    d = path
    while True:
        if os.path.exists(os.path.join(d, '.git')) or os.path.exists(os.path.join(d, 'CLAUDE.md')):
            return d
        up = os.path.dirname(d)
        if up == d:
            return None
        d = up


def rel(cfg, p):
    return os.path.normpath(os.path.join(cfg['_dir'], p))


def copy(src, dst):
    if os.path.isdir(src):
        shutil.copytree(src, dst, dirs_exist_ok=True)
    else:
        os.makedirs(os.path.dirname(dst), exist_ok=True)
        shutil.copy(src, dst)


def running(run):
    """run の .running に書いたプロセスがまだ動いていれば True。"""
    try:
        pid = int(open(os.path.join(run, '.running')).read())
        os.kill(pid, 0)
        return True
    except (OSError, ValueError):
        return False


def run_path(cfg, variant, case_id, tag):
    return os.path.join(runs_dir(cfg), variant, '%s_%s' % (case_id, tag))  # 名前に _ は使えないので区切りが一意


def prepare(cfg, variant, case_id, tag, force):
    case = cfg['cases'][case_id]
    var = os.path.join(rel(cfg, cfg['variants']), variant)
    if not os.path.isdir(var):
        sys.exit('版のフォルダが無い: %s' % var)
    run = run_path(cfg, variant, case_id, tag)
    if os.path.exists(run):
        if not force:
            sys.exit('既にある: %s（別の --tag にするか、--force で消して走らせ直す）' % run)
        if running(run):
            sys.exit('走っている途中なので消さない: %s' % run)
        shutil.rmtree(run)
    os.makedirs(run)
    open(os.path.join(run, '.running'), 'w').write(str(os.getpid()))
    for fx in case.get('fixtures', []):
        copy(rel(cfg, os.path.join(cfg['fixtures'], fx)), os.path.join(run, cfg.get('fixtures_to', '.')))
    for src, dst in cfg['place'].items():
        copy(os.path.join(var, src), os.path.join(run, dst))
    for src, dst in cfg.get('replace', {}).items():
        copy(rel(cfg, src), os.path.join(run, dst))
    for d in cfg.get('mkdir', []):
        os.makedirs(os.path.join(run, d), exist_ok=True)
    rewrite(cfg, run)
    return run, case


TEXT_EXT = ('.md', '.txt', '.json', '.html', '.py', '.yaml', '.yml', '.csv')


def rewrite(cfg, run):
    """版から写したテキストの中の語を、設定の rewrite の順に置き換える（実在の顧客名を架空の名前にするため）。版のフォルダは変えない。"""
    pairs = cfg.get('rewrite', [])
    if not pairs:
        return
    for dst in cfg['place'].values():
        root = os.path.join(run, dst)
        files = [root] if os.path.isfile(root) else [os.path.join(d, f) for d, _, fs in os.walk(root) for f in fs]
        for f in files:
            if not f.endswith(TEXT_EXT):
                continue
            t = open(f, encoding='utf-8').read()
            u = t
            for a, b in pairs:
                u = u.replace(a, b)
            if u != t:
                open(f, 'w', encoding='utf-8').write(u)


def summarize(log_path, skill):
    """結果の行と道具の回数と、比べるスキルを読んだか（Skill で呼ぶか SKILL.md を Read し、エラーにならなかった）。"""
    result, tools, hits, ok = {}, {}, set(), set()
    for line in open(log_path, encoding='utf-8'):
        try:
            ev = json.loads(line)
        except ValueError:
            continue
        if ev.get('type') == 'result':
            # 背景の作業で起こされて続きを走らせると、result が複数出る。ターンと使用量は足し、費用は累計の最後の値を使う
            if result:
                ev = dict(ev, num_turns=(result.get('num_turns') or 0) + (ev.get('num_turns') or 0),
                          usage={k: (result.get('usage', {}).get(k) or 0) + (ev.get('usage', {}).get(k) or 0)
                                 for k in set(result.get('usage', {})) | set(ev.get('usage', {}))
                                 if isinstance(ev.get('usage', {}).get(k, 0), (int, float))})
            result = ev
        msg = ev.get('message')
        content = msg.get('content') if isinstance(msg, dict) else None
        for c in content if isinstance(content, list) else []:
            if not isinstance(c, dict):
                continue
            if ev.get('type') == 'assistant' and c.get('type') == 'tool_use':
                tools[c['name']] = tools.get(c['name'], 0) + 1
                inp = c.get('input') or {}
                if skill and (c['name'] == 'Skill' and inp.get('skill') == skill
                              or c['name'] == 'Read' and str(inp.get('file_path', '')).replace(os.sep, '/').endswith(
                                  '.claude/skills/%s/SKILL.md' % skill)):
                    hits.add(c['id'])
            if ev.get('type') == 'user' and c.get('type') == 'tool_result' and not c.get('is_error'):
                ok.add(c.get('tool_use_id'))
    return result, tools, (bool(hits & ok) if skill else None)


def run_one(cfg, variant, case_id, tag, model, force):
    run, case = prepare(cfg, variant, case_id, tag, force)
    env = dict(os.environ)
    env.pop('SLIDE_COMPARE_RUNS', None)
    path = [rel(cfg, p) for p in cfg.get('path', [])]
    env['PATH'] = os.pathsep.join(path + [env['PATH']])
    cmd = ['claude', '-p', case['prompt'], '--model', model, '--output-format', 'stream-json', '--verbose',
           '--setting-sources', 'project', '--strict-mcp-config', '--permission-mode', 'bypassPermissions',
           '--no-session-persistence']
    if cfg.get('disallowed_tools'):
        cmd += ['--disallowedTools', cfg['disallowed_tools']]
    if cfg.get('note'):
        cmd += ['--append-system-prompt', cfg['note']]
    t0 = time.time()
    with open(os.path.join(run, 'log.jsonl'), 'w') as log:
        p = subprocess.run(cmd, cwd=run, env=env, stdout=log, stderr=subprocess.STDOUT)
    wall = time.time() - t0
    result, tools, skill_used = summarize(os.path.join(run, 'log.jsonl'), cfg.get('skill'))
    u = result.get('usage', {})
    m = {'variant': variant, 'case': case_id, 'tag': tag, 'model': model, 'exit': p.returncode,
         'finished_at': datetime.datetime.now().isoformat(timespec='seconds'),
         'wall_sec': round(wall), 'turns': result.get('num_turns'), 'cost_usd': result.get('total_cost_usd'),
         'output_tokens': u.get('output_tokens'), 'input_tokens': u.get('input_tokens'),
         'cache_read': u.get('cache_read_input_tokens'), 'cache_write': u.get('cache_creation_input_tokens'),
         'skill_used': skill_used, 'tools': tools}
    json.dump(m, open(os.path.join(run, 'metrics.json'), 'w'), ensure_ascii=False, indent=1)
    os.remove(os.path.join(run, '.running'))
    print(json.dumps(m, ensure_ascii=False), flush=True)
    return m


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('config')
    ap.add_argument('variant')
    ap.add_argument('cases', help='案件の id をカンマで区切る。all ですべて')
    ap.add_argument('--tag', default='r1')
    ap.add_argument('--model')
    ap.add_argument('--force', action='store_true', help='同じ版・案件・回があれば消して走らせ直す')
    a = ap.parse_args()
    cfg = load(a.config)
    check_name('版', a.variant)
    check_name('回', a.tag)
    ids = list(cfg['cases']) if a.cases == 'all' else list(dict.fromkeys(a.cases.split(',')))
    unknown = [c for c in ids if c not in cfg['cases']]
    if unknown:
        sys.exit('設定に無い案件: %s（あるのは %s）' % (', '.join(unknown), ', '.join(cfg['cases'])))
    proj = inside_project(runs_dir(cfg))
    if proj:
        sys.exit('走らせる場所 %s が %s の中にある。そこの CLAUDE.md を読み込むので、外に置く' % (runs_dir(cfg), proj))
    if not cfg.get('skill'):
        print('比べるスキルの名前が分からないので「スキルを読んだか」を判定しない。設定に "skill" を書く', file=sys.stderr)
    for c in ids:
        var = os.path.join(rel(cfg, cfg['variants']), a.variant)
        if not os.path.isdir(var):
            sys.exit('版のフォルダが無い: %s' % var)
        rp = run_path(cfg, a.variant, c, a.tag)
        if os.path.exists(rp) and not a.force:
            sys.exit('既にある: %s（別の --tag にするか、--force で消して走らせ直す）' % rp)
        if os.path.exists(rp) and running(rp):
            sys.exit('走っている途中なので消さない: %s' % rp)
    model = a.model or cfg.get('model', 'claude-opus-5-5')
    with ThreadPoolExecutor(len(ids)) as ex:
        ms = list(ex.map(lambda c: run_one(cfg, a.variant, c, a.tag, model, a.force), ids))
    return 0 if all(m['exit'] == 0 for m in ms) else 1


if __name__ == '__main__':
    sys.exit(main())
