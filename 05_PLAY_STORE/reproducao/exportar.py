"""Compõe capturas reais do release; nunca sintetiza estados ausentes do app."""
import json
from pathlib import Path
from PIL import Image, ImageOps, ImageDraw, ImageFont, ImageCms, ImageStat

ROOT = Path(__file__).resolve().parents[1]
PROJECT = ROOT.parent
OUT = ROOT / 'prontos-upload'
PROFILE = ImageCms.ImageCmsProfile(ImageCms.createProfile('sRGB')).tobytes()
PETROLEO, LIMA, MINERAL = '#073E42', '#C6F36A', '#F3F7F3'
FONT = Path('C:/Windows/Fonts/segoeui.ttf')
BOLD = Path('C:/Windows/Fonts/segoeuib.ttf')
SCREENS = [
    ('01-conectar.png', '03-conectar-1080x1920.png', 'Conecte seu Android.', 'Pelo QR ou código do painel.'),
    ('02-ativacao.png', '04-ativacao-1080x1920.png', 'Ative o SMS padrão.', 'Veja como suas mensagens são usadas.'),
    ('03-inicio-release.png', '05-inicio-1080x1920.png', 'Tudo pronto para verificar.', 'Acompanhe o estado do aparelho.'),
    ('04-atividade-release.png', '06-atividade-1080x1920.png', 'Acompanhe a atividade.', 'Verificações recebidas no seu Android.'),
    ('05-ajustes-release.png', '07-ajustes-1080x1920.png', 'Ajustes ao seu alcance.', 'Conexão, aparelho e privacidade.'),
]

def font(size, bold=False):
    return ImageFont.truetype(str(BOLD if bold else FONT), size)

def save(im, path):
    im.save(path, optimize=True, icc_profile=PROFILE)

def official(name):
    im = Image.open(PROJECT / '01_IDENTIDADE_VISUAL' / name).convert('RGBA')
    # Remove só margem praticamente transparente; preserva proporção e pixels.
    box = im.getchannel('A').point(lambda a: 255 if a > 16 else 0).getbbox()
    return im.crop(box)

def place(canvas, artwork, box):
    im = ImageOps.contain(artwork, box[2:], Image.Resampling.LANCZOS)
    x, y = box[0] + (box[2] - im.width)//2, box[1] + (box[3] - im.height)//2
    canvas.paste(im, (x,y), im if im.mode == 'RGBA' else None)

OUT.mkdir(exist_ok=True)
icon = Image.new('RGBA', (512,512), PETROLEO)
place(icon, official('01-simbolo-branco-lima.png'), (66,100,380,312))
save(icon, OUT / '01-icone-512x512.png')
banner = Image.new('RGB', (1024,500), PETROLEO)
draw = ImageDraw.Draw(banner)
draw.rounded_rectangle((858,64,874,436), radius=8, fill=LIMA)
place(banner, official('02-logo-branco-lima.png'), (76,82,490,105))
draw.text((76,241), 'Confirme números de', font=font(44,True), fill=MINERAL)
draw.text((76,301), 'celular por SMS.', font=font(44,True), fill=MINERAL)
save(banner, OUT / '02-banner-1024x500.png')

missing = []
for source, target, title, subtitle in SCREENS:
    capture = ROOT / 'capturas-reais' / source
    if not capture.exists():
        missing.append(target)
        continue
    screen = Image.open(capture).convert('RGB')
    assert screen.size == (1080,1920), (source, screen.size)
    assert max(ImageStat.Stat(screen).stddev)>10, f'Captura vazia ou sem renderização: {source}'
    stem = {'01':'conectar','02':'ativacao','03':'inicio','04':'atividade','05':'ajustes'}.get(source[:2])
    generated = ROOT / 'originais-gerados' / f'2026-11-09-{stem}-imagegen.png'
    if not stem or not generated.exists():
        missing.append(target)
        continue
    backdrop = Image.open(generated).convert('RGB').resize((1080,1920), Image.Resampling.LANCZOS)
    # A arte inteira passa pelo ImageGen com print real e referência anterior.
    # Reaplica o raster original sobre TODA a área de UI para garantir fidelidade.
    # A caixa gerada é detectada pelas bordas claras nas linhas centrais.
    px = backdrop.load()
    rows = []
    for y in range(285,1690):
        xs = [x for x in range(90,990) if min(px[x,y]) > 205]
        if len(xs)>620 and xs[-1]-xs[0]>650:
            rows.append((y,xs[0],xs[-1]))
    assert rows, 'Área do print não detectada'
    top, bottom = rows[0][0], rows[-1][0]
    left = min(r[1] for r in rows)
    right = max(r[2] for r in rows)
    d = ImageDraw.Draw(backdrop)
    d.rectangle((left-2,top-2,right+2,bottom+2), fill=MINERAL)
    place(backdrop, screen, (left,top,right-left+1,bottom-top+1))
    save(backdrop, OUT / target)

preview = Image.new('RGB',(1560,1080),MINERAL)
d = ImageDraw.Draw(preview)
d.text((46,24),'Simvio · Google Play',font=font(36,True),fill=PETROLEO)
d.text((46,77),'PRÉVIA PARCIAL — faltam capturas conectadas à produção' if missing else 'Capturas reais do app Android',font=font(24),fill=PETROLEO)
place(preview,icon,(46,142,190,190))
place(preview,banner,(278,125,650,240))
for i,(_, target, title, _) in enumerate(SCREENS):
    x = 46+i*300
    if (OUT/target).exists():
        place(preview,Image.open(OUT/target),(x,405,270,480))
    else:
        d.rectangle((x,405,x+270,885),fill='#DEE8E0')
        d.text((x+18,600),'Captura pendente',font=font(23,True),fill=PETROLEO)
    d.text((x,905),str(i+1)+'. '+title.replace('.',''),font=font(19,True),fill=PETROLEO)
save(preview,ROOT/'previa.png')

report=[]
for p in sorted(OUT.glob('*.png')):
    with Image.open(p) as im:
        expected=(512,512) if 'icone' in p.name else (1024,500) if 'banner' in p.name else (1080,1920)
        assert im.size==expected
        assert im.mode==('RGBA' if 'icone' in p.name else 'RGB')
        assert im.info.get('icc_profile')
        report.append(dict(arquivo=p.name,dimensoes=im.size,modo=im.mode,bytes=p.stat().st_size,sRGB=True))
assert (OUT/'01-icone-512x512.png').stat().st_size < 1024*1024
(ROOT/'revisao/validacao-tecnica.json').write_text(json.dumps(dict(completo=not missing,pendentes=missing,arquivos=report),ensure_ascii=False,indent=2),encoding='utf-8')
print(json.dumps(dict(completo=not missing,pendentes=missing,arquivos=report),ensure_ascii=False,indent=2))
