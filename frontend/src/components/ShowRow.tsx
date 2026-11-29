import { useRef } from 'react';
import type { ReactNode } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { TVShow } from '../api/tmdb';
import ShowCard from './ShowCard';

export default function ShowRow({ title, shows, action }: { title: string; shows: TVShow[]; action?: ReactNode }) {
  const trackRef = useRef<HTMLDivElement>(null);

  function scroll(direction: 1 | -1) {
    const track = trackRef.current;
    if (track) track.scrollBy({ left: direction * track.clientWidth * 0.8, behavior: 'smooth' });
  }

  return (
    <section className="show-row">
      <div className="section-heading">
        <h2>{title}</h2>
        <div className="section-heading-actions">
          {action}
          <button type="button" className="icon-button" aria-label={`Scroll ${title} left`} onClick={() => scroll(-1)}><ChevronLeft size={18} /></button>
          <button type="button" className="icon-button" aria-label={`Scroll ${title} right`} onClick={() => scroll(1)}><ChevronRight size={18} /></button>
        </div>
      </div>
      <div ref={trackRef} className="show-row-track">
        {shows.map((show) => <ShowCard key={show.id} show={show} />)}
      </div>
    </section>
  );
}
