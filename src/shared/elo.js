/**
 * Elo cho ván nhiều người: coi như mỗi người đấu tay đôi với từng người còn lại.
 * Ai được nhiều điểm hơn trong ván là thắng cặp đó, bằng điểm là hòa.
 */
export const START_ELO = 1200;
const PROVISIONAL_GAMES = 20;
const K_PROVISIONAL = 40;
const K_STABLE = 20;
const MIN_ELO = 100;

export const expectedScore = (own, other) => 1 / (1 + 10 ** ((other - own) / 400));

export const pairScore = (own, other) => (own > other ? 1 : own === other ? 0.5 : 0);

/**
 * `entries`: [{ elo, games, delta }]. Trả về mảng Elo mới cùng thứ tự.
 * Người có `fixed: true` (bot) giữ nguyên Elo.
 */
export function updateElos(entries) {
  return entries.map((player, index) => {
    if (player.fixed) return player.elo;
    const k = player.games < PROVISIONAL_GAMES ? K_PROVISIONAL : K_STABLE;
    let surprise = 0;
    entries.forEach((other, otherIndex) => {
      if (otherIndex === index) return;
      surprise += pairScore(player.delta, other.delta) - expectedScore(player.elo, other.elo);
    });
    return Math.max(MIN_ELO, Math.round(player.elo + (k * surprise) / (entries.length - 1)));
  });
}
