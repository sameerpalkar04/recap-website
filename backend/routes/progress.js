import express from 'express';
import { deleteWatchProgress, getWatchProgress, listWatchProgress, setWatchProgress } from '../database/postgres.js';
import { episodesSince } from '../services/progressService.js';
import { getSessionUser } from './auth.js';

const router = express.Router();

function requireUser(req, res) {
  const user = getSessionUser(req);
  if (!user) res.status(401).json({ error: 'Sign in to track what you’ve watched.' });
  return user;
}

function parseTmdbId(value) {
  const id = Number(value);
  return Number.isInteger(id) && id > 0 && id <= 10_000_000 ? id : null;
}

function parseEpisode(body = {}) {
  const season = Number(body.season);
  const episode = Number(body.episode);
  if (!Number.isInteger(season) || season < 1 || season > 500 || !Number.isInteger(episode) || episode < 1 || episode > 1000) return null;
  return { season, episode };
}

async function withNewEpisodes(progress) {
  try {
    return { ...progress, ...(await episodesSince(progress.tmdbId, progress.season, progress.episode)) };
  } catch {
    return { ...progress, newEpisodes: 0, next: null, latest: null, posterPath: null };
  }
}

/** Every show the user is following, most recent first, with how many episodes have aired since. */
router.get('/', async (req, res, next) => {
  const user = requireUser(req, res);
  if (!user) return;
  try {
    const progress = await listWatchProgress(user.id, 24);
    res.json({ progress: await Promise.all(progress.map(withNewEpisodes)) });
  } catch (error) { next(error); }
});

router.get('/:tmdbId', async (req, res, next) => {
  const user = requireUser(req, res);
  if (!user) return;
  const tmdbId = parseTmdbId(req.params.tmdbId);
  if (!tmdbId) return res.status(400).json({ error: 'Invalid show id.' });
  try {
    const progress = await getWatchProgress(user.id, tmdbId);
    res.json({ progress: progress ? await withNewEpisodes(progress) : null });
  } catch (error) { next(error); }
});

router.put('/:tmdbId', async (req, res, next) => {
  const user = requireUser(req, res);
  if (!user) return;
  const tmdbId = parseTmdbId(req.params.tmdbId);
  const position = parseEpisode(req.body);
  if (!tmdbId || !position) return res.status(400).json({ error: 'season and episode must be positive integers.' });
  try {
    const show = typeof req.body?.show === 'string' ? req.body.show : '';
    const progress = await setWatchProgress(user.id, { tmdbId, show, ...position });
    res.json({ progress: await withNewEpisodes(progress) });
  } catch (error) { next(error); }
});

router.delete('/:tmdbId', async (req, res, next) => {
  const user = requireUser(req, res);
  if (!user) return;
  const tmdbId = parseTmdbId(req.params.tmdbId);
  if (!tmdbId) return res.status(400).json({ error: 'Invalid show id.' });
  try { res.json({ deleted: await deleteWatchProgress(user.id, tmdbId) }); } catch (error) { next(error); }
});

export default router;
