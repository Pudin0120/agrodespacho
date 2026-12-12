#!/usr/bin/env python3
"""Local ERP logical backup, authenticated encryption and isolated recovery drill."""
import argparse
import datetime as dt
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tarfile
import tempfile
import urllib.parse
import urllib.request

CONTAINER = "supabase_db_agrodespacho"
API = "http://127.0.0.1:54321"
BUCKET = "agro-evidence"
MAX_TOTAL = 2 * 1024**3
MAX_OBJECT = 5 * 1024**2
NAME = re.compile(r"^[a-z_][a-z0-9_]*$")
DIGEST = re.compile(r"^[a-f0-9]{64}$")
OBJECT = re.compile(r"^[a-zA-Z0-9/_\-.]+$")
FORMAT = 2
# Static, migration-owned catalog; never grant an exception to business data.
MIGRATION_SEEDED = {('public', 'fi_account_buckets')}

def run(args, **kw):
    return subprocess.run(args, check=True, **kw)

def require_local_docker():
    endpoint=os.environ.get("DOCKER_HOST") or run(["docker","context","inspect","--format","{{.Endpoints.docker.Host}}"],stdout=subprocess.PIPE,text=True).stdout.strip()
    if not endpoint.startswith("unix://"):
        raise ValueError("Only a local Unix Docker socket is supported")

def db(args, **kw):
    return run(["docker","exec","-i","-e","PGTZ=UTC",CONTAINER,*args], **kw)

def query(sql):
    return db(["psql","-X","-qAt","-v","ON_ERROR_STOP=1","-U","postgres","-d","postgres","-c",sql], stdout=subprocess.PIPE, text=True).stdout.strip()

def rows(sql):
    return json.loads(query("select coalesce(jsonb_agg(to_jsonb(q)), '[]'::jsonb) from ("+sql+") q"))

def digest(path):
    h=hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda:f.read(1024*1024),b""):
            h.update(chunk)
    return h.hexdigest()

def metadata():
    return {"postgres_major":int(query("show server_version_num"))//10000,
            "migrations":[r["version"] for r in rows("select version from supabase_migrations.schema_migrations order by version")]}

def inventory():
    tables=rows("""select n.nspname as schema,c.relname as table from pg_class c join pg_namespace n on n.oid=c.relnamespace
     where c.relkind='r' and (n.nspname in ('public','private') or (n.nspname='auth' and c.relname in ('users','identities','mfa_factors'))) order by 1,2""")
    for t in tables:
        if not NAME.fullmatch(t["schema"]) or not NAME.fullmatch(t["table"]):
            raise ValueError("Unexpected relation identifier")
        name='"'+t["schema"]+'"."'+t["table"]+'"'
        # Hash sorted per-row SHA256 values so row order does not matter.
        t.update(json.loads(query("select jsonb_build_object('count',count(*),'digest',encode(sha256(convert_to(coalesce(string_agg(h,'' order by h),''),'UTF8')),'hex')) from (select encode(sha256(convert_to(to_jsonb(t)::text,'UTF8')),'hex') h from "+name+" t) x")))
    return tables

def sequences():
    result=rows("select schemaname as schema,sequencename as name from pg_sequences where schemaname in ('public','private') order by 1,2")
    for s in result:
        if not NAME.fullmatch(s["schema"]) or not NAME.fullmatch(s["name"]):
            raise ValueError("Unexpected sequence identifier")
        name='"'+s["schema"]+'"."'+s["name"]+'"'
        s.update(json.loads(query("select to_jsonb(x) from (select last_value,is_called from "+name+") x")))
    return result

def evidence_inventory():
    records=rows("""select e.object_path as path,e.byte_size as size,e.declared_sha256 as sha256,e.mime_type as mime,e.status,
    (o.id is not null) as stored from public.evidence_files e left join storage.objects o on o.bucket_id='agro-evidence' and o.name=e.object_path order by e.object_path""")
    orphans=query("select count(*) from storage.objects o where o.bucket_id='agro-evidence' and not exists(select 1 from public.evidence_files e where e.object_path=o.name)")
    if int(orphans):
        raise ValueError("Orphan evidence object: resolve before taking a complete backup")
    result=[]
    for r in records:
        if r["status"] in ("submitted","approved","rejected") and not r["stored"]:
            raise ValueError("Verified evidence object is missing")
        if r["stored"]:
            if not OBJECT.fullmatch(r["path"]) or any(x in ("",".","..") for x in r["path"].split("/")) or not DIGEST.fullmatch(r["sha256"]) or not 1<=r["size"]<=MAX_OBJECT:
                raise ValueError("Invalid evidence metadata")
            result.append({k:r[k] for k in ("path","size","sha256","mime")})
    return result

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,*args,**kwargs):
        raise ValueError("Storage redirected outside the fixed local endpoint")

