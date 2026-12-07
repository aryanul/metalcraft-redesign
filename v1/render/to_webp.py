import sys, os, glob
from PIL import Image
src, dst = sys.argv[1], sys.argv[2]
for sub, width in (('lg', 1600), ('sm', 900)):
    os.makedirs(f'{dst}/{sub}', exist_ok=True)
    for f in sorted(glob.glob(f'{src}/film/*.jpg')) + sorted(glob.glob(f'{src}/fin/*.jpg')):
        im = Image.open(f); im = im.resize((width, width * im.height // im.width), Image.LANCZOS)
        name = os.path.basename(f).replace('.jpg', '.webp')
        im.save(f'{dst}/{sub}/{name}', 'WEBP', quality=78 if sub == 'lg' else 72, method=5)
print('webp done')
