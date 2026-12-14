# tsumi 設計

更新 2026-11-17（JST）。

ラベルの意味は次の通り。

- measured は、ファイルや投稿を読んで確かめたこと。
- inferred は、読んだものから推したこと。
- guess は、確かめていない予想。

## 0. 決まったこと

- プラグイン名は `tsumi`。ルーターは `tsumi-mode`。
- リポジトリは GitHub の private リポジトリ `223mle/tsumi`。
- pstack を前提にして、足りない分だけ足す。dyl-stack と同じ考え方。
- **主役は Daiki のエージェント開発の考え方と tips をスキルにすること**（2026-10-18 の Daiki の指摘で決まった）。pstack の汎用スキルへの上書き（overlay）は脇役にした。
- `agent-design-review` と `unslop`（移したときの名前は `clear-japanese`）の正本は tsumi にする。223mle/skills と、個人のスキルフォルダ（`~/.claude/skills`、`~/.codex/skills`）からは消す（2026-10-18 の Daiki の決定）。
- tsumi-mode はコマンド専用（`disable-model-invocation: true`）にし、子スキルは description で自動に発動させる（同日の Daiki の決定。4.4）。
- pstack の `unslop` と `technical-writing` は使わない。Daiki は英語の文章を書かないため（unslop は同日、technical-writing は 2026-10-22 の Daiki の決定）。pstack がこの2つを呼ぶ箇所（Non-negotiables とプレイブック）では、人が読む日本語の文書なら tsumi の `unslop` を使い、コミットメッセージとチャットの返信にはどれも使わない。
- 日本語の文書の起草と清書は、すべて tsumi の `unslop` に集める（2026-10-22 の Daiki の決定。4.2）。清書だけを扱っていた `clear-japanese` を `unslop` に改名し、起草の手順と、pstack の `technical-writing` の考え方のうち日本語に当てはまるものを足した。
- マージした変更は、Claude Code の SessionStart フックが `scripts/sync-installs` を呼んで、`~/tsumi` と Cursor 用の clone に取り込む。手で `git pull` しない（同日の Daiki の決定）。
- tsumi を使う環境は Cursor と Claude Code の2つ（同日の Daiki の決定）。本体は `~/tsumi` の main にする。Claude Code は `~/.claude/skills/tsumi` のシンボリックリンクから読み、Cursor は `~/.cursor/plugins/local/tsumi` の clone から読む。tsumi を直すときは `~/tsumi` から worktree を切り、PR を出す。
- 優先順位は次の4段。tsumi の背骨にする。
  1. 環境と道具で間違いを起こせなくする（部品から選ばせる、JSON スキーマで縛る、テンプレートで値を固定する）。
  2. 自動チェックと回帰評価（スキルを変えるたびに、変更に見合った数のお題を回す）。
  3. 仕組みにできない判断だけをプロンプトに最小限書く。同じ修正が2回出たら1か2へ移す。
  4. 人のレビューは最後で、怪しいものだけ。修正はログに残す。
- 作業は評価から始める（2026-10-23 の Daiki の決定。4.5）。作る・直す・変える作業すべてで、先に合格の定義（A）を書き、次に実物を動かして証拠を取る仕組み（B）を用意する。4段とは軸が違う。4段は修正を置く場所の順番で、こちらは作業の順番である。
- tsumi は、トップの実践と、Daiki とエージェントの対話の記録から育てる（同日の Daiki の決定。4.6）。当面は poteto の投稿と pstack を起点にし、今後もトップのブログやスキルから取り込む。
- 対話の記録が tsumi に入る入口は `tsumi-reflect` だけにする（同日の Daiki の決定。4.6）。材料は reflect をしたスレッドだけで、複数のスレッドをまとめて読み直すことはしない。
- やりたいことのメモや書きかけのプロンプトを、Claude Opus 5.5 のエージェントに貼る依頼文にする作業は `prompt-polish` に集める（2026-11-17 の Daiki の決定。4.7）。
- スライド生成スキルの版を、出来た資料を並べて比べる作業は `slide-skill-compare` に集める（2026-12-14 の Daiki の決定。4.8）。

## 1. 読んだもの

- pstack v0.15.25（`/workspace/plugins/pstack/`）。構造の要約は前の版の DESIGN.md 1章（measured）。
- dyl-stack（`cursor/plugins` の `dyl-stack/`、最新コミット fae2c6e、2026-09-30 09:58 JST）。`dyl-mode/SKILL.md`、`references/requirements.md`、`playbooks/opening-a-pr.md`、`agents/dyl-agent.md`、README を GitHub の raw から読んだ（measured）。
- 223mle/skills（public、最新コミット 43e6320、2026-10-18 00:06 JST）。7スキルの SKILL.md と、clear-japanese と agent-design-review の参照ファイルを全部読んだ（measured）。
- Agent Skills の公式ドキュメント3ページ。要点は `docs/skill-authoring.md`（measured）。
- pstack v0.15.25 の `technical-writing` と `unslop` の SKILL.md を全部読んだ（measured、2026-10-22）。
- Felix Rieseberg の記事、Thariq Shihipar の記事2本、Anthropic の公式ドキュメント2ページ（Prompting best practices と Prompting Claude Opus 5.5）。要点は `skills/prompt-polish/references/` の3ファイルにあり、URL は各ファイルの末尾に書いた（measured、2026-11-17。サブエージェントが取得した要約を読んだもので、原文の全文は確かめていない）。
- poteto の投稿 2111133080526495985。原文と図は box の `/workspace/dstack/research/` にある。図は poteto の著作物なので、このリポジトリには入れていない。

