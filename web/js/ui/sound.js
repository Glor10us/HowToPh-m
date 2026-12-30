/** Vài tiếng gõ ngắn tạo bằng Web Audio, không cần tệp âm thanh. */
import { iconButton } from '../dom.js';

const KEY = 'sound';
const TONES = {
  card: [[210, 0, 0.05]],
  turn: [
    [520, 0, 0.09],
    [700, 0.09, 0.12],
  ],
  eat: [
    [330, 0, 0.08],
    [440, 0.07, 0.12],
  ],
  win: [
    [440, 0, 0.12],
    [554, 0.12, 0.12],
    [659, 0.24, 0.24],
  ],
};
const VOLUME = 0.07;
/** Rung nhẹ khi tới lượt, để cầm điện thoại nhìn chỗ khác vẫn biết. */
const VIBRATIONS = { turn: 40, win: [40, 60, 40] };
const ICON_ON = 'M4 9v6h4l5 4V5L8 9H4ZM16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12';
const ICON_OFF = 'M4 9v6h4l5 4V5L8 9H4ZM17 9.5l5 5M22 9.5l-5 5';

let context = null;

const isSoundOn = () => localStorage.getItem(KEY) !== 'off';

/** Nút bật tắt âm thanh. `onToggle` vẽ lại nơi chứa nút để đổi biểu tượng. */
export function soundButton(onToggle) {
  const isOn = isSoundOn();
  const toggle = () => {
    localStorage.setItem(KEY, isOn ? 'off' : 'on');
    onToggle();
  };
  return iconButton(isOn ? ICON_ON : ICON_OFF, isOn ? 'Tắt âm thanh' : 'Bật âm thanh', toggle, {
    kind: 'button--quiet',
  });
}

export function playSound(name) {
  if (!isSoundOn() || !navigator.userActivation?.hasBeenActive) return;
  if (VIBRATIONS[name]) navigator.vibrate?.(VIBRATIONS[name]);
  context ??= new AudioContext();
  // iPhone tạm dừng âm thanh mỗi khi chuyển ứng dụng.
  if (context.state !== 'running') context.resume().catch(() => {});
  for (const [frequency, delay, length] of TONES[name]) {
    const start = context.currentTime + delay;
    const tone = context.createOscillator();
    const gain = context.createGain();
    tone.type = 'triangle';
    tone.frequency.value = frequency;
    gain.gain.setValueAtTime(VOLUME, start);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + length);
    tone.connect(gain).connect(context.destination);
    tone.start(start);
    tone.stop(start + length);
  }
}
