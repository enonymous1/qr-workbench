/**
 * Guard tests for the claims this site makes: no network egress, external
 * links open safely, no em dashes in shipped copy, and the built output
 * references content-hashed assets (the Vite equivalent of cache-busting
 * query strings, so returning browsers never run a stale module graph).
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = join(__dirname, '..', '..');

function readRepoFile(relative: string): string {
  return readFileSync(join(root, relative), 'utf8');
}

/** The CSP meta content attribute only, so comments cannot satisfy or trip the guard. */
function cspContent(index: string): string {
  return index.match(/http-equiv="Content-Security-Policy"\s+content="([^"]+)"/)?.[1] ?? '';
}

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return entry.name.endsWith('.ts') && !entry.name.endsWith('.test.ts') ? [path] : [];
  });
}

describe('CSP guard', () => {
  const index = readRepoFile('index.html');

  it('ships a CSP meta that blocks network egress', () => {
    expect(index).toContain('http-equiv="Content-Security-Policy"');
    for (const directive of [
      "default-src 'none'",
      "connect-src 'none'",
      "form-action 'none'",
      "base-uri 'none'",
      "object-src 'none'",
      "frame-src 'none'",
    ]) {
      expect(index).toContain(directive);
    }
  });

  it('does not allow inline scripts', () => {
    const csp = cspContent(index);
    expect(csp).toContain("script-src 'self'");
    expect(csp).not.toMatch(/script-src[^;]*'unsafe-inline'/);
  });
});

