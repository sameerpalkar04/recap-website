/**
 * Long-running server for local development (npm start) and Docker. Vercel uses api/index.mjs instead.
 */
import './env.js';
import app, { ensureStorage } from './app.js';
import { closeDatabase } from './database/postgres.js';
import { warmSearchCatalogue } from './services/showSearch.js';
import { checkGeminiSetup } from './providers/geminiRecapProvider.js';
import { checkBackupSetup } from './providers/backupProvider.js';

await ensureStorage();

const port = Number(process.env.PORT) || 3001;
console.info(`TMDB_API_KEY loaded: ${Boolean(process.env.TMDB_API_KEY)}`);
if (!process.env.TMDB_API_KEY) console.warn('TMDB_API_KEY is not configured; show catalogue endpoints will return 503.');
const server = app.listen(port, () => {
  console.log(`Backend listening on port ${port}`);
  warmSearchCatalogue(); // load the fuzzy-search catalogue in the background
  void checkGeminiSetup(); // report a bad Gemini key or model straight away
  void checkBackupSetup(); // and the backup AI service (Groq or xAI), if one is configured
});

async function shutdown(signal) {
  console.log(`${signal} received; shutting down`);
  server.close(async () => {
    const { closeCache } = await import('./cache/recapCache.js');
    await closeCache();
    await closeDatabase();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}

// Log anything that slips through instead of failing silently.
process.on('unhandledRejection', (reason) => console.error('Unhandled promise rejection:', reason instanceof Error ? reason.message : reason));

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

export default app;
