"""Run a bounded, explicitly scoped OCR batch using an authenticated user token."""
import argparse
import getpass
import hashlib
import json
import os
import re
import resource
import shutil
import subprocess
import sys
import signal
import time
import tempfile
import urllib.error
import urllib.parse
import urllib.request
import uuid
from pathlib import Path
from extraction import extract, read_tsv
from identity import classification, compare_identity
from consensus import combine_passes

MAX_FILE = 5 * 1024 * 1024
MAX_OUTPUT = 8 * 1024 * 1024
BUCKET = "agro-evidence"

class Failure(Exception):
    def __init__(self, code):
        self.code = code
        super().__init__(code)

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None

class Client:
    def __init__(self, url, key, token, org):
        parsed = urllib.parse.urlsplit(url)
        if (parsed.scheme != "https" and not (parsed.scheme == "http" and parsed.hostname in ("localhost","127.0.0.1","::1"))) or parsed.username or parsed.password or parsed.query or parsed.fragment or parsed.path not in ("","/"):
            raise ValueError("Use HTTPS or a loopback Supabase URL")
        self.url, self.key, self.token, self.org = url.rstrip("/"), key, token, str(uuid.UUID(org))
        self.opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect())
    def request(self, path, payload=None, limit=MAX_OUTPUT):
        headers = {"apikey":self.key,"Authorization":"Bearer "+self.token}
        data = None
        if payload is not None:
            headers["Content-Type"]="application/json"
            data=json.dumps(payload,ensure_ascii=False).encode()
        req=urllib.request.Request(self.url+path,data=data,headers=headers)
        with self.opener.open(req,timeout=30) as response:
            result=response.read(limit+1)
            if len(result)>limit:
                raise Failure("limits")
            return result
    def rpc(self, act, payload):
        request={"org":self.org,"req":str(uuid.uuid4()),"act":act,"p":payload}
        # Only retry an identical request after transport failure.
        for attempt in range(2):
            try:
                return json.loads(self.request("/rest/v1/rpc/"+("driver_document_command" if act.startswith("identity.") else "ocr_command"),request,160000))
            except (TimeoutError, urllib.error.URLError) as exc:
                if isinstance(exc,urllib.error.HTTPError) or attempt:
                    raise
    def download(self, job):
        path=job["object_path"]
        if not re.fullmatch(re.escape(self.org)+r"/[0-9a-f-]{36}",path):
            raise Failure("integrity")
        try:
            content=self.request("/storage/v1/object/authenticated/"+BUCKET+"/"+urllib.parse.quote(path,safe="/"),limit=MAX_FILE)
        except urllib.error.HTTPError as exc:
            if exc.code in (400,404):
                raise Failure("missing_file") from None
            raise Failure("engine") from None
        if len(content)!=job["byte_size"] or hashlib.sha256(content).hexdigest()!=job["sha256"]:
            raise Failure("integrity")
        return content

def limits():
    resource.setrlimit(resource.RLIMIT_AS,(1024**3,1024**3))
    resource.setrlimit(resource.RLIMIT_FSIZE,(64*1024**2,64*1024**2))
    resource.setrlimit(resource.RLIMIT_CPU,(90,95))
    resource.setrlimit(resource.RLIMIT_CORE,(0,0))

def sandbox(work, args, timeout=60):
    # Linux only. Fail closed without bubblewrap; no host credential environment or network.
    if not shutil.which("bwrap"):
        raise Failure("engine")
    cmd=["bwrap","--unshare-all","--die-with-parent","--new-session",
         "--ro-bind","/usr","/usr","--proc","/proc","--dev","/dev",
         "--tmpfs","/tmp","--dir","/etc","--bind",str(work),"/work","--chdir","/work"]
    for path in ("/lib","/lib64","/bin","/sbin","/etc/ld.so.cache","/etc/fonts"):
        if os.path.exists(path):
            cmd.extend(["--ro-bind",path,path])
    cmd+=["--clearenv","--setenv","PATH","/usr/bin:/bin","--setenv","LANG","C.UTF-8",
          "--setenv","HOME","/tmp","--setenv","OMP_THREAD_LIMIT","1","--"]+args
    try:
        # File-backed output is bounded by RLIMIT_FSIZE; avoid an unbounded stdout pipe.
        with tempfile.TemporaryFile(dir=work) as output:
            result=subprocess.run(cmd,stdin=subprocess.DEVNULL,stdout=output,stderr=subprocess.DEVNULL,
                                  timeout=timeout,check=False,preexec_fn=limits,env={"PATH":"/usr/bin:/bin"})
            output.seek(0)
            captured=output.read(MAX_OUTPUT+1)
    except subprocess.TimeoutExpired:
        raise Failure("timeout") from None
    except OSError:
        raise Failure("engine") from None
    if result.returncode:
        raise Failure("engine")
    if len(captured)>MAX_OUTPUT:
        raise Failure("limits")
    return captured.decode("utf-8",errors="replace")

