const number = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1 });
const dateTime = new Intl.DateTimeFormat('vi-VN', {
  day: 'numeric',
  month: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

export const formatNumber = (value) => number.format(value);
export const formatDate = (timestamp) => dateTime.format(timestamp);
export const formatPercent = (rate) => `${Math.round(rate * 100)}%`;

/** Số có dấu, ví dụ "+1,5" hoặc "−2". Làm tròn trước để không ra "−0". */
export function formatDelta(value) {
  const rounded = Math.round(value * 10) / 10;
  const sign = rounded > 0 ? '+' : rounded < 0 ? '−' : '';
  return sign + number.format(Math.abs(rounded));
}
export const deltaClass = (value) => (value > 0 ? 'gain' : value < 0 ? 'lose' : '');

const PLACES = ['Nhất', 'Nhì', 'Ba', 'Bét'];
/** Người cuối luôn là "Bét", dù bàn có mấy người. */
export const placeName = (place, players) => (place === players ? PLACES[3] : PLACES[place - 1]);
