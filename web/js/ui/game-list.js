import { h } from '../dom.js';
import { deltaClass, formatDate, formatDelta, placeName } from '../format.js';
import { levelOf } from '../session.js';
import { capitalize } from '#shared/describe.js';

function outcome({ isU, isMom, place, players }) {
  if (isU) return 'Ù';
  if (isMom && place > 1) return 'Móm';
  return placeName(place, players.length);
}

/** Người thì ghi tên, bot thì gộp theo cấp: "An, bot Tập sự, 2 bot Cao thủ". */
function describeOpponents({ players, seat }) {
  const others = players.filter((_, index) => index !== seat);
  const people = others.filter(({ level }) => !level).map(({ name }) => name);
  const counts = new Map();
  for (const { level } of others) if (level) counts.set(level, (counts.get(level) ?? 0) + 1);
  const bots = [...counts]
    .map(([level, length]) => `${length > 1 ? `${length} ` : ''}bot ${levelOf(level).name}`)
    .join(', ');
  return people.length ? [...people, bots].filter(Boolean).join(', ') : capitalize(bots);
}

export const gameList = (games) =>
  h(
    'ul',
    { class: 'game-list' },
    games.map((game) =>
      h(
        'li',
        null,
        h(
          'a',
          { href: `/game/${game.id}` },
          h('strong', { class: 'game-list__place' }, outcome(game)),
          h('span', { class: 'game-list__names' }, describeOpponents(game)),
          h('span', { class: 'muted num game-list__date' }, formatDate(game.createdAt)),
          h(
            'span',
            { class: 'muted num game-list__accuracy' },
            game.accuracy === null ? 'Chưa phân tích' : `Chính xác ${Math.round(game.accuracy)}%`,
          ),
          h('strong', { class: `num ${deltaClass(game.delta)}` }, formatDelta(game.delta)),
        ),
      ),
    ),
  );
