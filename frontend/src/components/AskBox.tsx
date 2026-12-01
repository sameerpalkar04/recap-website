import { useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { MessageCircleQuestion, Send } from 'lucide-react';
import type { Recap } from '../api/recaps';
import { askQuestion } from '../api/recaps';
import { useAuth } from '../auth';
import { Spinner } from './ui';

const MAX_LENGTH = 300;

/** Spoiler-safe questions about the show, answered only from episodes up to the recap's last one. */
export default function AskBox({ recap }: { recap: Recap }) {
  const { user } = useAuth();
  const location = useLocation();
  const [question, setQuestion] = useState('');
  const [thread, setThread] = useState<{ question: string; answer?: string; error?: string }[]>([]);
  const busy = thread.some((item) => !item.answer && !item.error);
  const point = `S${recap.seasonNo} E${recap.episodeNo}`;

  if (!recap.tmdbId) return null;

  const suggestions = [
    ...(recap.story?.characters ?? []).slice(0, 2).map((character) => `Who is ${character.name}?`),
    'What are the main mysteries so far?',
  ];

  async function ask(text: string) {
    const trimmed = text.replace(/\s+/g, ' ').trim();
    if (trimmed.length < 3 || busy || !recap.tmdbId) return;
    setQuestion('');
    setThread((items) => [...items, { question: trimmed }]);
    const update = (patch: { answer?: string; error?: string }) => setThread((items) => items.map((item, index) => (index === items.length - 1 ? { ...item, ...patch } : item)));
    try {
      const { answer } = await askQuestion({ tmdbId: recap.tmdbId, show: recap.show, to: { season: recap.seasonNo, episode: recap.episodeNo }, question: trimmed });
      update({ answer });
    } catch (error) {
      update({ error: error instanceof Error ? error.message : 'Couldn’t get an answer. Try again.' });
    }
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    void ask(question);
  }

  return (
    <section className="panel ask-box" aria-labelledby="ask-heading">
      <div className="ask-head">
        <MessageCircleQuestion size={20} aria-hidden="true" />
        <div>
          <h3 id="ask-heading">Ask about {recap.show}</h3>
          <p className="muted">Answers only use episodes up to {point}, so nothing gets spoiled.</p>
        </div>
      </div>

      {!user ? (
        <p className="ask-signin">
          <Link to={`/login?next=${encodeURIComponent(location.pathname + location.search)}`}>Sign in</Link> to ask questions like “Who is that again?” or “Why did they do that?”
        </p>
      ) : (
        <>
          {thread.length > 0 && (
            <ol className="ask-thread" aria-live="polite">
              {thread.map((item, index) => (
                <li key={index}>
                  <p className="ask-question">{item.question}</p>
                  {item.answer && <p className="ask-answer">{item.answer}</p>}
                  {item.error && <p className="ask-answer error" role="alert">{item.error}</p>}
                  {!item.answer && !item.error && <p className="ask-answer pending"><Spinner size={14} /> Thinking…</p>}
                </li>
              ))}
            </ol>
          )}

          {thread.length === 0 && (
            <div className="ask-suggestions">
              {suggestions.map((text) => (
                <button key={text} type="button" className="ask-chip" onClick={() => void ask(text)}>{text}</button>
              ))}
            </div>
          )}

          <form className="ask-form" onSubmit={handleSubmit}>
            <input
              className="input"
              type="text"
              value={question}
              maxLength={MAX_LENGTH}
              placeholder={`e.g. Why did that happen? (up to ${point})`}
              aria-label={`Ask a question about ${recap.show}`}
              onChange={(event) => setQuestion(event.target.value)}
            />
            <button type="submit" className="button button-primary" disabled={busy || question.trim().length < 3} aria-label="Ask">
              {busy ? <Spinner size={16} /> : <Send size={16} />}
              <span className="hide-sm">Ask</span>
            </button>
          </form>
        </>
      )}
    </section>
  );
}
