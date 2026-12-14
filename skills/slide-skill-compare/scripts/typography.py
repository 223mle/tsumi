"""PDF の文字をサイズ・フォント別に集計。原文は残さず、位置だけを強調表示に使う。"""
import re


def summarize_page(page):
    from pymupdf import Rect

    fonts = {}
    # 画像のバイト列を含めずに取得。透明な OCR テキストや空白を数えない。
    for block in page.get_text("dict", flags=0)["blocks"]:
        for line in block.get("lines", []):
            previous, last_box = None, None
            for span in line["spans"]:
                # 変換時の 19.99 pt と 20 pt などを別のサイズとして扱わない。
                size = round(span["size"], 1)
                chars = sum(not ch.isspace() for ch in span["text"])
                if not chars or size <= 0 or span.get("alpha") == 0:
                    continue
                name = re.sub(r"^[A-Z]{6}\+", "", span["font"]) or "名称不明"
                if re.fullmatch(r"Type3 \(\d+ \d+ R\)", name):
                    name = "名称不明（Type 3）"
                # get_text は回転前、PNG は回転後の座標系。
                box = (Rect(span["bbox"]) * page.rotation_matrix) & page.rect
                if box.is_empty:
                    continue
                item = fonts.setdefault((name, size), dict(name=name, size=size, chars=0, boxes=[]))
                item["chars"] += chars
                # Type 3 では同じ行が一文字ずつ別フォントに分かれることがある。
                # 同一行で接している区間をまとめ、文字の間に強調枠を引かない。
                if previous is item and line["dir"] == (1, 0) and not page.rotation and abs(box.x0 - last_box.x1) < 1:
                    box |= last_box
                    item["boxes"].pop()
                previous, last_box = item, box
                item["boxes"].append([round(x, 1) for x in (box.x0, box.y0, box.width, box.height)])
    return dict(width=round(page.rect.width, 2), height=round(page.rect.height, 2),
                fonts=sorted(fonts.values(), key=lambda f: (f["size"], -f["chars"])))
