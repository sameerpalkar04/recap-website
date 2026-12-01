import express from 'express';
import { getPopularShows, getSeasonEpisodes, getShowCast, getShowDetails, getTrendingShows } from '../integrations/tmdbClient.js';
import { cachedFuzzySearch } from '../services/showSearch.js';

const router = express.Router();

function parsePage(value) {
  const page = Number(value ?? 1);
  return Number.isInteger(page) && page >= 1 && page <= 500 ? page : null;
}

function parseId(value, max) {
  const id = Number(value);
  return Number.isInteger(id) && id >= 0 && id <= max ? id : null;
}

router.get('/popular', async (req, res, next) => {
  const page = parsePage(req.query.page);
  if (!page) return res.status(400).json({ error: 'page must be an integer between 1 and 500' });
  try {
    res.json(await getPopularShows(page));
  } catch (error) {
    next(error);
  }
});

router.get('/trending', async (_req, res, next) => {
  try {
    res.json(await getTrendingShows());
  } catch (error) {
    next(error);
  }
});

router.get('/search', async (req, res, next) => {
  const query = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  const page = parsePage(req.query.page);
  if (!query || query.length > 120) return res.status(400).json({ error: 'q is required and must be 120 characters or fewer' });
  if (!page) return res.status(400).json({ error: 'page must be an integer between 1 and 500' });
  try {
    res.json(await cachedFuzzySearch(query, page));
  } catch (error) {
    next(error);
  }
});

router.get('/:id', async (req, res, next) => {
  const id = parseId(req.params.id, 10_000_000);
  if (!id) return res.status(400).json({ error: 'Invalid show id.' });
  try {
    res.json(await getShowDetails(id));
  } catch (error) {
    next(error);
  }
});

router.get('/:id/cast', async (req, res, next) => {
  const id = parseId(req.params.id, 10_000_000);
  if (!id) return res.status(400).json({ error: 'Invalid show id.' });
  try {
    res.json({ cast: await getShowCast(id) });
  } catch (error) {
    next(error);
  }
});

router.get('/:id/season/:season', async (req, res, next) => {
  const id = parseId(req.params.id, 10_000_000);
  const season = parseId(req.params.season, 500);
  if (!id || !season) return res.status(400).json({ error: 'Invalid show or season.' });
  try {
    res.json(await getSeasonEpisodes(id, season));
  } catch (error) {
    next(error);
  }
});

export default router;
