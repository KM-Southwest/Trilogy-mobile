"""Server HTTP lokal ringan untuk menguji Trilogy Workspace Android MVP (PWA).

Menjalankan static server di port 8765 dan menampilkan alamat localhost serta LAN IP.
Tidak menyentuh atau membangun executable desktop.
"""

from __future__ import annotations

import functools
import http.server
import mimetypes
import socket
import socketserver
from pathlib import Path

PORT = 8765
ROOT = Path(__file__).resolve().parent

mimetypes.add_type("application/manifest+json", ".json")
mimetypes.add_type("application/javascript", ".js")
mimetypes.add_type("image/svg+xml", ".svg")


def get_lan_ip() -> str:
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
            s.connect(("8.8.8.8", 80))
            return s.getsockname()[0]
    except OSError:
        return "127.0.0.1"


def main() -> None:
    handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=str(ROOT))
    socketserver.TCPServer.allow_reuse_address = True
    with socketserver.TCPServer(("0.0.0.0", PORT), handler) as httpd:
        lan_ip = get_lan_ip()
        print("Trilogy Workspace — Android MVP (PWA) Server")
        print(f"  Lokal (PC) : http://localhost:{PORT}")
        print(f"  LAN (HP)   : http://{lan_ip}:{PORT}")
        print("  Catatan    : Untuk enkripsi Web Crypto & Service Worker di HP Android,")
        print("               disarankan deploy HTTPS gratis (GitHub Pages / Cloudflare Pages).")
        print("Tekan Ctrl+C untuk berhenti.")
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            print("\nServer dihentikan.")


if __name__ == "__main__":
    main()
