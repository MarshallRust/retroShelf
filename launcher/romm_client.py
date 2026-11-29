"""Talks to the RomM server.

RomM's API is documented on the server itself at /api/docs. The paths below
are a starting point; confirm them there, since they can change between
RomM versions.
"""
import requests


class RommClient:
    def __init__(self, base_url: str, user: str, password: str):
        self.base = base_url.rstrip("/")
        self.session = requests.Session()
        self.session.auth = (user, password)

    def platforms(self):
        r = self.session.get(f"{self.base}/api/platforms", timeout=10)
        r.raise_for_status()
        return r.json()

    def roms(self):
        r = self.session.get(f"{self.base}/api/roms", params={"limit": 1000}, timeout=20)
        r.raise_for_status()
        data = r.json()
        return data.get("items", data) if isinstance(data, dict) else data

    def download_stream(self, rom_id: int, file_name: str):
        """Returns a streaming response; downloader.py writes it to disk."""
        url = f"{self.base}/api/roms/{rom_id}/content/{file_name}"
        r = self.session.get(url, stream=True, timeout=30)
        r.raise_for_status()
        return r
