interface SeasonSection {
  title: string;
  season: number | null;
  points: string[];
}

function parseSections(text: string): SeasonSection[] {
  const sections: SeasonSection[] = [];
  let current: SeasonSection | null = null;

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.replace(/^\s*#{1,6}\s*/, '').replace(/\*\*/g, '').trim();
    if (!line || /^[-*_]{3,}$/.test(line)) continue;

    const season = line.match(/^season\s+(\d+)\b/i);
    if (season) {
      current = { title: `Season ${season[1]}`, season: Number(season[1]), points: [] };
      sections.push(current);
      continue;
    }
    if (current) current.points.push(line.replace(/^(?:[-*•]|\d+[.)])\s+/, '').trim());
  }

  if (!sections.length) {
    const fallback = text.split(/\n+/).map((line) => line.replace(/^(?:[-*•]|\d+[.)])\s+/, '').trim()).filter(Boolean);
    if (fallback.length) sections.push({ title: 'Story so far', season: null, points: fallback });
  }
  return sections.filter((section) => section.points.length > 0);
}

interface Props {
  text: string;
  toSeason?: number;
  toEpisode?: number;
  fromSeason?: number | null;
  fromEpisode?: number | null;
}

export default function SeasonRecap({ text, toSeason, toEpisode, fromSeason, fromEpisode }: Props) {
  const sections = parseSections(text);

  function rangeFor(season: number | null): string {
    if (season == null) return '';
    const start = fromSeason === season ? fromEpisode ?? 1 : 1;
    if (season === toSeason && toEpisode) return `Episodes ${start}–${toEpisode}`;
    if (start > 1) return `From episode ${start}`;
    return '';
  }

  return (
    <div className="season-recap-list">
      {sections.map((section) => (
        <section className="season-recap" key={section.title}>
          <header>
            <h3>{section.title}</h3>
            {rangeFor(section.season) && <span className="season-range">{rangeFor(section.season)}</span>}
          </header>
          <ul>
            {section.points.map((point, index) => <li key={`${index}-${point}`}>{point}</li>)}
          </ul>
        </section>
      ))}
    </div>
  );
}
