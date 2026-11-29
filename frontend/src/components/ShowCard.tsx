import { Link } from 'react-router-dom';
import { Star } from 'lucide-react';
import type { TVShow } from '../api/tmdb';
import { getPosterUrl, showPath, yearOf } from '../api/tmdb';
import { Poster } from './ui';

export default function ShowCard({ show }: { show: TVShow }) {
  const year = yearOf(show.first_air_date);
  const rating = show.vote_average ? show.vote_average.toFixed(1) : '';
  return (
    <Link className="show-card" to={showPath(show)}>
      <Poster src={getPosterUrl(show.poster_path)} alt={show.name} />
      <div className="show-card-body">
        <span className="show-card-title">{show.name}</span>
        <span className="show-card-meta">
          {year}
          {year && rating && <span className="dot" aria-hidden="true">·</span>}
          {rating && <><Star size={12} aria-hidden="true" /> {rating}</>}
        </span>
      </div>
    </Link>
  );
}