## 2. pstack の構造（要点、measured）

- `.cursor-plugin/plugin.json` に `skills: "./skills/"` と `agents: "./agents/"` を書く。
- ルーター `poteto-mode` は、状況ごとに呼ぶスキルの一覧（Non-negotiables）と、principle とプレイブックの索引だけを持つ。
- プレイブック23本はスキルではなく、`poteto-mode/playbooks/` の参照ファイル。合ったものの手順を todo の先頭にそのまま写させる。
- principle 24本は9〜34行の短い leaf スキル。返信で、使った principle と変わった選択を名指しさせる。
- 54スキル中53本が `disable-model-invocation: true`。スラッシュ専用でスキル一覧に出ない。

## 3. dyl-stack の上乗せのしかた（measured）

- スキルは5本だけ。`dyl-mode`、`dyl-ready-pr`、`dyl-review`、`build-figma`、`principle-the-algorithm`。
- `dyl-mode` は自分を「Thin router over pstack's `poteto-mode`」と書く。共有の principle とプレイブックは pstack から読ませ、内容を写さない。
- **gate。** `dyl-mode` の中に Dylan 固有の規則を「Dylan gates」として並べ、pstack と食い違ったら gate が勝つと書く。例は「返信の既定の声は `/bro`」。pstack の Writing the reply と `unslop` は残したまま、gate で上書きしている。
- **同名プレイブックの上書き。** `dyl-mode/playbooks/` に pstack と同じ名前のファイル（`bug-fix.md`、`feature.md`、`opening-a-pr.md`）を置く。中身は「pstack 版を先に読め。そのあとこの gate を当てる。食い違ったらこちらが勝つ」。pstack の本体は変えない。
- **前提の確認。** `references/requirements.md` に、pstack が入っているかの見分け方（スキル一覧に `setup-pstack` があるか）と、一覧に出ない pstack のスキルのパス（`<setup-pstack のディレクトリ>/../<名前>/SKILL.md`）を書く。なければ止めて `/add-plugin` を案内する。
- **サブエージェント。** `dyl-agent` は「dyl-mode を読み、次に pstack の poteto-mode を読む」とだけ書く。
- pstack のスキルの別名（`dyl-unslop` のようなもの）は作っていない。

## 4. スキルの構成

| スキル | 役割 | 出どころ | 自動で読まれるか |
|---|---|---|---|
| `tsumi-mode` | 全スキルの入口となるルーター。pstack の poteto-mode を読ませ、Non-negotiables で状況ごとに tsumi と pstack のスキルを割り当てる。4段の順番と規則を足す | 新規 | 読まれない。`/tsumi-mode`（Claude Code では `/tsumi:tsumi-mode`）で呼んだときだけ |
| `agent-design-review` | エージェントやスキルの設計と改善。4段の中身（呼び出し側からの道具設計、モデルと道具の契約、再発した修正の追い方） | 223mle/skills から移した | 読まれる |
| `unslop` | 日本語の文書の起草と清書。pstack の `technical-writing` と `unslop` の代わり | 223mle/skills から移した `clear-japanese` を改名して広げた | 読まれる |
| `tsumi-reflect` | pstack の `reflect` に tsumi の追加分を当てる。対話の記録が tsumi に入る唯一の入口 | 新規。`overlays/reflect.md` の中身を移した | 読まれる |
| `prompt-polish` | やりたいことのメモや書きかけのプロンプトを、Claude Opus 5.5 のエージェントに貼る日本語の依頼文にする | 新規。記事2本と公式ドキュメントの要点を参照ファイルにした | 読まれる |
| `slide-skill-compare` | スライド生成スキルの版を同じ架空案件で `claude -p` に走らせ、時間・費用と、版ごとの全ページを横に並べた比較の HTML を作る | 新規。業務のスライド生成スキルを直したときに作った比較の道具を、設定ファイルで案件と並びを差し替えられる形にした | 読まれる |

### 4.0 tsumi-mode をルーターにした理由

Daiki の要望（2026-10-18）は「`/tsumi-mode <依頼>` で、ここで定義した全てのスキルを使う」こと。poteto-mode と同じ形にした（measured、poteto-mode の SKILL.md）。

- Non-negotiables に「状況 → 必ず読むスキル」を並べた。pstack の Non-negotiables に足す形で、食い違ったら tsumi が勝つ。
- 子スキルは `../<name>/SKILL.md` の相対パスで指す。poteto-mode と同じ書き方。
- tsumi-mode 自身はコマンド専用にした。子スキルは `disable-model-invocation` を付けず、単独でも発動する。pstack は子スキルもスラッシュ専用にしているが、tsumi の子スキルは description で発動させたい（4.4）。
- tsumi に新しいスキルを足したら、Non-negotiables に1行足す。`scripts/check-skills` は、tsumi-mode の本文に `../<name>/SKILL.md` がないスキルを見つけるとエラーにする。書き忘れを仕組みで止める（4段の2段目）。

### 4.0.1 呼び出し形式

