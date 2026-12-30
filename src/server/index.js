import { createApp } from './app.js';

const port = Number(process.env.PORT) || 3005;
const app = await createApp({
  database: process.env.DATABASE_URL ?? process.env.A05_DATABASE ?? 'data/phom.db',
  trustProxy: Boolean(process.env.TRUST_PROXY),
});

try {
  await app.listen(port);
  console.log(`Phỏm A05 đang chạy tại http://localhost:${port}`);
} catch (error) {
  console.error(error.code === 'EADDRINUSE' ? `Cổng ${port} đang bận, hãy đặt PORT khác` : error);
  process.exit(1);
}

let isStopping = false;
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, async () => {
    if (isStopping) return;
    isStopping = true;
    await app.close();
    process.exit(0);
  });
}
