/**
 * QR Workbench UI entry point.
 *
 * 100% client-side: payload builders are pure functions, rendering uses the
 * bundled `qrcode` library, and verification decodes the rendered canvas
 * with the bundled `jsqr` library. The CSP in index.html blocks network
 * egress (connect-src 'none'), so nothing typed here can leave the tab.
 */
import './style.css';
import {
  BookOpen,
  Check,
  CircleCheck,
  ContactRound,
  Contrast,
  Copy,
  Download,
  Github,
  Link,
  Mail,
  MapPin,
  MessageSquare,
  Moon,
  Phone,
  QrCode,
  ScanLine,
  ShieldCheck,
  Sun,
  TriangleAlert,
  Wifi,
  createIcons,
} from 'lucide';
import QRCode from 'qrcode';
import jsQR from 'jsqr';
import {
  buildEmailPayload,
  buildGeoPayload,
  buildPhonePayload,
  buildSmsPayload,
  buildUrlPayload,
  buildWifiPayload,
  suggestFilename,
  type QrType,
  type WifiSecurity,
} from './lib/payloads';
import { ECC_GUIDANCE, capacityReport, moduleCountForVersion, type EccLevel } from './lib/capacity';
import { assessContrast, parseHexColor } from './lib/contrast';

const ICONS = {
  BookOpen,
  Check,
  CircleCheck,
  ContactRound,
  Contrast,
  Copy,
  Download,
  Github,
  Link,
  Mail,
  MapPin,
  MessageSquare,
  Moon,
  Phone,
  QrCode,
  ScanLine,
  ShieldCheck,
  Sun,
  TriangleAlert,
  Wifi,
};

const $ = <T extends HTMLElement>(id: string): T => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing element #${id}`);
  return el as T;
};

const inputValue = (id: string): string => $<HTMLInputElement | HTMLTextAreaElement>(id).value;

/* ------------------------------------------------------------------ theme */

type ThemeMode = 'light' | 'dark' | 'auto';
const THEME_STORAGE_KEY = 'qr-workbench-theme-mode';
const systemDark = window.matchMedia('(prefers-color-scheme: dark)');

function storedThemeMode(): ThemeMode {
  try {
    const value = window.localStorage.getItem(THEME_STORAGE_KEY);
    return value === 'light' || value === 'dark' || value === 'auto' ? value : 'auto';
  } catch {
    return 'auto';
  }
}

let themeMode: ThemeMode = storedThemeMode();

function applyTheme(): void {
  const resolved = themeMode === 'auto' ? (systemDark.matches ? 'dark' : 'light') : themeMode;
  document.documentElement.dataset.theme = resolved;
  const iconHost = $('theme-button-icon');
  const iconName = themeMode === 'light' ? 'sun' : themeMode === 'dark' ? 'moon' : 'contrast';
  const iconClass =
    themeMode === 'light' ? 'theme-icon-light' : themeMode === 'dark' ? 'theme-icon-dark' : 'theme-icon-auto';
  iconHost.innerHTML = `<i data-lucide="${iconName}" class="${iconClass}"></i>`;
  const label = themeMode === 'light' ? 'Light' : themeMode === 'dark' ? 'Dark' : 'Auto';
  $('theme-button').setAttribute('aria-label', `Theme: ${label}. Change theme`);
  document.querySelectorAll<HTMLButtonElement>('.theme-option').forEach((option) => {
    option.setAttribute('aria-checked', String(option.dataset.themeMode === themeMode));
  });
  // Scope icon rendering to the changed subtree: a global createIcons()
  // replaces every icon SVG in the page, which can eat a click in flight
  // when it runs from a blur-triggered render between mousedown/mouseup.
  createIcons({ icons: ICONS, root: iconHost });
}

function setThemeMode(mode: ThemeMode): void {
  themeMode = mode;
  try {
    // Store the mode, never the resolved theme, so Auto keeps following the OS.
    window.localStorage.setItem(THEME_STORAGE_KEY, mode);
  } catch {
    // Private mode storage failures just mean the choice lasts this session.
  }
  applyTheme();
}

function initThemeMenu(): void {
  const button = $('theme-button');
  const menu = $('theme-menu');
  const close = (): void => {
    menu.hidden = true;
    button.setAttribute('aria-expanded', 'false');
  };
  button.addEventListener('click', () => {
    const opening = menu.hidden;
    menu.hidden = !opening;
    button.setAttribute('aria-expanded', String(opening));
  });
  menu.querySelectorAll<HTMLButtonElement>('.theme-option').forEach((option) => {
    option.addEventListener('click', () => {
      setThemeMode(option.dataset.themeMode as ThemeMode);
      close();
      button.focus();
    });
  });
  document.addEventListener('click', (event) => {
    const target = event.target as Node;
    if (!menu.hidden && !menu.contains(target) && !button.contains(target)) close();
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !menu.hidden) {
      close();
      button.focus();
    }
  });
  systemDark.addEventListener('change', () => {
    if (themeMode === 'auto') applyTheme();
  });
  applyTheme();
}