- Cursor では、スキルを `/skill-name` で呼ぶ（measured、cursor.com/docs/skills と cursor.com/docs/plugins）。
- Claude Code では、プラグインのスキル名に `tsumi:` が付く。`claude -p` の起動イベントにあるスキル一覧に、`tsumi:tsumi-mode`、`tsumi:agent-design-review`、`tsumi:clear-japanese` が出た（measured、2026-10-18、Claude Code 2.1.283）。2026-10-22 に改名したので、今は `tsumi:unslop` になる。
- 同じ名前のスキルが個人のスキルフォルダにもあると、Claude Code では `clear-japanese` と `tsumi:clear-japanese` の両方が見えた（measured、同日）。そのため、個人のコピーは消す（0章）。

### 4.1 Daiki の考えの出どころ

tsumi に書いた Daiki の考えは、次から取った（measured）。

- 4段の順番。Daiki がこの作業の指示で示したものと、`agent-design-review` の Improvement order。
- 呼び出し側から道具を設計する、モデルの入力と道具の持ち分を表で決める。`agent-design-review` の「Design the tool from its caller」。
- 再発した修正を「失敗の証拠 → 防ぐ境界 → 強制する資源 → 確かめるお題 → 残る判断」で追う。`agent-design-review` の「Choose and validate a change」。
- 新しいチェックは、過去の実際の失敗で落ちることを示してから入れる。同じ出典。
- 評価では成功基準を実行するエージェントに見せず、成果物と観察した行動で判定する。同じ出典。
- 評価から始める。2026-10-23 の Daiki との対話（4.5）。

読める資料がなかったものは、tsumi-mode の「Not yet written down」に TODO(Daiki) として残した。評価の合否基準と試行回数、人に回す出力の目印、FDE の顧客案件との対応、役割ごとのモデル選び。推測で埋めていない。

223mle/skills の `plan-delegate`、`fresh-review`、`spec-first`、`field-guide`、`context-economy` は移していない。中身が pstack の委譲、レビュー、仕様の規則と重なる（inferred）。どちらを使うかは未決事項に残す。

### 4.2 日本語の文書を unslop に集めた理由

日本語の文書の起草と清書は、`unslop` だけが扱う。初めは pstack の `/unslop` への overlay に日本語の規則（J1〜J13、自作）を置き、次に 223mle/skills から移した `clear-japanese` を独立したスキルにした。2026-10-22 に Daiki の要望で、`clear-japanese` を `unslop` に改名し、起草も扱うように広げた。

`clear-japanese` を独立させた理由は今も変わらない。

1. description で発動させるため。overlay は tsumi-mode が動いているときにしか読まれない。独立したスキルなら、「日本語を直して」のような依頼だけで読まれる（ドキュメントの仕組みから inferred）。
2. Daiki がすでに使っている description の言葉を使える。「日本語を直して」「AIっぽさを消して」のように、ユーザーが実際に言う言葉が入っている（measured）。
3. 正本は tsumi（0章）。本文と参照7本は 223mle/skills から写した。

#### 前の版で起きていたこと

文書の執筆で、`clear-japanese` と pstack の `technical-writing` がぶつかっていた（2026-10-22 の Daiki の指摘。pstack v0.15.25 と tsumi 926297d を読んだ、measured）。

- pstack の poteto-mode は、Docs・README・PR 説明・コミット文を `technical-writing` に回す。`technical-writing` は、触れた文書すべてに pstack の `unslop` を当てさせる。
- tsumi-mode は、日本語の文書に `clear-japanese` と `technical-writing` の両方を読ませていた。`technical-writing` の英語の規則は overlay で英語の文書に限っていたが、文書の種類の決め方は `technical-writing` にしかなかった。
- `clear-japanese` の description は「清書する」だったので、メモから文書を書く依頼では読まれにくかった。旧版の評価の結果は12章にある。

#### 決めたこと（2026-10-22 の Daiki の決定）

1. 集約は、`/tsumi-mode` の振り分けと、description による自動の発動で行う。`/poteto-mode` を直接使う場面は、仕組みでは変えない。
2. 名前は `unslop` にする。前の版では「pstack の英語向けスキルと紛れる」として避けた名前だが、短さを取った。
3. 対象は日本語の文書だけにする。英語の文書が要るときは、`/technical-writing` を手で呼ぶ。
4. コミットメッセージは対象に含めない。`~/.claude/CLAUDE.md` の規則と同じ。チャットの返信にも使わない（2026-10-18 の決定のまま）。
5. 見出しに要点を書くのは、決まったテンプレートがない文書を起草するときだけにする。清書と、ADR・PR 説明・社内の書式では、今の見出しを残す。
6. `/poteto-mode` で tsumi の `unslop` が読まれるようになる動きは受け入れる。返信には当てないよう、description に書く。
7. Codex でも、`~/.agents/skills/unslop` を tsumi のものに替える。

#### technical-writing から取り込んだもの

日本語にも当てはまる考え方だけを、日本語の例に置き換えて取り込んだ。英語の文は写していない。

- 3つの原則。働かない語を削る、普段使う語を選ぶ、規則に従うと文が悪くなるなら別の直し方をする。
- 文書の種類を先に1つ決める（Diátaxis の4分類）。`references/doc-types.md` に置いた。
- コードの名前をそのまま書く。比喩の名詞で飾らない。
- 手順は1つの番号に1つの操作を書き、条件はかかる操作の前に置く。
- 一般論ではなく、この文書の対象に起きることを書く。
- 日本語に置き換えられる Global English の規則。「だけ」の位置、名詞の連続、「A/B」、リンクの文字列。
- 起草では見出しに要点を書き、リストの前に完全な文を置く。
- PR 説明にログや表を貼らず、リンクする。

