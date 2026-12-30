# Phỏm A05

Web đánh phỏm (tá lả) cho 2 đến 4 người: đánh online với bạn bè, luyện với engine A05, giả lập hàng loạt ván, rồi xem lại từng ván với điểm số, Elo và nhận xét cho từng nước đi.

**Chơi ngay: https://phom-a05.vercel.app**

![Bàn chơi trên máy tính](docs/desktop.png)

| Trang chủ                         | Trong ván                         | Phân tích ván                           |
| --------------------------------- | --------------------------------- | --------------------------------------- |
| ![Trang chủ](docs/phone-home.png) | ![Trong ván](docs/phone-game.png) | ![Phân tích ván](docs/phone-review.png) |

Trên điện thoại, kéo lá bài lên chiếu để đánh, kéo vào phỏm để gửi. Trang cài được lên màn hình chính; luyện tập, giả lập và phân tích chạy ngay trên máy nên không cần mạng.

## Chạy trên máy mình

Cần Node.js 22.13 trở lên. Không cần cài cơ sở dữ liệu, dữ liệu nằm trong một tệp SQLite.

```bash
npm install
npm start
```

Mở http://localhost:3005. Người cùng mạng Wi-Fi vào bằng địa chỉ IP của máy, ví dụ `http://192.168.1.10:3005`. Trình duyệt chỉ cho cài lên máy và chạy ngoại tuyến khi trang dùng HTTPS hoặc localhost.

| Lệnh             | Việc                                                        |
| ---------------- | ----------------------------------------------------------- |
| `npm run dev`    | Chạy, tự đóng gói và khởi động lại khi sửa `src` hoặc `web` |
| `npm run build`  | Đóng gói giao diện vào `dist/`                              |
| `npm test`       | Kiểm thử luật chơi, engine và server                        |
| `npm run arena`  | Cho bốn cấp độ A05 đấu nhau 60 giây rồi đo lại Elo          |
| `npm run format` | Định dạng mã bằng Prettier                                  |

| Biến môi trường | Mặc định       | Ý nghĩa                                                              |
| --------------- | -------------- | -------------------------------------------------------------------- |
| `PORT`          | `3005`         | Cổng của server                                                      |
| `DATABASE_URL`  | không đặt      | Địa chỉ `postgres://`, dùng Postgres thay cho SQLite                 |
| `A05_DATABASE`  | `data/phom.db` | Tệp SQLite                                                           |
| `A05_WORKERS`   | theo số nhân   | Số luồng cho bot trong bàn online                                    |
| `TRUST_PROXY`   | không đặt      | Đặt `1` khi chạy sau reverse proxy để giới hạn truy cập theo đúng IP |

## Luật và điểm

Luật miền Bắc, có ăn chốt, tái, gửi bài, móm, ù, ù tròn, ù khan và đền. Mỗi nơi tính tiền một kiểu, nên mọi mức điểm gom ở `PAY` trong [src/shared/rules.js](src/shared/rules.js): sửa ở đó là server, engine và trang Luật cùng đổi theo.

| Trường hợp                       | Điểm            |
| -------------------------------- | --------------- |
| Ăn cây thứ nhất, hai, ba         | 1, 2, 3         |
| Ăn chốt                          | 4               |
| Về thứ hai, thứ ba, thứ tư       | 1, 2, 3         |
| Móm                              | 4               |
| Ù                                | 5 mỗi người     |
| Ù tròn (cả 10 lá vào phỏm)       | 10 mỗi người    |
| Ù khan (không có cạ nào)         | 5 mỗi người     |
| Để cùng một người ăn 3 cây rồi ù | Đền cho cả làng |

## A05 suy nghĩ thế nào

A05 chỉ nhận những gì một người ngồi ở ghế đó nhìn thấy, nên không thể nhìn trộm bài. Với mỗi quyết định:

