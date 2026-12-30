/** Gọi API của server. Lỗi luôn là `Error` với lời nhắn đọc được; `isOffline` nếu không tới được máy chủ. */
async function request(method, path, body) {
  let response;
  try {
    response = await fetch(`/api${path}`, {
      method,
      headers: body && { 'Content-Type': 'application/json' },
      body: body && JSON.stringify(body),
    });
  } catch {
    throw Object.assign(new Error('Không kết nối được máy chủ'), { isOffline: true });
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const isDown = response.status >= 500;
    throw Object.assign(new Error(data.error ?? 'Máy chủ gặp lỗi, hãy thử lại'), {
      status: response.status,
      isOffline: isDown,
    });
  }
  return data;
}

export const get = (path) => request('GET', path);
export const post = (path, body = {}) => request('POST', path, body);