英語でしか意味がない規則は取り込んでいない。"you" での呼びかけ、冠詞、serial comma、文の語数の目安、-ing、em dash とセミコロン、sentence case である。

#### 名前を unslop にして起きること

- Claude Code では、モデルから呼べるのは `tsumi:unslop` だけで、pstack の `unslop` は `disable-model-invocation` のため一覧に出ない。`/poteto-mode` を直接使っても、poteto-mode の「unslop を当てる」で tsumi の `unslop` が読まれる見込みが高い（inferred）。実際に読まれたものは12章にある。
- Codex は `~/.agents/skills/<名前>` からスキルを読むので、同じ名前のスキルは1つしか置けない。`scripts/install-codex-sync` は、pstack の `unslop` を指すリンクだけは置き換えてよいとし、`clear-japanese` のリンクを消す。
- Cursor で tsumi と pstack の両方が `unslop` を持つときの動きは、ドキュメントに書かれていない（measured、cursor.com/docs/skills、2026-10-22）。確かめていない。
- 評価で pstack の `unslop` を読まないことを確かめる検査は、glob を `*/pstack/*/unslop/SKILL.md` にして、パスで分ける。

### 4.3 description の言語

- `agent-design-review` は英語で書き、末尾に「日本語トリガー - 」で日本語の言い回しを並べた。223mle/skills の6スキルと同じ形（measured）。
- `tsumi-mode` の description はモデルに見えず、`/` メニューに出るだけなので、英語で役割と呼び方だけを書いた。
- `unslop` は全文日本語。`clear-japanese` のときのまま。
- スキル本文も 223mle/skills に合わせた。`unslop` は日本語、それ以外は英語。223mle/skills の README は英語にする理由を「トークン効率と小型モデルでの追従性のため」と書いている（measured）。
- `prompt-polish` は description も本文も日本語にした。出力する依頼文が日本語で、発動させたい言い回し（「プロンプトをブラッシュアップして」）も日本語だからである。`html-explainer` も同じ理由で日本語になっている。

### 4.4 tsumi-mode だけをコマンド専用にした理由

`disable-model-invocation: true` を付けたスキルは、description がモデルのコンテキストに入らず、`/スキル名` で呼んだときだけ読まれる（measured、Claude Code と Cursor のドキュメント）。

前の版では、description をトリガーとして働かせるため、全スキルから外した（corrections.tsv の2行目）。2026-10-18 に、tsumi-mode にだけ付け直した。

- tsumi-mode は、作業全体のやり方を切り替え、pstack の poteto-mode を全部読ませる重いスキル。入るかどうかを description というモデルの判断に任せると、プロンプトの段（3段目）で発動を決めることになる。コマンドなら確実に入るので、道具の段（1段目）で決まる。pstack が poteto-mode をコマンド専用にしているのも同じ形。
- 子スキルは、いつ必要になるかをユーザーが予想できない。そこで description で発動させ、トリガーお題（2段目）で見張る。tsumi-mode が動いているあいだは、ルーターがパスで読ませるので、発動のぶれは関係しない。
- 子スキルの description が Claude Code で働くことは、外す前の評価で確かめた（12章）。
- この分け方は `scripts/check-skills` が強制する。tsumi-mode に `disable-model-invocation: true` がない場合と、子スキルに付いている場合をエラーにする。そのため、tsumi-mode が発動するかどうかのお題はやめた。振り分けのお題は残す。コマンドで入ったあと、どの子スキルを読むかはモデルの判断だからである。

コマンドで呼んでも、会話が進むと tsumi-mode の効き目は薄れる。pstack の poteto-help も、Enter で付けたスキルは会話が進むと薄れると書いている（measured）。Cursor では Custom Mode で毎ターン読み込める。Claude Code には同じ仕組みがないので、毎ターン短い注意書きを差し込む hook を別の PR で検討する。

### 4.5 評価から始める理由

Daiki の考えは、「最初に評価を作って正しい方向を決めることは、どのエージェントにも要る」というもの。pstack の Eval プレイブックも、回す前に成功の条件と採点基準を書かせる（measured）。2026-10-23 に、次のことを Daiki と決めた。

- 評価を2つに分け、A を先に書く。A は合格の定義（実際の入力と、合格になる出力の組）、B は実物を動かして証拠を取る仕組み。A がなければ目指す方向が決まらず、B がなければ A は誰も回さない文書になる。
- 定量か定性かは、A と B の違いではなく、判定のしかた（コード、別のモデル、人）の違いとして扱う。スライドのはみ出しは定量的な検査だが、描画した画像（B）がないと判定できない。
- 作る・直す・変える作業すべてに当てる。直す作業では、新しいチェックが過去の失敗で落ちると示す規則が、すでに同じ役割を果たしている。
- New agent プレイブックでは、タスクの流れと A を一緒に書く（2番）。流れを先に机上で書くと実際の入力に合わない想定になりやすく、A だけを先に書くと、出力の使い手が決まらず判定のしかたも決まらない。
- 3番で証拠の取り方を決め、手で作った正しい出力と、わざと壊した出力で判定を確かめる。4番で最初の道具ができたら、すぐ1件を流す。判定が壊れていると、7番の合否がすべて信用できなくなる。
- B が実行コマンドと証拠の置き場所だけで済まないときは、pstack の `create-verification-skill` を tsumi の overlay 付きで使う。tsumi に別のスキルを作らないのは、pstack を土台に足りない分だけ足す方針に合い、pstack の更新もそのまま取り込めるため。poteto-mode とそのプレイブックは、このスキルをどこからも呼んでいない（measured、2026-10-23）。そのため、tsumi-mode の Non-negotiables に割り当ての行を足した。
- 原則の正本は `agent-design-review` の「Start from evals」節に置き、tsumi-mode と README には短く書く。`agent-design-review` は tsumi-mode を通さずに読まれるので、tsumi-mode だけに書くと、単独で使ったときに伝わらない。4段の0段目にしなかったのは、軸の違う2つの順番が混ざり、評価が0段目と2段目の両方に出てくるため。

