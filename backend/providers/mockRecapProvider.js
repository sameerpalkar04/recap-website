import { storyToText } from './geminiRecapProvider.js';
import { getShowCast } from '../integrations/tmdbClient.js';

/**
 * Development-only provider (RECAP_PROVIDER=mock). Builds a story from the
 * episode summaries themselves so the UI can be exercised without spending
 * model calls. Never enable it in production.
 */
const firstSentence = (text) => (text.match(/^.*?[.!?](\s|$)/)?.[0] ?? text).trim().slice(0, 220);

export async function generateMockRecap({ episodes, length = 'standard', tmdbId }) {
  const perChapter = { brief: 4, standard: 7, detailed: 10 }[length] ?? 7;
  const bySeason = new Map();
  for (const episode of episodes) {
    if (!bySeason.has(episode.season)) bySeason.set(episode.season, []);
    bySeason.get(episode.season).push(episode);
  }
  const chapters = [...bySeason.entries()].sort(([a], [b]) => a - b).map(([season, list]) => {
    const step = Math.max(1, Math.ceil(list.length / perChapter));
    const beats = [];
    for (let index = 0; index < list.length; index += step) {
      const group = list.slice(index, index + step);
      const source = group.find((episode) => episode.summary !== 'No summary available.') ?? group[0];
      beats.push({
        text: source.summary === 'No summary available.' ? `Events of “${source.name}” unfold.` : firstSentence(source.summary),
        episodes: group.map((episode) => episode.number),
      });
    }
    return { season, title: `Season ${season}: ${list[0].name}`, beats };
  });
  const last = episodes.at(-1);
  const story = {
    chapters,
    whereThingsStand: last ? `The story stands at “${last.name}”. ${firstSentence(last.summary)}` : '',
    characters: tmdbId
      ? (await getShowCast(tmdbId).catch(() => [])).slice(0, 4).map((person) => ({ name: person.character, role: `Played by ${person.name}.` }))
      : [],
  };
  return { story, summary: storyToText(story) };
}
