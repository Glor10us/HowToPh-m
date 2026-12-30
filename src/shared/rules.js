/** Hằng số luật chơi (phỏm miền Bắc). Đơn vị là điểm. */
export const HAND_SIZE = 9;
export const TURNS_PER_PLAYER = 4;
export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 4;

export const PAY = {
  /** Tiền ăn cây thứ nhất, thứ hai, thứ ba trong ván. */
  eat: [1, 2, 3],
  lastEat: 4,
  /** Người về thứ hai, thứ ba, thứ tư trả cho người về nhất. */
  behind: [1, 2, 3],
  mom: 4,
  u: 5,
  fullU: 10,
  dryU: 5,
};

/** Số lá ăn từ cùng một người để người đó phải đền khi ván kết thúc bằng ù. */
export const EATS_FOR_PENALTY = 3;

export const eatPrice = (alreadyEaten, isLastDiscard) =>
  isLastDiscard ? PAY.lastEat : PAY.eat[Math.min(alreadyEaten, PAY.eat.length - 1)];

export const PHASE = { DRAW: 'draw', LAY: 'lay', DISCARD: 'discard', OVER: 'over' };
export const U_NAMES = { normal: 'Ù', full: 'Ù tròn', dry: 'Ù khan' };