def process(content, mime, category=None, identity_job=None):
    extensions={"image/png":"png","image/jpeg":"jpg","image/webp":"webp","application/pdf":"pdf"}
    if mime not in extensions:
        raise Failure("unsupported")
    with tempfile.TemporaryDirectory(prefix="agro-ocr-") as folder:
        work=Path(folder)
        name="input."+extensions[mime]
        (work/name).write_bytes(content)
        version=sandbox(work,["/usr/bin/tesseract","--version"],10).splitlines()[0][:100]
        if mime=="application/pdf":
            info=sandbox(work,["/usr/bin/pdfinfo",name],15)
            found=re.search(r"^Pages:\s*(\d+)\s*$",info,re.M)
            if not found:
                raise Failure("unsupported")
            pages=int(found.group(1))
            if not 1<=pages<=5:
                raise Failure("limits")
            sandbox(work,["/usr/bin/pdftoppm","-f","1","-l",str(pages),"-scale-to","2200","-png",name,"page"],80)
            inputs=sorted(work.glob("page-*.png"))
            if len(inputs)!=pages:
                raise Failure("engine")
        else:
            inputs=[work/name]
            pages=1
        lines=[]
        alternate=[]
        for source in inputs:
            # Preserve the single-pass, minimized identity workflow unchanged.
            tsv=sandbox(work,["/usr/bin/tesseract",source.name,"stdout","-l","spa","--psm","6","tsv"],60 if identity_job is not None else 35)
            lines.extend(read_tsv(tsv))
            if identity_job is None:
                tsv=sandbox(work,["/usr/bin/tesseract",source.name,"stdout","-l","spa","--psm","11","tsv"],35)
                alternate.extend(read_tsv(tsv))
        raw="\n".join(t for t,_,_ in lines).strip()
        if not raw:
            raise Failure("empty")
        if len(raw.encode("utf-8"))>48000 or len("\n".join(t for t,_,_ in alternate).encode("utf-8"))>48000:
            raise Failure("limits")
        if identity_job is not None:
            return compare_identity(raw,identity_job)
        try:
            raw,proposals,warnings,mean=combine_passes(lines,alternate,category)
        except ValueError:
            raise Failure("unsupported") from None
        return {"engine_version":(version+" / psm6+11")[:100],"page_count":pages,"mean_word_confidence":mean,
                "raw_text":raw,"proposals":proposals,"warnings":warnings}


def bounded_int(low, high):
    def parse(value):
        number = int(value)
        if not low <= number <= high:
            raise argparse.ArgumentTypeError(f"Value must be between {low} and {high}")
        return number
    return parse

def run_batch(client, max_jobs=1, idle_seconds=0, poll_seconds=10, stopping=lambda: False,
              sleep=time.sleep, clock=time.monotonic, processor=process, identity_mode=False):
    """Each claim has its own lease. Never release a possibly committed result."""
    claimed = submitted = failed = 0
    idle_deadline = None
    while claimed < max_jobs and not stopping():
        prefix = "identity" if identity_mode else "ocr"
        job = client.rpc(prefix+".claim", {})
        if job.get("status") == "empty":
            if not idle_seconds:
                break
            if idle_deadline is None:
                idle_deadline = clock() + idle_seconds
            remaining = idle_deadline - clock()
            if remaining <= 0:
                break
            sleep(min(poll_seconds, remaining))
            continue
        if job.get("status") != "running":
            raise Failure("engine")
        idle_deadline = None
        claimed += 1
        base = {"id": job["id"], "lease_token": job["lease_token"]}
        try:
            result = processor(client.download(job), job["mime_type"], job["category"], identity_job=job) if identity_mode else processor(client.download(job), job["mime_type"], job["category"])
        except Failure as exc:
            response = client.rpc(prefix+".fail", dict(base, failure_code=exc.code))
            if response.get("status") not in ("queued", "failed"):
                raise Failure("engine")
            failed += 1
            print("Procesamiento no completado:", exc.code)
            continue
        # A lost completion response must stop the batch, never send a failure
        # for a job which may already have entered independent review.
        response = client.rpc(prefix+".complete", dict(base, sha256=job["sha256"], **result))
        if response.get("status") != "review":
            raise Failure("engine")
        submitted += 1
        print("Extracción presentada para revisión humana.")
    return claimed, submitted, failed

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("--organization",required=True)
    parser.add_argument("--identity",action="store_true",help="Process only protected driver document checks")
    parser.add_argument("--max-jobs",type=bounded_int(1,100),default=1)
    parser.add_argument("--idle-seconds",type=bounded_int(0,300),default=0)
    parser.add_argument("--poll-seconds",type=bounded_int(2,60),default=10)
    args=parser.parse_args()
    # Do not accept token arguments or persist refresh credentials.
    client=Client(os.environ["SUPABASE_URL"],os.environ["SUPABASE_PUBLISHABLE_KEY"],
                  getpass.getpass("Token de acceso de usuario autorizado: "),args.organization)
    stop = False
    def shutdown(signum, frame):
        nonlocal stop
        stop = True
    signal.signal(signal.SIGINT,shutdown)
    signal.signal(signal.SIGTERM,shutdown)
    claimed, submitted, failed = run_batch(client,args.max_jobs,args.idle_seconds,args.poll_seconds,lambda: stop,identity_mode=args.identity)
    print(f"Trabajos tomados: {claimed}; enviados a revisión: {submitted}; no completados: {failed}.")
    return 1 if failed else 0

if __name__=="__main__":
    try:
        sys.exit(main())
    except Exception:
        # No token, file contents, remote error bodies or personal information in logs.
        print("Operación no confirmada. Revisa la configuración y el estado de la cola.",file=sys.stderr)
        sys.exit(1)
