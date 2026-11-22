import { spawn, exec } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';

const execAsync = promisify(exec);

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
    const candidates = [
      'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
      'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
      path.join(process.env.LOCALAPPDATA || '', 'Google\\Chrome\\Application\\chrome.exe'),
      'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
      'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'
    ];

    for (const p of candidates) {
      if (fs.existsSync(p)) return p;
    }

    return 'chrome.exe';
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

  public async ensureBrowserOpen(targetUrl = 'https://www.google.com'): Promise<void> {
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
          targetUrl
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
      } catch (err) {
        // Fallback to standard Windows launch
        await execAsync(`powershell -NoProfile -Command "Start-Process '${targetUrl}' -ErrorAction SilentlyContinue"`);
      }
    }
  }

  public async navigate(url: string): Promise<WebActionResult> {
    await this.ensureBrowserOpen(url);

    const isLive = await this.isCdpAvailable();
    if (isLive) {
      try {
        const res = await fetch(`http://127.0.0.1:${this.cdpPort}/json/new?${encodeURIComponent(url)}`, {
          method: 'PUT'
        });
        if (res.ok) {
          return {
            success: true,
            action: 'navigate',
            url,
            data: { navigated: true, mode: 'cdp_session' },
            timestamp: new Date().toISOString()
          };
        }
      } catch {
        // continue to fallback
      }
    }

    // Direct Windows launch fallback
    try {
      await execAsync(`powershell -NoProfile -Command "Start-Process '${url}' -ErrorAction SilentlyContinue"`);
      return {
        success: true,
        action: 'navigate',
        url,
        data: { navigated: true, mode: 'native_shell' },
        timestamp: new Date().toISOString()
      };
    } catch (err: any) {
      return {
        success: false,
        action: 'navigate',
        url,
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
      const ws = new (globalThis as any).WebSocket(targetPage.webSocketDebuggerUrl);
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
      const escaped = selectorOrText.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
      const script = `
        (() => {
          let el = document.querySelector('${escaped}');
          if (!el) {
            const xpath = document.evaluate("//button[contains(., '${escaped}')] | //a[contains(., '${escaped}')] | //input[@type='submit'][contains(@value, '${escaped}')]", document, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null);
            el = xpath.singleNodeValue;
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
      const escapedSel = selector.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
      const escapedVal = value.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
      const script = `
        (() => {
          let input = document.querySelector('${escapedSel}');
          if (!input) {
            const inputs = Array.from(document.querySelectorAll('input, textarea'));
            input = inputs.find(i => (i.placeholder && i.placeholder.toLowerCase().includes('${escapedSel.toLowerCase()}')) || (i.name && i.name.toLowerCase().includes('${escapedSel.toLowerCase()}')));
          }
          if (input) {
            input.focus();
            input.value = '${escapedVal}';
            input.dispatchEvent(new Event('input', { bubbles: true }));
            input.dispatchEvent(new Event('change', { bubbles: true }));
            return { filled: true, selector: '${escapedSel}', value: '${escapedVal}' };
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
