"""Rebuild PWA icons from a 32-pixel original palette and simple book geometry."""
from pathlib import Path
from PIL import Image, ImageDraw

root = Path(__file__).resolve().parents[1]
output = root / 'apps/web/public/icons'
output.mkdir(exist_ok=True, parents=True)
img = Image.new("RGB", (32, 32), "#161630")
d = ImageDraw.Draw(img)
d.ellipse((2, 2, 29, 29), fill="#1e1847")
d.ellipse((4, 4, 27, 27), fill="#2b1d55")
d.polygon([(7, 11), (11, 10), (15, 11), (16, 13), (17, 11), (21, 10), (25, 11),
           (25, 21), (21, 21), (18, 22), (16, 24), (14, 22), (11, 21), (7, 21)], fill="#301535")
d.polygon([(7, 10), (12, 9), (15, 10), (16, 12), (17, 10), (20, 9), (25, 10),
           (25, 20), (20, 20), (17, 21), (16, 23), (15, 21), (12, 20), (7, 20)], fill="#ffbf47")
d.polygon([(9, 11), (12, 10), (15, 12), (15, 20), (12, 18), (9, 18)], fill="#7549c6")
d.polygon([(17, 12), (20, 10), (23, 11), (23, 18), (20, 18), (17, 20)], fill="#6136ae")
for (x1, y1, x2, y2) in [(10, 13, 12, 13), (10, 16, 13, 16), (20, 13, 22, 13), (19, 16, 22, 16)]:
    d.line((x1, y1, x2, y2), fill="#dac1ff")
d.line((16, 6, 16, 11), fill="#fff3ba")
d.line((14, 8, 18, 8), fill="#fff3ba")
for size in [192, 512]:
    img.resize((size, size), Image.Resampling.NEAREST).save(output / f'icon-{size}.png', optimize=True)
