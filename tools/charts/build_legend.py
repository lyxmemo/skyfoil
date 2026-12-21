"""Index individual terms on the original FAA sectional and TAC legend pages."""
from pathlib import Path
import pymupdf
import re,json,hashlib

root=Path(__file__).resolve().parents[2]
path=root/'local-charts/cug-complete_20260709.pdf'
assert hashlib.sha256(path.read_bytes()).hexdigest()=='6d1bde94d5aee0d2a61e1c65e3061b262965d9b576d91d1f74e6faf681609e56'
with pymupdf.open(path) as doc:
    assert len(doc)==140
    data={}
    for p in [*range(10,22),*range(23,42)]:
        terms=set(re.findall('[a-z0-9]+',doc[p-1].get_text().lower()))
        data[p]=' '.join(sorted(t for t in terms if len(t)>1))
    (root/'app/guide-terms.json').write_text(json.dumps(data,indent=1)+'\n')
