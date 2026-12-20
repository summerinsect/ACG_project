# /// script
# requires-python = ">=3.10"
# dependencies = [
#     "fonttools>=4.50.0",
#     "brotli>=1.1.0",
# ]
# ///
"""
将原版 TTF 字体按项目实际 UI 文案裁剪并压缩为 WOFF2。

用法（修改游戏标题或新增文案后重新运行即可）：
    uv run scripts/subset_fonts.py
    uv run scripts/subset_fonts.py --extra "额外想保留的字"
"""

from __future__ import annotations

import argparse
import re
from pathlib import Path
from fontTools.subset import Subsetter, Options, load_font, save_font

PROJECT_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_BOBOHEI = PROJECT_ROOT.parent / "projectDoc" / "kingnam-bobohei" / "fonts" / "TTF" / "KNBobohei-Bold.ttf"
DEFAULT_WENKAI = PROJECT_ROOT.parent / "projectDoc" / "lxgw-wenkai-gb-v1.530" / "LXGWWenKaiGB-Medium.ttf"
OUT_DIR = PROJECT_ROOT / "src" / "assets" / "fonts"

BASE_ASCII = "".join(chr(c) for c in range(0x20, 0x7F))
COMMON_PUNCT = "，。、！？：；（）“”‘’《》【】…—·×✓✔★☆❄✦"
EXTRA_SAFETY = "零一二三四五六七八九十百千第回关步秒雪人村夜冬星光影时溯梦礼圣诞解谜挑战全胜完"


def strip_js_comments(text: str) -> str:
    text = re.sub(r"/\*[\s\S]*?\*/", "", text)
    text = re.sub(r"(?<!:)//.*", "", text)
    return text


def collect_project_chars(extra: str = "") -> str:
    files = [
        PROJECT_ROOT / "index.html",
        PROJECT_ROOT / "src" / "UI.js",
        PROJECT_ROOT / "src" / "Controls.js",
        *sorted((PROJECT_ROOT / "src" / "Levels").glob("Level*.js")),
    ]
    chars: set[str] = set(BASE_ASCII) | set(COMMON_PUNCT) | set(EXTRA_SAFETY) | set(extra)
    for path in files:
        if not path.exists():
            continue
        content = path.read_text(encoding="utf-8")
        if path.suffix == ".js":
            content = strip_js_comments(content)
        for ch in content:
            if ord(ch) >= 0x20:
                chars.add(ch)
    return "".join(sorted(chars))


def subset_to_woff2(src: Path, dst: Path, text: str) -> tuple[int, int, int]:
    if not src.exists():
        raise FileNotFoundError(f"找不到源字体：{src}")

    options = Options()
    options.flavor = "woff2"
    options.layout_features = ["kern", "liga", "tnum", "pnum"]
    options.drop_tables += ["DSIG"]

    font = load_font(str(src), options)
    subsetter = Subsetter(options=options)
    subsetter.populate(text=text)
    subsetter.subset(font)

    dst.parent.mkdir(parents=True, exist_ok=True)
    save_font(font, str(dst), options)
    glyph_count = len(font.getGlyphOrder())
    font.close()
    return src.stat().st_size, dst.stat().st_size, glyph_count


def main() -> None:
    parser = argparse.ArgumentParser(description="Subset project TTF fonts into WOFF2")
    parser.add_argument("--bobohei", type=Path, default=DEFAULT_BOBOHEI, help="Path to KNBobohei-Bold.ttf")
    parser.add_argument("--wenkai", type=Path, default=DEFAULT_WENKAI, help="Path to LXGWWenKaiGB-Medium.ttf")
    parser.add_argument("--extra", type=str, default="", help="Extra characters to include")
    args = parser.parse_args()

    text = collect_project_chars(args.extra)
    non_ascii = sum(1 for c in text if ord(c) > 127)
    print(f"Collected {len(text)} unique chars ({non_ascii} non-ASCII + ASCII)")

    jobs = [
        (args.bobohei, OUT_DIR / "KNBobohei-Bold.woff2"),
        (args.wenkai, OUT_DIR / "LXGWWenKaiGB-Medium.woff2"),
    ]
    for src, dst in jobs:
        before, after, glyphs = subset_to_woff2(src, dst, text)
        ratio = before / max(after, 1)
        print(
            f"{dst.name}: {before / 1024 / 1024:.2f} MB -> {after / 1024:.1f} KB "
            f"({glyphs} glyphs, {ratio:.0f}x smaller)"
        )


if __name__ == "__main__":
    main()
