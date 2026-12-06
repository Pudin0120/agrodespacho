import datetime as dt
import io
import tempfile
import unittest
import zipfile
from pathlib import Path
from xml.sax.saxutils import escape
from acquire import ContractError, archive, discover, normalize, source_url, workbook

DAY=dt.date(2026,12,4)
PROFILE={"status":"approved","scope":"market","sheet_name":"Diario","header_row":2,"columns":{"product_name":"Producto","market_name":"Mercado","min_cop_kg":"Mínimo","max_cop_kg":"Máximo","avg_cop_kg":"Promedio","unit":"@A1"}}

def fixture(*,unit="COP/kg",formula=False,duplicate=False,bad_range=False,external=False):
    ns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"
    rel="http://schemas.openxmlformats.org/officeDocument/2006/relationships"
    pkg="http://schemas.openxmlformats.org/package/2006/relationships"
    def text(cell,value):
        return '<c r="'+cell+'" t="inlineStr"><is><t>'+escape(value)+'</t></is></c>'
    def num(cell,value):
        return '<c r="'+cell+'"><v>'+value+'</v></c>'
    rows=[text("A1",unit)]
    rows.extend(text(c+"2",v) for c,v in zip("ABCDE",["Producto","Mercado","Mínimo","Máximo","Promedio"]))
    for r in range(3,5 if duplicate else 4):
        rows.extend([text("A"+str(r),"Papa criolla"),text("B"+str(r),"Tunja"),num("C"+str(r),"1000.25"),num("D"+str(r),"1500"),('<c r="E'+str(r)+'"><f>1+1</f><v>1250</v></c>') if formula else num("E"+str(r),"9999" if bad_range else "1250.125")])
    b=io.BytesIO()
    with zipfile.ZipFile(b,"w",zipfile.ZIP_DEFLATED) as z:
        z.writestr("xl/workbook.xml",f'<workbook xmlns="{ns}" xmlns:r="{rel}"><sheets><sheet name="Diario" sheetId="1" r:id="rId1"/></sheets></workbook>')
        z.writestr("xl/_rels/workbook.xml.rels",f'<Relationships xmlns="{pkg}"><Relationship Id="rId1" Type="{rel}/worksheet" Target="worksheets/sheet1.xml"/></Relationships>')
        z.writestr("xl/worksheets/sheet1.xml",f'<worksheet xmlns="{ns}"><sheetData>'+''.join(rows)+'</sheetData></worksheet>')
        if external:
            z.writestr("xl/externalLinks/externalLink1.xml","<x/>")
    return b.getvalue()

class AcquisitionTests(unittest.TestCase):
    def test_source_links(self):
        u=source_url(DAY)
        raw=f'<a href="{u}">Anexo</a><a href="{u}">Duplicado</a><a href="https://evil.invalid/files/operaciones/SIPSA/anex-SIPSADiario-04dic2026.xlsx">Falso</a><a href="{source_url(dt.date(2026,12,5))}">Futuro</a>'.encode()
        self.assertEqual(discover(raw,DAY),[u])
    def test_normalize_precision_and_ids(self):
        rows=normalize(fixture(),PROFILE,DAY)
        self.assertEqual(len(rows),1)
        self.assertEqual(rows[0]["avg_cop_kg"],"1250.125")
        self.assertEqual(rows[0]["price_date"],"2026-12-04")
        self.assertTrue(rows[0]["product_code"].startswith("annex-p-"))
        self.assertEqual(rows,normalize(fixture(),PROFILE,DAY))
    def test_fail_closed(self):
        for raw in (fixture(unit="COP/unidad"),fixture(formula=True),fixture(duplicate=True),fixture(bad_range=True),fixture(external=True)):
            with self.subTest(raw=len(raw)):
                with self.assertRaises(ContractError):
                    normalize(raw,PROFILE,DAY)
        with self.assertRaises(ContractError):
            normalize(fixture(),{**PROFILE,"status":"draft"},DAY)
        with self.assertRaises(ContractError):
            normalize(fixture(),{**PROFILE,"header_row":1},DAY)
    def test_archive_idempotent_and_tamper_detection(self):
        with tempfile.TemporaryDirectory() as root:
            raw=fixture()
            digest=archive(raw,root)
            self.assertEqual(archive(raw,root),digest)
            path=Path(root)/(digest+".xlsx")
            self.assertEqual(path.read_bytes(),raw)
            path.write_bytes(b"tampered")
            with self.assertRaises(ContractError):
                archive(raw,root)
    def test_zip_traversal_refused(self):
        b=io.BytesIO()
        with zipfile.ZipFile(b,"w") as z:
            z.writestr("../bad","bad")
        with self.assertRaises(ContractError):
            workbook(b.getvalue())

if __name__=="__main__":
    unittest.main()
