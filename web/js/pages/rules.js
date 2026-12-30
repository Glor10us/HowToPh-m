import { h } from '../dom.js';
import { cardFace, fan } from '../ui/cards.js';
import { gradeBadge } from '../ui/grades.js';
import { table, tableRow } from '../ui/table.js';
import { parseCards } from '#shared/cards.js';
import { PAY } from '#shared/rules.js';

const cards = (text) => fan(parseCards(text).map((card) => cardFace(card, { track: false })));
const example = (text, caption) =>
  h('figure', { class: 'example' }, cards(text), h('figcaption', { class: 'muted' }, caption));
const section = (title, ...content) => h('section', { class: 'panel stack' }, h('h2', null, title), content);
const points = (value) => `${value} điểm`;

const PAY_COLUMNS = [
  { name: 'Trường hợp', cell: ([name]) => h('strong', null, name) },
  { name: 'Số điểm', cell: ([, price]) => price },
  { name: 'Ghi chú', kind: 'muted', cell: ([, , note]) => note },
];
const PAYMENTS = [
  ['Ăn cây thứ nhất, thứ hai, thứ ba', points(PAY.eat.join(', ')), 'Người vừa đánh lá đó trả'],
  ['Ăn chốt', points(PAY.lastEat), 'Lá đánh ở lượt cuối, sau khi đã hạ bài'],
  ['Về thứ hai, thứ ba, thứ tư', points(PAY.behind.join(', ')), 'Trả cho người về nhất'],
  ['Móm', points(PAY.mom), 'Không có phỏm nào khi hạ bài'],
  ['Ù', `${points(PAY.u)} mỗi người`, 'Đủ 9 lá nằm trong phỏm'],
  ['Ù tròn', `${points(PAY.fullU)} mỗi người`, 'Cả 10 lá nằm trong phỏm'],
  ['Ù khan', `${points(PAY.dryU)} mỗi người`, 'Tới lượt đầu mà bài không có cạ nào'],
  ['Đền', 'Trả thay cả làng', 'Để người kế tiếp ăn đủ 3 cây rồi ù'],
];

const GRADE_NOTES = [
  ['best', 'Nước tốt nhất, hoặc kém không đáng kể'],
  ['good', 'Kém dưới 0,35 điểm kỳ vọng'],
  ['inaccuracy', 'Kém dưới 0,8 điểm'],
  ['mistake', 'Kém dưới 1,6 điểm'],
  ['blunder', 'Kém từ 1,6 điểm trở lên'],
];

export default function showRules(root) {
  document.title = 'Luật chơi | Phỏm A05';
  root.className = 'page page--narrow';
  root.append(
    h('h1', null, 'Luật chơi'),
    section(
      'Phỏm và cạ',
      h(
        'p',
        null,
        'Phỏm là ba hoặc bốn lá cùng số, hoặc từ ba lá liên tiếp cùng chất. A chỉ đứng trước 2, không đứng sau K. Hai lá chỉ còn thiếu một lá nữa thành phỏm gọi là cạ.',
      ),
      h(
        'div',
        { class: 'examples' },
        example('7♠ 7♦ 7♥', 'Phỏm ngang'),
        example('9♣ 10♣ J♣ Q♣', 'Phỏm dọc'),
        example('5♥ 6♥', 'Cạ chờ 4 hoặc 7 cơ'),
      ),
    ),
    section(
      'Một ván',
      h(
        'ol',
        { class: 'numbered' },
        h('li', null, 'Mỗi người nhận 9 lá, người đi đầu nhận 10 lá và đánh trước. Ván sau, người vừa về nhất đi đầu.'),
        h(
          'li',
          null,
          'Tới lượt, bạn ăn lá người trước vừa đánh nếu ghép được thành phỏm với bài trên tay, hoặc bốc một lá từ nọc. Sau đó đánh ra một lá.',
        ),
        h('li', null, 'Mỗi phỏm chỉ chứa một lá ăn được. Phỏm có lá ăn phải giữ nguyên tới khi hạ.'),
        h(
          'li',
          null,
          'Mỗi người có bốn lượt. Ở lượt cuối, bạn hạ phỏm, gửi lá lẻ vào các phỏm đã hạ trên bàn rồi mới đánh.',
        ),
        h(
          'li',
          null,
          'Nếu có người bị ăn chốt mà nọc vẫn còn, người hạ bài trước có thể được đi thêm một lượt và hạ thêm phỏm mới. Đó là tái.',
        ),
      ),
      h(
        'p',
        { class: 'muted' },
        'Bàn 2 hoặc 3 người dùng ít lá nọc hơn để ai cũng đủ bốn lượt. Lượt hạ được tính theo số lá còn trong nọc, nên không cần chuyển bài rác khi có người ăn.',
      ),
    ),
    section(
      'Tính điểm',
      h(
        'p',
        null,
        'Hết ván, cộng điểm các lá còn trên tay: A là 1, J là 11, Q là 12, K là 13. Ít điểm hơn xếp trên, bằng điểm thì ai hạ trước xếp trên. Người móm luôn xếp dưới người có phỏm.',
      ),
      table(
        PAY_COLUMNS,
        PAYMENTS.map((payment) => tableRow(PAY_COLUMNS, payment)),
        'pay-table',
      ),
    ),
    section(
      'A05 chấm nước đi thế nào',
      h(
        'p',
        null,
        'A05 chỉ dùng những gì bạn biết lúc đó: bài trên tay, các lá đã đánh, đã ăn, đã hạ. Từ đó A05 dựng hàng trăm thế bài khả dĩ của đối thủ, thử từng nước trên cùng các thế bài ấy rồi đánh tới hết ván để so điểm trung bình.',
      ),
      h(
        'p',
        null,
        'Chênh lệch nhỏ hơn sai số giả lập thì không bị trừ, nên thua một ván đen không có nghĩa là đánh sai.',
      ),
      h(
        'ul',
        { class: 'grade-list' },
        GRADE_NOTES.map(([grade, note]) => h('li', null, gradeBadge(grade, { withName: true }), h('span', null, note))),
      ),
      h(
        'p',
        { class: 'muted' },
        'Độ chính xác của một ván là trung bình điểm các nước: nước tốt nhất được 100%, càng mất nhiều điểm kỳ vọng càng thấp.',
      ),
    ),
  );
}