/* ------------------------------------------------------------- QR state */

let currentType: QrType = 'url';
let currentPayload = '';
let currentValid = false;
let verifyTimer: number | undefined;

interface BuiltPayload {
  payload: string;
  /** Short human detail used for the download filename. */
  detail: string;
  error: string | null;
}

function buildCurrentPayload(): BuiltPayload {
  switch (currentType) {
    case 'url': {
      const payload = buildUrlPayload({ text: inputValue('url-text') });
      return {
        payload,
        detail: payload.replace(/^https?:\/\//, ''),
        error: payload === '' ? 'Enter a URL or some text to encode.' : null,
      };
    }
    case 'wifi': {
      const ssid = inputValue('wifi-ssid').trim();
      const security = $<HTMLSelectElement>('wifi-security').value as WifiSecurity;
      const password = inputValue('wifi-password');
      const payload = buildWifiPayload({
        ssid,
        password,
        security,
        hidden: $<HTMLInputElement>('wifi-hidden').checked,
      });
      let error: string | null = null;
      if (ssid === '') error = 'Enter the network name (SSID).';
      else if (security !== 'nopass' && password === '')
        error = 'Enter the WiFi password, or choose "Open network" if there is none.';
      return { payload, detail: ssid, error };
    }
    case 'email': {
      const address = inputValue('email-address').trim();
      const payload = buildEmailPayload({
        address,
        subject: inputValue('email-subject'),
        body: inputValue('email-body'),
      });
      const error =
        address === '' || !address.includes('@')
          ? 'Enter an email address with an @ in it.'
          : null;
      return { payload, detail: address, error };
    }
    case 'sms': {
      const number = inputValue('sms-number');
      const payload = buildSmsPayload({ number, message: inputValue('sms-message') });
      return {
        payload,
        detail: number,
        error: payload === 'SMSTO:' ? 'Enter a phone number.' : null,
      };
    }
    case 'phone': {
      const number = inputValue('phone-number');
      const payload = buildPhonePayload({ number });
      return {
        payload,
        detail: number,
        error: payload === 'tel:' ? 'Enter a phone number.' : null,
      };
    }
    case 'geo': {
      const latRaw = inputValue('geo-lat').trim();
      const lonRaw = inputValue('geo-lon').trim();
      const lat = Number(latRaw);
      const lon = Number(lonRaw);
      const payload = buildGeoPayload({
        latitude: latRaw,
        longitude: lonRaw,
        label: inputValue('geo-label'),
      });
      let error: string | null = null;
      if (latRaw === '' || Number.isNaN(lat) || lat < -90 || lat > 90)
        error = 'Latitude must be a number between -90 and 90.';
      else if (lonRaw === '' || Number.isNaN(lon) || lon < -180 || lon > 180)
        error = 'Longitude must be a number between -180 and 180.';
      return { payload, detail: inputValue('geo-label').trim() || `${latRaw}-${lonRaw}`, error };
    }
  }
}

function eccLevel(): EccLevel {
  return $<HTMLSelectElement>('ecc-level').value as EccLevel;
}

function quietZone(): number {
  // The select only offers 4/6/8; clamp anyway so the spec minimum holds
  // even if the DOM is tampered with.
  return Math.max(4, Number($<HTMLSelectElement>('quiet-zone').value) || 4);
}

function colors(): { fg: string; bg: string } {
  return { fg: inputValue('fg-hex').trim(), bg: inputValue('bg-hex').trim() };
}

function setVerifyStatus(kind: 'pending' | 'pass' | 'fail', html: string): void {
  const host = $('verify-status');
  host.className = `verify-status${kind === 'pass' ? ' pass' : kind === 'fail' ? ' fail' : ''}`;
  const icon = kind === 'pass' ? 'circle-check' : kind === 'fail' ? 'triangle-alert' : 'scan-line';
  host.innerHTML = `<i data-lucide="${icon}" aria-hidden="true"></i><span>${html}</span>`;
  createIcons({ icons: ICONS, root: host });
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Decode the preview canvas locally and compare with the payload.
 * Runs automatically (debounced) after every render.
 */
function verifyPreview(): void {
  if (!currentValid) return;
  const canvas = $<HTMLCanvasElement>('qr-canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const decoded = jsQR(image.data, image.width, image.height, {
    inversionAttempts: 'dontInvert',
  });
  if (!decoded) {
    setVerifyStatus(
      'fail',
      'Local verify: the rendered code could not be decoded. It may be too dense, or the colors too close. Lower the error correction, shorten the payload, or increase contrast.',
    );
    return;
  }
  if (decoded.data === currentPayload) {
    setVerifyStatus(
      'pass',
      'Local verify passed: decoding the preview returns the exact payload above, character for character.',
    );
  } else {
    setVerifyStatus(
      'fail',
      `Local verify mismatch: decoded <code>${escapeHtml(decoded.data)}</code> instead of the payload above. Do not use this code.`,
    );
  }
}

function render(): void {
  const { payload, error } = buildCurrentPayload();
  currentPayload = payload;
  const level = eccLevel();
  const { fg, bg } = colors();
  const contrast = assessContrast(fg, bg);
  const capacity = capacityReport(payload, level);

  // Form error
  const formError = $('form-error');
  formError.hidden = error === null;
  formError.textContent = error ?? '';

  // Payload preview and capacity meter
  $('payload-text').textContent = payload === '' ? '(nothing to encode yet)' : payload;
  const fill = $('capacity-fill');
  fill.style.width = `${Math.min(100, capacity.fraction * 100)}%`;
  fill.classList.toggle('over', !capacity.fits);
  $('ecc-guidance').textContent = ECC_GUIDANCE[level];

  // Contrast message
  const contrastEl = $('contrast-message');
  contrastEl.textContent = contrast.message;
  contrastEl.className = `contrast-message${
    contrast.verdict === 'warning' ? ' warning' : contrast.blocksDownload ? ' blocked' : ''
  }`;

  const canvas = $<HTMLCanvasElement>('qr-canvas');
  const previewError = $('preview-error');
  const downloadPng = $<HTMLButtonElement>('download-png');
  const downloadSvg = $<HTMLButtonElement>('download-svg');

  let version: number | null = null;
  let renderError: string | null = error;
  if (error === null && !capacity.fits) {
    renderError = `Payload is ${capacity.bytes.toLocaleString()} bytes, over the ${capacity.maxBytes.toLocaleString()} byte limit at error correction ${level}. Shorten it or pick a lower level. Nothing was truncated.`;
  }

  if (renderError === null) {
    try {
      const created = QRCode.create(payload, { errorCorrectionLevel: level });
      version = created.version;
    } catch {
      renderError = `This payload does not fit in a single QR code at error correction ${level}. Shorten it or pick a lower level. Nothing was truncated.`;
    }
  }

  currentValid = renderError === null && version !== null;

  if (currentValid) {
    // Render at a fixed 1024px so local decode has plenty of pixels per
    // module even for dense codes; CSS scales it down for display.
    void QRCode.toCanvas(canvas, payload, {
      errorCorrectionLevel: level,
      margin: quietZone(),
      width: 1024,
      color: { dark: fg, light: bg },
    });
    previewError.hidden = true;
    const modules = moduleCountForVersion(version as number);
    $('capacity-text').textContent =
      `${capacity.bytes.toLocaleString()} of ${capacity.maxBytes.toLocaleString()} bytes at level ${level}` +
      ` · QR version ${version} · ${modules} x ${modules} modules plus quiet zone`;
    setVerifyStatus('pending', 'Local verify: decoding the preview...');
    window.clearTimeout(verifyTimer);
    verifyTimer = window.setTimeout(verifyPreview, 250);
  } else {
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = parseHexColor(bg) ? bg : '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
    previewError.hidden = false;
    previewError.textContent = renderError ?? 'Nothing to encode yet.';
    $('capacity-text').textContent =
      `${capacity.bytes.toLocaleString()} of ${capacity.maxBytes.toLocaleString()} bytes at level ${level}`;
    setVerifyStatus('pending', 'Local verify runs automatically once the code renders.');
  }

  const downloadsBlocked = !currentValid || contrast.blocksDownload;
  downloadPng.disabled = downloadsBlocked;
  downloadSvg.disabled = downloadsBlocked;
}


/* ------------------------------------------------------------ view tabs */

type SiteView = 'generator' | 'background';

function viewFromHash(): SiteView {
  return window.location.hash === '#background' ? 'background' : 'generator';
}

function showView(view: SiteView, focusHeading: boolean): void {
  $('view-generator').hidden = view !== 'generator';
  $('view-background').hidden = view !== 'background';
  document.querySelectorAll<HTMLButtonElement>('.view-tab').forEach((tab) => {
    tab.setAttribute('aria-selected', String(tab.dataset.viewTab === view));
  });
  document.title =
    view === 'background'
      ? 'Background: QR Code History and Usage | QR Workbench'
      : 'QR Workbench: Client-Side QR Code Generator';
  if (focusHeading) {
    if (view === 'background') {
      $('background-heading').focus({ preventScroll: true });
      window.scrollTo(0, 0);
    } else {
      window.scrollTo(0, 0);
    }
  }
}

function initViewTabs(): void {
  document.querySelectorAll<HTMLButtonElement>('.view-tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      const view = tab.dataset.viewTab as SiteView;
      const targetHash = view === 'background' ? '#background' : '#generator';
      if (window.location.hash === targetHash) {
        showView(view, true);
      } else {
        // Setting the hash pushes a history entry, so Back returns to the
        // previous view; the hashchange handler does the showing.
        window.location.hash = targetHash;
      }
    });
  });
  window.addEventListener('hashchange', () => showView(viewFromHash(), true));
  // Initial load honors a deep link (#background) without stealing focus.
  showView(viewFromHash(), false);
}

