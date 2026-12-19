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
  Eye,
  EyeOff,
  FolderOpen,
  Github,
  ImageUp,
  Link,
  Mail,
  MapPin,
  MessageSquare,
  Moon,
  Phone,
  QrCode,
  ScanLine,
  ScanSearch,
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
import {
  TRUST_DISCLAIMER,
  assessRisk,
  parsePayload,
  type ParsedPayload,
  type PayloadField,
} from './lib/inspect';

const ICONS = {
  BookOpen,
  Check,
  CircleCheck,
  ContactRound,
  Contrast,
  Copy,
  Download,
  Eye,
  EyeOff,
  FolderOpen,
  Github,
  ImageUp,
  Link,
  Mail,
  MapPin,
  MessageSquare,
  Moon,
  Phone,
  QrCode,
  ScanLine,
  ScanSearch,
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

type SiteView = 'generator' | 'inspect' | 'background';

function viewFromHash(): SiteView {
  if (window.location.hash === '#background') return 'background';
  if (window.location.hash === '#inspect') return 'inspect';
  return 'generator';
}

function showView(view: SiteView, focusHeading: boolean): void {
  $('view-generator').hidden = view !== 'generator';
  $('view-inspect').hidden = view !== 'inspect';
  $('view-background').hidden = view !== 'background';
  document.querySelectorAll<HTMLButtonElement>('.view-tab').forEach((tab) => {
    tab.setAttribute('aria-selected', String(tab.dataset.viewTab === view));
  });
  document.title =
    view === 'background'
      ? 'Background: QR Code History and Usage | QR Workbench'
      : view === 'inspect'
        ? 'Inspect a QR Code | QR Workbench'
        : 'QR Workbench: Client-Side QR Code Generator and Inspector';
  if (focusHeading) {
    if (view === 'background') {
      $('background-heading').focus({ preventScroll: true });
    } else if (view === 'inspect') {
      $('inspect-heading').focus({ preventScroll: true });
    }
    window.scrollTo(0, 0);
  }
}

function initViewTabs(): void {
  document.querySelectorAll<HTMLButtonElement>('.view-tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      const view = tab.dataset.viewTab as SiteView;
      const targetHash =
        view === 'background' ? '#background' : view === 'inspect' ? '#inspect' : '#generator';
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

/* ---------------------------------------------------------------- inspect */

/**
 * Inspect tab: decode a user-provided image locally and report what the
 * code does, how it is built, and what warning signs it carries. The image
 * is processed in this tab only; object URLs are revoked after use, and
 * decoded URLs are rendered as defanged text, never as links.
 */

const INSPECT_MAX_DIMENSION = 2048;
let inspectObjectUrl: string | null = null;
let inspectRawPayload = '';

interface DecodeOutcome {
  data: string;
  version: number;
  location: {
    topLeftCorner: { x: number; y: number };
    topRightCorner: { x: number; y: number };
    bottomLeftCorner: { x: number; y: number };
    bottomRightCorner: { x: number; y: number };
  };
  attempts: number;
}

function canvasImageData(canvas: HTMLCanvasElement): ImageData | null {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  return ctx.getImageData(0, 0, canvas.width, canvas.height);
}

/** Grayscale with percentile contrast stretch, for washed-out photos. */
function contrastVariant(source: ImageData): ImageData {
  const out = new ImageData(source.width, source.height);
  const gray = new Uint8ClampedArray(source.width * source.height);
  const histogram = new Array<number>(256).fill(0);
  for (let i = 0, j = 0; i < source.data.length; i += 4, j += 1) {
    const lum = Math.round(
      0.299 * source.data[i] + 0.587 * source.data[i + 1] + 0.114 * source.data[i + 2],
    );
    gray[j] = lum;
    histogram[lum] += 1;
  }
  const total = gray.length;
  let low = 0;
  let high = 255;
  let seen = 0;
  for (let v = 0; v < 256; v += 1) {
    seen += histogram[v];
    if (seen >= total * 0.02) { low = v; break; }
  }
  seen = 0;
  for (let v = 255; v >= 0; v -= 1) {
    seen += histogram[v];
    if (seen >= total * 0.02) { high = v; break; }
  }
  const range = Math.max(1, high - low);
  for (let j = 0; j < gray.length; j += 1) {
    const stretched = Math.max(0, Math.min(255, ((gray[j] - low) / range) * 255));
    out.data[j * 4] = stretched;
    out.data[j * 4 + 1] = stretched;
    out.data[j * 4 + 2] = stretched;
    out.data[j * 4 + 3] = 255;
  }
  return out;
}

function invertedVariant(source: ImageData): ImageData {
  const out = new ImageData(source.width, source.height);
  for (let i = 0; i < source.data.length; i += 4) {
    out.data[i] = 255 - source.data[i];
    out.data[i + 1] = 255 - source.data[i + 1];
    out.data[i + 2] = 255 - source.data[i + 2];
    out.data[i + 3] = 255;
  }
  return out;
}

/**
 * Try the image as-is first (jsQR handles inverted codes itself), then a
 * contrast-stretched grayscale, then an explicit inversion, before giving
 * up. Returns the first successful decode.
 */
function decodeWithVariants(canvas: HTMLCanvasElement): DecodeOutcome | null {
  const original = canvasImageData(canvas);
  if (!original) return null;
  const variants: Array<{ image: ImageData; inversion: 'attemptBoth' | 'dontInvert' }> = [
    { image: original, inversion: 'attemptBoth' },
    { image: contrastVariant(original), inversion: 'attemptBoth' },
    { image: invertedVariant(original), inversion: 'dontInvert' },
  ];
  for (let attempt = 0; attempt < variants.length; attempt += 1) {
    const { image, inversion } = variants[attempt];
    const decoded = jsQR(image.data, image.width, image.height, {
      inversionAttempts: inversion,
    });
    if (decoded) {
      return {
        data: decoded.data,
        version: decoded.version,
        location: decoded.location,
        attempts: attempt + 1,
      };
    }
  }
  return null;
}

/** Rough quiet-zone width in modules, from symbol corners to image edges. */
function estimateQuietZoneModules(
  outcome: DecodeOutcome,
  imageWidth: number,
  imageHeight: number,
): number | null {
  const modules = moduleCountForVersion(outcome.version);
  const { topLeftCorner: tl, topRightCorner: tr, bottomLeftCorner: bl, bottomRightCorner: br } =
    outcome.location;
  const topEdge = Math.hypot(tr.x - tl.x, tr.y - tl.y);
  if (topEdge <= 0) return null;
  const modulePx = topEdge / modules;
  const left = Math.min(tl.x, bl.x);
  const top = Math.min(tl.y, tr.y);
  const right = imageWidth - Math.max(tr.x, br.x);
  const bottom = imageHeight - Math.max(bl.y, br.y);
  return Math.min(left, top, right, bottom) / modulePx;
}

/** Estimated light/dark contrast ratio from luminance percentiles. */
function estimateContrast(canvas: HTMLCanvasElement): number | null {
  const image = canvasImageData(canvas);
  if (!image) return null;
  const samples: number[] = [];
  const step = Math.max(1, Math.floor((image.width * image.height) / 20000));
  for (let px = 0; px < image.width * image.height; px += step) {
    const i = px * 4;
    const lum =
      (0.299 * image.data[i] + 0.587 * image.data[i + 1] + 0.114 * image.data[i + 2]) / 255;
    samples.push(lum);
  }
  samples.sort((a, b) => a - b);
  const dark = samples[Math.floor(samples.length * 0.05)];
  const light = samples[Math.floor(samples.length * 0.95)];
  const linear = (v: number): number => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  return (linear(light) + 0.05) / (linear(dark) + 0.05);
}

function fieldRow(field: PayloadField): HTMLElement {
  const row = document.createElement('div');
  row.className = 'inspect-field';
  const dt = document.createElement('dt');
  dt.textContent = field.label;
  const dd = document.createElement('dd');
  if (field.sensitive) {
    const masked = document.createElement('code');
    masked.textContent = '••••••••';
    const reveal = document.createElement('button');
    reveal.type = 'button';
    reveal.className = 'small-btn inspect-reveal';
    reveal.textContent = 'Reveal';
    reveal.setAttribute('aria-pressed', 'false');
    reveal.addEventListener('click', () => {
      const showing = reveal.getAttribute('aria-pressed') === 'true';
      masked.textContent = showing ? '••••••••' : field.value;
      reveal.textContent = showing ? 'Reveal' : 'Hide';
      reveal.setAttribute('aria-pressed', String(!showing));
    });
    dd.append(masked, reveal);
  } else {
    dd.textContent = field.value;
  }
  row.append(dt, dd);
  return row;
}

function renderFieldList(host: HTMLElement, fields: PayloadField[]): void {
  host.replaceChildren(...fields.map(fieldRow));
}

interface InspectImageInfo {
  /** Preview source: object URL for files, data URL for samples. */
  previewSrc: string;
  metaText: string;
  width: number;
  height: number;
  downscaledFrom: string | null;
}

function showInspectStatus(message: string): void {
  const status = $('inspect-status');
  status.textContent = message;
  status.hidden = false;
  $('inspect-report').hidden = true;
}

function renderInspectReport(
  outcome: DecodeOutcome,
  canvas: HTMLCanvasElement,
  info: InspectImageInfo,
): void {
  const parsed: ParsedPayload = parsePayload(outcome.data);
  const risk = assessRisk(parsed);
  inspectRawPayload = outcome.data;

  $('inspect-status').hidden = true;
  $('inspect-report').hidden = false;
  $<HTMLImageElement>('inspect-image').src = info.previewSrc;
  $('inspect-image-meta').textContent = info.metaText;

  $('inspect-kind').textContent = parsed.label;
  $('inspect-summary').textContent = parsed.summary;
  renderFieldList($('inspect-fields'), parsed.fields);
  $('inspect-contact-link').hidden = parsed.kind !== 'contact';

  const bytes = new TextEncoder().encode(outcome.data).length;
  const modules = moduleCountForVersion(outcome.version);
  const quiet = estimateQuietZoneModules(outcome, canvas.width, canvas.height);
  const contrast = estimateContrast(canvas);
  const buildFields: PayloadField[] = [
    { label: 'Payload size', value: `${bytes} bytes (${outcome.data.length} characters)` },
    { label: 'QR version', value: `${outcome.version} of 40` },
    { label: 'Grid', value: `${modules} x ${modules} modules` },
    {
      label: 'Error correction level',
      value:
        'Not readable from the image with the bundled decoder, so it is not guessed here. Higher levels survive more damage; the version and payload size above bound what it could be.',
    },
    {
      label: 'Image size',
      value:
        `${info.width} x ${info.height} px` +
        (info.downscaledFrom ? ` (downscaled from ${info.downscaledFrom} for decoding)` : ''),
    },
    {
      label: 'Quiet zone (estimate)',
      value:
        quiet === null
          ? 'Could not be estimated from this image.'
          : `About ${quiet.toFixed(1)} modules of blank margin at the tightest edge. The spec minimum is 4; photos cropped tighter than that often fail to scan.`,
    },
    {
      label: 'Contrast (estimate)',
      value:
        contrast === null
          ? 'Could not be estimated from this image.'
          : `About ${contrast.toFixed(1)}:1 between the darkest and lightest areas of the image.`,
    },
    {
      label: 'Decode attempts',
      value:
        outcome.attempts === 1
          ? 'Decoded on the first pass, as provided.'
          : `Decoded on pass ${outcome.attempts} after image cleanup (contrast or inversion), which suggests a difficult photo.`,
    },
  ];
  renderFieldList($('inspect-build-fields'), buildFields);

  const headline = $('inspect-risk-headline');
  headline.textContent = risk.headline;
  headline.className = `inspect-risk-headline ${risk.level}`;
  const findingsHost = $('inspect-findings');
  findingsHost.replaceChildren(
    ...risk.findings.map((finding) => {
      const li = document.createElement('li');
      const title = document.createElement('p');
      title.className = 'inspect-finding-title';
      title.textContent = finding.title;
      const detail = document.createElement('p');
      detail.className = 'inspect-finding-detail';
      detail.textContent = finding.detail;
      li.append(title, detail);
      return li;
    }),
  );
  $('inspect-disclaimer').textContent = TRUST_DISCLAIMER;
  $('inspect-raw').textContent = outcome.data;
}

function inspectCanvas(canvas: HTMLCanvasElement, info: InspectImageInfo): void {
  const outcome = decodeWithVariants(canvas);
  if (!outcome) {
    showInspectStatus(
      'No QR code could be decoded from that image, even after contrast and inversion cleanup. Common causes: blur or glare, the code cropped so its blank border (quiet zone) is missing, the code too small or too angled in the frame, or the image not containing a standard QR code at all (Micro QR and other specialty formats are not read here). A straighter, closer, well-lit photo with the full border visible usually fixes it.',
    );
    return;
  }
  renderInspectReport(outcome, canvas, info);
}

async function inspectFile(file: File): Promise<void> {
  const isHeic = /heic|heif/i.test(file.type) || /\.hei[cf]$/i.test(file.name);
  if (!file.type.startsWith('image/') && !isHeic) {
    showInspectStatus(
      `"${file.name}" does not look like an image file. Drop a photo or screenshot of the QR code (PNG, JPEG, WebP, GIF, or BMP).`,
    );
    return;
  }
  if (inspectObjectUrl) URL.revokeObjectURL(inspectObjectUrl);
  inspectObjectUrl = URL.createObjectURL(file);
  const objectUrl = inspectObjectUrl;

  let bitmap: ImageBitmap | null = null;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    bitmap = null;
  }
  if (!bitmap) {
    showInspectStatus(
      isHeic
        ? 'This browser could not open that HEIC/HEIF photo. Convert it to JPEG or PNG first (most phones can share or export as JPEG), then drop it here. The image was not uploaded anywhere.'
        : 'This browser could not open that image file. Try a PNG or JPEG screenshot of the code instead.',
    );
    return;
  }

  const scale = Math.min(1, INSPECT_MAX_DIMENSION / Math.max(bitmap.width, bitmap.height));
  const width = Math.round(bitmap.width * scale);
  const height = Math.round(bitmap.height * scale);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.drawImage(bitmap, 0, 0, width, height);
  const originalSize = `${bitmap.width} x ${bitmap.height} px`;
  bitmap.close();

  inspectCanvas(canvas, {
    previewSrc: objectUrl,
    metaText: `${file.name} · decoded locally in this tab, never uploaded`,
    width,
    height,
    downscaledFrom: scale < 1 ? originalSize : null,
  });
}

async function inspectSample(kind: 'link' | 'wifi'): Promise<void> {
  const payload =
    kind === 'link'
      ? 'https://bit.ly/example-menu'
      : buildWifiPayload({ ssid: 'Example Guest WiFi', password: '', security: 'nopass', hidden: false });
  const canvas = document.createElement('canvas');
  await QRCode.toCanvas(canvas, payload, {
    errorCorrectionLevel: 'M',
    margin: 4,
    width: 768,
    color: { dark: '#1c1917', light: '#ffffff' },
  });
  inspectCanvas(canvas, {
    previewSrc: canvas.toDataURL('image/png'),
    metaText:
      kind === 'link'
        ? 'Fictional sample generated in this tab: a shortened link, the dynamic-code pattern.'
        : 'Fictional sample generated in this tab: an open WiFi network join code.',
    width: canvas.width,
    height: canvas.height,
    downscaledFrom: null,
  });
}

function initInspect(): void {
  const drop = $('inspect-drop');
  const fileInput = $<HTMLInputElement>('inspect-file');

  $('inspect-choose').addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', () => {
    const file = fileInput.files?.[0];
    if (file) void inspectFile(file);
    fileInput.value = '';
  });
  $('inspect-sample-link').addEventListener('click', () => void inspectSample('link'));
  $('inspect-sample-wifi').addEventListener('click', () => void inspectSample('wifi'));

  const inspectVisible = (): boolean => !$('view-inspect').hidden;
  for (const eventName of ['dragenter', 'dragover'] as const) {
    drop.addEventListener(eventName, (event) => {
      event.preventDefault();
      drop.classList.add('dragging');
    });
  }
  drop.addEventListener('dragleave', () => drop.classList.remove('dragging'));
  drop.addEventListener('drop', (event) => {
    event.preventDefault();
    drop.classList.remove('dragging');
    const file = event.dataTransfer?.files?.[0];
    if (file) void inspectFile(file);
  });
  // Keep a stray drop from navigating away from the tool.
  window.addEventListener('dragover', (event) => {
    if (inspectVisible()) event.preventDefault();
  });
  window.addEventListener('drop', (event) => {
    if (inspectVisible()) event.preventDefault();
  });

  document.addEventListener('paste', (event) => {
    if (!inspectVisible()) return;
    const item = Array.from(event.clipboardData?.items ?? []).find((entry) =>
      entry.type.startsWith('image/'),
    );
    const file = item?.getAsFile();
    if (file) {
      event.preventDefault();
      void inspectFile(file);
    }
  });

  $('inspect-copy').addEventListener('click', async () => {
    const button = $('inspect-copy');
    const label = button.querySelector('span');
    try {
      await navigator.clipboard.writeText(inspectRawPayload);
      if (label) label.textContent = 'Copied';
    } catch {
      if (label) label.textContent = 'Copy failed';
    }
    window.setTimeout(() => {
      if (label) label.textContent = 'Copy';
    }, 1600);
  });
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
  initInspect();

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
