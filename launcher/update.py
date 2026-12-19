"""Keeps a downloaded copy of RetroShelf on the same version as the computer it
came from. The start files run this before RetroShelf starts.

It asks that computer (the "source" in retroshelf-setup.json) for its version.
When it's different, it downloads the newest files and replaces RetroShelf's
program files, and nothing else (settings, sign-ins and games stay). When the
computer can't be reached, nothing changes and RetroShelf starts as it is.

Standard library only, so it works before anything else is installed.
"""
import io
import json
import os
import urllib.request
import zipfile
from pathlib import Path

import bundle

HERE = Path(__file__).parent
PREFIX = "RetroShelf/launcher/"
NO_PROXY = urllib.request.build_opener(urllib.request.ProxyHandler({}))   # home-network addresses go direct


def main():
    setup_path = HERE / bundle.SETUP_FILE
    try:
        source = json.loads(setup_path.read_text()).get("source")
    except (OSError, ValueError):
        return                                   # not a downloaded copy (or no source): nothing to do
    if not source:
        return
    try:
        with NO_PROXY.open(f"http://{source}/download/version", timeout=4) as r:
            newest = json.load(r)["version"]
    except Exception:
        print(f"Couldn't check {source} for a newer RetroShelf. Starting this one.")
        return
    if newest == bundle.version(HERE):
        print("RetroShelf is up to date.")
        return
    print(f"Getting the newest RetroShelf from {source}...")
    try:
        with NO_PROXY.open(f"http://{source}/download/RetroShelf.zip", timeout=60) as r:
            data = r.read()
        with zipfile.ZipFile(io.BytesIO(data)) as z:
            files = {n[len(PREFIX):]: z.read(n) for n in z.namelist()
                     if n.startswith(PREFIX) and bundle.allowed_name(n[len(PREFIX):])}
    except Exception as e:
        print(f"The update didn't download ({e}). Starting this one.")
        return
    if "core.py" not in files:
        print("The update looked incomplete. Starting this one.")
        return
    for name, content in files.items():
        dest = HERE / name
        dest.parent.mkdir(parents=True, exist_ok=True)
        tmp = dest.with_name(dest.name + ".new")
        tmp.write_bytes(content)
        os.replace(tmp, dest)
    print(f"Updated {len(files)} files.")


if __name__ == "__main__":
    main()
