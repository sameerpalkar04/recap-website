import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Play, Search } from 'lucide-react';

const KEYS: { caps: string[]; label: string }[] = [
  { caps: ['←', '→'], label: 'Previous or next' },
  { caps: ['V'], label: 'Listen (read aloud)' },
  { caps: ['P'], label: 'Autoplay without sound' },
  { caps: ['Esc'], label: 'Close' },
];

const COMPARE: { label: string; guest: string; account: string }[] = [
  { label: 'Recaps', guest: '1 free', account: 'Unlimited' },
  { label: 'Story mode and narration', guest: '✓', account: '✓' },
  { label: 'Saved library', guest: '—', account: '✓' },
  { label: 'Share links', guest: '—', account: '✓' },
  { label: 'Sign in with email or Google', guest: '—', account: '✓' },
];

const SETTINGS = [
  { title: 'Appearance', body: 'System, Light or Dark' },
  { title: 'Narrator', body: 'Female · Australian or Male · British' },
  { title: 'Account', body: 'Password, sign out, delete' },
];

/** Small drawings of the real UI, so each step shows instead of tells. */
function SearchSketch() {
  return (
    <div className="sketch" aria-hidden="true">
      <div className="sketch-input"><Search size={14} /> Friends<span className="sketch-caret" /></div>
      <div className="sketch-list">
        <div className="sketch-option active"><span className="sketch-poster" /><strong>Friends</strong><small>1994</small></div>
        <div className="sketch-option"><span className="sketch-poster" /><span>Friends with Benefits</span></div>
      </div>
    </div>
  );
}

function RangeSketch() {
  return (
    <div className="sketch" aria-hidden="true">
      <div className="sketch-range">
        <span className="sketch-field">S1 E1</span>
        <ArrowRight size={14} />
        <span className="sketch-field active">S3 E9</span>
      </div>
      <div className="sketch-strip">
        {Array.from({ length: 10 }, (_, index) => (
          <i key={index} style={{ background: index < 2 ? 'var(--accent)' : index === 2 ? 'linear-gradient(90deg, var(--accent) 36%, var(--surface-3) 36%)' : undefined }} />
        ))}
      </div>
      <small className="sketch-caption tabular">57 episodes · 3 seasons</small>
    </div>
  );
}

function RecapSketch() {
  return (
    <div className="sketch" aria-hidden="true">
      <small className="sketch-caption">Season 1</small>
      {[90, 75].map((width) => (
        <div className="sketch-beat" key={width}>
          <span className="sketch-still" />
          <span className="sketch-lines"><i style={{ width: '30%' }} /><i style={{ width: `${width}%` }} /></span>
        </div>
      ))}
      <span className="sketch-button"><Play size={11} fill="currentColor" /> Story mode</span>
    </div>
  );
}

export default function UserGuidePage() {
  useEffect(() => {
    document.title = 'User guide · Afterword';
    return () => { document.title = 'Afterword · TV recaps'; };
  }, []);

  const steps = [
    { title: 'Find the show', body: 'Search from the home page.', sketch: <SearchSketch /> },
    { title: 'Pick your episodes', body: 'From where to where you’ve watched.', sketch: <RangeSketch /> },
    { title: 'Read or play it', body: 'Every point shows its episode.', sketch: <RecapSketch /> },
  ];

  return (
    <div className="container page">
      <article className="vguide">
        <header className="vguide-head">
          <h1>User guide</h1>
          <p>Catch up on any show in three steps.</p>
        </header>

        <section className="vguide-steps" aria-label="Get a recap">
          {steps.map((step, index) => (
            <div className="vguide-step" key={step.title}>
              {step.sketch}
              <div className="vguide-step-text">
                <span className="vguide-num">{index + 1}</span>
                <div><h2>{step.title}</h2><p>{step.body}</p></div>
              </div>
            </div>
          ))}
        </section>

        <section className="vguide-split" aria-labelledby="guide-story">
          <div className="sketch-player" aria-hidden="true">
            <div className="sketch-progress"><i className="done" /><i className="current" /><i /><i /></div>
            <div>
              <small>S1 · E7 · The Blackout</small>
              <p>A blackout traps Chandler in an ATM vestibule.</p>
            </div>
          </div>
          <div className="vguide-keys">
            <h2 id="guide-story">Story mode</h2>
            <dl>
              {KEYS.map((key) => (
                <div key={key.label}>
                  <dt>{key.caps.map((cap) => <kbd key={cap}>{cap}</kbd>)}</dt>
                  <dd>{key.label}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        <section aria-labelledby="guide-accounts">
          <h2 id="guide-accounts" className="vguide-title">Guest or account</h2>
          <div className="compare" role="table" aria-label="Guest compared with account">
            <div className="compare-row compare-head" role="row">
              <span role="columnheader"><span className="sr-only">Feature</span></span>
              <span role="columnheader">Guest</span>
              <span role="columnheader">Account</span>
            </div>
            {COMPARE.map((row) => (
              <div className="compare-row" role="row" key={row.label}>
                <span role="cell">{row.label}</span>
                <span role="cell" className={row.guest === '—' ? 'compare-no' : ''}>{row.guest}</span>
                <span role="cell" className="compare-yes">{row.account}</span>
              </div>
            ))}
          </div>
          <p className="vguide-cta"><Link className="button button-primary" to="/signup">Create account</Link></p>
        </section>

        <section aria-labelledby="guide-settings">
          <h2 id="guide-settings" className="vguide-title">Settings</h2>
          <div className="vguide-tiles">
            {SETTINGS.map((tile) => (
              <Link to="/settings" className="vguide-tile" key={tile.title}>
                <strong>{tile.title}</strong>
                <span>{tile.body}</span>
              </Link>
            ))}
          </div>
        </section>
      </article>
    </div>
  );
}
