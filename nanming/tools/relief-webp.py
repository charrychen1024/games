# 高程图转无损 WebP（规格 C3-2）：像素与 PNG 完全一致，体积小约 13%，首屏更快。
# 用法：python3 tools/relief-webp.py（需要 Pillow）。由 tools/build-relief.mjs 自动调用。
import sys, os
from PIL import Image
src = os.path.join(os.path.dirname(__file__), '..', 'src', 'assets')
im = Image.open(os.path.join(src, 'relief.png'))
out = os.path.join(src, 'relief.webp')
im.save(out, 'WEBP', lossless=True, quality=100, method=6, exact=True)
back = Image.open(out).convert(im.mode)
if list(im.getdata()) != list(back.getdata()):
    sys.exit('relief.webp 与 relief.png 像素不一致，拒绝使用')
a, b = os.path.getsize(os.path.join(src, 'relief.png')), os.path.getsize(out)
print(f'relief.webp {b/1024:.0f}KB（PNG {a/1024:.0f}KB，省 {(1-b/a)*100:.1f}%，像素一致）')
