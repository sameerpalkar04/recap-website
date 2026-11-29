import { useEffect, useId, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { Film } from 'lucide-react';
import { getPosterUrl, searchShows, yearOf } from '../api/tmdb';
import type { TVShow } from '../api/tmdb';
import { Spinner } from './ui';

interface Props {
  query: string;
  onQueryChange: (query: string) => void;
  onSelect: (show: TVShow) => void;
  onSearch: (query: string) => void;
  placeholder: string;
  ariaLabel: string;
  className?: string;
  inputClassName?: string;
  autoFocus?: boolean;
}

export default function ShowAutocomplete({
  query, onQueryChange, onSelect, onSearch, placeholder, ariaLabel, className = '', inputClassName = '', autoFocus = false,
}: Props) {
  const [results, setResults] = useState<{ term: string; shows: TVShow[] } | null>(null);
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const listId = useId();
  const term = query.trim();

  useEffect(() => {
    if (term.length < 2) return;
    let current = true;
    const timeoutId = window.setTimeout(() => {
      searchShows(term, 1)
        .then((result) => { if (current) setResults({ term, shows: result.results.slice(0, 6) }); })
        .catch(() => { if (current) setResults({ term, shows: [] }); });
    }, 250);
    return () => { current = false; window.clearTimeout(timeoutId); };
  }, [term]);

  const loading = term.length >= 2 && results?.term !== term;
  const suggestions = !loading && results ? results.shows : [];
  const showList = open && term.length >= 2;

  function choose(show: TVShow) {
    setOpen(false);
    setActiveIndex(-1);
    onQueryChange(show.name);
    onSelect(show);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'ArrowDown' && suggestions.length) {
      event.preventDefault();
      setOpen(true);
      setActiveIndex((index) => (index + 1) % suggestions.length);
    } else if (event.key === 'ArrowUp' && suggestions.length) {
      event.preventDefault();
      setActiveIndex((index) => (index <= 0 ? suggestions.length - 1 : index - 1));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      if (open && activeIndex >= 0 && suggestions[activeIndex]) choose(suggestions[activeIndex]);
      else if (term) { setOpen(false); onSearch(term); }
    } else if (event.key === 'Escape') {
      setOpen(false);
      setActiveIndex(-1);
    }
  }

  return (
    <div className={`autocomplete ${className}`}>
      <input
        type="search"
        className={`input ${inputClassName}`}
        value={query}
        placeholder={placeholder}
        aria-label={ariaLabel}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={showList}
        aria-controls={listId}
        aria-activedescendant={activeIndex >= 0 ? `${listId}-option-${activeIndex}` : undefined}
        autoFocus={autoFocus}
        onChange={(event) => { onQueryChange(event.target.value); setOpen(true); setActiveIndex(-1); }}
        onFocus={() => setOpen(true)}
        onBlur={() => window.setTimeout(() => setOpen(false), 120)}
        onKeyDown={handleKeyDown}
      />
      {showList && (
        <div className="autocomplete-list" id={listId} role="listbox" aria-label="Matching shows">
          {loading ? (
            <p className="autocomplete-status"><Spinner size={14} /> Searching…</p>
          ) : suggestions.length ? suggestions.map((show, index) => {
            const poster = getPosterUrl(show.poster_path, 'w185');
            return (
              <button
                type="button"
                role="option"
                aria-selected={index === activeIndex}
                id={`${listId}-option-${index}`}
                className={`autocomplete-option ${index === activeIndex ? 'active' : ''}`}
                key={show.id}
                onMouseDown={(event) => event.preventDefault()}
                onMouseEnter={() => setActiveIndex(index)}
                onClick={() => choose(show)}
              >
                {poster ? <img src={poster} alt="" /> : <span className="autocomplete-noimg"><Film size={14} /></span>}
                <span className="autocomplete-text">
                  <span>{show.name}</span>
                  {show.first_air_date && <small>{yearOf(show.first_air_date)}</small>}
                </span>
              </button>
            );
          }) : (
            <p className="autocomplete-status">No matching shows.</p>
          )}
        </div>
      )}
    </div>
  );
}
