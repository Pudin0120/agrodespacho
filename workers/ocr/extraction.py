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

# Additional fields require a known document category. Keep the original
# generic labels for backward-compatible extraction of existing documents.
EXTRA_LABELS = {
    "gross_kg": r"peso bruto(?:\s*\(?kg\)?)?\s*:\s*([0-9][0-9., ]*)\s*(?:kg)?",
    "tare_kg": r"(?:peso tara|tara)(?:\s*\(?kg\)?)?\s*:\s*([0-9][0-9., ]*)\s*(?:kg)?",
    "net_kg": r"peso neto(?:\s*\(?kg\)?)?\s*:\s*([0-9][0-9., ]*)\s*(?:kg)?",
    "scale_name": r"(?:bascula|identificacion de bascula)\s*:\s*(.{1,160})",
    "ticket_reference": r"(?:ticket|tiquete|comprobante de pesaje)(?:\s+(?:n(?:o|ro)?\.?|numero))?\s*:\s*(.{1,160})",
    "subtotal_amount": r"subtotal\s*:\s*\$?\s*([0-9][0-9., ]*)",
    "tax_amount": r"(?:total impuestos|iva|valor iva)\s*:\s*\$?\s*([0-9][0-9., ]*)",
    "discount_amount": r"(?:descuento|total descuentos)\s*:\s*\$?\s*([0-9][0-9., ]*)",
    "freight_amount": r"(?:flete|valor flete|valor del flete)\s*:\s*\$?\s*([0-9][0-9., ]*)",
    "unloading_amount": r"(?:valor descargue|costo descargue|valor de descargue)\s*:\s*\$?\s*([0-9][0-9., ]*)",
    "transport_reference": r"(?:remesa|manifiesto|orden de transporte)(?:\s+(?:n(?:o|ro)?\.?|numero))?\s*:\s*(.{1,160})",
}
WEIGHING_FIELDS = ("gross_kg", "tare_kg", "net_kg", "scale_name", "ticket_reference")
INVOICE_FIELDS = ("subtotal_amount", "tax_amount", "discount_amount", "freight_amount", "unloading_amount")
TRANSPORT_FIELDS = ("transport_reference", "freight_amount", "unloading_amount")
MONEY_FIELDS = {"unit_price", "total_amount", *INVOICE_FIELDS}
NUMBER_FIELDS = {"quantity", "weight_kg", "gross_kg", "tare_kg", "net_kg", *MONEY_FIELDS}

def profile_labels(category):
    labels = dict(LABELS)
    extras = set()
    if category in ("lot_receipt", "dispatch_photo", "delivery_proof", "unloading_proof"):
        extras.update(WEIGHING_FIELDS)
        # Avoid duplicate net and generic weight proposals from a single label.
        labels["weight_kg"] = r"peso\s*(?:\(?kg\)?|kilogramos)\s*:\s*([0-9][0-9., ]*)"
    if category == "invoice_original":
        extras.update(INVOICE_FIELDS)
    if category in ("dispatch_photo", "delivery_proof", "unloading_proof"):
        extras.update(TRANSPORT_FIELDS)
    labels.update((key, EXTRA_LABELS[key]) for key in EXTRA_LABELS if key in extras)
    return labels

def extract(lines, category=None):
    candidates = defaultdict(list)
    warnings = []
    labels = profile_labels(category)
    for original, confidence, _ in lines:
        normalized = fold(original)
        for key, pattern in labels.items():
            match = re.fullmatch(pattern, normalized.strip(), re.I)
            if not match:
                continue
            value = match.group(1).strip()
            if key in NUMBER_FIELDS:
                value = decimal_value(value, key in MONEY_FIELDS)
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
    # Explicit arithmetic checks are warnings, not invented values.
    weights = {key: Decimal(proposals[key]["value"]) for key in ("gross_kg", "tare_kg", "net_kg") if key in proposals}
    if ("gross_kg" in weights and (weights["gross_kg"] <= 0
            or weights.get("tare_kg", 0) > weights["gross_kg"]
            or weights.get("net_kg", 0) > weights["gross_kg"])):
        warnings.append("Peso bruto, tara o neto incompatibles; revisar comprobante.")
    if len(weights) == 3 and weights["gross_kg"] - weights["tare_kg"] != weights["net_kg"]:
        warnings.append("Peso bruto menos tara no coincide con neto.")
    if all(k in proposals for k in ("subtotal_amount", "tax_amount", "discount_amount", "total_amount")):
        subtotal, tax, discount, total = (Decimal(proposals[k]["value"]) for k in
                                         ("subtotal_amount", "tax_amount", "discount_amount", "total_amount"))
        if subtotal + tax - discount != total:
            warnings.append("Subtotal más impuestos menos descuentos no coincide con total; verificar otros cargos.")
    if not proposals:
        warnings.append("Sin campos inequívocos; requiere transcripción humana.")
    if any(p["confidence"] < 80 for p in proposals.values()):
        warnings.append("Hay campos con confianza de lectura baja.")
    return proposals, list(dict.fromkeys(warnings))[:20]
