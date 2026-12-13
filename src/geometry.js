// Project a rectangle back onto the original photographed graticule.
// No user image is written or sent to another process.
const Geometry = (() => {
  function check(q, w, h) {
    if (
      !Array.isArray(q) ||
      q.length !== 4 ||
      !q.every(
        (p) =>
          Array.isArray(p) &&
          p.length === 2 &&
          p.every(Number.isFinite) &&
          p[0] >= 0 &&
          p[0] <= w &&
          p[1] >= 0 &&
          p[1] <= h,
      )
    )
      return false
    return q.every(([x, y], i) => {
      const [u, v] = q[(i + 1) % 4],
        [s, t] = q[(i + 2) % 4]
      return (u - x) * (t - y) - (v - y) * (s - x) > 64
    })
  }
  function rectify(im, q) {
    if (!check(q, im.width, im.height)) throw Error('按左上、右上、右下、左下依次选取四个角，避免交叉。')
    const [a, b, c, d] = q,
      dist = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1])
    const width = Math.round((dist(a, b) + dist(c, d)) / 2),
      height = Math.round((dist(a, d) + dist(b, c)) / 2)
    if (width < 10 || height < 10 || Math.max(width, height) > 32767 || width * height > 32000000)
      throw Error('校正区域大小不合适')
    const dx = b[0] - c[0],
      ex = d[0] - c[0],
      dy = b[1] - c[1],
      ey = d[1] - c[1]
    const fx = a[0] - b[0] + c[0] - d[0],
      fy = a[1] - b[1] + c[1] - d[1]
    const det = dx * ey - dy * ex,
      g = (fx * ey - fy * ex) / det,
      j = (dx * fy - dy * fx) / det
    const coeff = (i) => [b[i] - a[i] + g * b[i], d[i] - a[i] + j * d[i], a[i]]
    const [ax, bx, cx] = coeff(0),
      [ay, by, cy] = coeff(1)
    const data = new Uint8ClampedArray(width * height * 4),
      src = im.data
    for (let y = 0, k = 0; y < height; y++) {
      const v = (y + 0.5) / height
      for (let x = 0; x < width; x++, k += 4) {
        const u = (x + 0.5) / width,
          z = 1 + g * u + j * v
        const xx = Math.max(0, Math.min(im.width - 1.001, (ax * u + bx * v + cx) / z - 0.5))
        const yy = Math.max(0, Math.min(im.height - 1.001, (ay * u + by * v + cy) / z - 0.5))
        const i = Math.floor(xx),
          l = Math.floor(yy),
          p = (l * im.width + i) * 4,
          r = p + im.width * 4
        const s = xx - i,
          t = yy - l
        for (let n = 0; n < 4; n++)
          data[k + n] =
            (src[p + n] * (1 - s) + src[p + n + 4] * s) * (1 - t) +
            (src[r + n] * (1 - s) + src[r + n + 4] * s) * t
      }
    }
    return { width, height, data }
  }
  // Start with a contrast-based estimate for a dark screen on a bright bezel.
  // The user can replace any corner, or draw a different quadrilateral.
  function suggest(im) {
    const w = im.width,
      h = im.height,
      s = Math.max(1, Math.floor(Math.min(w, h) / 340))
    const dark = (x, y) => {
      const i = (w * y + x) * 4
      return im.data[i] + im.data[i + 1] + im.data[i + 2] < 340
    }
    const rows = []
    for (let y = s; y < h - s; y += s) {
      let left = -1,
        right = -1,
        best = [0, 0]
      for (let x = s; x < w - s; x += s) {
        if (dark(x, y)) {
          if (left < 0 || x - right > w * 0.038) left = x
          right = x
          if (right - left > best[1] - best[0]) best = [left, right]
        }
      }
      if (best[1] - best[0] > 0.36 * w) rows.push([y, ...best])
    }
    if (rows.length < 16) return null
    const k = Math.max(3, Math.floor(rows.length * 0.07))
    const sample = (part) =>
      [0, 1, 2].map((i) => part.map((p) => p[i]).sort((a, b) => a - b)[part.length >> 1])
    const [y0, x0, x1] = sample(rows.slice(0, k)),
      [y1, x3, x2] = sample(rows.slice(-k))
    const q = [
      [x0, y0],
      [x1, y0],
      [x2, y1],
      [x3, y1],
    ]
    return check(q, w, h) ? q : null
  }
  return { check, rectify, suggest }
})()
if (typeof module !== 'undefined') module.exports = Geometry