### 4.6 対話の記録から育てる仕組み

Daiki の狙いは、tsumi を、Daiki とエージェントの対話の記録をもとに更新していくこと。TODO(Daiki) の4項目（評価の合否基準と試行回数など）は数値ですぐに答えられないので、実際の作業で多かったことから埋める。2026-10-23 に、次のことを Daiki と決めた。

- 材料は、reflect をしたスレッドだけにする。一定期間のスレッドをまとめて読み直す案（pstack の `automate-me` など）も検討したが、Daiki がやめると決めた。reflect をすること自体が、そのスレッドを読んでよいという意思表示になる。顧客案件のスレッドをどこまで読むかという問題も起きない。
- reflect の結果は記録に残す。pstack の reflect は、採用・却下・保留の一覧を画面に出すだけで、保留はチームのトラッカーに起票する（measured）。tsumi にはトラッカーがなく、記録しないと傾向を拾えない。
- 記録は `corrections.tsv` にまとめ、出どころを書く `source` 列（`correction` か `reflect`）を足す。ファイルを分けると、同じ間違いが訂正と reflect の両方で1回目に見え、「同じ修正が2回」の数え方が働かない。記録するのは採用と保留だけで、却下は残さない。`evidence` には、リポジトリ名、顧客名、顧客データ、原文の引用を書かない。顧客案件では、リポジトリ名が顧客名になっていることがある。
- 作業中は、今のとおり作業中のリポジトリの `corrections.tsv` に書く。reflect のときに抽象化して tsumi の `corrections.tsv` に移し、スキルの修正と同じ PR に入れる。訂正のたびに tsumi へ PR を作ると作業が中断され、抽象化と確認も毎回要る。reflect をしなかったスレッドの訂正は tsumi に届かないが、材料を reflect のスレッドに絞る決定から出る結果として受け入れた。
- reflect は `tsumi-reflect` という別の名前の子スキルにし、`overlays/reflect.md` は中身を移して消した。overlay は tsumi-mode の Non-negotiables からしか読まれないので、tsumi-mode を使っていない会話で `/pstack:reflect` を打つと、tsumi の追加分が働かなかった。pstack と同じ名前にしなかったのは、同じ名前のスキルの動きを Cursor では確かめておらず、Codex では同じ名前のスキルを1つしか置けないため（4.2）。子スキルなので `disable-model-invocation` は付けない（`scripts/check-skills` が強制する）。頼んでいないのに動く恐れは、description に「明示的に reflect と言ったとき」と書き、読むべきでない依頼のお題（tsumi-reflect-002）で見張る。
- pstack の reflect の手順4は、lint やスクリプトで強制したほうが確実なものを保留に移す（measured）。tsumi はこれを変え、PR に収まる小さな仕組みの対策（評価のお題、`check-skills` の検査、スキーマの1項目など）は、Daiki の承認を得てスキルの修正と同じ PR に入れる。収まらないものだけを保留として記録する。仕組みで直すことを最優先にする4段の考え方と、pstack の手順4が逆を向いていたため。

### 4.7 prompt-polish で決めたこと

2026-11-17 の Daiki との問答で決めた。

- **扱うのは、ツールを使える Claude Opus 5.5 のセッションに貼る1回分の依頼文だけにする。** Felix Rieseberg の記事と Thariq Shihipar の記事は、どちらもエージェントに作業を任せる使い方を前提にしている。システムプロンプト、エージェント定義、SKILL.md の改善は `agent-design-review` が持つので、発動させない。Claude 以外のモデルを名指しした依頼でも発動させない。
- **質問は、答えで依頼文の構成が変わる点だけにする。** 読めば分かる事実は先に調べ、残った点を1問ずつ最大3問聞く。残りは仮定を置き、依頼文の外に並べる。
- **完成版は1本で、依頼の範囲を保つ。** Felix の記事の3方向のうち、深さ（生の材料、専門家の道具、外の判定者）は依頼文に入れる。範囲が広がる高度と幅は、依頼文の外に2〜3案を添え、選ばれたら書き直す。頼んだ作業と別の作業が出てくることを防ぐためである。
- **依頼文は日本語で書く。** 貼る前に Daiki が読んで直せることを優先した。
- **資料が食い違うときは、公式ドキュメントを優先する。** 食い違いは2か所あった。Felix の記事は外の判定者を置くよう述べ、公式ドキュメントは「最後に検証して」という指示が検証のしすぎを招くとしている。そこで、完了の判定手段（テスト、コマンド、照合するデータ）を書き、自己点検の念押しは書かないことにした。もう1か所は、Felix の記事がモデルの「できない」を押し返すよう述べ、公式ドキュメントが強調のための語は効きすぎるとしている点である。高い目標は数値と理由で書き、強調のための語は使わないことにした。
- **分からないことが多い依頼では、質問を増やさない。** 依頼文の最初の段に、着手前にすること（盲点の洗い出し、試作、1問ずつの聞き取り）を書く。Thariq の記事の発見の段階を、このスキルの中でやり直さない。
- **出力の品質の評価は、この版では作らない**（同日の Daiki の決定）。発動の評価だけを行い、出力はお題を通した結果を Daiki が読んで判断する。
- 名前にモデル名を入れなかった。Opus の次の版が出たら、`references/opus-5-5.md` を差し替える。

