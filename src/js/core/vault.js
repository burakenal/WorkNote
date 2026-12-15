/*
 * Şifre kasası.
 *
 * Ana parola -> PBKDF2-SHA256 -> sarma anahtarı (KEK) -> rastgele veri anahtarını (DEK) açar.
 * Kayıtlar DEK ile AES-256-GCM kullanılarak şifrelenir. Ana parola ve DEK diske düz halde yazılmaz;
 * parola değişince yalnızca DEK yeniden sarılır, kayıtlara dokunulmaz.
 */
(function (WN) {
  'use strict';

  const ITERATIONS = 600000;
  const MIN_PASSWORD = 10;
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();
  const random = (size) => crypto.getRandomValues(new Uint8Array(size));

  async function deriveKek(password, salt, iterations) {
    const material = await crypto.subtle.importKey(
      'raw', encoder.encode(password.normalize('NFC')), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey(
      { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
      material, { name: 'AES-GCM', length: 256 }, false, ['wrapKey', 'unwrapKey']);
  }

  async function wrap(dek, password) {
    const salt = random(16);
    const wrapIv = random(12);
    const kek = await deriveKek(password, salt, ITERATIONS);
    const wrapped = await crypto.subtle.wrapKey('raw', dek, kek, { name: 'AES-GCM', iv: wrapIv });
    return { kdf: 'PBKDF2-SHA256', iterations: ITERATIONS, salt, wrapIv, wrappedKey: new Uint8Array(wrapped) };
  }

  async function unwrap(params, password, extractable) {
    const kek = await deriveKek(password, params.salt, params.iterations);
    try {
      return await crypto.subtle.unwrapKey(
        'raw', params.wrappedKey, kek, { name: 'AES-GCM', iv: params.wrapIv },
        'AES-GCM', extractable, ['encrypt', 'decrypt']);
    } catch {
      throw new WN.WrongPasswordError('Ana parola yanlış.');
    }
  }

  class Vault {
    #key = null;

    get unlocked() { return this.#key !== null; }

    lock() { this.#key = null; }

    /** Yeni kasa kurar, açık bırakır ve saklanacak parametreleri döndürür. */
    async create(password) {
      const dek = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
      const params = await wrap(dek, password);
      this.#key = await unwrap(params, password, false);
      return params;
    }

    async unlock(params, password) {
      this.#key = await unwrap(params, password, false);
    }

    /** Mevcut parolayı doğrular ve aynı veri anahtarını yeni parolayla sarar. */
    async changePassword(params, current, next) {
      const dek = await unwrap(params, current, true);
      return wrap(dek, next);
    }

    /** recordId ek doğrulama verisidir: şifreli alan başka bir kayda taşınırsa çözülmez. */
    async encrypt(recordId, data) {
      const iv = random(12);
      const payload = await crypto.subtle.encrypt(
        { name: 'AES-GCM', iv, additionalData: encoder.encode(recordId) },
        this.#requireKey(), encoder.encode(JSON.stringify(data)));
      return { iv, payload: new Uint8Array(payload) };
    }

    async decrypt(recordId, { iv, payload }) {
      const key = this.#requireKey();
      try {
        const plain = await crypto.subtle.decrypt(
          { name: 'AES-GCM', iv, additionalData: encoder.encode(recordId) }, key, payload);
        return JSON.parse(decoder.decode(plain));
      } catch {
        throw new WN.UserError('Kayıt çözülemedi. Veri bozulmuş olabilir; yedekten geri yüklemeyi deneyin.');
      }
    }

    #requireKey() {
      if (!this.#key) throw new WN.UserError('Kasa kilitli.');
      return this.#key;
    }
  }

  Vault.MIN_PASSWORD = MIN_PASSWORD;

  /** Yeni parola kuralı; sorun yoksa null döner. */
  Vault.validate = function (password, repeat) {
    if (password.length < MIN_PASSWORD) return `Ana parola en az ${MIN_PASSWORD} karakter olmalı.`;
    if (password !== repeat) return 'Parolalar birbiriyle aynı değil.';
    return null;
  };

  WN.Vault = Vault;
})(window.WN);
