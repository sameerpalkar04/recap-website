import { useEffect, useRef, useState } from 'react';
import { Check, Copy } from 'lucide-react';

type Method = 'GET' | 'POST' | 'PATCH' | 'DELETE';

const PIPELINE = [
  { title: 'Match the show', body: 'TMDB id → TVmaze via IMDb or TheTVDB' },
  { title: 'Check the cache', body: 'Shared in Redis, free to return' },
  { title: 'Gemini writes it', body: 'Chapters, episode tags, characters' },
  { title: 'Save to library', body: 'PostgreSQL, for signed-in users' },
];

const COMMANDS = [
  'cp backend/.env.example backend/.env',
  'docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d postgres redis',
  'npm install && npm run dev',
];

const API: { title: string; routes: [Method, string][] }[] = [
  { title: 'Shows', routes: [['GET', '/api/shows/popular'], ['GET', '/api/shows/search?q='], ['GET', '/api/shows/:id'], ['GET', '/api/shows/:id/season/:n'], ['GET', '/api/shows/:id/cast']] },
  { title: 'Recaps', routes: [['POST', '/api/recaps/generate'], ['GET', '/api/recaps/history'], ['GET', '/api/recaps/history/:id'], ['PATCH', '/api/recaps/history/:id/share'], ['DELETE', '/api/recaps/history/:id']] },
  { title: 'Accounts', routes: [['POST', '/api/auth/signup'], ['POST', '/api/auth/login'], ['GET', '/api/auth/google'], ['POST', '/api/auth/password'], ['DELETE', '/api/auth/account']] },
  { title: 'Narration and health', routes: [['POST', '/api/tts'], ['GET', '/api/tts/config'], ['GET', '/api/recaps/shared/:id'], ['GET', '/api/auth/me'], ['GET', '/health']] },
];

const CONFIG = [
  { title: 'Services', vars: ['GEMINI_API_KEY', 'GEMINI_MODEL', 'GEMINI_TTS_MODEL', 'TMDB_API_KEY'] },
  { title: 'Storage', vars: ['DATABASE_URL', 'REDIS_URL'] },
  { title: 'Auth and limits', vars: ['AUTH_SESSION_SECRET', 'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'GUEST_RECAP_LIMIT', 'RECAP_RATE_LIMIT', 'TTS_RATE_LIMIT'] },
];

async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const area = document.createElement('textarea');
    area.value = text;
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    document.execCommand('copy');
    area.remove();
  }
}

/** Browser → Traefik → API replicas → storage and services, drawn with real boxes. */
function ArchitectureDiagram() {
  return (
    <div className="arch-scroll">
      <div className="arch" role="img" aria-label="Browser sends requests to Traefik, which balances them across Express API replicas. The API uses PostgreSQL for accounts and saved recaps, Redis for caching, rate limits and locks, and Gemini, TMDB and TVmaze for recaps, voices and show data.">
        <div className="arch-node"><strong>Browser</strong><span>React + Vite</span></div>
        <span className="arch-arrow" aria-hidden="true" />
        <div className="arch-node"><strong>Traefik</strong><span>load balancer</span></div>
        <span className="arch-arrow" aria-hidden="true" />
        <div className="arch-node arch-node-main"><strong>Express API</strong><span>× N replicas</span></div>
        <svg className="arch-fan" viewBox="0 0 64 224" preserveAspectRatio="none" aria-hidden="true">
          <path d="M0 112 H32 M32 32 V192 M32 32 H58 M32 112 H58 M32 192 H58" />
          <path className="arch-head" d="M56 27 L64 32 L56 37 Z M56 107 L64 112 L56 117 Z M56 187 L64 192 L56 197 Z" />
        </svg>
        <div className="arch-stack">
          <div className="arch-node"><strong>PostgreSQL</strong><span>accounts, saved recaps</span></div>
          <div className="arch-node"><strong>Redis</strong><span>cache, rate limits, locks</span></div>
          <div className="arch-node"><strong>Gemini · TMDB · TVmaze</strong><span>recaps, voices, show data</span></div>
        </div>
      </div>
    </div>
  );
}

export default function DeveloperGuidePage() {
  const [copied, setCopied] = useState<number | null>(null);
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => {
    document.title = 'Developer guide · Afterword';
    return () => { document.title = 'Afterword · TV recaps'; window.clearTimeout(timer.current); };
  }, []);

  async function copy(index: number) {
    await copyText(COMMANDS[index]);
    setCopied(index);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setCopied(null), 1600);
  }

  return (
    <div className="container page">
      <article className="vguide">
        <header className="vguide-head">
          <h1>Developer guide</h1>
          <p>How Afterword fits together.</p>
        </header>

        <section aria-labelledby="dev-arch">
          <h2 id="dev-arch" className="vguide-title">Architecture</h2>
          <div className="vguide-card"><ArchitectureDiagram /></div>
        </section>

        <section aria-labelledby="dev-pipeline">
          <h2 id="dev-pipeline" className="vguide-title">How a recap is made</h2>
          <ol className="pipeline">
            {PIPELINE.map((step, index) => (
              <li key={step.title}>
                <span className="vguide-num">{index + 1}</span>
                <strong>{step.title}</strong>
                <span>{step.body}</span>
              </li>
            ))}
          </ol>
        </section>

        <section aria-labelledby="dev-start">
          <h2 id="dev-start" className="vguide-title">Quick start</h2>
          <div className="commands">
            {COMMANDS.map((command, index) => (
              <div className="command" key={command}>
                <span className="command-num">{index + 1}</span>
                <code>{command}</code>
                <button type="button" className="button button-secondary button-sm" onClick={() => copy(index)} aria-label={`Copy command ${index + 1}`}>
                  {copied === index ? <><Check size={14} className="feedback-icon" /> Copied</> : <><Copy size={14} /> Copy</>}
                </button>
              </div>
            ))}
          </div>
          <p className="vguide-note">Add <code>RECAP_PROVIDER=mock</code> to work on the UI without Gemini calls. Run tests with <code>npm test --workspace=backend</code>.</p>
        </section>

        <section aria-labelledby="dev-api">
          <h2 id="dev-api" className="vguide-title">API</h2>
          <div className="api-grid">
            {API.map((group) => (
              <div className="vguide-card api-card" key={group.title}>
                <h3>{group.title}</h3>
                <ul>
                  {group.routes.map(([method, path]) => (
                    <li key={`${method} ${path}`}>
                      <span className={`method method-${method.toLowerCase()}`}>{method}</span>
                      <code>{path}</code>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </section>

        <section aria-labelledby="dev-config">
          <h2 id="dev-config" className="vguide-title">Configuration</h2>
          <div className="config-grid">
            {CONFIG.map((group) => (
              <div key={group.title}>
                <span className="config-title">{group.title}</span>
                <div className="config-vars">{group.vars.map((name) => <code key={name}>{name}</code>)}</div>
              </div>
            ))}
          </div>
          <p className="vguide-note">Full descriptions and HTTPS deployment steps are in the repository README.</p>
        </section>
      </article>
    </div>
  );
}