def storage(record, data=None):
    key=os.environ.get("SUPABASE_EVIDENCE_SERVER_KEY")
    if os.environ.get("NEXT_PUBLIC_SUPABASE_URL",API)!=API or not key:
        raise ValueError("Only the fixed local Storage endpoint is supported")
    url=API+"/storage/v1/object/"+("authenticated/" if data is None else "")+BUCKET+"/"+urllib.parse.quote(record["path"],safe="/")
    headers={"apikey":key,"Authorization":"Bearer "+key}
    if data is not None:
        headers.update({"Content-Type":record["mime"],"x-upsert":"false"})
    req=urllib.request.Request(url,data=data,headers=headers,method="POST" if data is not None else "GET")
    with urllib.request.build_opener(NoRedirect()).open(req,timeout=45) as response:
        body=response.read(MAX_OBJECT+1)
    if data is None and (len(body)!=record["size"] or hashlib.sha256(body).hexdigest()!=record["sha256"]):
        raise ValueError("Evidence content does not match its registered digest")
    return body

def backup(output,recipient,quiesced):
    if not quiesced:
        raise ValueError("Explicitly stop application writes and workers before backup (--quiesced)")
    if not re.fullmatch(r"age1[0-9a-z]{58,100}",recipient):
        raise ValueError("A native age X25519 public recipient is required")
    require_local_docker()
    output=Path(output).resolve()
    if output.suffix!=".age" or output.exists():
        raise ValueError("Use a new .age destination; existing backups are never overwritten")
    output.parent.mkdir(mode=0o700,parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="agro-backup-") as td:
        root=Path(td)
        start=metadata()
        if int(query("select count(*) from auth.mfa_factors where factor_type::text<>'totp'")):
            raise ValueError("This local recovery format supports TOTP factors only; other factors require a separately verified provider recovery")
        tables=inventory()
        sequence_state=sequences()
        objects=evidence_inventory()
        if sum(x["size"] for x in objects)>MAX_TOTAL//2:
            raise ValueError("Evidence exceeds configured local backup capacity")
        dump=root/"database.dump"
        with dump.open("wb") as f:
            db(["pg_dump","-U","postgres","-d","postgres","--format=custom","--data-only","--no-owner","--no-privileges","--table=public.*","--table=private.*","--table=auth.users","--table=auth.identities","--table=auth.mfa_factors"],stdout=f)
        if not 0<dump.stat().st_size<=MAX_TOTAL//2:
            raise ValueError("Invalid or excessive database archive size")
        for i,r in enumerate(objects):
            r["entry"]="objects/"+str(i).zfill(8)+".bin"
            path=root/r["entry"];path.parent.mkdir(exist_ok=True)
            path.write_bytes(storage(r))
        if metadata()!=start or inventory()!=tables or sequences()!=sequence_state or evidence_inventory()!=[{k:r[k] for k in ("path","size","sha256","mime")} for r in objects]:
            raise ValueError("Source changed during capture; backup refused")
        manifest={"format":FORMAT,"created_at":dt.datetime.now(dt.timezone.utc).isoformat(),"source":"local-agrodespacho","scope":"ERP data, auth users/identities/TOTP factors, evidence object bytes; excludes sessions, MFA challenges and managed configuration","database":start,"tables":tables,"sequences":sequence_state,"dump":{"entry":"database.dump","size":dump.stat().st_size,"sha256":digest(dump)},"objects":objects}
        (root/"manifest.json").write_text(json.dumps(manifest,sort_keys=True,separators=(",",":")),encoding="utf-8")
        archive=root/"backup.tar"
        with tarfile.open(archive,"w") as tar:
            for name in ["manifest.json","database.dump",*[r["entry"] for r in objects]]:
                tar.add(root/name,arcname=name,recursive=False)
        if archive.stat().st_size>MAX_TOTAL:
            raise ValueError("Archive exceeds capacity")
        # Same-directory staging plus exclusive hard link prevents replacement of an existing backup.
        fd,tmp=tempfile.mkstemp(prefix=".agro-",suffix=".tmp",dir=output.parent)
        os.close(fd)
        try:
            with open(tmp,"wb") as f:
                run(["age","-r",recipient,str(archive)],stdout=f)
                f.flush();os.fsync(f.fileno())
            os.link(tmp,output)
            directory_fd=os.open(output.parent,os.O_RDONLY|os.O_DIRECTORY)
            try: os.fsync(directory_fd)
            finally: os.close(directory_fd)
        finally:
            os.unlink(tmp)
        print("Encrypted backup created:",len(tables),"tables,",len(objects),"evidence objects")

