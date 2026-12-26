/**
 * Enkripsi & Dekripsi Client-Side `TWENC1` (PBKDF2-HMAC-SHA256 + Fernet)
 * 100% kompatibel dengan `shell/cloud/crypto.py` (Python cryptography.fernet).
 *
 * Format blob (sebelum base64):
 *   "TWENC1\n" (7 byte) + salt (16 byte) + Fernet URL-safe base64 token (ASCII)
 *
 * Format isi Fernet token (setelah base64url decode):
 *   version (1 byte: 0x80)
 *   + timestamp (8 byte big-endian uint64)
 *   + iv (16 byte)
 *   + ciphertext (AES-128-CBC + PKCS7 padding, kelipatan 16 byte)
 *   + hmac (32 byte HMAC-SHA256 atas version..ciphertext)
 *
 * Kunci Fernet 32 byte:
 *   signing_key = key[0..16]
 *   encryption_key = key[16..32]
 */

(function (global) {
  "use strict";

  const MAGIC = new TextEncoder().encode("TWENC1\n"); // 7 bytes
  const SALT_LEN = 16;
  const ITERATIONS = 150000;
  const FERNET_VERSION = 0x80;

  function bytesToBase64(bytes) {
    let bin = "";
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(bin);
  }

  function base64ToBytes(b64) {
    const clean = String(b64 || "").replace(/\s+/g, "");
    const bin = atob(clean);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      out[i] = bin.charCodeAt(i);
    }
    return out;
  }

  function bytesToBase64Url(bytes) {
    return bytesToBase64(bytes).replace(/\+/g, "-").replace(/\//g, "_");
  }

  function base64UrlToBytes(b64url) {
    let s = String(b64url || "").replace(/-/g, "+").replace(/_/g, "/");
    while (s.length % 4 !== 0) s += "=";
    return base64ToBytes(s);
  }

  function constantTimeEqual(a, b) {
    if (a.length !== b.length) return false;
    let diff = 0;
    for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
    return diff === 0;
  }

  async function deriveKeys(passphrase, salt) {
    if (!global.crypto || !global.crypto.subtle) {
      throw new Error(
        "Web Crypto API tidak tersedia. Gunakan HTTPS atau http://localhost."
      );
    }
    const enc = new TextEncoder();
    const baseKey = await crypto.subtle.importKey(
      "raw",
      enc.encode(passphrase),
      "PBKDF2",
      false,
      ["deriveBits"]
    );
    const bits = await crypto.subtle.deriveBits(
      {
        name: "PBKDF2",
        hash: "SHA-256",
        salt: salt,
        iterations: ITERATIONS,
      },
      baseKey,
      256
    );
    const rawKey = new Uint8Array(bits);
    const signingKey = await crypto.subtle.importKey(
      "raw",
      rawKey.slice(0, 16),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"]
    );
    const encryptionKey = await crypto.subtle.importKey(
      "raw",
      rawKey.slice(16, 32),
      { name: "AES-CBC" },
      false,
      ["encrypt", "decrypt"]
    );
    return { signingKey, encryptionKey };
  }

  async function encryptBytes(plainBytes, passphrase) {
    if (!passphrase) {
      throw new Error("Passphrase enkripsi tidak boleh kosong.");
    }
    const salt = crypto.getRandomValues(new Uint8Array(SALT_LEN));
    const { signingKey, encryptionKey } = await deriveKeys(passphrase, salt);

    const iv = crypto.getRandomValues(new Uint8Array(16));
    const ctBuf = await crypto.subtle.encrypt(
      { name: "AES-CBC", iv: iv },
      encryptionKey,
      plainBytes
    );
    const ct = new Uint8Array(ctBuf);

    // 1 byte version + 8 byte timestamp + 16 byte iv + ct
    const tsSec = BigInt(Math.floor(Date.now() / 1000));
    const body = new Uint8Array(1 + 8 + 16 + ct.length);
    body[0] = FERNET_VERSION;
    const view = new DataView(body.buffer);
    view.setBigUint64(1, tsSec, false);
    body.set(iv, 9);
    body.set(ct, 25);

    const sigBuf = await crypto.subtle.sign("HMAC", signingKey, body);
    const sig = new Uint8Array(sigBuf);

    const tokenRaw = new Uint8Array(body.length + sig.length);
    tokenRaw.set(body, 0);
    tokenRaw.set(sig, body.length);

    const tokenAscii = new TextEncoder().encode(bytesToBase64Url(tokenRaw));
    const blob = new Uint8Array(MAGIC.length + SALT_LEN + tokenAscii.length);
    blob.set(MAGIC, 0);
    blob.set(salt, MAGIC.length);
    blob.set(tokenAscii, MAGIC.length + SALT_LEN);
    return blob;
  }

  async function decryptBytes(blob, passphrase) {
    if (!passphrase) {
      throw new Error("Passphrase enkripsi wajib diisi untuk membuka data terenkripsi.");
    }
    if (blob.length <= MAGIC.length + SALT_LEN) {
      throw new Error("Blob terenkripsi terlalu pendek / rusak.");
    }
    for (let i = 0; i < MAGIC.length; i++) {
      if (blob[i] !== MAGIC[i]) {
        throw new Error("Format enkripsi tidak dikenali (bukan TWENC1).");
      }
    }

    const salt = blob.slice(MAGIC.length, MAGIC.length + SALT_LEN);
    const tokenAscii = blob.slice(MAGIC.length + SALT_LEN);
    const tokenStr = new TextDecoder().decode(tokenAscii);
    const tokenRaw = base64UrlToBytes(tokenStr);

    if (tokenRaw.length < 1 + 8 + 16 + 16 + 32) {
      throw new Error("Token Fernet tidak valid.");
    }
    if (tokenRaw[0] !== FERNET_VERSION) {
      throw new Error("Versi token Fernet tidak didukung.");
    }

    const { signingKey, encryptionKey } = await deriveKeys(passphrase, salt);
    const body = tokenRaw.slice(0, tokenRaw.length - 32);
    const expectedHmac = tokenRaw.slice(tokenRaw.length - 32);

    const computedBuf = await crypto.subtle.sign("HMAC", signingKey, body);
    const computedHmac = new Uint8Array(computedBuf);
    if (!constantTimeEqual(computedHmac, expectedHmac)) {
      throw new Error("Passphrase salah atau data korup (HMAC gagal).");
    }

    const iv = body.slice(9, 25);
    const ct = body.slice(25);
    const plainBuf = await crypto.subtle.decrypt(
      { name: "AES-CBC", iv: iv },
      encryptionKey,
      ct
    );
    return new Uint8Array(plainBuf);
  }

  async function encryptJsonToBase64(obj, passphrase) {
    const raw = new TextEncoder().encode(JSON.stringify(obj));
    const blob = await encryptBytes(raw, passphrase);
    return bytesToBase64(blob);
  }

  async function decryptJsonFromBase64(b64, passphrase) {
    const blob = base64ToBytes(b64);
    const plain = await decryptBytes(blob, passphrase);
    const text = new TextDecoder("utf-8").decode(plain);
    return JSON.parse(text);
  }

  global.TrilogyCrypto = {
    MAGIC_TEXT: "TWENC1\n",
    encryptBytes,
    decryptBytes,
    encryptJsonToBase64,
    decryptJsonFromBase64,
    bytesToBase64,
    base64ToBytes,
    bytesToBase64Url,
    base64UrlToBytes,
  };
})(window);