/* -------------------------------------------------------------- downloads */

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function downloadPng(): Promise<void> {
  const { detail } = buildCurrentPayload();
  const size = Number($<HTMLSelectElement>('png-size').value) || 512;
  const { fg, bg } = colors();
  const canvas = document.createElement('canvas');
  await QRCode.toCanvas(canvas, currentPayload, {
    errorCorrectionLevel: eccLevel(),
    margin: quietZone(),
    width: size,
    color: { dark: fg, light: bg },
  });
  canvas.toBlob((blob) => {
    if (blob) triggerDownload(blob, suggestFilename(currentType, detail, 'png'));
  }, 'image/png');
}

async function downloadSvg(): Promise<void> {
  const { detail } = buildCurrentPayload();
  const { fg, bg } = colors();
  const svg = await QRCode.toString(currentPayload, {
    type: 'svg',
    errorCorrectionLevel: eccLevel(),
    margin: quietZone(),
    color: { dark: fg, light: bg },
  });
  triggerDownload(
    new Blob([svg], { type: 'image/svg+xml' }),
    suggestFilename(currentType, detail, 'svg'),
  );
}

/* ---------------------------------------------------------------- wiring */

function selectType(type: QrType): void {
  currentType = type;
  document.querySelectorAll<HTMLButtonElement>('.type-tab').forEach((tab) => {
    tab.setAttribute('aria-selected', String(tab.dataset.qrType === type));
  });
  document.querySelectorAll<HTMLElement>('.form-panel').forEach((panel) => {
    panel.hidden = panel.dataset.panel !== type;
  });
  render();
}

