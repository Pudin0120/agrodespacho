"""Bounded DANE daily-annex acquisition. No prices are approved by this worker."""
import argparse
import datetime as dt
import decimal
import hashlib
import html.parser
import io
import json
import os
from pathlib import Path, PurePosixPath
import re
import sys
import tempfile
import unicodedata
import urllib.error
import urllib.parse
import urllib.request
import uuid
import xml.etree.ElementTree as ET
import zipfile
from zoneinfo import ZoneInfo

ORIGIN = "https://www.dane.gov.co"
INDEX = ORIGIN + "/index.php/estadisticas-por-tema/agropecuario/sistema-de-informacion-de-precios-sipsa/componente-precios-mayoristas"
PREFIX = "/files/operaciones/SIPSA/anex-SIPSADiario-"
MONTHS = "ene feb mar abr may jun jul ago sep oct nov dic".split()
LIMIT = 16 * 1024 * 1024
EXPANDED = 64 * 1024 * 1024
NS = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
REL = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}"
PKG = "{http://schemas.openxmlformats.org/package/2006/relationships}"
FIELDS = {"product_name", "market_name", "min_cop_kg", "max_cop_kg", "avg_cop_kg", "unit"}
UNITS = {"cop/kg", "cop por kg", "pesos por kilogramo", "pesos por kg", "$/kg", "precio en pesos por kilogramo"}

class ContractError(ValueError):
    pass

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        raise ContractError("redirect refused")

OPENER = urllib.request.build_opener(NoRedirect())

def get_bytes(url, limit, headers=None, data=None):
    req = urllib.request.Request(url, data=data, headers={"User-Agent": "AgroDespacho-SIPSA/1.0", **(headers or {})})
    with OPENER.open(req, timeout=35) as response:
        size = response.headers.get("Content-Length")
        if size is not None and (not size.isdigit() or int(size) > limit):
            raise ContractError("response too large")
        raw = response.read(limit + 1)
        if len(raw) > limit or (size is not None and len(raw) != int(size)):
            raise ContractError("response size mismatch")
        return raw

def source_url(day):
    return ORIGIN + PREFIX + f"{day.day:02d}{MONTHS[day.month-1]}{day.year:04d}.xlsx"

def source_date(url):
    m = re.fullmatch(re.escape(ORIGIN + PREFIX) + r"(\d{2})([a-z]{3})(\d{4})\.xlsx", url)
    if not m or m[2] not in MONTHS:
        raise ContractError("unrecognized DANE daily annex")
    day = dt.date(int(m[3]), MONTHS.index(m[2])+1, int(m[1]))
    if day < dt.date(2012, 1, 1):
        raise ContractError("source date out of range")
    return day

