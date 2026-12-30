/** Mời cài ứng dụng lên màn hình chính, chỉ khi trình duyệt cho phép và người chơi chưa cài. */
import { button } from '../dom.js';

let invitation = null;
const listeners = new Set();
const changeTo = (event) => {
  invitation = event;
  for (const listener of listeners) listener();
};

addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault();
  changeTo(event);
});
addEventListener('appinstalled', () => changeTo(null));

/** Vẽ nút vào `slot` và tự ẩn hiện theo trình duyệt. Trả về hàm dọn dẹp. */
export function mountInstallButton(slot) {
  const draw = () => {
    const install = async () => {
      await invitation.prompt();
      changeTo(null);
    };
    slot.replaceChildren(...(invitation ? [button('Cài Phỏm A05 lên máy', install)] : []));
  };
  listeners.add(draw);
  draw();
  return () => listeners.delete(draw);
}
