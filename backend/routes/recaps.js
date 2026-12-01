import express from 'express';
import { cacheGet, cacheSet, consumeGenerationAllowance, refundGenerationAllowance } from '../cache/recapCache.js';
import { deleteUserRecap, getSharedRecap, getUserRecap, listUserRecaps, saveUserRecap, setRecapShared, setWatchProgress } from '../database/postgres.js';
import { generateRecap, RECAP_LENGTHS } from '../services/recapService.js';
import { askAboutShow, MAX_QUESTION_LENGTH } from '../services/askService.js';
import { chargeRecap, recapUsage } from '../services/usageLimits.js';
import { getSessionUser } from './auth.js';

const router = express.Router();
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function requireUser(req, res) {
  const user = getSessionUser(req);
  if (!user) res.status(401).json({ error: 'Sign in to access your recap library.' });
  return user;
}

function badRequest(message) {
  const error = new Error(message);
  error.status = 400;
  return error;
}

function intInRange(value, name, max) {
  const number = Number(value);
  if (!Number.isInteger(number) || number < 1 || number > max) throw badRequest(`${name} must be a positive integer`);
  return number;
}

export function parseRecapRequest(body = {}) {
  const show = typeof body.show === 'string' ? body.show.trim() : '';
  const tmdbId = body.tmdb_id == null || body.tmdb_id === '' ? null : intInRange(body.tmdb_id, 'tmdb_id', 10_000_000);
  if (!tmdbId && (!show || show.length > 120)) throw badRequest('show is required and must be 120 characters or fewer');
  if (show.length > 120) throw badRequest('show must be 120 characters or fewer');

  const to = { season: intInRange(body.season_no ?? 1, 'season_no', 500), episode: intInRange(body.episode_no, 'episode_no', 1000) };
  let from = null;
  if (body.from_season != null || body.from_episode != null) {
    from = { season: intInRange(body.from_season, 'from_season', 500), episode: intInRange(body.from_episode, 'from_episode', 1000) };
    const startsAfterEnd = from.season > to.season || (from.season === to.season && from.episode > to.episode);
    if (startsAfterEnd) throw badRequest('The catch-up start must come before the end episode.');
    if (from.season === 1 && from.episode === 1) from = null;
  }

  const length = body.length ?? 'standard';
  if (!RECAP_LENGTHS.includes(length)) throw badRequest(`length must be one of ${RECAP_LENGTHS.join(', ')}`);
  return { tmdbId, show, to, from, length };
}

const GUEST_WINDOW_SECONDS = 30 * 24 * 60 * 60;
const guestLimit = () => Math.max(0, Number(process.env.GUEST_RECAP_LIMIT ?? 1));
const guestKey = (req) => `guest:recaps:${req.ip}`;

router.post('/generate', async (req, res, next) => {
  let refund = null; // set once a new recap has been counted against the limits
  try {
    const request = parseRecapRequest(req.body ?? {});
    const user = getSessionUser(req);
    // Guests get a limited number of recaps (default one), then must sign in.
    if (!user) {
      const used = Number(await cacheGet(guestKey(req))) || 0;
      if (used >= guestLimit()) {
        return res.status(403).json({ error: 'Sign in to keep making recaps.', code: 'GUEST_LIMIT' });
      }
    }
    const result = await generateRecap({
      ...request,
      beforeGenerate: async () => {
        try {
          refund = await chargeRecap(user ? `user:${user.id}` : `ip:${req.ip}`);
        } catch (error) {
          if (error.retryAfter) res.setHeader('retry-after', String(error.retryAfter));
          throw error;
        }
      },
    });
    let recap = result.recap;
    let persisted = false;
    if (user) {
      try {
        recap = await saveUserRecap(user.id, result.recap);
        persisted = true;
      } catch (error) {
        // The recap is still useful if saving fails (e.g. account deleted or DB down).
        console.error('Could not save recap to history:', error.message);
      }
      // Recapping up to an episode means you've watched it: move your progress forward (never back).
      if (recap.tmdbId) {
        await setWatchProgress(user.id, { tmdbId: recap.tmdbId, show: recap.show, season: recap.seasonNo, episode: recap.episodeNo }, { advanceOnly: true })
          .catch((error) => console.error('Could not update watch progress:', error.message));
      }
    }
    let guestRecapsLeft = null;
    if (!user) {
      const used = (Number(await cacheGet(guestKey(req))) || 0) + 1;
      await cacheSet(guestKey(req), used, GUEST_WINDOW_SECONDS);
      guestRecapsLeft = Math.max(0, guestLimit() - used);
    }
    return res.json({ summary: recap.summary, recap, cached: result.cached, persisted, guestRecapsLeft });
  } catch (error) {
    // The recap wasn't written (e.g. Gemini failed), so that attempt shouldn't count toward the limits.
    if (refund) await refund().catch(() => undefined);
    return next(error);
  }
});

