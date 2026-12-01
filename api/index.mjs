// Vercel Function: the whole Express backend (/api/*, /health and shared /r/:id pages).
// vercel.json routes those paths here; everything else is the static frontend.
import app from '../backend/app.js';

export default app;
