// Bağımlılıksız, küçük bir Chrome DevTools Protocol sürücüsü (kurulu Edge veya Chrome'u başsız çalıştırır).
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CANDIDATES = [
  process.env.WORKNOTE_BROWSER,
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
].filter(Boolean);

export async function launch() {
  const executable = CANDIDATES.find(existsSync);
  if (!executable) throw new Error('Edge veya Chrome bulunamadı (WORKNOTE_BROWSER ile yol verebilirsiniz).');
  const profile = mkdtempSync(join(tmpdir(), 'worknote-test-'));
  const child = spawn(executable, [
    '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--window-size=1360,860', 'about:blank',
  ], { stdio: ['ignore', 'ignore', 'pipe'] });

  const endpoint = await new Promise((resolve, reject) => {
    let output = '';
    const timer = setTimeout(() => reject(new Error(`Tarayıcı başlamadı: ${output}`)), 20000);
    child.stderr.on('data', (data) => {
      output += data;
      const match = /ws:\/\/\S+/.exec(output);
      if (match) { clearTimeout(timer); resolve(match[0]); }
    });
  });

  const socket = new WebSocket(endpoint);
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
  let nextId = 0;
  const pending = new Map();
  const listeners = [];
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data);
    if (!message.id) { listeners.forEach((listener) => listener(message)); return; }
    const { resolve, reject } = pending.get(message.id);
    pending.delete(message.id);
    if (message.error) reject(new Error(message.error.message)); else resolve(message.result);
  };
  const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
    nextId += 1;
    pending.set(nextId, { resolve, reject });
    socket.send(JSON.stringify({ id: nextId, method, params, sessionId }));
  });

  async function newPage(url, initScript) {
    const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
    const call = (method, params) => send(method, params, sessionId);
    const problems = [];
    listeners.push((message) => {
      if (message.sessionId !== sessionId) return;
      if (message.method === 'Runtime.exceptionThrown') problems.push(message.params.exceptionDetails.exception?.description ?? message.params.exceptionDetails.text);
      if (message.method === 'Log.entryAdded' && message.params.entry.level === 'error') problems.push(message.params.entry.text);
      if (message.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(message.params.type)) {
        problems.push(message.params.args.map((arg) => arg.description ?? arg.value).join(' '));
      }
      // beforeunload penceresi testleri kilitlemesin
      if (message.method === 'Page.javascriptDialogOpening') call('Page.handleJavaScriptDialog', { accept: true });
    });
    await call('Page.enable');
    await call('Runtime.enable');
    await call('Log.enable');
    if (initScript) await call('Page.addScriptToEvaluateOnNewDocument', { source: initScript });

    const evaluate = async (expression) => {
      const { result, exceptionDetails } = await call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
      if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
      return result.value;
    };
    const waitFor = async (expression, label = expression) => {
      const end = Date.now() + 10000;
      while (Date.now() < end) {
        if (await evaluate(expression).catch(() => false)) return;
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      throw new Error(`Beklenen durum oluşmadı: ${label}`);
    };
    const goto = async (target) => {
      await call('Page.navigate', { url: target });
      await waitFor("document.readyState === 'complete'", target);
    };
    const screenshot = async (path) => {
      const { data } = await call('Page.captureScreenshot', { format: 'png' });
      writeFileSync(path, Buffer.from(data, 'base64'));
    };
    await goto(url);
    return { call, evaluate, waitFor, goto, screenshot, problems };
  }

  async function close() {
    const exited = new Promise((resolve) => { child.once('exit', resolve); });
    await send('Browser.close').catch(() => {});
    await Promise.race([exited, new Promise((resolve) => { setTimeout(resolve, 5000); })]);
    if (child.exitCode === null) child.kill();
    try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* geçici klasör */ }
  }

  return { newPage, close };
}
