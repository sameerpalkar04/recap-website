import { Film } from 'lucide-react';
import type { Story } from '../api/recaps';
import { getProfileUrl, getStillUrl } from '../api/tmdb';
import type { StoryMedia } from './storyMedia';
import { episodeTag } from './storyMedia';

export function CharacterList({ story, media }: { story: Story; media: StoryMedia }) {
  if (!story.characters.length) return null;
  return (
    <section className="story-block">
      <h3 className="story-block-title">Who’s who</h3>
      <div className="character-grid">
        {story.characters.map((character) => {
          const person = media.person(character.name);
          const photo = getProfileUrl(person?.profile_path);
          return (
            <div className="character" key={character.name}>
              {photo ? <img src={photo} alt="" loading="lazy" /> : <span className="character-initial" aria-hidden="true">{character.name.charAt(0)}</span>}
              <div style={{ minWidth: 0 }}>
                <strong>{character.name}</strong>
                {person && <span className="character-actor">{person.name}</span>}
                <p>{character.role}</p>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

export function WhereThingsStand({ story }: { story: Story }) {
  if (!story.whereThingsStand) return null;
  return (
    <section className="where-stand">
      <h3>Where things stand</h3>
      <p>{story.whereThingsStand}</p>
    </section>
  );
}

/** Drops a leading "Season 2:" from a chapter title, since the season is shown above it. */
function chapterTitle(title: string): string {
  return title.replace(/^season\s+\d+\s*[:.\-–—]?\s*/i, '') || title;
}

export default function StoryTimeline({ story, media }: { story: Story; media: StoryMedia }) {
  return (
    <div className="story">
      {story.chapters.map((chapter) => (
        <section className="chapter" key={chapter.season}>
          <header className="chapter-header">
            <span className="chapter-season">Season {chapter.season}</span>
            <h3>{chapterTitle(chapter.title)}</h3>
          </header>
          <ol className="beats">
            {chapter.beats.map((beat, beatIndex) => {
              const episode = media.beatEpisode(chapter.season, beat);
              const still = getStillUrl(episode?.still_path);
              return (
                <li className="beat" key={`${beatIndex}-${beat.text}`}>
                  <div className="beat-still">
                    {still ? <img src={still} alt={episode?.name ? `Still from “${episode.name}”` : ''} loading="lazy" /> : <Film size={18} aria-hidden="true" />}
                  </div>
                  <div className="beat-body">
                    <span className="beat-tag">
                      {episodeTag(chapter.season, beat.episodes)}
                      {episode?.name && beat.episodes.length === 1 ? ` · ${episode.name}` : ''}
                    </span>
                    <p>{beat.text}</p>
                  </div>
                </li>
              );
            })}
          </ol>
        </section>
      ))}
      <WhereThingsStand story={story} />
      <CharacterList story={story} media={media} />
    </div>
  );
}