def unpack(archive,identity,root):
    if Path(archive).stat().st_size>MAX_TOTAL+1024*1024:
        raise ValueError("Encrypted archive exceeds capacity")
    identity=Path(identity)
    if not identity.is_file() or identity.stat().st_mode&0o077:
        raise ValueError("Identity file must be private (0600)")
    tarpath=root/"payload.tar"
    with tarpath.open("wb") as f:
        run(["age","-d","-i",str(identity),str(archive)],stdout=f)
    if tarpath.stat().st_size>MAX_TOTAL:
        raise ValueError("Decrypted archive exceeds capacity")
    names=set()
    with tarfile.open(tarpath,"r:") as tar:
        total=0
        for member in tar:
            name=member.name
            if not member.isfile() or name in names or not (name in ("manifest.json","database.dump") or re.fullmatch(r"objects/[0-9]{8}\.bin",name)):
                raise ValueError("Unexpected or unsafe archive member")
            total+=member.size
            cap=16*1024**2 if name=="manifest.json" else MAX_TOTAL//2 if name=="database.dump" else MAX_OBJECT
            if member.size<1 or member.size>cap or total>MAX_TOTAL:
                raise ValueError("Archive size limit exceeded")
            dest=root/name;dest.parent.mkdir(exist_ok=True)
            with tar.extractfile(member) as src,dest.open("xb") as target:
                shutil.copyfileobj(src,target,1024*1024)
            names.add(name)
    m=json.loads((root/"manifest.json").read_text(encoding="utf-8"))
    if m["format"]!=FORMAT or m["source"]!="local-agrodespacho" or m["dump"]["entry"]!="database.dump":
        raise ValueError("Unsupported archive format; version 1 excluded MFA and must not be restored by this version")
    if not isinstance(m.get("tables"),list) or not isinstance(m.get("sequences"),list) or not isinstance(m.get("objects"),list):
        raise ValueError("Invalid inventory manifest")
    keys=set()
    for t in m["tables"]:
        k=(t["schema"],t["table"])
        if k in keys or not all(NAME.fullmatch(x) for x in k) or not isinstance(t["count"],int) or t["count"]<0 or not DIGEST.fullmatch(t["digest"]):
            raise ValueError("Invalid table fingerprint")
        keys.add(k)
    if ('auth','mfa_factors') not in keys:
        raise ValueError('MFA factor inventory missing')
    expected={"manifest.json","database.dump"}
    paths=set()
    for i,r in enumerate(m["objects"]):
        if r["entry"]!="objects/"+str(i).zfill(8)+".bin" or r["path"] in paths or not OBJECT.fullmatch(r["path"]) or any(x in ("",".","..") for x in r["path"].split("/")) or r["mime"] not in ("image/jpeg","image/png","image/webp","application/pdf"):
            raise ValueError("Invalid evidence manifest")
        expected.add(r["entry"]);paths.add(r["path"])
    if expected!=names:
        raise ValueError("Archive member set differs from manifest")
    for r in [m["dump"],*m["objects"]]:
        p=root/r["entry"]
        if p.stat().st_size!=r["size"] or digest(p)!=r["sha256"]:
            raise ValueError("Archive content integrity mismatch")
    return m

def restore_baseline(before, expected):
    """Only byte-identical migration-owned reference tables may be populated."""
    source = {(t["schema"], t["table"]): t for t in expected}
    if set(source) != {(t["schema"], t["table"]) for t in before}:
        raise ValueError("Restore target relation list differs")
    preserved = set()
    for t in before:
        key = (t["schema"], t["table"])
        if key in MIGRATION_SEEDED:
            if t != source[key]:
                raise ValueError("Migration-owned reference fingerprint differs")
            if t["count"]:
                preserved.add(key)
        elif t["count"]:
            raise ValueError("Restore target is not empty")
    return preserved

def restore_toc(toc, preserved):
    """Skip only TABLE DATA entries already verified against the manifest."""
    found = set()
    result = []
    for line in toc.splitlines():
        match = re.match(r"^\d+;\s+\d+\s+\d+\s+TABLE DATA\s+(\w+)\s+(\w+)(?:\s|$)", line)
        key = match.groups() if match else None
        if key in preserved:
            if key in found:
                raise ValueError("Duplicate migration-owned data entry")
            found.add(key)
            result.append(";" + line)
        else:
            result.append(line)
    if found != preserved:
        raise ValueError("Missing migration-owned data entry")
    return "\n".join(result) + "\n"

