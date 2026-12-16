// Real photos for concrete nouns and action verbs (animals, objects, swimming ...), from Wikipedia / Wikimedia Commons.
// 1. AI picks the English Wikipedia article that shows this meaning (or says it is not picturable).
// 2. The article's lead image is used only if it is a free-licensed photo (JPEG/WebP, not a diagram,
//    logo or map, which are usually SVG/PNG).
// 3. The standard 500 px thumbnail is fetched (Wikimedia only serves standard widths) and re-encoded
//    to a 480 px WebP (~20–40 KB): small, but sharp at the size it is shown on a phone.

const API = 'https://en.wikipedia.org/w/api.php';

// Wikimedia requires an identifying User-Agent for API use.
function userAgent() {
  const site = process.env.RAILWAY_PUBLIC_DOMAIN ? `https://${process.env.RAILWAY_PUBLIC_DOMAIN}` : 'self-hosted';
  return `FamilyVocabBuilder/1.0 (${site}; personal non-commercial vocabulary app)`;
}

async function getJson(base, params) {
  const url = `${base}?${new URLSearchParams({ format: 'json', formatversion: '2', ...params })}`;
  const res = await fetch(url, { headers: { 'User-Agent': userAgent() }, signal: AbortSignal.timeout(10000) });
  if (!res.ok) throw new Error(`Wikipedia HTTP ${res.status}`);
  return res.json();
}

const stripHtml = (s) => String(s || '').replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();

/** The lead image file name of a Wikipedia article, or null (missing page, disambiguation page, no free image). */
export async function leadImageName(title) {
  const data = await getJson(API, {
    action: 'query', titles: title, redirects: '1',
    prop: 'pageimages|pageprops', piprop: 'name', pilicense: 'free', ppprop: 'disambiguation',
  });
  const page = data?.query?.pages?.[0];
  if (!page || page.missing || page.invalid || page.pageprops?.disambiguation !== undefined) return null;
  return page.pageimage || null;
}

/** Thumbnail URL (500 px), type and credit for a file. */
export async function imageInfo(fileName) {
  const data = await getJson(API, {
    action: 'query', titles: `File:${fileName}`, prop: 'imageinfo',
    iiprop: 'url|mime|extmetadata', iiurlwidth: '500',
    iiextmetadatafilter: 'Artist|LicenseShortName|LicenseUrl',
  });
  const info = data?.query?.pages?.[0]?.imageinfo?.[0];
  if (!info) return null;
  const meta = info.extmetadata || {};
  return {
    mime: info.mime,
    thumbUrl: info.thumburl || info.url,
    credit: {
      artist: stripHtml(meta.Artist?.value).slice(0, 120) || 'Unknown',
      license: stripHtml(meta.LicenseShortName?.value).slice(0, 40),
      licenseUrl: meta.LicenseUrl?.value || '',
      fileUrl: info.descriptionurl || `https://commons.wikimedia.org/wiki/File:${encodeURIComponent(fileName)}`,
    },
  };
}

let sharpLib;
async function getSharp() {
  if (sharpLib === undefined) {
    try { sharpLib = (await import('sharp')).default; } catch { sharpLib = null; }
  }
  return sharpLib;
}

/** Download and shrink. Returns { mime, data (Buffer), width, height }. */
export async function downloadPhoto(url) {
  const res = await fetch(url, { headers: { 'User-Agent': userAgent() }, signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error(`Image HTTP ${res.status}`);
  const input = Buffer.from(await res.arrayBuffer());
  const sharp = await getSharp();
  if (!sharp) {
    // Without sharp, keep Wikimedia's 500 px JPEG as it is.
    return { mime: res.headers.get('content-type') || 'image/jpeg', data: input, width: null, height: null };
  }
  const { data, info } = await sharp(input)
    .rotate()
    .resize({ width: 480, height: 480, fit: 'inside', withoutEnlargement: true })
    .webp({ quality: 72, effort: 4 })
    .toBuffer({ resolveWithObject: true });
  return { mime: 'image/webp', data, width: info.width, height: info.height };
}

const PHOTO_MIMES = new Set(['image/jpeg', 'image/webp']);

/**
 * Find a photo for a Wikipedia article title.
 * Returns { mime, data, width, height, credit, title } or null when there is no suitable photo.
 */
export async function photoForTitle(title) {
  const name = await leadImageName(title);
  if (!name) return null;
  const info = await imageInfo(name);
  if (!info || !PHOTO_MIMES.has(info.mime) || !info.thumbUrl) return null;
  const photo = await downloadPhoto(info.thumbUrl);
  return { ...photo, credit: info.credit, title };
}

/** Commons file name from a credit's file page URL ("…/wiki/File:Foo.jpg" -> "Foo.jpg"). */
export function fileNameFromUrl(u) {
  const m = /\/wiki\/File:([^?#]+)/.exec(String(u || ''));
  if (!m) return '';
  try { return decodeURIComponent(m[1]).replace(/_/g, ' '); } catch { return m[1].replace(/_/g, ' '); }
}

const FREE_LICENSE = /\b(cc|creative commons|public domain|pd|cc0|gfdl|attribution)\b/i;
// Image names that are rarely photos of the subject itself.
const NOT_A_PHOTO = /\b(map|logo|flag|icon|diagram|chart|graph|coat of arms|seal|symbol|signature|locator|range)\b/i;

/**
 * Another photo from the same Wikipedia article, skipping the given file names.
 * Returns { mime, data, width, height, credit, title, fileName } or null when there is none.
 */
export async function otherPhotoForTitle(title, skipNames = []) {
  const norm = (n) => String(n).toLowerCase().replace(/_/g, ' ').trim();
  const skip = new Set(skipNames.map(norm));
  const data = await getJson(API, { action: 'query', titles: title, redirects: '1', prop: 'images', imlimit: '60' });
  const names = (data?.query?.pages?.[0]?.images || [])
    .map((i) => String(i.title || '').replace(/^File:/, ''))
    .filter((n) => /\.(jpe?g|webp)$/i.test(n) && !NOT_A_PHOTO.test(n) && !skip.has(norm(n)));
  for (const name of names.slice(0, 8)) {
    const info = await imageInfo(name);
    if (!info || !PHOTO_MIMES.has(info.mime) || !info.thumbUrl) continue;
    if (!FREE_LICENSE.test(info.credit.license)) continue;
    const photo = await downloadPhoto(info.thumbUrl);
    return { ...photo, credit: info.credit, title, fileName: name.replace(/_/g, ' ') };
  }
  return null;
}
