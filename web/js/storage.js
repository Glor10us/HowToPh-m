/** localStorage với dữ liệu JSON. Trình duyệt chặn hoặc hết chỗ thì coi như không lưu được, không làm hỏng ván. */
export function load(key, fallback = null) {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? fallback;
  } catch {
    return fallback;
  }
}

/** Trả về false nếu không lưu được. */
export function save(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export function forget(key) {
  try {
    localStorage.removeItem(key);
  } catch {
    // Không lưu được thì cũng không có gì để xóa.
  }
}