### 4.8 slide-skill-compare で決めたこと

2026-12-14 に決めた。業務のスライド生成スキルを v0 から v3 まで直したとき、版ごとの資料を横に並べた HTML で見比べ、キーメッセージは良くなったのに図が減った、という後戻りを見つけた。Daiki がこの比べ方をスライド生成スキルの改善で毎回使うと決め、置き場所に tsumi を選んだ。

- **採点しない。** 時間・費用・スキルを読んだかは数字で出し、資料の良し悪しは人が画像を見て決める。スライドの見た目と筋は、決定的な検査でも別のモデルの採点でも確かめきれないため（agent-design-review の slide-skill-design.md と同じ立場）。
- **案件と並びは設定ファイルに出す。** スキルを置く場所、テンプレートの場所、手元で動かない処理の差し替え、架空案件は、プロジェクトの `slide-compare.json` に書く。スクリプトはどのスライド生成スキルでも同じものを使う。
- **走らせる場所はリポジトリの外（`~/.cache/deck-drafts/`）にする。** リポジトリの中だとその CLAUDE.md を読み込み、`$TMPDIR` は途中で消えたことがあった（measured、2026-12-12）。フォルダ名に比べていることが出ないよう、`compare` を入れない。
- **時間・ターン・費用・出力トークンはグラフでも見せる。** 表だけだと版の差が読み取りにくい、と Daiki が求めた（同日）。棒は版の平均、点は1回ずつの値で、回によるばらつきも見える。
- **比較を最初に開く。** 同じ案件の2版を同じ大きさで並べる。全ページの一覧はページ番号をそろえ、途中で終わる版に空きを残す。文字は PDF から書体名、サイズ、位置を取得し、選んだ文字が本文なのか脚注なのかを画面で確認できるようにした。画像だけのページや以前の一覧から書体を推定しない。
- **マッキンゼーのレポートとスライドを参考にする。** 結論を見出しにし、根拠になる図表、単位、出所を続ける。[MGI のレポートの章扉と図表2](https://www.mckinsey.com/mgi/overview/the-future-of-wealth-and-growth-hangs-in-the-balance#paper-wealth) を参考に、比較画面の冒頭には青みのある写真と白い見出しを置き、本文は無地にする。写真はこの画面用に生成したもので、HTML と一緒に `img/steps.jpg` に保存する。大見出しは游明朝と Palatino を優先する。操作と図表はヒラギノ角ゴシックと Avenir Next を優先し、数値の桁をそろえる。端末にない書体は同系統のローカル書体で補う。hire-your-mck の navy テーマを基に、グラフは最新の版を青、基準を濃紺、途中の版を灰色にする。目盛り線は引かず、値は横棒の右にそろえる。
- **実在の顧客名は、走らせる場所でだけ架空の名前に置き換える（設定の `rewrite`）。** 業務のスキルには実在の顧客名が書いてあり、そのまま走らせると架空案件の資料の表紙に実名が載った（measured、同日）。版のフォルダは本番に出すものなので変えない。
- **ページごとにコメントを書け、書き出して Claude に渡す。** Daiki が求めた（同日）。コメントはブラウザーに保存し、Markdown か `feedback.json` で書き出す。どちらにもページ画像のパスを付け、受け取った側が画像を開いて指摘を確かめられるようにした。共有のサーバーは置かず、比較ページはローカルのファイルのままにする。
- **数字と画像は出力先に写して残す。** 走らせたフォルダが消えても、前の版の列を並べられるようにするため。

## 5. pstack への上書き（脇役）

dyl-stack の同名プレイブック上書きと同じ仕組みを使う。pstack のスキルを使うとき、`tsumi-mode/overlays/<スキル名>.md` があれば本体のあとに読む。食い違ったら overlay が勝つ。

| pstack のスキル | overlay |
|---|---|
| `/correct` | エージェントの出力の誤りは agent-design-review に回す |
| `/create-verification-skill` | 作る相手を業務エージェントと読み替える。出力がそのまま証拠になるなら、スキルを作らない（4.5） |

`/reflect` の overlay は、2026-10-23 に `tsumi-reflect` スキルへ移して消した（4.6）。`/unslop` と `/technical-writing` には overlay を置かない。tsumi-mode の Non-negotiables で、日本語の文書を tsumi の `unslop` に回す（0章）。前の版の `overlays/technical-writing.md` は 2026-10-22 に消した。

プレイブックの上書きは `playbooks/eval.md` だけ。前の版の Harden プレイブックは消した。中身が agent-design-review の「Choose and validate a change」と重なるため。

## 6. ディレクトリ構成

```
tsumi/
  .cursor-plugin/plugin.json   # Cursor 用
  .claude-plugin/plugin.json   # Claude Code 用
  README.md  CONTRIBUTING.md  DESIGN.md  corrections.tsv
  docs/skill-authoring.md
  agents/tsumi-agent.md
  skills/
    tsumi-mode/
      SKILL.md
      overlays/      correct.md create-verification-skill.md
      playbooks/     new-agent.md review-triage.md eval.md
      references/    requirements.md corrections-template.tsv
    agent-design-review/
      SKILL.md  references/  assets/
    unslop/
      SKILL.md  references/
    tsumi-reflect/
      SKILL.md
    prompt-polish/
      SKILL.md  references/
    slide-skill-compare/
      SKILL.md  scripts/  references/  assets/
  scripts/
    check-skills          # name、description、manifest の機械的な検査
    install-hooks
    sync-installs        # セッション開始時に作業コピーを main の最新にする
    hooks/pre-push
  .github/workflows/check.yml   # PR ごとに check-skills を回す
  evals/
    README.md  cases/  fixtures/  rubrics/  schemas/  bin/  runs/
```

LICENSE は未決なので置いていない。`research/` は調査メモで、git に入れない。

## 7. 修正ログ

- 形は `skills/tsumi-mode/references/corrections-template.tsv`。`source` 列は、人の訂正なら `correction`、`tsumi-reflect` で足した行なら `reflect`。
- tsumi 自体への指摘は、リポジトリ直下の `corrections.tsv` に書き、コミットする。顧客データを含まないため。
- 他のリポジトリでの訂正は、作業中はそのリポジトリの `corrections.tsv` に書く。reflect のときに、`tsumi-reflect` が抽象化して tsumi の `corrections.tsv` に移す（4.6）。
- 顧客案件の修正ログは、置き場所をユーザーが決めるまでコミットしない（tsumi-mode の規則）。

## 8. 評価

- 設計は `evals/README.md`。
- description と2つの manifest の機械的な検査は `scripts/check-skills`。PR ごとに GitHub Actions で回す。
- Claude Code で評価するとき、評価中のエージェントが読めるのは pstack と tsumi の `skills/`、`agents/` だけにする。お題や設計文書を読ませないため。
- トリガーのお題は16件。子スキルの単独での発動9件と、`/tsumi-mode` からの振り分け7件（001、003〜008）。実行は `evals/bin/run-trigger` で、`--harness cursor` か `--harness claude` を選ぶ。

## 9. 作る順番

1. PR #1 をマージし、手元を0章の置き方に切り替える。個人のコピーはこのときに消す。
2. 未決事項の上位を決める。
3. TODO(Daiki) を埋める。
4. 修正ログの `class` の数え方を決める。reflect の保留の行き先と、他のリポジトリで出た指摘の戻し方は決めた（4.6）。
5. 変更前後を比べる仕組みを作り、baseline を取る。

## 10. 未決事項（重要な順）

| # | 項目 | 論点 |
|---|---|---|
| 1 | 公開範囲 | private のまま個人で使う、LayerX 社内に共有する、公開する |
| 2 | 顧客データの扱い | 実際の案件からお題を作ってよいか。匿名化の基準 |
| 3 | 223mle/skills との二重管理 | 決定。正本は tsumi（0章） |
| 4 | 223mle/skills のハーネス5本 | plan-delegate など。pstack と重なる部分をどちらに寄せるか |
| 5 | 回帰の合否基準と予算 | must-pass の扱い、通過率の許容低下幅、試行回数 |
| 6 | 主な実行環境 | 決定。Cursor と Claude Code（0章） |
| 7 | ライセンス | 公開範囲で決まる |
| 8 | ハーネスの言語 | bun と TypeScript、Python、シェル |
| 9 | FDE 固有のプレイブック | 顧客案件の流れを入れるか（1と2に依存） |

## 11. 前の版から変えたこと

- 主役を overlay から Daiki の考えに移した。
- 自作の日本語規則 J1〜J13 と `overlays/unslop.md` を捨て、clear-japanese を移した。
- agent-design-review を移し、Harden プレイブックを消した。
- 全スキルの description を書き直し、`disable-model-invocation` を外した。
- README から無関係な話題とフックの詳細を外した。フックは CONTRIBUTING.md に移した。
- `clear-japanese` を `unslop` に改名し、起草の手順と pstack の `technical-writing` の考え方を足した。`overlays/technical-writing.md` を消した（2026-10-22、4.2）。
- `agent-design-review` に「Start from evals」節を足し、New agent プレイブックを評価から始める順番に入れ替えた。`create-verification-skill` の overlay を足した（2026-10-23、4.5）。
- `overlays/reflect.md` を `tsumi-reflect` スキルに移し、修正ログに `source` 列を足した（2026-10-23、4.6）。

## 12. 限界

- トリガーのお題は、Cursor の CLI で1回（20261018-153705-ce046f3）回した。このときの判定は、tsumi のコピーと個人のコピーを区別していなかった。
- Claude Code（Opus 5.5、effort medium）では、tsumi-mode をコマンド専用にした版（c7790b2）で10件を各3回回し、30回すべて合格した（20261018-172643-c7790b2-claude）。tsumi が持つファイルへの `must_read` は、すべて tsumi のコピーを読んで合格した。この実行では個人用スキルと CLAUDE.md を外している。Cursor では、この版を回していない。
- pstack の unslop を外した版でも、同じ条件で10件を各3回回し、30回すべて合格した（20261018-195159-aff008c-dirty-claude）。tsumi-mode-003 と 006 に足した「unslop を読まない」検査は、外す前の版でも1回ずつ合格した（20261018-185555-aff008c-dirty-claude）。この検査は、外したことの効果を示すものではなく、unslop を読む動きに戻ったときに気づくためのもの。
- `clear-japanese` を `unslop` に改名した前後で、同じ条件（Claude Code、Opus 5.5、effort medium、pstack 0.15.25）で13件を各3回回した。旧版（926297d。お題の glob は旧版の名前に読み替えた）は39回中32回、新版は39回すべて合格した（20261022-215517-926297d-dirty-claude と 20261022-222145-926297d-dirty-claude）。旧版で落ちたのは、メモから手順書を書く依頼で `clear-japanese` を読まなかった3回（unslop-003）、tsumi-mode で README の節を書く依頼で `technical-writing` を読んだ3回（tsumi-mode-007）、tsumi-mode で清書を頼む依頼で `technical-writing` を読んだ1回（tsumi-mode-003）である。新版で `unslop` を読んだ回は、すべて tsumi のコピーだった。
- 同じ条件で、`/poteto-mode` を直接使う依頼を、一時的なお題で3回ずつ測った（20261022-222202-926297d-dirty-claude）。手順書の執筆を頼むと、3回とも tsumi の `unslop` を Skill で読み、pstack の `unslop` と `technical-writing` は読まなかった。返信だけで済む質問では、3回とも `unslop` を読まなかった。そのうち1回は、計算機のスリープで応答が途中で切れた。
- 清書と起草の出力の評価は [evals/prose/results.md](evals/prose/results.md) にある。
- 「Start from evals」節を足した版（d0ba2a0。コミット前に回し始めたので、結果の名前は e19e3dc-dirty）で、同じ条件で14件を各3回回し、42回すべて合格した（20261023-132734-e19e3dc-dirty-claude）。足したお題 tsumi-mode-008 は、変更前の版（e19e3dc にお題だけを足したもの）では1回回して落ちた。このとき読んだのは poteto-mode、Investigation プレイブック、agent-design-review で、`create-verification-skill` は読まなかった。
- `tsumi-reflect` を足した版（e503d8f）で、同じ条件で16件を各3回回し、48回すべて合格した（20261023-133228-e503d8f-claude）。足したお題のうち tsumi-reflect-001 は、変更前の版（e19e3dc にお題だけを足したもの）では1回回して落ちた。このとき読んだのは `agent-design-review` だけで、reflect は読まなかった。tsumi-reflect-002 は読むべきでない依頼なので、変更前の版でも通る。
- `html-explainer` を足し、`unslop` の description を一文の清書にも当てるよう直した版（0daae47）で、同じ条件で20件を各3回回し、60回すべて合格した（20261031-110910-0daae47-claude）。直す前の版（6becd2c）では、一文の清書を頼む html-explainer-002 で3回とも `unslop` を読まなかった。経緯は [evals/html/diagram-results.md](evals/html/diagram-results.md) にある。
- Codex の同期（`scripts/install-codex-sync` と `scripts/sync-codex-skills`）は、`tsumi-reflect`、`prompt-polish`、`slide-skill-compare` を扱っていない。Codex では、この3つは読まれない。
- `slide-skill-compare` は、業務のスライド生成スキル1つでしか走らせていない。PPTX を soffice で PDF にする道は、その資料で1回通しただけである（4.8）。
- `prompt-polish` の参照ファイルは、記事と公式ドキュメントをサブエージェントが取得してまとめた要約から書いた。原文の全文との照合はしていない。出力の品質の評価もない（4.7）。
- main のブランチ保護は GitHub 側でかけられなかった（private リポジトリの無料プラン）。代わりの pre-push フックは手元だけの仕組み。同じ理由で、CI の検査は結果を出すだけで、マージを止められない。

## 13. 引用元の著作権表示

この文書の2章と3章は、pstack と dyl-stack の文を短く引用し、要約している。tsumi のスキルには、両者の文章を写していない。`agent-design-review` と `unslop`（旧 `clear-japanese`）は 223mle/skills（MIT、Copyright (c) 2026 223mle）から移した。`unslop` の `references/doc-types.md` と、参照ファイルに足した規則の一部は、pstack の `technical-writing` と `unslop` の考え方を日本語の例に置き換えて書いた。`slide-skill-compare` の比較ページの配色とグラフの決まり（強調1色、目盛り線なし、直接の値）は、brianlee0113/hire-your-mck（MIT、Copyright (c) 2026 Brian Lee）の navy テーマと style.md に合わせた。コードは写していない。`prompt-polish` の参照ファイルは、Felix Rieseberg の記事、Thariq Shihipar の記事、Anthropic の公式ドキュメントの考え方を自分の言葉で要約したもので、原文を写していない。出典は各ファイルの末尾にある。223mle は Daiki 本人のアカウント。

pstack（https://github.com/cursor/plugins/tree/main/pstack）

```
MIT License

Copyright (c) 2026 Lauren Tan

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

dyl-stack（https://github.com/cursor/plugins/tree/main/dyl-stack）は同じ MIT License で、Copyright (c) 2026 Dylan Gattey。条文は上と同じ。
