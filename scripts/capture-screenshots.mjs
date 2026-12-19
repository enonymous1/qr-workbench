#!/usr/bin/env node
/**
 * README gallery capture.
 *
 * Serves the production build (dist/) locally under /qr-workbench/ on the
 * next available port and drives headless Chromium via playwright-core
 * device descriptors (Desktop Chrome, Pixel 7: real DPR/touch/mobile-UA,
 * not a bare width resize). Mobile shots are emulation, not a real device,
 * and the manifest says so. Same seeded fictional data across every shot.
 *
 * Writes screenshots/*.png plus screenshots/manifest.json recording
 * device/viewport/DPR/touch/UA per shot and the external-request log.
 * Fails if any request leaves localhost (the connect-src 'none' claim,
 * proven in a real browser) or if local verify does not pass.
 *
 * Prerequisite: npm run build, plus a local Chromium (Playwright cache
 * or CHROME_PATH).
 * Usage (single line, PowerShell-safe):
 *   npm run screenshots
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { homedir } from 'node:os';
import { dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, devices } from 'playwright-core';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DIST = join(ROOT, 'dist');
const SHOTS = join(ROOT, 'screenshots');
const PREFERRED_PORT = 8787;

if (!existsSync(join(DIST, 'index.html'))) {
  console.error('dist/index.html missing: run npm run build first.');
  process.exit(1);
}
mkdirSync(SHOTS, { recursive: true });

const MIME = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};

function serveDist() {
  return new Promise((resolve) => {
    const server = createServer((req, res) => {
      const url = new URL(req.url, 'http://127.0.0.1');
      let path = decodeURIComponent(url.pathname);
      if (!path.startsWith('/qr-workbench/') && path !== '/qr-workbench') {
        res.writeHead(404).end('not found');
        return;
      }
      path = path.replace(/^\/qr-workbench\/?/, '') || 'index.html';
      const file = join(DIST, path);
      if (!file.startsWith(DIST) || !existsSync(file)) {
        res.writeHead(404).end('not found');
        return;
      }
      res.writeHead(200, { 'content-type': MIME[extname(file)] ?? 'application/octet-stream' });
      res.end(readFileSync(file));
    });
    let attempts = 0;
    const tryPort = (port) => {
      attempts += 1;
      server.once('error', () => {
        if (attempts >= 10) throw new Error('No free port in 10 attempts');
        tryPort(port + 1);
      });
      server.listen(port, '127.0.0.1', () => resolve({ server, port }));
    };
    tryPort(PREFERRED_PORT);
  });
}

function findChromium() {
  if (process.env.CHROME_PATH && existsSync(process.env.CHROME_PATH)) {
    return process.env.CHROME_PATH;
  }
  const cache = join(homedir(), '.cache', 'ms-playwright');
  if (existsSync(cache)) {
    for (const entry of readdirSync(cache).sort().reverse()) {
      const candidates = [
        join(cache, entry, 'chrome-linux64', 'chrome'),
        join(cache, entry, 'chrome-linux', 'chrome'),
        join(cache, entry, 'chrome-headless-shell-linux64', 'chrome-headless-shell'),
        join(cache, entry, 'chrome-win', 'chrome.exe'),
      ];
      for (const candidate of candidates) {
        if (existsSync(candidate)) return candidate;
      }
    }
  }
  return undefined;
}

const { server, port } = await serveDist();
const baseUrl = `http://127.0.0.1:${port}/qr-workbench/`;
console.log(`Serving dist at ${baseUrl}`);

const executablePath = findChromium();
const browser = await chromium.launch({
  executablePath,
  args: ['--no-sandbox'],
});

const externalRequests = [];
const shots = [];

async function capture({ file, view, deviceName, theme, fullPage, act }) {
  const descriptor = devices[deviceName];
  // Taller desktop viewport so the payload, capacity, and verify status
  // are in frame; mobile keeps the Pixel 7 descriptor viewport untouched.
  const viewport =
    deviceName === 'Desktop Chrome' ? { width: 1440, height: 1000 } : descriptor.viewport;
  const context = await browser.newContext({
    ...descriptor,
    viewport,
    colorScheme: theme,
  });
  const page = await context.newPage();
  page.on('request', (request) => {
    const url = request.url();
    if (!url.startsWith('http://127.0.0.1') && !url.startsWith('data:') && !url.startsWith('blob:')) {
      externalRequests.push(url);
    }
  });
  await page.goto(baseUrl, { waitUntil: 'load' });
  await page.waitForFunction(
    () => document.getElementById('verify-status')?.textContent?.includes('Local verify passed'),
    null,
    { timeout: 10000 },
  );
  if (act) await act(page);
  await page.screenshot({ path: join(SHOTS, file), fullPage: Boolean(fullPage) });
  shots.push({
    file: `screenshots/${file}`,
    view,
    device: deviceName,
    emulation: deviceName !== 'Desktop Chrome',
    theme,
    fullPage: Boolean(fullPage),
    viewport,
    deviceScaleFactor: descriptor.deviceScaleFactor,
    isMobile: descriptor.isMobile,
    hasTouch: descriptor.hasTouch,
    userAgent: descriptor.userAgent,
  });
  console.log(`captured ${file}`);
  await context.close();
}

await capture({ file: 'desktop-light.png', view: 'tool', deviceName: 'Desktop Chrome', theme: 'light' });
await capture({ file: 'desktop-dark.png', view: 'tool', deviceName: 'Desktop Chrome', theme: 'dark' });
await capture({ file: 'mobile-light.png', view: 'tool', deviceName: 'Pixel 7', theme: 'light', fullPage: true });
await capture({ file: 'mobile-dark.png', view: 'tool', deviceName: 'Pixel 7', theme: 'dark', fullPage: true });
await capture({
  file: 'wifi-desktop-light.png',
  view: 'wifi form',
  deviceName: 'Desktop Chrome',
  theme: 'light',
  act: async (page) => {
    await page.click('[data-qr-type="wifi"]');
    await page.waitForFunction(
      () =>
        document.getElementById('payload-text')?.textContent?.startsWith('WIFI:T:WPA;') &&
        document.getElementById('verify-status')?.textContent?.includes('Local verify passed'),
      null,
      { timeout: 10000 },
    );
  },
});
await capture({
  file: 'contrast-desktop-dark.png',
  view: 'contrast guard',
  deviceName: 'Desktop Chrome',
  theme: 'dark',
  act: async (page) => {
    await page.fill('#fg-hex', '#b8b8b8');
    await page.waitForFunction(
      () =>
        document.getElementById('contrast-message')?.textContent?.includes('too low') &&
        document.getElementById('download-png')?.disabled &&
        document.getElementById('verify-status')?.textContent?.includes('could not be decoded'),
      null,
      { timeout: 10000 },
    );
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  },
});

const showBackground = async (page) => {
  await page.click('[data-view-tab="background"]');
  await page.waitForFunction(
    () =>
      !document.getElementById('view-background')?.hidden &&
      document.getElementById('view-generator')?.hidden &&
      location.hash === '#background',
    null,
    { timeout: 10000 },
  );
};

const showInspectSample = async (page) => {
  await page.click('[data-view-tab="inspect"]');
  await page.click('#inspect-sample-link');
  await page.waitForFunction(
    () =>
      !document.getElementById('inspect-report')?.hidden &&
      document.getElementById('inspect-kind')?.textContent?.includes('Web link') &&
      document.getElementById('inspect-risk-headline')?.textContent?.includes('Warning'),
    null,
    { timeout: 10000 },
  );
};

await capture({
  file: 'background-desktop-light.png',
  view: 'background tab',
  deviceName: 'Desktop Chrome',
  theme: 'light',
  act: showBackground,
});

await capture({
  file: 'background-desktop-dark.png',
  view: 'background tab',
  deviceName: 'Desktop Chrome',
  theme: 'dark',
  act: showBackground,
});

await capture({
  file: 'inspect-desktop-light.png',
  view: 'inspect tab report',
  deviceName: 'Desktop Chrome',
  theme: 'light',
  act: showInspectSample,
});

await capture({
  file: 'inspect-desktop-dark.png',
  view: 'inspect tab report',
  deviceName: 'Desktop Chrome',
  theme: 'dark',
  act: showInspectSample,
});

await capture({
  file: 'inspect-mobile-light.png',
  view: 'inspect tab report',
  deviceName: 'Pixel 7',
  theme: 'light',
  fullPage: true,
  act: showInspectSample,
});

await browser.close();
server.close();

writeFileSync(
  join(SHOTS, 'manifest.json'),
  `${JSON.stringify(
    {
      generated: new Date().toISOString(),
      note: 'Mobile shots are Playwright device emulation (Pixel 7 descriptor), not a real device. Same seeded fictional data across all shots.',
      externalRequests,
      shots,
    },
    null,
    2,
  )}\n`,
);

if (externalRequests.length > 0) {
  console.error(`FAIL: ${externalRequests.length} external request(s):`, externalRequests);
  process.exit(1);
}
console.log(`Done: ${shots.length} shots, 0 external requests.`);
