"""Conservative local classification and comparison; return no extracted personal data."""
import re
from extraction import fold, date_value

def classification(text):
    lines=[fold(s).strip() for s in text.splitlines() if s.strip()]
    matches=set()
    for line in lines[:30]:
        if re.fullmatch(r"(?:cedula de ciudadania|cedula de extranjeria|tarjeta de identidad)(?: colombiana)?",line):
            matches.add("identity")
        if re.fullmatch(r"licencia de conduccion(?: colombiana)?",line):
            matches.add("license")
        if re.fullmatch(r"factura(?: electronica)?(?: de venta)?(?:\s+(?:no\.?|numero)?\s*[:#]?\s*[a-z0-9-]+)?",line):
            matches.add("invoice")
        if re.fullmatch(r"(?:tiquete|ticket|comprobante) de pesaje(?:\s*[:#]?\s*[a-z0-9-]+)?",line):
            matches.add("weighing")
        if re.fullmatch(r"(?:remesa|manifiesto)(?: de carga| de transporte)?(?:\s*[:#]?\s*[a-z0-9-]+)?",line):
            matches.add("transport")
    if len(matches)>1:
        return "conflict"
    return next(iter(matches),"uncertain")

def compare_candidates(values, expected):
    if not expected or len(values)!=1:
        return "uncertain"
    return "match" if next(iter(values))==expected else "mismatch"

def normalize_number(value):
    if not isinstance(value,str):
        return None
    value=value.strip()
    # Preserve leading zeros; accept only unambiguous numeric IDs and grouping.
    if re.fullmatch(r"\d{4,15}",value):
        return value
    if re.fullmatch(r"\d{1,3}(?:[. ]\d{3}){1,4}",value):
        return re.sub(r"[. ]","",value)
    return None

def compare_identity(text, job):
    kind=classification(text)
    numbers=set()
    categories=set()
    expiries=set()
    for original in text.splitlines():
        line=fold(original).strip()
        found=re.fullmatch(r"(?:numero de (?:identificacion|documento|cedula)|identificacion|cedula|c\.c\.)\s*[:#]\s*([0-9. ]{4,25})",line)
        if found:
            value=normalize_number(found.group(1))
            if value:
                numbers.add(value)
        found=re.fullmatch(r"categoria\s*:\s*(a1|a2|b1|b2|b3|c1|c2|c3)",line)
        if found:
            categories.add(found.group(1).upper())
        found=re.fullmatch(r"(?:vencimiento|fecha de vencimiento|valida hasta)\s*:\s*(\d{4}-\d{2}-\d{2}|\d{1,2}[/-]\d{1,2}[/-]\d{4})",line)
        if found:
            value=date_value(found.group(1))
            if value:
                expiries.add(value)
    license_doc=job["category"]=="driver_license"
    return {"classification":kind if kind in ("identity","license","uncertain","conflict") else "conflict",
            "number_match":compare_candidates(numbers,normalize_number(job.get("expected_number"))),
            "category_match":compare_candidates(categories,job.get("expected_license_category")) if license_doc else "not_applicable",
            "expiry_match":compare_candidates(expiries,job.get("expected_expiry")) if license_doc else "not_applicable"}