class Links(html.parser.HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.urls = set()
    def handle_starttag(self, tag, attrs):
        if tag != "a":
            return
        href = dict(attrs).get("href")
        if not href:
            return
        url = urllib.parse.urljoin(ORIGIN, href)
        try:
            source_date(url)
        except (ValueError, ContractError):
            return
        self.urls.add(url)

def discover(raw, today):
    parser = Links()
    parser.feed(raw.decode("utf-8", errors="strict"))
    return sorted((u for u in parser.urls if source_date(u) <= today), key=source_date, reverse=True)

def safe_xml(z, name):
    data = z.read(name)
    if b"<!DOCTYPE" in data.upper() or b"<!ENTITY" in data.upper() or b"\x00" in data:
        raise ContractError("unsupported XML declaration")
    return ET.fromstring(data)

def column_index(cell):
    m = re.fullmatch(r"([A-Z]{1,3})([1-9][0-9]{0,5})", cell or "")
    if not m:
        raise ContractError("invalid cell coordinate")
    col = 0
    for ch in m[1]:
        col = col*26 + ord(ch)-64
    row = int(m[2])
    if col > 256 or row > 20000:
        raise ContractError("worksheet exceeds supported shape")
    return row, col

def workbook(raw):
    if len(raw) > LIMIT:
        raise ContractError("file too large")
    sheets = {}
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        names = [i.filename for i in z.infolist()]
        if len(names) > 500 or len(set(names)) != len(names):
            raise ContractError("unsafe zip member count")
        if sum(i.file_size for i in z.infolist()) > EXPANDED:
            raise ContractError("expanded workbook too large")
        for i in z.infolist():
            if i.filename.startswith("/") or ".." in PurePosixPath(i.filename).parts or "\\" in i.filename or i.flag_bits & 1:
                raise ContractError("unsafe zip member")
            if i.file_size > EXPANDED or i.file_size > max(1024*1024, i.compress_size*300):
                raise ContractError("excessive compression ratio")
            if "vbaProject" in i.filename or i.filename.startswith("xl/externalLinks/"):
                raise ContractError("macros or external links refused")
        shared = []
        if "xl/sharedStrings.xml" in names:
            for si in safe_xml(z, "xl/sharedStrings.xml").findall(NS+"si"):
                text = "".join(x.text or "" for x in si.iter(NS+"t"))
                if len(text) > 4096 or len(shared) >= 100000:
                    raise ContractError("shared strings limit")
                shared.append(text)
        rels = {}
        for rel in safe_xml(z, "xl/_rels/workbook.xml.rels").findall(PKG+"Relationship"):
            if rel.get("TargetMode") == "External":
                raise ContractError("external workbook relationship")
            if not (rel.get("Type") or "").endswith("/worksheet"):
                continue
            target = rel.get("Target") or ""
            path = target.lstrip("/") if target.startswith("/") else "xl/"+target
            if not re.fullmatch(r"xl/worksheets/[A-Za-z0-9_.-]+\.xml", path):
                raise ContractError("unsupported worksheet target")
            rels[rel.get("Id")] = path
        book = safe_xml(z, "xl/workbook.xml")
        for sh in book.findall(NS+"sheets/"+NS+"sheet"):
            name = sh.get("name")
            if not name or name in sheets or len(sheets) >= 50:
                raise ContractError("invalid worksheet name/count")
            path = rels.get(sh.get(REL+"id"))
            if path is None:
                continue
            cells = {}
            for c in safe_xml(z, path).iter(NS+"c"):
                coord = column_index(c.get("r"))
                if coord in cells or len(cells) >= 300000:
                    raise ContractError("duplicate or excessive cells")
                kind = c.get("t", "n")
                value = c.findtext(NS+"v")
                if c.find(NS+"f") is not None:
                    cells[coord] = ("formula", None)
                elif kind == "s":
                    if value is None or not re.fullmatch(r"\d+", value) or int(value) >= len(shared):
                        raise ContractError("invalid shared string index")
                    cells[coord] = ("text", shared[int(value)])
                elif kind == "inlineStr":
                    cells[coord] = ("text", "".join(x.text or "" for x in c.iter(NS+"t")))
                elif kind in ("str", "n") and value is not None:
                    cells[coord] = ("number" if kind=="n" else "text", value)
                elif value is not None:
                    cells[coord] = ("unsupported", None)
            sheets[name] = cells
    if not sheets:
        raise ContractError("no readable worksheet")
    return sheets

def clean_text(value):
    if not isinstance(value, str):
        raise ContractError("text cell required")
    value = unicodedata.normalize("NFC", value.strip())
    if not value or len(value) > 180 or any(unicodedata.category(ch).startswith("C") for ch in value):
        raise ContractError("invalid source text")
    return value

def cell_value(cells, coord, *, allow_number=False):
    cell = cells.get(coord)
    if cell is None:
        raise ContractError("missing mapped cell")
    typ, value = cell
    if typ != "text" and not (allow_number and typ == "number"):
        raise ContractError("formula, error or unsupported mapped cell")
    return clean_text(value)

def price(cells, coord):
    cell = cells.get(coord)
    if cell is None or cell[0] != "number":
        raise ContractError("mapped price must be an original numeric cell")
    value = cell[1]
    if not re.fullmatch(r"\d{1,10}(\.\d{1,40})?([Ee][+-]?\d{1,2})?", value):
        raise ContractError("invalid numeric representation")
    x = decimal.Decimal(value)
    if not x.is_finite() or x <= 0 or x > decimal.Decimal("1000000000"):
        raise ContractError("price out of range")
    normalized = format(x, "f")
    if "." in normalized and len(normalized.split(".")[1]) > 40:
        raise ContractError("price precision exceeds contract")
    return x, normalized

def code_for(value, prefix):
    # Name-derived identifiers deliberately live outside DANE's numeric code namespace.
    return prefix + hashlib.sha256(value.encode("utf-8")).hexdigest()[:28]

def normalize(raw, profile, day):
    sheets = workbook(raw)
    name, header, columns = profile["sheet_name"], profile["header_row"], profile["columns"]
    if profile.get("status") != "approved" or profile.get("scope") not in {"market", "city"} or name not in sheets or not isinstance(header, int) or not 1 <= header <= 100:
        raise ContractError("profile is not approved or worksheet missing")
    if set(columns) not in (FIELDS, FIELDS | {"product_code", "market_code"}):
        raise ContractError("unsupported profile columns")
    cells = sheets[name]
    found = {}
    unit_marker = columns["unit"]
    fixed_unit = unit_marker.startswith("@")
    if fixed_unit:
        unit = cell_value(cells, column_index(unit_marker[1:])).casefold()
        if unit not in UNITS:
            raise ContractError("unit marker does not confirm COP/kg")
    for field, caption in columns.items():
        if field == "unit" and fixed_unit:
            continue
        matches = [col for (row,col),(kind,value) in cells.items() if row == header and kind == "text" and value.strip() == caption]
        if len(matches) != 1 or matches[0] in found.values():
            raise ContractError("missing or ambiguous reviewed header: "+field)
        found[field] = matches[0]
    rows = []
    seen = set()
    # Ignore fully empty mapped rows; reject partially populated rows, footnotes in mapped columns, merged-cell assumptions, and formula values.
    row_numbers = sorted({r for r,c in cells if r > header and c in found.values()})
    for r in row_numbers:
        if all(cells.get((r,c), ("text",""))[1] in ("",None) and cells.get((r,c),("text",""))[0] == "text" for c in found.values()):
            continue
        if not fixed_unit and cell_value(cells,(r,found["unit"])).casefold() not in UNITS:
            raise ContractError("row unit does not confirm COP/kg")
        product = cell_value(cells, (r,found["product_name"]))
        market = cell_value(cells, (r,found["market_name"]))
        if "product_code" in found:
            pc = cell_value(cells,(r,found["product_code"]),allow_number=True)
            mc = cell_value(cells,(r,found["market_code"]),allow_number=True)
            if not re.fullmatch(r"[A-Za-z0-9_-]{1,40}",pc) or not re.fullmatch(r"[A-Za-z0-9_-]{1,40}",mc):
                raise ContractError("invalid source code")
        else:
            pc,mc = code_for(product,"annex-p-"),code_for(market,"annex-m-")
        lo,lo_s = price(cells,(r,found["min_cop_kg"]))
        hi,hi_s = price(cells,(r,found["max_cop_kg"]))
        av,av_s = price(cells,(r,found["avg_cop_kg"]))
        if not lo <= av <= hi or (pc,mc) in seen:
            raise ContractError("inconsistent range or duplicate observation")
        seen.add((pc,mc))
        rows.append({"product_code":pc,"product_name":product,"market_code":mc,"market_name":market,"price_date":day.isoformat(),"min_cop_kg":lo_s,"max_cop_kg":hi_s,"avg_cop_kg":av_s})
        if len(rows) > 10000:
            raise ContractError("observation limit")
    if not rows:
        raise ContractError("no observations")
    return sorted(rows,key=lambda x:(x["product_code"],x["market_code"]))

def archive(raw, directory):
    digest = hashlib.sha256(raw).hexdigest()
    root = Path(directory)
    root.mkdir(mode=0o700,parents=True,exist_ok=True)
    path = root/(digest+".xlsx")
    if path.exists():
        if path.is_symlink() or hashlib.sha256(path.read_bytes()).hexdigest()!=digest:
            raise ContractError("archive integrity mismatch")
        return digest
    fd, tmp = tempfile.mkstemp(prefix=".sipsa-",dir=root)
    try:
        with os.fdopen(fd,"wb") as handle:
            handle.write(raw);handle.flush();os.fsync(handle.fileno())
        try:
            os.link(tmp,path)
        except FileExistsError:
            if path.is_symlink() or hashlib.sha256(path.read_bytes()).hexdigest()!=digest:
                raise ContractError("archive conflict")
    finally:
        os.unlink(tmp)
    return digest

def settings():
    org = str(uuid.UUID(os.environ["AGRO_SIPSA_ORG"]))
    actor = str(uuid.UUID(os.environ["AGRO_SIPSA_ACTOR"]))
    profile = str(uuid.UUID(os.environ["AGRO_SIPSA_PROFILE"]))
    base = os.environ["AGRO_SIPSA_SUPABASE_URL"].rstrip("/")
    parsed = urllib.parse.urlsplit(base)
    if not (parsed.scheme=="https" and re.fullmatch(r"[a-z0-9]+\.supabase\.co",parsed.netloc) and not parsed.path and not parsed.query and not parsed.fragment):
        raise ContractError("invalid Supabase endpoint")
    key = os.environ["AGRO_SIPSA_SERVICE_KEY"]
    if not key or len(key)>8192 or any(ch.isspace() for ch in key):
        raise ContractError("invalid service credential")
    headers={"apikey":key,"Content-Type":"application/json","Accept":"application/json"}
    if key.count(".")==2:  # legacy JWT service role only; modern secret key uses apikey
        headers["Authorization"]="Bearer "+key
    elif not key.startswith("sb_secret_"):
        raise ContractError("unsupported service credential format")
    return org,actor,profile,base,headers

def run():
    p = argparse.ArgumentParser()
    p.add_argument("mode",choices=["discover","inspect","stage"])
    p.add_argument("--date",type=dt.date.fromisoformat)
    p.add_argument("--days",type=int,default=3)
    p.add_argument("--archive",default=os.environ.get("AGRO_SIPSA_ARCHIVE",""))
    args = p.parse_args()
    today = dt.datetime.now(ZoneInfo("America/Bogota")).date()
    if not 1<=args.days<=7 or (args.date and not dt.date(2012,1,1)<=args.date<=today):
        raise ContractError("invalid date range")
    urls = [source_url(args.date)] if args.date else discover(get_bytes(INDEX,2*1024*1024),today)[:args.days]
    if not urls:
        raise ContractError("no recognized published daily annex")
    if args.mode=="discover":
        print(json.dumps([{"date":source_date(u).isoformat(),"url":u} for u in urls],ensure_ascii=False))
        return
    if args.mode=="inspect":
        data = workbook(get_bytes(urls[0],LIMIT))
        # Inspect metadata only. Never stage prices from this command.
        print(json.dumps({name:[{"row":r,"column":c,"text":value[:180]} for (r,c),(kind,value) in sorted(cells.items()) if r<=25 and kind=="text"] for name,cells in data.items()},ensure_ascii=False))
        return
    if os.environ.get("AGRO_SIPSA_ENABLED")!="true" or not args.archive:
        raise ContractError("worker disabled or durable archive unspecified")
    org,actor,profile_id,base,headers=settings()
    query=urllib.parse.urlencode({"id":"eq."+profile_id,"organization_id":"eq."+org,"status":"eq.approved","select":"id,sheet_name,header_row,columns,scope,status"})
    profiles=json.loads(get_bytes(base+"/rest/v1/sipsa_acquisition_profiles?"+query,65536,headers))
    if not isinstance(profiles,list) or len(profiles)!=1:
        raise ContractError("approved profile not available")
    for url in reversed(urls):
        day=source_date(url)
        raw=get_bytes(url,LIMIT)
        digest=archive(raw,args.archive)
        rows=normalize(raw,profiles[0],day)
        payload={"org":org,"actor":actor,"profile_key":profile_id,"p":{"source_url":url,"publication_date":day.isoformat(),"source_sha256":digest,"source_bytes":len(raw),"archive_reference":digest+".xlsx","rows":rows}}
        response=json.loads(get_bytes(base+"/rest/v1/rpc/sipsa_stage_acquisition",65536,headers,json.dumps(payload,ensure_ascii=False).encode("utf-8")))
        if not isinstance(response,dict) or response.get("state") not in {"staged","existing"} or response.get("row_count")!=len(rows):
            raise ContractError("unconfirmed staging result")
        print(json.dumps({"date":day.isoformat(),"state":response["state"],"rows":response["row_count"],"batches":response["batch_count"],"acquisition":response["id"]}))

if __name__ == "__main__":
    try:
        run()
    except (ContractError, ValueError, KeyError, OSError, ET.ParseError, zipfile.BadZipFile, urllib.error.URLError) as exc:
        # Do not print remote response bodies, headers, environment or credentials.
        print("SIPSA acquisition stopped: "+(str(exc) if isinstance(exc,ContractError) else type(exc).__name__),file=sys.stderr)
        sys.exit(1)
