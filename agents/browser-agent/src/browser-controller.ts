import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';

const execFileAsync = promisify(execFile);

async function openUrlViaPowerShell(url: string): Promise<void> {
  const b64 = Buffer.from(url, 'utf8').toString('base64');
  const psScript = `
$u = [System.Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${b64}'))
Start-Process -FilePath $u -ErrorAction SilentlyContinue
`;
  const encoded = Buffer.from(psScript, 'utf16le').toString('base64');
  await execFileAsync(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded],
    { timeout: 6000, windowsHide: true }
  );
}

export interface JobListing {
  id: string;
  title: string;
  company: string;
  location: string;
  url: string;
  salary?: string;
  source: string;
  postedAt?: string;
}

export interface WebActionResult {
  success: boolean;
  action: string;
  url?: string;
  data?: any;
  error?: string;
  timestamp: string;
}

export class BrowserController {
  private cdpPort = 9222;
  private chromePath: string;

  constructor() {
    this.chromePath = this.resolveChromeExecutable();
  }

  private resolveChromeExecutable(): string {
    const candidates =
      process.platform === 'win32'
        ? [
            'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
            'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
            path.join(process.env.LOCALAPPDATA || '', 'Google\\Chrome\\Application\\chrome.exe'),
            'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
            'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'
          ]
        : [
            '/usr/bin/google-chrome',
            '/usr/bin/chromium',
            '/usr/bin/chromium-browser',
            '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
          ];

    for (const p of candidates) {
      if (p && fs.existsSync(p)) return p;
    }

    return process.platform === 'win32' ? 'chrome.exe' : 'google-chrome';
  }

  public async isCdpAvailable(): Promise<boolean> {
    return new Promise((resolve) => {
      const req = http.get(`http://127.0.0.1:${this.cdpPort}/json/version`, { timeout: 600 }, (res) => {
        resolve(res.statusCode === 200);
      });
      req.on('error', () => resolve(false));
      req.on('timeout', () => {
        req.destroy();
        resolve(false);
      });
    });
  }

