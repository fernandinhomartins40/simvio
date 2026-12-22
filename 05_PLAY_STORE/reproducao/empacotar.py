"""Gera uma prévia de revisão e ZIP com as imagens finais."""
import json
import zipfile
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
files = sorted((ROOT / 'prontos-upload').glob('*.png'))
report = json.loads((ROOT / 'revisao/validacao-tecnica.json').read_text(encoding='utf-8'))
if not report.get('completo') or len(files) != 7:
    raise SystemExit('Pacote incompleto: capture as cinco telas do release em produção antes de empacotar.')
# A prévia é produzida pelo exportador atual, com a ordem das cinco telas.
with zipfile.ZipFile(ROOT / 'simvio-play-store.zip', 'w', compression=zipfile.ZIP_DEFLATED) as archive:
    for path in files + [ROOT / 'LEIA-ME.md', ROOT / 'revisao/validacao-tecnica.json']:
        archive.write(path, path.relative_to(ROOT).as_posix())
print('ZIP criado; sete PNGs finais incluídos.')