function syncColorPair(pickerId: string, hexId: string, source: 'picker' | 'hex'): void {
  const picker = $<HTMLInputElement>(pickerId);
  const hex = $<HTMLInputElement>(hexId);
  if (source === 'picker') {
    hex.value = picker.value;
  } else if (parseHexColor(hex.value.trim())) {
    picker.value = hex.value.trim();
  }
  render();
}

function init(): void {
  createIcons({ icons: ICONS });
  initThemeMenu();
  initViewTabs();

  document.querySelectorAll<HTMLButtonElement>('.type-tab').forEach((tab) => {
    tab.addEventListener('click', () => selectType(tab.dataset.qrType as QrType));
  });

  const form = $('qr-form');
  form.addEventListener('input', render);
  form.addEventListener('change', render);
  form.addEventListener('submit', (event) => event.preventDefault());

  $<HTMLSelectElement>('wifi-security').addEventListener('change', () => {
    $('wifi-password-wrap').hidden =
      $<HTMLSelectElement>('wifi-security').value === 'nopass';
  });

  for (const id of ['ecc-level', 'quiet-zone']) {
    $(id).addEventListener('change', render);
  }
  $<HTMLInputElement>('fg-color').addEventListener('input', () =>
    syncColorPair('fg-color', 'fg-hex', 'picker'),
  );
  $<HTMLInputElement>('bg-color').addEventListener('input', () =>
    syncColorPair('bg-color', 'bg-hex', 'picker'),
  );
  $<HTMLInputElement>('fg-hex').addEventListener('input', () =>
    syncColorPair('fg-color', 'fg-hex', 'hex'),
  );
  $<HTMLInputElement>('bg-hex').addEventListener('input', () =>
    syncColorPair('bg-color', 'bg-hex', 'hex'),
  );

  $('download-png').addEventListener('click', () => void downloadPng());
  $('download-svg').addEventListener('click', () => void downloadSvg());

  $('copy-payload').addEventListener('click', async () => {
    const button = $('copy-payload');
    const label = button.querySelector('span');
    try {
      await navigator.clipboard.writeText(currentPayload);
      if (label) label.textContent = 'Copied';
    } catch {
      if (label) label.textContent = 'Copy failed';
    }
    window.setTimeout(() => {
      if (label) label.textContent = 'Copy';
    }, 1600);
  });

  render();
}

init();
