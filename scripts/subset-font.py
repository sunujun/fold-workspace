"""Regenerate the optional UI font asset from the installed Pretendard package.

Run with Python and fonttools[woff]. Only fixed repository strings are read.
The original family remains available as a fallback for user content.
"""
from pathlib import Path
from fontTools import subset
from fontTools.ttLib import TTFont

root = Path(__file__).resolve().parent.parent
font = TTFont(root / "node_modules/pretendard/dist/web/variable/woff2/PretendardVariable.woff2", recalcTimestamp=False)
characters = {
    ord(ch)
    for path in sorted((root / "src").rglob("*"))
    if path.suffix in {".ts", ".tsx", ".css"}
    for ch in path.read_text(encoding="utf-8")
    if ord(ch) > 127
}
characters.add(32)
options = subset.Options()
options.name_IDs = ["*"]
options.name_languages = ["*"]
selection = subset.Subsetter(options=options)
selection.populate(unicodes=characters)
selection.subset(font)
# Give this derivative its own family and PostScript names. Preserve the original
# authorship, license, URLs and trademark notices, including the Korean records.
for record in font["name"].names:
    if record.nameID in {1, 3, 4, 6, 16, 21, 25} or record.nameID >= 256:
        name = record.toUnicode().replace("Pretendard Variable", "Fold UI").replace("PretendardVariable", "FoldUI")
        name = name.replace("프리텐다드 가변", "Fold UI").replace("프리텐다드", "Fold UI")
        record.string = name.encode(record.getEncoding())

target = root / "src/app/fonts/fold-ui.woff2"
target.parent.mkdir(exist_ok=True)
font.save(target)
print(f"{len(font.getBestCmap())} code points, {target.stat().st_size} bytes")