1. **Đoán bài.** [belief.js](src/engine/belief.js) dựng nhiều thế bài khả dĩ, khớp với lá đã đánh, đã ăn, đã hạ và cả những lá đối thủ từng bỏ qua không ăn.
2. **Thử từng nước.** [a05.js](src/engine/a05.js) thử mọi nước trên cùng các thế bài đó, đánh tiếp tới hết ván bằng [trực giác](src/engine/heuristics.js), rồi so điểm trung bình. Nước nào kém rõ thì bỏ sớm để dồn lượt tính cho nước còn lại.
3. **Trộn với trực giác.** Khi số ván giả lập còn ít, trực giác có tiếng nói lớn hơn.

| Cấp độ    | Elo  | Cách đánh                            |
| --------- | ---- | ------------------------------------ |
| Tập sự    | 1145 | Trực giác, hay mắc lỗi               |
| Phổ thông | 1200 | Trực giác, là mốc để đo các cấp khác |
| Cao thủ   | 1210 | Giả lập 40 ván cho mỗi nước          |
| Đại sư    | 1225 | Giả lập 320 ván cho mỗi nước         |

Elo của bot được đo bằng tự đấu. Khoảng cách nhỏ vì phỏm nhiều may rủi: đánh hay hơn chỉ thấy rõ sau hàng trăm ván.

## Chấm nước đi và Elo

**Điểm mất** của một nước là điểm kỳ vọng của nước tốt nhất trừ đi điểm kỳ vọng của nước đã đánh, rồi trừ thêm sai số giả lập để không trách oan.

| Hạng       | Điểm mất |
| ---------- | -------- |
| Chuẩn      | tới 0,05 |
| Tốt        | tới 0,35 |
| Chưa chuẩn | tới 0,8  |
| Sai        | tới 1,6  |
| Sai nặng   | trên 1,6 |

**Độ chính xác** của ván là trung bình của `100 × e^(−0,7 × điểm mất)` trên mọi nước có lựa chọn.

**Elo** coi mỗi ván là các trận tay đôi với từng người trên bàn: hơn điểm là thắng, bằng điểm là hòa. K là 40 trong 20 ván đầu, sau đó là 20. Bot giữ Elo cố định. Ván luyện tập không tính Elo.

## Cấu trúc

```
src/shared/   luật, phỏm và cạ, Elo, mô tả nước đi
src/game/     ván bài và bàn chơi, dùng chung cho server và trình duyệt
src/engine/   A05: đoán bài, tính nước, chấm nước, viết nhận xét, chia việc cho nhiều luồng
src/server/   API, WebSocket, tài khoản, bàn online, SQLite và Postgres
api/          hai hàm cho Vercel, gọi lại src/server
web/          giao diện
tools/        đóng gói (build.js), đo Elo (arena.js), tinh chỉnh trực giác (tune.js)
test/         kiểm thử
```

Bàn luyện tập, giả lập và phân tích chạy bằng Web Worker trong trình duyệt. Server chỉ lo bàn online: giữ bài kín, kiểm tra từng nước, tính bot và Elo. Mỗi bàn là một đối tượng JSON lưu trong cơ sở dữ liệu, nên nhiều tiến trình phục vụ chung một bàn được, và khởi động lại server thì ván đang dở vẫn còn.

## Đưa lên mạng

**Vercel.** Nhập repo vào Vercel rồi gắn một cơ sở dữ liệu Postgres (ví dụ Neon trong Marketplace) để có biến `DATABASE_URL`. [vercel.json](vercel.json) đã khai báo phần còn lại. Thiếu cơ sở dữ liệu thì phần luyện tập, giả lập và phân tích vẫn chạy.

**Docker.**

```bash
docker build -t phom-a05 .
docker run -p 3005:3005 -v phom-data:/app/data phom-a05
```

Đặt sau HTTPS thì proxy cần chuyển tiếp WebSocket tại `/ws`, gửi `Host` gốc và `X-Forwarded-Proto`.

**Phát hành.** Sửa [release-notes.md](.github/release-notes.md) rồi đẩy một tag như `v1.2.0`, GitHub Actions sẽ tạo release.
