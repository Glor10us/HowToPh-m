import { cardName, cardNames } from './cards.js';

/** Mô tả ngắn một nước đi bằng tiếng Việt. `offered` là lá đang chờ ăn, nếu biết. */
export function describeAction(action, offered = null) {
  switch (action.type) {
    case 'draw':
      return 'bốc nọc';
    case 'eat':
      return offered ? `ăn ${cardName(offered.card)}` : 'ăn';
    case 'lay':
      return `hạ ${action.melds.map(cardNames).join(' và ')}`;
    case 'send':
      return `gửi ${cardName(action.card)}`;
    default:
      return `đánh ${cardName(action.card)}`;
  }
}

export const capitalize = (text) => text[0].toUpperCase() + text.slice(1);
