"""Conservative two-pass extraction. A high OCR confidence is not a verification."""
from extraction import extract
from identity import classification

def combine_passes(primary, secondary, category):
    if not primary and not secondary:
        return "", {}, ["Sin texto reconocible."], None
    # Preserve only the primary readable text as raw text; the secondary contributes
    # confirmed or contradictory field candidates, not a second copy of personal data.
    raw = "\n".join(t for t,_,_ in primary).strip()
    alt = "\n".join(t for t,_,_ in secondary).strip()
    hints = {classification(x) for x in (raw,alt) if x}
    if hints.intersection({"identity","license","conflict"}):
        raise ValueError("protected_document")
    a,wa=extract(primary,category)
    b,wb=extract(secondary,category)
    proposals={}
    warnings=list(dict.fromkeys(wa+wb))
    for key in sorted(set(a)|set(b)):
        first,second=a.get(key),b.get(key)
        # A conflict *within* either pass must not be rescued by the other.
        if ("Valores contradictorios: "+key) in warnings:
            continue
        if first and second:
            if first["value"]!=second["value"]:
                warnings.append("Lecturas ópticas contradictorias entre pasadas: "+key)
                continue
            proposals[key]={**first,"confidence":min(first["confidence"],second["confidence"])}
        else:
            warnings.append("Campo no corroborado por ambas pasadas: "+key)
    if not proposals:
        warnings.append("No hay campos corroborados; requiere transcripción manual.")
    total=sum(n for _,_,n in primary)
    mean=round(sum(c*n for _,c,n in primary)/total,2) if total else None
    return raw,proposals,list(dict.fromkeys(warnings))[:20],mean
