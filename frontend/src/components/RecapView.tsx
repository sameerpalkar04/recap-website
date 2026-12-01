import { useEffect, useRef, useState } from 'react';
import { Check, Copy, Link2, Lock, Play } from 'lucide-react';
import type { Recap } from '../api/recaps';
import { LENGTH_LABELS, recapAsText, setRecapShared, shareUrl } from '../api/recaps';
import type { ShowDetails } from '../api/tmdb';
import SeasonRecap from './SeasonRecap';
import AskBox from './AskBox';
import StoryMode from './StoryMode';
import StoryTimeline from './StoryTimeline';
import { useStoryMedia } from './storyMedia';
import { Spinner } from './ui';

interface Props {
  recap: Recap;
  show?: ShowDetails;
  /** Saved recaps can be shared; guest recaps cannot. */
  canShare?: boolean;
  onChange?: (recap: Recap) => void;
  /** Short status after the detail level, e.g. "saved to your library". */
  savedNote?: string;
  /** Open story mode as soon as the recap is shown. */
  autoPlay?: boolean;
}

// eslint-disable-next-line react-refresh/only-export-components
export function recapTitle(recap: Pick<Recap, 'seasonNo' | 'episodeNo' | 'fromSeason' | 'fromEpisode'>): string {
  const end = `Season ${recap.seasonNo}, Episode ${recap.episodeNo}`;
  return recap.fromSeason ? `Season ${recap.fromSeason}, Episode ${recap.fromEpisode} to ${end}` : `The story through ${end}`;
}

/** Copies text, falling back to a hidden textarea where the Clipboard API is blocked. */
async function writeClipboard(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    return;
  } catch {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    if (!ok) throw new Error('copy failed');
  }
}

export default function RecapView({ recap, show, canShare = false, onChange, savedNote, autoPlay = false }: Props) {
  const [copied, setCopied] = useState<'text' | 'link' | null>(null);
  const [sharing, setSharing] = useState(false);
  const [error, setError] = useState('');
  const [storyOpen, setStoryOpen] = useState(autoPlay && Boolean(recap.story));
  const media = useStoryMedia(recap.tmdbId, recap.story);
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  function flash(kind: 'text' | 'link') {
    setCopied(kind);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setCopied(null), 1800);
  }

  async function copyText() {
    setError('');
    try { await writeClipboard(recapAsText(recap)); flash('text'); } catch { setError('Couldn’t copy. Select the text instead.'); }
  }

  async function share() {
    setError('');
    if (recap.shared) {
      try { await writeClipboard(shareUrl(recap.id)); flash('link'); } catch { setError('Couldn’t copy the link.'); }
      return;
    }
    setSharing(true);
    try {
      const updated = await setRecapShared(recap.id, true);
      onChange?.(updated);
      await writeClipboard(shareUrl(updated.id)).catch(() => undefined);
      flash('link');
    } catch (shareError) {
      setError(shareError instanceof Error ? shareError.message : 'Couldn’t share this recap.');
    } finally {
      setSharing(false);
    }
  }

  async function makePrivate() {
    setError('');
    setSharing(true);
    try { onChange?.(await setRecapShared(recap.id, false)); } catch { setError('Couldn’t update sharing.'); } finally { setSharing(false); }
  }

  const subtitle = [`${LENGTH_LABELS[recap.length] ?? 'Standard'} recap`, savedNote].filter(Boolean).join(' · ');

  return (
    <article className="recap-view">
      <header className="recap-view-header">
        <div style={{ minWidth: 0 }}>
          <h2>{recapTitle(recap)}</h2>
          <p>{subtitle}{recap.shared ? ' · shared' : ''}</p>
        </div>
        <div className="recap-actions">
          <button type="button" className="button button-secondary" onClick={copyText} aria-live="polite">
            {copied === 'text'
              ? <><Check size={16} className="feedback-icon" /><span className="feedback-text">Copied</span></>
              : <><Copy size={16} /> Copy</>}
          </button>
          {canShare && (
            <button type="button" className="button button-secondary" onClick={share} disabled={sharing} aria-live="polite">
              {sharing ? <Spinner size={14} /> : copied === 'link'
                ? <><Check size={16} className="feedback-icon" /><span className="feedback-text">Link copied</span></>
                : <><Link2 size={16} /> Share</>}
            </button>
          )}
          {canShare && recap.shared && (
            <button type="button" className="button button-ghost" onClick={makePrivate} disabled={sharing}><Lock size={16} /> Make private</button>
          )}
          {recap.story && (
            <button type="button" className="button button-primary" onClick={() => setStoryOpen(true)}>
              <Play size={15} fill="currentColor" style={{ marginLeft: 1 }} /> Play story mode
            </button>
          )}
          {error && <span className="recap-actions-error" role="alert">{error}</span>}
        </div>
      </header>

      {recap.story
        ? <StoryTimeline story={recap.story} media={media} />
        : <SeasonRecap text={recap.summary} toSeason={recap.seasonNo} toEpisode={recap.episodeNo} fromSeason={recap.fromSeason} fromEpisode={recap.fromEpisode} />}

      <AskBox recap={recap} />

      {storyOpen && recap.story && <StoryMode recap={recap} show={show} media={media} onClose={() => setStoryOpen(false)} />}
    </article>
  );
}
