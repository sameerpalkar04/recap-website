import express from 'express';
import { getSharedRecap } from '../database/postgres.js';
import { getShowDetails } from '../integrations/tmdbClient.js';

/**
 * Serves shared recap links (/r/:id) as the normal app page with link-preview tags added, so WhatsApp,
 * iMessage, Slack and others show the show's image and title. People opening the link get the full app as usual.
 */
const router = express.Router();
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const IMAGE_BASE = 'https://image.tmdb.org/t/p';
const SITE = 'Afterword';

let indexCache = { html: null, at: 0 };

function indexUrl() {
  if (process.env.FRONTEND_INDEX_URL) return process.env.FRONTEND_INDEX_URL;
  return `${(process.env.FRONTEND_URL || 'http://localhost:5173').replace(/\/$/, '')}/index.html`;
}

/** The app's own index.html (cached for a minute), so the page is identical to every other route. */
async function appShell() {
  if (indexCache.html && Date.now() - indexCache.at < 60_000) return indexCache.html;
  try {
    const response = await fetch(indexUrl(), { headers: { accept: 'text/html' }, signal: AbortSignal.timeout(3000) });
    if (!response.ok) throw new Error(`status ${response.status}`);
    const html = await response.text();
    indexCache = { html, at: Date.now() };
    return html;
  } catch (error) {
    console.error('Could not load the app page for a share preview:', error.message);
    return indexCache.html; // a stale copy is better than none
  }
}

const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);

function publicOrigin(req) {
  const configured = (process.env.FRONTEND_URL || '').replace(/\/$/, '');
  return configured || `${req.protocol}://${req.get('host')}`;
}

/** Preview text never includes plot: the person receiving the link may not have seen that far. */
export function previewFor(recap, show, url) {
  const range = recap.fromSeason
    ? `Season ${recap.fromSeason}, Episode ${recap.fromEpisode} to Season ${recap.seasonNo}, Episode ${recap.episodeNo}`
    : `Season ${recap.seasonNo}, Episode ${recap.episodeNo}`;
  const title = `${recap.show} recap · up to S${recap.seasonNo} E${recap.episodeNo}`;
  const description = `A spoiler-free ${recap.fromSeason ? 'catch-up ' : ''}recap of ${recap.show}${recap.fromSeason ? `, ${range}` : ` up to ${range}`}${recap.sharedBy ? `. Shared by ${recap.sharedBy}` : ''}. Nothing after that episode.`;
  const image = show?.backdrop_path ? `${IMAGE_BASE}/w1280${show.backdrop_path}` : show?.poster_path ? `${IMAGE_BASE}/w780${show.poster_path}` : null;
  return { title, description, image, url, wide: Boolean(show?.backdrop_path) };
}

export function injectPreview(html, preview) {
  const tags = [
    `<meta property="og:site_name" content="${SITE}" />`,
    '<meta property="og:type" content="article" />',
    `<meta property="og:title" content="${escapeHtml(preview.title)}" />`,
    `<meta property="og:description" content="${escapeHtml(preview.description)}" />`,
    `<meta property="og:url" content="${escapeHtml(preview.url)}" />`,
    preview.image && `<meta property="og:image" content="${escapeHtml(preview.image)}" />`,
    preview.image && `<meta property="og:image:alt" content="${escapeHtml(preview.title)}" />`,
    `<meta name="twitter:card" content="${preview.image && preview.wide ? 'summary_large_image' : 'summary'}" />`,
    `<meta name="twitter:title" content="${escapeHtml(preview.title)}" />`,
    `<meta name="twitter:description" content="${escapeHtml(preview.description)}" />`,
    preview.image && `<meta name="twitter:image" content="${escapeHtml(preview.image)}" />`,
    `<link rel="canonical" href="${escapeHtml(preview.url)}" />`,
  ].filter(Boolean).join('\n    ');
  return html
    // Drop the app's default preview tags so these are the only ones.
    .replace(/[ \t]*<meta (?:property="og:[^"]*"|name="twitter:[^"]*")[^>]*>\r?\n?/gi, '')
    .replace(/<title>[\s\S]*?<\/title>/i, `<title>${escapeHtml(preview.title)} · ${SITE}</title>`)
    .replace(/<meta name="description"[^>]*>/i, `<meta name="description" content="${escapeHtml(preview.description)}" />`)
    .replace(/<\/head>/i, `    ${tags}\n  </head>`);
}

function fallbackPage(preview) {
  // Only used if the app page itself can't be loaded: enough for previews, with a way into the app.
  return injectPreview(`<!doctype html><html lang="en"><head><meta charset="UTF-8" /><meta name="viewport" content="width=device-width, initial-scale=1.0" /><meta name="description" content="" /><title></title></head><body><p><a href="/">Open Afterword</a></p></body></html>`, preview);
}

function setPageHeaders(res) {
  res.setHeader('content-type', 'text/html; charset=utf-8');
  res.setHeader('cache-control', 'public, max-age=300');
  res.setHeader('x-content-type-options', 'nosniff');
  res.setHeader('referrer-policy', 'strict-origin-when-cross-origin');
  res.setHeader('x-frame-options', 'DENY');
  if (process.env.NODE_ENV === 'production') {
    res.setHeader('content-security-policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; img-src 'self' data: https://image.tmdb.org https://*.googleusercontent.com; media-src 'self' blob:; connect-src 'self'; font-src 'self' data: https://fonts.gstatic.com; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self' https://accounts.google.com");
  }
}

router.get('/r/:recapId', async (req, res, next) => {
  try {
    const shell = await appShell();
    const recapId = req.params.recapId;
    const recap = UUID.test(recapId) ? await getSharedRecap(recapId).catch(() => null) : null;
    setPageHeaders(res);
    if (!recap) {
      // Private, deleted or invalid: no details in the preview. The app shows its own message.
      res.setHeader('cache-control', 'no-cache');
      if (shell) return res.send(shell);
      return res.status(404).send('<!doctype html><title>Recap not found · Afterword</title><p>This recap is private or no longer exists. <a href="/">Open Afterword</a></p>');
    }
    const show = recap.tmdbId ? await getShowDetails(recap.tmdbId).catch(() => null) : null;
    const preview = previewFor(recap, show, `${publicOrigin(req)}/r/${recapId}`);
    return res.send(shell ? injectPreview(shell, preview) : fallbackPage(preview));
  } catch (error) {
    return next(error);
  }
});

export default router;
