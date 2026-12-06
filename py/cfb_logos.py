"""Team and conference logos, served from a site's own domain instead of ESPN's.

A site's build asks ESPN for each logo once, at the size the site shows it, names each file by
its content (logos/<hash>.png), and carries what it has from one deploy to the next in a bundle
the site publishes beside them (logos/all.json), so ESPN isn't asked again and visitors' browsers
never contact ESPN at all. Nothing is committed to git: the files live only in what the site
deploys.

Standard library only; each site passes its own polite HTTP getter. Shared by Gameday Stakes'
fetch.py (and, later, Title Paths' fetch_data.py) through the vendor/cfb-kit submodule.

    import sys; sys.path.insert(0, "vendor/cfb-kit/py")
    import cfb_logos as L
    want = {L.team_key(t["id"], dark): L.espn_url(t["id"], dark=dark, size=120) for t in teams for dark in (False, True)}
    bundle = L.load_bundle("https://example.com/logos/all.json", get_bytes)
    bundle, report = L.ensure(bundle, want, get_bytes)
    paths = L.write(bundle, "site")          # {key: "logos/<hash>.png" or None}

Logos belong to their schools and conferences: see NOTICE.
"""
import base64, hashlib, json, os, urllib.error

VERSION = "0.5.0"
BUNDLE = "logos/all.json"


def espn_url(espn_id, dark=False, kind="ncaa", size=120):
    """ESPN's logo for a team (kind "ncaa") or a conference (kind "ncaa_conf", espn_id its group
    id), resized by ESPN's image service; dark=True is the version made for dark backgrounds."""
    folder = "500-dark" if dark else "500"
    return f"https://a.espncdn.com/combiner/i?img=/i/teamlogos/{kind}/{folder}/{espn_id}.png&w={int(size)}&h={int(size)}"


def team_key(espn_id, dark=False):
    return f"team/{espn_id}" + ("/dark" if dark else "")


def conf_key(group_id, dark=False):
    return f"conf/{group_id}" + ("/dark" if dark else "")


def _is_png(b):
    return isinstance(b, (bytes, bytearray)) and b[:8] == b"\x89PNG\r\n\x1a\n"


def _name(b):
    return hashlib.sha256(b).hexdigest()[:16]


def load_bundle(src, get_bytes=None):
    """The bundle a previous deploy published, as {key: {"url": ESPN url, "png": base64 or None}}.
    src is a URL (fetched with get_bytes) or a file path. Nothing published yet (a 404, or no
    file) is an empty bundle; any other failure raises, so a build can choose to stop rather than
    ask ESPN for every logo again."""
    if not src:
        return {}
    if src.startswith("http"):
        try:
            raw = get_bytes(src)
        except urllib.error.HTTPError as e:
            if e.code == 404:
                return {}
            raise
    else:
        if not os.path.exists(src):
            return {}
        with open(src, "rb") as f:
            raw = f.read()
    data = json.loads(raw)
    if not (isinstance(data, dict) and isinstance(data.get("keys"), dict) and isinstance(data.get("pngs"), dict)):
        raise ValueError(f"{src}: not a logo bundle")
    pngs = {}
    for h, b64 in data["pngs"].items():
        try:
            b = base64.b64decode(b64, validate=True) if isinstance(b64, str) else None
        except ValueError:
            continue
        if _is_png(b) and _name(b) == h:
            pngs[h] = b64
    out = {}
    for key, v in data["keys"].items():
        if not (isinstance(v, dict) and isinstance(v.get("url"), str)):
            continue
        if v.get("png") is None:
            out[key] = {"url": v["url"], "png": None}
        elif v["png"] in pngs:
            out[key] = {"url": v["url"], "png": pngs[v["png"]]}
    return out


def ensure(bundle, want, get_bytes, workers=4):
    """The bundle with every wanted logo ({key: ESPN url}) in it: kept when it already has that
    key for that same url, else fetched. ESPN's 404 is recorded as no logo (png None), so it isn't
    asked again; any other failure leaves the key out, so the next build asks again. Keys no
    longer wanted are dropped. Returns (bundle, report) with report's "fetched", "none" and
    "failed" key lists."""
    from concurrent.futures import ThreadPoolExecutor

    out, todo = {}, []
    for key, url in want.items():
        have = bundle.get(key)
        if have and have["url"] == url:
            out[key] = have
        else:
            todo.append((key, url))

    def one(item):
        key, url = item
        try:
            b = get_bytes(url)
        except urllib.error.HTTPError as e:
            return key, url, "none" if e.code == 404 else "failed", None
        except Exception:  # noqa: BLE001 - one logo shouldn't stop the build
            return key, url, "failed", None
        return (key, url, "fetched", base64.b64encode(b).decode()) if _is_png(b) else (key, url, "failed", None)

    report = {"fetched": [], "none": [], "failed": []}
    with ThreadPoolExecutor(workers) as ex:
        for key, url, what, png in ex.map(one, todo):
            report[what].append(key)
            if what != "failed":
                out[key] = {"url": url, "png": png}
    return out, report


def write(bundle, root):
    """Writes each logo to <root>/logos/<hash>.png (named by content, so an unchanged logo keeps
    its name and browsers' caches stay good) and the bundle to <root>/logos/all.json, for the next
    build. Returns {key: "logos/<hash>.png", or None for a logo ESPN doesn't have}."""
    d = os.path.join(root, "logos")
    os.makedirs(d, exist_ok=True)
    paths = {}
    for key, v in sorted(bundle.items()):
        if v["png"] is None:
            paths[key] = None
            continue
        b = base64.b64decode(v["png"])
        name = _name(b) + ".png"
        p = os.path.join(d, name)
        if not os.path.exists(p):
            with open(p, "wb") as f:
                f.write(b)
        paths[key] = "logos/" + name
    # each image once (a team's dark logo is often its light one): {"keys": {key: {"url", "png":
    # its hash or None}}, "pngs": {hash: base64}}
    keys, pngs = {}, {}
    for key, v in bundle.items():
        if v["png"] is None:
            keys[key] = {"url": v["url"], "png": None}
        else:
            h = _name(base64.b64decode(v["png"]))
            pngs[h] = v["png"]
            keys[key] = {"url": v["url"], "png": h}
    with open(os.path.join(root, BUNDLE), "w") as f:
        json.dump({"keys": keys, "pngs": pngs}, f, separators=(",", ":"), sort_keys=True)
    return paths