describe('no network APIs in source', () => {
  const files = sourceFiles(join(root, 'src'));

  it('finds source files to check', () => {
    expect(files.length).toBeGreaterThan(0);
  });

  it.each(files.map((f) => [f.replace(`${root}/`, ''), f] as const))(
    '%s contains no fetch/XHR/WebSocket/sendBeacon',
    (_label, file) => {
      const code = readFileSync(file, 'utf8');
      expect(code).not.toMatch(/\bfetch\s*\(/);
      expect(code).not.toMatch(/XMLHttpRequest/);
      expect(code).not.toMatch(/WebSocket/);
      expect(code).not.toMatch(/sendBeacon/);
      expect(code).not.toMatch(/EventSource/);
    },
  );
});

describe('external links guard', () => {
  const index = readRepoFile('index.html');
  const anchors = index.match(/<a\s[^>]*href="https?:\/\/[^"]*"[^>]*>/g) ?? [];

  it('has external links to check', () => {
    expect(anchors.length).toBeGreaterThan(0);
  });

  it('every external link opens in a new tab with rel protection', () => {
    for (const anchor of anchors) {
      expect(anchor).toContain('target="_blank"');
      expect(anchor).toContain('rel="noopener noreferrer"');
    }
  });

  it('links contact QR generation out to vCard Workbench', () => {
    expect(index).toContain('https://enonymous1.github.io/vcard-workbench/');
  });
});

describe('copy guard', () => {
  it('ships no em dashes in UI copy, README, or docs', () => {
    const files = [
      'index.html',
      'README.md',
      'AGENTS.md',
      join('docs', 'workflows.md'),
      'CHANGELOG.md',
      join('public', 'sitemap.xml'),
      ...sourceFiles(join(root, 'src')).map((f) => f.replace(`${root}/`, '')),
    ];
    for (const file of files) {
      if (!existsSync(join(root, file))) continue;
      expect(readRepoFile(file), file).not.toContain('\u2014');
    }
  });
});

describe('cache-busting guard', () => {
  it('built index references content-hashed JS and CSS assets', () => {
    const distIndex = join(root, 'dist', 'index.html');
    if (!existsSync(distIndex)) {
      // The gate runs build before this matters in CI; locally, `npm run
      // build` produces dist. Skipping here keeps `npm test` green on a
      // fresh clone, and the release verification runs the full gate.
      return;
    }
    const html = readFileSync(distIndex, 'utf8');
    expect(html).toMatch(/assets\/[A-Za-z0-9_-]+-[A-Za-z0-9_-]{8,}\.js/);
    expect(html).toMatch(/assets\/[A-Za-z0-9_-]+-[A-Za-z0-9_-]{8,}\.css/);
    // No unhashed entry references that could serve a stale module graph.
    expect(html).not.toContain('/src/main.ts');
  });
});

describe('background view guard', () => {
  const index = readRepoFile('index.html');
  const main = readRepoFile(join('src', 'main.ts'));
  const style = readRepoFile(join('src', 'style.css'));

  it('ships Generator and Background tabs with hash routing', () => {
    expect(index).toContain('data-view-tab="generator"');
    expect(index).toContain('data-view-tab="background"');
    expect(index).toContain('id="view-background"');
    expect(main).toContain("'#background'");
    expect(main).toContain('hashchange');
  });

  it('background sources are curated primary links, at least 15', () => {
    const sources = index.match(/class="source-list"[\s\S]*?<\/ol>/)?.[0] ?? '';
    const links = sources.match(/href="https:\/\/[^"]+"/g) ?? [];
    expect(links.length).toBeGreaterThanOrEqual(15);
  });

  it('preview mat is solid, never a transparency checkerboard', () => {
    expect(style).not.toContain('repeating-conic-gradient');
  });

  it('type pills use a 3-column grid so none wraps alone', () => {
    expect(style).toMatch(/\.type-tabs \{[^}]*grid-template-columns: repeat\(3,/);
  });

  it('version is consistent across package, lockfile, footer, and changelog', () => {
    const pkg = JSON.parse(readRepoFile('package.json')) as { version: string };
    const lock = JSON.parse(readRepoFile('package-lock.json')) as {
      version: string;
      packages: Record<string, { version: string }>;
    };
    expect(lock.version).toBe(pkg.version);
    expect(lock.packages[''].version).toBe(pkg.version);
    expect(index).toContain(`QR Workbench v${pkg.version}`);
    expect(readRepoFile('CHANGELOG.md')).toContain(`## ${pkg.version}`);
  });
});

describe('inspect view guard', () => {
  const index = readRepoFile('index.html');
  const main = readRepoFile(join('src', 'main.ts'));

  it('ships the Inspect tab with hash routing and all three inputs', () => {
    expect(index).toContain('data-view-tab="inspect"');
    expect(index).toContain('id="view-inspect"');
    expect(main).toContain("'#inspect'");
    expect(main).toContain("addEventListener('paste'");
    expect(main).toContain("addEventListener('drop'");
    expect(index).toContain('id="inspect-file"');
  });

  it('never renders a decoded URL as a clickable link', () => {
    // The report is built with textContent; the only anchors in the
    // Inspect markup are the static vCard Workbench cross-link.
    const inspectMarkup = index.match(/id="view-inspect"[\s\S]*?id="view-background"/)?.[0] ?? '';
    const anchors = inspectMarkup.match(/<a\s[^>]*>/g) ?? [];
    expect(anchors).toHaveLength(1);
    expect(anchors[0]).toContain('vcard-workbench');
    expect(anchors[0]).toContain('target="_blank"');
    // No "open anyway" affordance in v0.2.0.
    expect(main.toLowerCase()).not.toContain('open anyway');
    expect(index.toLowerCase()).not.toContain('open anyway');
  });

  it('keeps the trust disclaimer and defanging in the shipped code', () => {
    expect(main).toContain('TRUST_DISCLAIMER');
    const inspectLib = readRepoFile(join('src', 'lib', 'inspect.ts'));
    expect(inspectLib).toContain('defangUrl');
    expect(inspectLib).toContain('no signature and no sender');
    expect(inspectLib.toLowerCase()).not.toContain('this code is safe');
  });

  it('background quishing section links to the Inspect tab', () => {
    expect(index).toContain('<a href="#inspect">Inspect tab</a>');
  });
});

describe('SEO guard', () => {
  const index = readRepoFile('index.html');
  const canonical = 'https://enonymous1.github.io/qr-workbench/';
  const ogImage = 'https://enonymous1.github.io/qr-workbench/og-image.png';

  it('ships canonical, Open Graph, and Twitter card meta with absolute URLs', () => {
    expect(index).toContain(`<link rel="canonical" href="${canonical}" />`);
    for (const tag of [
      '<meta property="og:type" content="website" />',
      '<meta property="og:site_name" content="QR Workbench" />',
      `<meta property="og:url" content="${canonical}" />`,
      `<meta property="og:image" content="${ogImage}" />`,
      '<meta property="og:image:width" content="1200" />',
      '<meta property="og:image:height" content="630" />',
      '<meta name="twitter:card" content="summary_large_image" />',
      `<meta name="twitter:image" content="${ogImage}" />`,
    ]) {
      expect(index).toContain(tag);
    }
    // Title and description are shared across the plain, OG, and Twitter tags.
    const title = index.match(/<title>([^<]+)<\/title>/)?.[1] ?? '';
    expect(title.length).toBeGreaterThan(0);
    expect(index).toContain(`<meta property="og:title" content="${title}" />`);
    expect(index).toContain(`<meta name="twitter:title" content="${title}" />`);
    const description = index.match(/name="description"\s+content="([^"]+)"/)?.[1] ?? '';
    expect(description.length).toBeGreaterThan(0);
    expect(index).toContain(`property="og:description"\n      content="${description}"`);
    expect(index).toContain(`name="twitter:description"\n      content="${description}"`);
    expect(index).toContain('property="og:image:alt"');
    expect(index).toContain('name="twitter:image:alt"');
  });

  it('ships light and dark theme-color matching the page backgrounds', () => {
    expect(index).toContain(
      '<meta name="theme-color" media="(prefers-color-scheme: light)" content="#fafaf9" />',
    );
    expect(index).toContain(
      '<meta name="theme-color" media="(prefers-color-scheme: dark)" content="#0c0a09" />',
    );
    const style = readRepoFile(join('src', 'style.css'));
    expect(style).toContain('--bg: #fafaf9');
    expect(style).toContain('--bg: #0c0a09');
  });

  it('og-image.png is a real 1200x630 PNG in public/, and in dist/ when built', () => {
    const source = join(root, 'public', 'og-image.png');
    expect(existsSync(source)).toBe(true);
    const png = readFileSync(source);
    // PNG signature, then IHDR width/height as big-endian uint32 at 16/20.
    expect(png.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
    expect(png.readUInt32BE(16)).toBe(1200);
    expect(png.readUInt32BE(20)).toBe(630);
    const distCopy = join(root, 'dist', 'og-image.png');
    if (existsSync(join(root, 'dist', 'index.html'))) {
      expect(existsSync(distCopy)).toBe(true);
      expect(readFileSync(distCopy).equals(png)).toBe(true);
    }
  });

  it('sitemap lists only the root URL, with no hash fragments', () => {
    const sitemap = readRepoFile(join('public', 'sitemap.xml'));
    const locs = sitemap.match(/<loc>([^<]+)<\/loc>/g) ?? [];
    expect(locs).toEqual([`<loc>${canonical}</loc>`]);
    expect(sitemap).not.toContain('#');
    if (existsSync(join(root, 'dist', 'index.html'))) {
      expect(existsSync(join(root, 'dist', 'sitemap.xml'))).toBe(true);
    }
  });

  it('JSON-LD parses as a free WebApplication by Justin Lyons', () => {
    const block = index.match(/<script type="application\/ld\+json">(.*?)<\/script>/s)?.[1] ?? '';
    expect(block.length).toBeGreaterThan(0);
    const data = JSON.parse(block) as Record<string, unknown>;
    expect(data['@context']).toBe('https://schema.org');
    expect(data['@type']).toBe('WebApplication');
    expect(data.name).toBe('QR Workbench');
    expect(data.url).toBe(canonical);
    expect(data.image).toBe(ogImage);
    expect(data.applicationCategory).toBe('UtilitiesApplication');
    expect(data.operatingSystem).toBe('Web browser');
    expect(data.offers).toMatchObject({ '@type': 'Offer', price: '0' });
    expect(data.author).toMatchObject({ '@type': 'Person', name: 'Justin Lyons' });
  });

  it('CSP allowlists the exact JSON-LD block by hash, never unsafe-inline', () => {
    const block = index.match(/<script type="application\/ld\+json">(.*?)<\/script>/s)?.[1] ?? '';
    const hash = createHash('sha256').update(block, 'utf8').digest('base64');
    const csp = cspContent(index);
    expect(csp).toContain(`script-src 'self' 'sha256-${hash}'`);
    expect(csp).not.toMatch(/script-src[^;]*'unsafe-inline'/);
  });
});