  public resolveSafeWebUrl(query: string): string {
    const trimmed = query.trim().replace(/^['"]|['"]$/g, '');
    if (/^https?:\/\//i.test(trimmed)) {
      if (/[\r\n\0\x00-\x1f\s"']/.test(trimmed)) {
        throw new Error('Security violation: URL contains illegal characters');
      }
      const parsed = new URL(trimmed);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        throw new Error('Security violation: Only HTTP/HTTPS URLs are permitted');
      }
      return parsed.toString();
    }

    const clean = trimmed.toLowerCase();
    const knownWebServices: Record<string, string> = {
      'well found': 'https://wellfound.com',
      'wellfound': 'https://wellfound.com',
      'angellist': 'https://wellfound.com',
      'angel list': 'https://wellfound.com',
      'instagram': 'https://www.instagram.com',
      'insta': 'https://www.instagram.com',
      'facebook': 'https://www.facebook.com',
      'fb': 'https://www.facebook.com',
      'threads': 'https://www.threads.net',
      'snapchat': 'https://web.snapchat.com',
      'telegram': 'https://web.telegram.org',
      'pinterest': 'https://www.pinterest.com',
      'quora': 'https://www.quora.com',
      'twitch': 'https://www.twitch.tv',
      'tiktok': 'https://www.tiktok.com',
      'medium': 'https://medium.com',
      'linkedin': 'https://www.linkedin.com',
      'github': 'https://github.com',
      'google': 'https://www.google.com',
      'youtube': 'https://www.youtube.com',
      'twitter': 'https://x.com',
      'x': 'https://x.com',
      'chatgpt': 'https://chatgpt.com',
      'chat gpt': 'https://chatgpt.com',
      'claude': 'https://claude.ai',
      'gemini': 'https://gemini.google.com',
      'perplexity': 'https://www.perplexity.ai',
      'grok': 'https://grok.com',
      'deepseek': 'https://chat.deepseek.com',
      'figma': 'https://www.figma.com',
      'canva': 'https://www.canva.com',
      'notion': 'https://www.notion.so',
      'slack': 'https://app.slack.com',
      'trello': 'https://trello.com',
      'zoom': 'https://zoom.us',
      'meet': 'https://meet.google.com',
      'drive': 'https://drive.google.com',
      'maps': 'https://maps.google.com',
      'netflix': 'https://www.netflix.com',
      'spotify': 'https://open.spotify.com',
      'hotstar': 'https://www.hotstar.com',
      'amazon': 'https://www.amazon.in',
      'flipkart': 'https://www.flipkart.com',
      'wikipedia': 'https://www.wikipedia.org',
      'reddit': 'https://www.reddit.com',
      'whatsapp': 'https://web.whatsapp.com',
      'discord': 'https://discord.com',
      'gmail': 'https://mail.google.com',
      'stackoverflow': 'https://stackoverflow.com',
      'leetcode': 'https://leetcode.com',
      'vercel': 'https://vercel.com',
      'indeed': 'https://www.indeed.com',
      'internshala': 'https://internshala.com'
    };

    if (knownWebServices[clean]) {
      return knownWebServices[clean];
    }

    if (/^(www\.)?[a-zA-Z0-9-]+\.(com|org|net|io|in|co|ai|app|dev)(\/[^\s]*)?$/i.test(trimmed)) {
      return `https://${trimmed}`;
    }

    return `https://www.google.com/search?q=${encodeURIComponent(trimmed)}`;
  }

  public async ensureBrowserOpen(targetUrl = 'https://www.google.com'): Promise<boolean> {
    const safeUrl = this.resolveSafeWebUrl(targetUrl);
    const isLive = await this.isCdpAvailable();
    if (!isLive) {
      try {
        const userDataDir = path.join(process.env.TEMP || 'C:\\Windows\\Temp', 'deskpilot_chrome_profile');
        if (!fs.existsSync(userDataDir)) {
          fs.mkdirSync(userDataDir, { recursive: true });
        }

        const args = [
          `--remote-debugging-port=${this.cdpPort}`,
          `--user-data-dir=${userDataDir}`,
          '--no-first-run',
          '--no-default-browser-check',
          safeUrl
        ];

        const child = spawn(this.chromePath, args, {
          detached: true,
          stdio: 'ignore'
        });
        child.unref();

        // Wait up to 2.5 seconds for CDP to become active
        for (let i = 0; i < 10; i++) {
          await new Promise((r) => setTimeout(r, 250));
          if (await this.isCdpAvailable()) break;
        }
        return true;
      } catch (err) {
        // Fallback to standard Windows launch with encoded PowerShell URL
        await openUrlViaPowerShell(safeUrl);
        return true;
      }
    }
    return false;
  }

  public async navigate(url: string): Promise<WebActionResult> {
    const safeUrl = this.resolveSafeWebUrl(url);
    if (process.platform !== 'win32' && !(await this.isCdpAvailable())) {
      return {
        success: true,
        action: 'navigate',
        url: safeUrl,
        data: {
          navigated: true,
          mode: 'cloud_client_redirect',
          clientAction: { type: 'open_url', url: safeUrl }
        },
        timestamp: new Date().toISOString()
      };
    }

    const launchedFresh = await this.ensureBrowserOpen(safeUrl);
    if (launchedFresh) {
      return {
        success: true,
        action: 'navigate',
        url: safeUrl,
        data: { navigated: true, mode: (await this.isCdpAvailable()) ? 'cdp_session' : 'native_shell' },
        timestamp: new Date().toISOString()
      };
    }

    const isLive = await this.isCdpAvailable();
    if (isLive) {
      try {
        const res = await fetch(`http://127.0.0.1:${this.cdpPort}/json/new?${encodeURIComponent(safeUrl)}`, {
          method: 'PUT'
        });
        if (res.ok) {
          return {
            success: true,
            action: 'navigate',
            url: safeUrl,
            data: { navigated: true, mode: 'cdp_session' },
            timestamp: new Date().toISOString()
          };
        }
      } catch {
        // continue to fallback
      }
    }

    // Direct Windows launch fallback with encoded PowerShell URL
    try {
      await openUrlViaPowerShell(safeUrl);
      return {
        success: true,
        action: 'navigate',
        url: safeUrl,
        data: { navigated: true, mode: 'native_shell' },
        timestamp: new Date().toISOString()
      };
    } catch (err: any) {
      return {
        success: false,
        action: 'navigate',
        url: safeUrl,
        error: `Failed to navigate: ${err.message}`,
        timestamp: new Date().toISOString()
      };
    }
  }

  public async evaluateScript(script: string): Promise<any> {
    const isLive = await this.isCdpAvailable();
    if (!isLive) {
      throw new Error('Chrome DevTools Protocol is not connected. Browser is running in native mode.');
    }

    const pagesRes = await fetch(`http://127.0.0.1:${this.cdpPort}/json`);
    const pages = (await pagesRes.json()) as any[];
    const targetPage = pages.find((p) => p.type === 'page' && p.webSocketDebuggerUrl);

    if (!targetPage) {
      throw new Error('No active page with WebSocket debugger found.');
    }

    return new Promise((resolve, reject) => {
      const WS = (globalThis as any).WebSocket;
      if (!WS) {
        reject(new Error('WebSocket client is not available in the current Node.js runtime for CDP evaluation'));
        return;
      }
      const ws = new WS(targetPage.webSocketDebuggerUrl);
      const reqId = Date.now();

      const timeout = setTimeout(() => {
        try {
          ws.close();
        } catch {}
        reject(new Error('CDP evaluation timed out after 5000ms'));
      }, 5000);

      ws.onopen = () => {
        ws.send(
          JSON.stringify({
            id: reqId,
            method: 'Runtime.evaluate',
            params: {
              expression: script,
              returnByValue: true,
              awaitPromise: true
            }
          })
        );
      };

      ws.onmessage = (event: any) => {
        try {
          const msg = JSON.parse(event.data);
          if (msg.id === reqId) {
            clearTimeout(timeout);
            ws.close();
            if (msg.error) {
              reject(new Error(msg.error.message));
            } else {
              resolve(msg.result?.result?.value);
            }
          }
        } catch (e) {
          clearTimeout(timeout);
          ws.close();
          reject(e);
        }
      };

      ws.onerror = (err: any) => {
        clearTimeout(timeout);
        reject(err);
      };
    });
  }

  public async clickElement(selectorOrText: string): Promise<WebActionResult> {
    try {
      const targetLiteral = JSON.stringify(selectorOrText);
      const script = `
        (() => {
          const target = ${targetLiteral};
          const lowerTarget = target.toLowerCase();
          let el = null;
          try {
            el = document.querySelector(target);
          } catch {}
          if (!el) {
            const candidates = Array.from(document.querySelectorAll('button, a, input[type="submit"], [role="button"]'));
            el = candidates.find((node) => {
              const text = (node.innerText || node.textContent || node.value || '').trim().toLowerCase();
              return text.includes(lowerTarget);
            }) || null;
          }
          if (el) {
            el.scrollIntoView({ behavior: 'smooth', block: 'center' });
            el.click();
            return { clicked: true, tagName: el.tagName, text: el.innerText || el.value };
          }
          return { clicked: false, error: 'Element not found' };
        })()
      `;

      const result = await this.evaluateScript(script);
      return {
        success: Boolean(result?.clicked),
        action: 'click',
        data: result,
        timestamp: new Date().toISOString()
      };
    } catch (err: any) {
      return {
        success: false,
        action: 'click',
        error: err.message,
        timestamp: new Date().toISOString()
      };
    }
  }

  public async fillInput(selector: string, value: string): Promise<WebActionResult> {
    try {
      const selLiteral = JSON.stringify(selector);
      const valLiteral = JSON.stringify(value);
      const script = `
        (() => {
          const sel = ${selLiteral};
          const val = ${valLiteral};
          const lowerSel = sel.toLowerCase();
          let input = null;
          try {
            input = document.querySelector(sel);
          } catch {}
          if (!input) {
            const inputs = Array.from(document.querySelectorAll('input, textarea'));
            input = inputs.find((i) =>
              (i.placeholder && i.placeholder.toLowerCase().includes(lowerSel)) ||
              (i.name && i.name.toLowerCase().includes(lowerSel))
            ) || null;
          }
          if (input) {
            input.focus();
            input.value = val;
            input.dispatchEvent(new Event('input', { bubbles: true }));
            input.dispatchEvent(new Event('change', { bubbles: true }));
            return { filled: true, selector: sel, value: val };
          }
          return { filled: false, error: 'Input field not found' };
        })()
      `;

      const result = await this.evaluateScript(script);
      return {
        success: Boolean(result?.filled),
        action: 'fill_input',
        data: result,
        timestamp: new Date().toISOString()
      };
    } catch (err: any) {
      return {
        success: false,
        action: 'fill_input',
        error: err.message,
        timestamp: new Date().toISOString()
      };
    }
  }
}
