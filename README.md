# Trilogy Workspace — Tahap C4: Aplikasi Android (MVP)

Aplikasi pendamping mobile (**Android MVP / Installable PWA**) yang terhubung langsung ke project Supabase yang sudah ada (`shell/cloud/client.py`, `shell/cloud/delta_sync.py`, dan `supabase_schema.sql`).

> **Catatan lingkungan:** Mesin ini tidak memiliki Android Studio / Android SDK / Flutter / Node.js, sehingga Tahap C4 dibangun sebagai **zero-dependency Installable Android PWA** yang bisa langsung dijalankan sekarang, di-install ke layar utama Android (fullscreen standalone), dan kapan saja bisa dibungkus menjadi file `.apk` / `.aab` lewat **PWABuilder** (Trusted Web Activity / TWA) tanpa Android Studio.

---

## Struktur File

| File | Fungsi |
| --- | --- |
| `index.html` | Shell aplikasi mobile-first, bottom navigation (Beranda, Planer, Keuangan, Catatan, Akun), dialog native |
| `styles.css` | Tema **Black & Maroon** selaras dengan `suite_config.json` (`#0c0a0d`, `#151117`, `#7e1e3a`, `#d9b99b`) |
| `crypto.js` | Enkripsi/dekripsi client-side `TWENC1` (**PBKDF2-HMAC-SHA256 150.000 iterasi + Fernet AES-128-CBC + HMAC-SHA256**) via Web Crypto API — **100% kompatibel dengan `shell/cloud/crypto.py`** |
| `supabase.js` | Client REST & Auth Supabase (login, daftar, refresh token otomatis saat `401`, push/pull `sync_records`, baca status `backup_manifests`) |
| `sync.js` | Engine **Level 2 Delta Sync** (push dirty lokal per batch 100, pull delta `updated_at > last_sync_at`, merge last-write-wins) |
| `app.js` | Logika UI interaktif untuk Planer (`plans` + `goals`), Keuangan (`transactions` + `debts` + `savings_goals`), Catatan (`notebooks` + `pages` unlocked), dan Akun |
| `manifest.json` & `sw.js` | Konfigurasi install Android + Service Worker offline cache (API Supabase selalu network-only) |
| `icon.svg`, `icon-192.png`, `icon-512.png` | Ikon aplikasi Trilogy Workspace |
| `run_local_server.py` | Server HTTP lokal Python stdlib untuk pengujian cepat |

---

## Cara Menguji & Memasang di Android

### 1. Uji di PC (Localhost)
```powershell
& "$env:LOCALAPPDATA\Programs\Python\Python312\python.exe" android_mvp\run_local_server.py
```
Buka `http://localhost:8765` di browser (Chrome/Edge). Web Crypto API (`TWENC1`) dan Service Worker aktif penuh di `http://localhost`.

### 2. Pasang di HP Android (Direkomendasikan: HTTPS gratis)
Karena Chrome Android mewajibkan **HTTPS** untuk Service Worker & Web Crypto API:
1. Unggah isi folder `android_mvp/` ke hosting statis gratis seperti **Cloudflare Pages**, **GitHub Pages**, atau **Netlify**.
2. Buka URL HTTPS tersebut di Chrome Android.
3. Ketuk menu **⋮ → Install app / Tambahkan ke layar utama**.
4. Aplikasi berjalan standalone layaknya aplikasi Android native.

### 3. (Opsional) Bungkus Menjadi File `.apk`
Setelah online di HTTPS, masukkan URL-nya ke [PWABuilder](https://www.pwabuilder.com/) → **Package for Stores → Android** untuk menghasilkan paket `.apk` / `.aab` (TWA).

---

## Keamanan & Privasi
- Menggunakan **Publishable / Anon Key** Supabase yang sudah ada di `shell/cloud/config.py` (RLS tetap mengisolasi data per `auth.uid()`).
- **Passphrase enkripsi `TWENC1`** hanya disimpan sementara di `sessionStorage` tab dan tidak pernah dikirim ke server.
- Untuk modul **Catatan**, hanya notebook yang **tidak terkunci** yang disinkronkan (mengikuti aturan `shell/cloud/delta_sync.py`).
- **`BuildTrilogyWorkspaceExe.bat` tidak dijalankan** dan tidak diubah.
