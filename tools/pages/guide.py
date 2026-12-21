"""Export the VFR section without downloading the rest of the FAA guide.
Keep its original PDF page numbers so the legend index is identical on both servers.
"""
from pathlib import Path
import pymupdf

ROOT = Path(__file__).resolve().parents[2]
output = ROOT/'.cache/pages/charts/guide-vfr.pdf'
output.parent.mkdir(parents=True,exist_ok=True)
with pymupdf.open(ROOT/'local-charts/cug-complete_20260709.pdf') as src:
    assert len(src)>=41 and 'WAYPOINT' in src[32].get_text().upper()
    with pymupdf.open() as doc:
        doc.insert_pdf(src,from_page=0,to_page=40,links=False)
        doc.set_metadata({'title':'FAA Aeronautical Chart Users’ Guide · VFR excerpt, pp. 1–41'})
        doc.save(output,garbage=4,deflate=True,clean=True)
with pymupdf.open(output) as check:
    assert len(check)==41
print('Guide',output.stat().st_size)

