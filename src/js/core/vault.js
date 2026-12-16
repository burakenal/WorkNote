/*
 * Şifre kasası.
 *
 * Ana parola -> PBKDF2-SHA256 -> sarma anahtarı (KEK) -> rastgele veri anahtarını (DEK) açar.
 * Kayıtlar DEK ile AES-256-GCM kullanılarak şifrelenir. Çalışma alanına ana parola da DEK de düz halde yazılmaz;
 * parola değişince yalnızca DEK yeniden sarılır, kayıtlara dokunulmaz.
 *
 * Oturum: kasa açıkken DEK bu sekmenin sessionStorage alanında durur, böylece sayfa yenilenince parola sorulmaz.
 * Yeni açılan sekmeye geçmez; kilitleyince silinir. Ana parola oraya da yazılmaz.
 */
(function (WN) {
  'use strict';

  const { t } = WN;
  const ITERATIONS = 600000;
  const MIN_PASSWORD = 10;
  const SESSION_KEY = 'worknote.vault.key';
  const SESSION_ID = 'worknote.vault.id';
  const SESSION_USED = 'worknote.vault.used';
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();
  const random = (size) => crypto.getRandomValues(new Uint8Array(size));
  const toBase64 = (bytes) => btoa(String.fromCharCode(...bytes));
  const fromBase64 = (text) => Uint8Array.from(atob(text), (char) => char.charCodeAt(0));

  /** Sarılmış anahtar her kasada ve her parola değişiminde farklıdır; oturumun hangi kasaya ait olduğunu belirler. */
  const idOf = (params) => toBase64(params.wrappedKey);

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

  async function unwrap(params, password) {
    const kek = await deriveKek(password, params.salt, params.iterations);
    try {
      return await crypto.subtle.unwrapKey(
        'raw', params.wrappedKey, kek, { name: 'AES-GCM', iv: params.wrapIv },
        'AES-GCM', true, ['encrypt', 'decrypt']);
    } catch {
      throw new WN.WrongPasswordError(t('Ana parola yanlış.'));
    }
  }

  class Vault {
    #key = null;

    get unlocked() { return this.#key !== null; }

    /** Kilitler ve oturumu kapatır. */
    lock() {
      this.#key = null;
      for (const name of [SESSION_KEY, SESSION_ID, SESSION_USED]) sessionStorage.removeItem(name);
    }

    /** Bu sekmedeki oturum aynı kasaya aitse ve süresi dolmadıysa parola sormadan açar; değilse kilitler. */
    async resume(params, idleLimit) {
      const saved = sessionStorage.getItem(SESSION_KEY);
      const valid = saved && params && sessionStorage.getItem(SESSION_ID) === idOf(params) &&
        Date.now() - Number(sessionStorage.getItem(SESSION_USED)) < idleLimit;
      if (valid) await this.#use(fromBase64(saved));
      else this.lock();
    }

    /** Son işlem zamanını oturuma yazar; sayfa kapalıyken geçen süre de kilitleme süresine sayılır. */
    touch(time) {
      if (this.unlocked) sessionStorage.setItem(SESSION_USED, String(time));
    }

    /** Yeni kasa kurar, açık bırakır ve saklanacak parametreleri döndürür. */
    async create(password) {
      const dek = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
      const params = await wrap(dek, password);
      await this.#begin(dek, params);
      return params;
    }

    async unlock(params, password) {
      await this.#begin(await unwrap(params, password), params);
    }

    /** Mevcut parolayı doğrular ve aynı veri anahtarını yeni parolayla sarar. */
    async changePassword(params, current, next) {
      const dek = await unwrap(params, current);
      const changed = await wrap(dek, next);
      if (this.unlocked) await this.#begin(dek, changed);
      return changed;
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
        throw new WN.UserError(t('Kayıt çözülemedi. Veri bozulmuş olabilir; yedekten geri yüklemeyi deneyin.'));
      }
    }

    /** Kasayı açar ve oturumu başlatır. */
    async #begin(dek, params) {
      const raw = new Uint8Array(await crypto.subtle.exportKey('raw', dek));
      await this.#use(raw);
      sessionStorage.setItem(SESSION_KEY, toBase64(raw));
      sessionStorage.setItem(SESSION_ID, idOf(params));
      this.touch(Date.now());
    }

    async #use(raw) {
      this.#key = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
    }

    #requireKey() {
      if (!this.#key) throw new WN.UserError(t('Kasa kilitli.'));
      return this.#key;
    }
  }

  Vault.MIN_PASSWORD = MIN_PASSWORD;

  /** Yeni parola kuralı; sorun yoksa null döner. */
  Vault.validate = function (password, repeat) {
    if (password.length < MIN_PASSWORD) return t('Ana parola en az {count} karakter olmalı.', { count: MIN_PASSWORD });
    if (password !== repeat) return t('Parolalar birbiriyle aynı değil.');
    return null;
  };

  WN.Vault = Vault;
})(window.WN);
