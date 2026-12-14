"""Create bounded artwork thumbnails and color samples outside the compositor."""
import fcntl
import hashlib
import io
import json
import os
import signal
import stat
import sys
import tempfile
import urllib.parse
import warnings
from pathlib import Path

LIMIT = 4 * 1024 * 1024


def prepare(uri, allow_remote, shape="disc"):
    u = urllib.parse.urlsplit(uri)
    root = Path(os.environ.get("XDG_CACHE_HOME") or Path.home()/".cache")/"prism/art"
    root.mkdir(parents=True, exist_ok=True, mode=0o700)
    key = hashlib.sha256((uri+"|"+shape).encode()).hexdigest()
    if u.scheme=="file" and u.netloc in ("","localhost"):
        path = Path(os.fsdecode(urllib.parse.unquote_to_bytes(u.path)))
        info = path.stat()
        if not stat.S_ISREG(info.st_mode) or info.st_size > LIMIT:
            raise ValueError("Invalid local image")
        key += str(info.st_mtime_ns)
    elif u.scheme!="https" or not allow_remote or u.username or u.password:
        raise ValueError("Unsupported artwork source")
    with (root/".lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        entries = list(root.glob("*.png"))
        for p in entries:
            if p.name.startswith(key+"_"):
                p.touch()
                return {"path":str(p),"accent":"#"+p.stem.split("_")[-1]}
        if u.scheme=="file":
            with path.open("rb") as source:
                data=source.read(LIMIT+1)
        else:
            from urllib import request
            class HTTPSOnly(request.HTTPRedirectHandler):
                def redirect_request(self, req, fp, code, msg, headers, newurl):
                    if urllib.parse.urlsplit(newurl).scheme != "https":
                        raise ValueError("HTTPS required")
                    return super().redirect_request(req,fp,code,msg,headers,newurl)
            with request.build_opener(HTTPSOnly()).open(uri, timeout=5) as source:
                data=source.read(LIMIT+1)
        if len(data)>LIMIT:
            raise ValueError("Image too large")
        from PIL import Image, ImageDraw, ImageOps
        Image.MAX_IMAGE_PIXELS = 16000000
        warnings.simplefilter("error", Image.DecompressionBombWarning)
        with Image.open(io.BytesIO(data)) as img:
            img.thumbnail((320,320))
            square=ImageOps.fit(img.convert("RGB"), (256,256))
        color = ''.join(f"{v:02x}" for v in square.resize((1,1),Image.Resampling.BOX).getpixel((0,0)))
        # Keep the original square thumbnail; the vinyl rendition has a circular alpha mask.
        dest = root/(key+"_"+color+".png")
        mask=Image.new("L",square.size,0)
        ImageDraw.Draw(mask).ellipse((0,0,255,255),fill=255)
        if shape != "square":
            square.putalpha(mask)
        with tempfile.NamedTemporaryFile(dir=root,delete=False) as tmp:
            square.save(tmp,format="PNG")
        os.replace(tmp.name,dest)
        for p in sorted(entries,key=lambda p:p.stat().st_mtime,reverse=True)[31:]:
            p.unlink(missing_ok=True)
        return {"path":str(dest),"accent":"#"+color}


if __name__=="__main__":
    signal.alarm(12)
    try:
        print(json.dumps(prepare(sys.argv[1],sys.argv[2]=="yes",sys.argv[3] if len(sys.argv)>3 else "disc")))
    except Exception:
        print("{}")