export function parseAskRequest(body = {}) {
  const tmdbId = intInRange(body.tmdb_id, 'tmdb_id', 10_000_000);
  const show = typeof body.show === 'string' ? body.show.trim().slice(0, 120) : '';
  const to = { season: intInRange(body.season_no, 'season_no', 500), episode: intInRange(body.episode_no, 'episode_no', 1000) };
  const question = typeof body.question === 'string' ? body.question.replace(/\s+/g, ' ').trim() : '';
  if (question.length < 3) throw badRequest('Type a question first.');
  if (question.length > MAX_QUESTION_LENGTH) throw badRequest(`Questions can be up to ${MAX_QUESTION_LENGTH} characters.`);
  return { tmdbId, show, to, question };
}

/** Spoiler-safe questions about a show, answered only from episodes up to the viewer's episode. */
router.post('/ask', async (req, res, next) => {
  const user = getSessionUser(req);
  if (!user) return res.status(401).json({ error: 'Sign in to ask questions about a show.', code: 'SIGN_IN' });
  let charged = null;
  try {
    const request = parseAskRequest(req.body ?? {});
    const result = await askAboutShow({
      ...request,
      beforeAnswer: async () => {
        const allowance = await consumeGenerationAllowance(`ask:user:${user.id}`, Number(process.env.ASK_RATE_LIMIT) || 20);
        if (allowance.allowed) charged = `ask:user:${user.id}`;
        if (!allowance.allowed) {
          res.setHeader('retry-after', String(allowance.retryAfter));
          const error = new Error(`You've asked a lot of questions. Try again in ${Math.ceil(allowance.retryAfter / 60)} minute(s).`);
          error.status = 429;
          throw error;
        }
      },
    });
    return res.json(result);
  } catch (error) {
    if (charged) await refundGenerationAllowance(charged).catch(() => undefined);
    return next(error);
  }
});

/** How many new recaps you've made and can still make, for the usage bar. */
router.get('/usage', async (req, res, next) => {
  try {
    const user = getSessionUser(req);
    const usage = await recapUsage(user ? `user:${user.id}` : `ip:${req.ip}`);
    let guest = null;
    if (!user) {
      const used = Math.min(guestLimit(), Number(await cacheGet(guestKey(req))) || 0);
      guest = { used, limit: guestLimit(), remaining: Math.max(0, guestLimit() - used) };
    }
    res.setHeader('cache-control', 'no-store');
    return res.json({ ...usage, guest, signedIn: Boolean(user) });
  } catch (error) { return next(error); }
});

router.get('/history', async (req, res, next) => {
  const user = requireUser(req, res);
  if (!user) return;
  try { return res.json({ recaps: await listUserRecaps(user.id) }); } catch (error) { return next(error); }
});

router.get('/history/:recapId', async (req, res, next) => {
  const user = requireUser(req, res);
  if (!user) return;
  if (!UUID.test(req.params.recapId)) return res.status(404).json({ error: 'Recap not found.' });
  try {
    const recap = await getUserRecap(user.id, req.params.recapId);
    if (!recap) return res.status(404).json({ error: 'Recap not found.' });
    return res.json({ recap });
  } catch (error) { return next(error); }
});

router.delete('/history/:recapId', async (req, res, next) => {
  const user = requireUser(req, res);
  if (!user) return;
  if (!UUID.test(req.params.recapId)) return res.status(400).json({ error: 'Invalid recap id.' });
  try { return res.json({ deleted: await deleteUserRecap(user.id, req.params.recapId) }); } catch (error) { return next(error); }
});

router.patch('/history/:recapId/share', async (req, res, next) => {
  const user = requireUser(req, res);
  if (!user) return;
  if (!UUID.test(req.params.recapId)) return res.status(400).json({ error: 'Invalid recap id.' });
  try {
    const recap = await setRecapShared(user.id, req.params.recapId, req.body?.shared === true);
    if (!recap) return res.status(404).json({ error: 'Recap not found.' });
    return res.json({ recap });
  } catch (error) { return next(error); }
});

router.get('/shared/:recapId', async (req, res, next) => {
  if (!UUID.test(req.params.recapId)) return res.status(404).json({ error: 'This recap link is not valid.' });
  try {
    const recap = await getSharedRecap(req.params.recapId);
    if (!recap) return res.status(404).json({ error: 'This recap is private or no longer exists.' });
    res.setHeader('cache-control', 'public, max-age=300');
    return res.json({ recap });
  } catch (error) { return next(error); }
});

export default router;
