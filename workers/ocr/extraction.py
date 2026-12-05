"""Conservative Spanish extraction; never infer absent or conflicting values."""
import csv
import io
import re
import unicodedata
from collections import defaultdict
from datetime import date
from decimal import Decimal, InvalidOperation

def fold(text):
    return "".join(c for c in unicodedata.normalize("NFD", text.casefold())
                   if not unicodedata.combining(c))

def decimal_value(value, money=False):
    value = value.strip().replace("$", "").strip()
    if not re.fullmatch(r"[0-9][0-9., ]{0,25}", value):
        return None
    if " " in value:
        if not re.fullmatch(r"\d{1,3}(?: \d{3})+(?:,\d{1,3})?", value):
            return None
        value = value.replace(" ", "")
    if "." in value and "," in value:
        if not re.fullmatch(r"\d{1,3}(?:\.\d{3})+,\d{1,3}", value):
            return None
        value = value.replace(".", "").replace(",", ".")
    elif "," in value:
        if not re.fullmatch(r"\d+,\d{1,3}", value):
            return None
        value = value.replace(",", ".")
    elif "." in value:
        if re.fullmatch(r"\d{1,3}(?:\.\d{3})+", value):
            if not money and value.count(".") == 1:
                return None  # ambiguous fractional measurement vs grouping
            value = value.replace(".", "")
        elif not re.fullmatch(r"\d+\.\d{1,2}", value):
            return None
    try:
        number = Decimal(value)
    except InvalidOperation:
        return None
    if not 0 <= number < Decimal("1000000000000"):
        return None
    result = format(number, "f")
    return result if re.fullmatch(r"\d{1,12}(?:\.\d{1,3})?", result) else None

def date_value(value):
    try:
        if re.fullmatch(r"\d{4}-\d{2}-\d{2}", value):
            return date.fromisoformat(value).isoformat()
        match = re.fullmatch(r"(\d{1,2})[/-](\d{1,2})[/-](\d{4})", value)
        if match:
            d, m, y = map(int, match.groups())
            return date(y, m, d).isoformat()
    except ValueError:
        pass
    return None

def read_tsv(text):
    grouped = defaultdict(list)
    for row in csv.DictReader(io.StringIO(text), delimiter="\t", quoting=csv.QUOTE_NONE):
        try:
            if row["level"] != "5" or not row["text"].strip():
                continue
            conf = float(row["conf"])
            if not 0 <= conf <= 100:
                continue
            key = tuple(row[k] for k in ("page_num", "block_num", "par_num", "line_num"))
            grouped[key].append((row["text"].strip(), conf))
        except (KeyError, ValueError, AttributeError, TypeError):
            continue
    return [(" ".join(word for word, _ in words),
             round(sum(c for _, c in words)/len(words), 2), len(words))
            for words in grouped.values()]

# Only explicit labels; no implicit NIT/cédula extraction.
LABELS = {
    "document_number": r"(?:factura|documento soporte|comprobante)(?:\s+(?:n(?:o|ro)?\.?|numero))?\s*[:#]\s*([A-Z0-9-]{1,80})",
    "document_date": r"(?:fecha(?: de emision)?)\s*:\s*(\d{4}-\d{2}-\d{2}|\d{1,2}[/-]\d{1,2}[/-]\d{4})",
    "plate": r"placa\s*:\s*([A-Z0-9-]{4,12})",
    "quantity": r"(?:cantidad|bultos)\s*:\s*([0-9][0-9., ]*)",
    "weight_kg": r"(?:peso(?: neto)?\s*(?:\(?kg\)?|kilogramos))\s*:\s*([0-9][0-9., ]*)",
    "unit_price": r"(?:precio unitario|valor por bulto)\s*:\s*\$?\s*([0-9][0-9., ]*)",
    "total_amount": r"(?:total a pagar|valor total|total)\s*:\s*\$?\s*([0-9][0-9., ]*)",
    "destination": r"destino\s*:\s*(.{1,160})",
    "reference": r"referencia\s*:\s*(.{1,160})",
}

def extract(lines):
    candidates = defaultdict(list)
    warnings = []
    for original, confidence, _ in lines:
        normalized = fold(original)
        for key, pattern in LABELS.items():
            match = re.fullmatch(pattern, normalized.strip(), re.I)
            if not match:
                continue
            value = match.group(1).strip()
            if key in ("quantity", "weight_kg", "unit_price", "total_amount"):
                value = decimal_value(value, key in ("unit_price", "total_amount"))
            elif key == "document_date":
                value = date_value(value)
            elif key in ("document_number", "plate"):
                value = value.upper()
            else:
                # Preserve original accent and case by re-matching the label boundary.
                value = original.split(":", 1)[1].strip()
            if value and 0 < len(value) <= 160 and not any(ord(c)<32 or ord(c)==127 for c in value):
                candidates[key].append({"value": value, "confidence": confidence,
                                        "source": original[:300]})
            else:
                warnings.append("Formato ambiguo o inválido: " + key)
    proposals = {}
    for key, values in candidates.items():
        if len({v["value"] for v in values}) > 1:
            warnings.append("Valores contradictorios: " + key)
        else:
            proposals[key] = max(values, key=lambda v:v["confidence"])
    if all(k in proposals for k in ("quantity", "unit_price", "total_amount")):
        q, u, t = (Decimal(proposals[k]["value"]) for k in ("quantity", "unit_price", "total_amount"))
        if abs(q*u-t) > Decimal("0.01"):
            warnings.append("Cantidad por precio no coincide con total; revisar descuentos e impuestos.")
    if not proposals:
        warnings.append("Sin campos inequívocos; requiere transcripción humana.")
    if any(p["confidence"] < 80 for p in proposals.values()):
        warnings.append("Hay campos con confianza de lectura baja.")
    return proposals, list(dict.fromkeys(warnings))[:20]
