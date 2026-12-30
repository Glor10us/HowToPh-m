/**
 * Các cấp độ của A05. `elo` được đo bằng tự đấu (npm run arena), lấy cấp
 * Phổ thông làm mốc.
 */
export const LEVELS = [
  { id: 'novice', name: 'Tập sự', elo: 1145, sims: 0, noise: 6, note: 'Hay phá cạ, dễ thắng' },
  { id: 'regular', name: 'Phổ thông', elo: 1200, sims: 0, noise: 0.6, note: 'Đánh theo trực giác' },
  { id: 'expert', name: 'Cao thủ', elo: 1210, sims: 40, width: 5, timeLimit: 600, note: 'Tính trước 40 ván giả lập' },
  { id: 'master', name: 'Đại sư', elo: 1225, sims: 320, width: 6, timeLimit: 2500, note: 'Toàn lực, rất ít sai' },
];

export const levelOf = (id) => {
  const level = LEVELS.find((item) => item.id === id);
  if (!level) throw new Error(`Không có cấp độ: ${id}`);
  return level;
};

export const isLevel = (id) => LEVELS.some((level) => level.id === id);