def restore_drill(root,m):
    # Never offer a general destructive restore. CI uses a fresh, disposable local stack.
    if os.environ.get("CI")!="true" or os.environ.get("GITHUB_ACTIONS")!="true" or os.environ.get("AGRO_RESTORE_DRILL")!="fresh-local-ci":
        raise ValueError("Restore is restricted to a disposable CI recovery drill")
    require_local_docker()
    if metadata()!=m["database"]:
        raise ValueError("Postgres or migration version mismatch")
    before=inventory()
    if evidence_inventory() or int(query("select count(*) from auth.sessions")) or int(query("select count(*) from auth.mfa_challenges")):
        raise ValueError("Restore target is not empty")
    preserved = restore_baseline(before, m["tables"])
    # Local stack only: managed Auth relations are owned by Supabase, not postgres.
    # Refuse unless the isolated container exposes its actual administrative superuser.
    role=db(["psql","-X","-qAt","-v","ON_ERROR_STOP=1","-U","supabase_admin","-d","postgres","-c","select rolsuper from pg_roles where rolname=current_user"],stdout=subprocess.PIPE,text=True).stdout.strip()
    if role!="t":
        raise ValueError("Local restore administrator is not a superuser")
    args=["pg_restore","-U","supabase_admin","-d","postgres","--data-only","--no-owner","--no-privileges","--disable-triggers","--single-transaction","--exit-on-error"]
    toc_path = None
    try:
        if preserved:
            with (root/"database.dump").open("rb") as f:
                toc = db(["pg_restore","--list"],stdin=f,stdout=subprocess.PIPE,text=True).stdout
            filtered = restore_toc(toc, preserved)
            toc_path = db(["sh","-c","umask 077; mktemp /tmp/agro-restore-toc.XXXXXXXX"],stdout=subprocess.PIPE,text=True).stdout.strip()
            if not re.fullmatch(r"/tmp/agro-restore-toc\.[A-Za-z0-9]{8}",toc_path):
                toc_path = None
                raise ValueError("Unexpected restore list path")
            db(["sh","-c",'cat > "$1"',"sh",toc_path],input=filtered,text=True)
            args.append("--use-list="+toc_path)
        with (root/"database.dump").open("rb") as f:
            db(args,stdin=f)
    finally:
        if toc_path:
            db(["rm","-f","--",toc_path])
    if inventory()!=m["tables"] or sequences()!=m["sequences"]:
        raise ValueError("Restored table counts or contents differ")
    if int(query("select count(*) from auth.sessions")) or int(query("select count(*) from auth.mfa_challenges")):
        raise ValueError("Sessions and MFA challenges must never be restored")
    for r in m["objects"]:
        storage(r,(root/r["entry"]).read_bytes())
        storage(r)
    expected=[{k:r[k] for k in ("path","size","sha256","mime")} for r in m["objects"]]
    if evidence_inventory()!=expected:
        raise ValueError("Restored evidence inventory differs")
    print("PASS: isolated recovery; exact table and sequence fingerprints, no restored sessions, evidence digests verified")

def main():
    os.umask(0o077)
    parser=argparse.ArgumentParser()
    sub=parser.add_subparsers(dest="action",required=True)
    b=sub.add_parser("backup");b.add_argument("--output",required=True);b.add_argument("--recipient",required=True);b.add_argument("--quiesced",action="store_true")
    for name in ("verify","restore-drill"):
        p=sub.add_parser(name);p.add_argument("--archive",required=True);p.add_argument("--identity",required=True)
    args=parser.parse_args()
    if args.action=="backup":
        backup(args.output,args.recipient,args.quiesced)
    else:
        with tempfile.TemporaryDirectory(prefix="agro-verify-") as td:
            root=Path(td);m=unpack(args.archive,args.identity,root)
            if args.action=="verify":
                print("PASS: authenticated encryption and archive integrity;",len(m["tables"]),"tables,",len(m["objects"]),"objects")
            else:
                restore_drill(root,m)

if __name__=="__main__":
    try:
        main()
    except Exception as e:
        # Do not log credentials, object paths, or sensitive SQL content.
        print("Backup operation failed:",str(e) if isinstance(e,ValueError) else type(e).__name__,file=sys.stderr)
        sys.exit(1)
