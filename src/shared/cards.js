/**
 * Mỗi lá bài là một số nguyên 0..51: `rank * 4 + suit`.
 * rank 0..12 ứng với A..K, suit 0..3 ứng với bích, chuồn, rô, cơ.
 */
const DECK_SIZE = 52;
export const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
const SUITS = ['♠', '♣', '♦', '♥'];
export const SUIT_KEYS = ['spade', 'club', 'diamond', 'heart'];
export const SUIT_NAMES = ['bích', 'chuồn', 'rô', 'cơ'];

export const makeCard = (rank, suit) => rank * 4 + suit;
export const rankOf = (card) => card >> 2;
export const suitOf = (card) => card & 3;
export const isRed = (card) => suitOf(card) >= 2;

/** Điểm rác của một lá: A = 1, J = 11, Q = 12, K = 13. */
export const pointsOf = (card) => rankOf(card) + 1;
export const sumPoints = (cards) => cards.reduce((sum, card) => sum + pointsOf(card), 0);

export const cardName = (card) => RANKS[rankOf(card)] + SUITS[suitOf(card)];
export const cardNames = (cards) => cards.map(cardName).join(' ');

export const isCard = (value) => Number.isInteger(value) && value >= 0 && value < DECK_SIZE;
export const byRank = (a, b) => a - b;

export const orderedDeck = () => Array.from({ length: DECK_SIZE }, (_, card) => card);

/** Trộn Fisher–Yates. `randomInt(n)` trả về số nguyên trong [0, n). */
export function shuffledDeck(randomInt) {
  const deck = orderedDeck();
  for (let i = deck.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

/** Đọc tên lá bài, ví dụ "10♥" hoặc "10h". Trả về -1 nếu sai. */
export function parseCard(text) {
  const match = /^(10|[2-9AJQK])([♠♣♦♥scdh])$/i.exec(text.trim());
  if (!match) return -1;
  const suit = SUITS.indexOf(match[2]);
  return makeCard(RANKS.indexOf(match[1].toUpperCase()), suit >= 0 ? suit : 'scdh'.indexOf(match[2].toLowerCase()));
}

export const parseCards = (text) => text.trim().split(/\s+/).filter(Boolean).map(parseCard);
