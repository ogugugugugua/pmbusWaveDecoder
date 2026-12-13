// All coordinates in source pixels. -1 = no reliable observation.
const Vision = (() => {
  const med = (a) => (a.length ? a.slice().sort((a, b) => a - b)[a.length >> 1] : 0)
  const dist = (a, b) => Math.min(Math.abs(a - b), 360 - Math.abs(a - b))
  function hue(r, g, b) {
    const v = Math.max(r, g, b),
      c = v - Math.min(r, g, b)
    if (c < 18 || c < v * 0.14) return -1000
    return (360 + 60 * (v === r ? (g - b) / c : v === g ? 2 + (b - r) / c : 4 + (r - g) / c)) % 360
  }
  function runs(a, start, end) {
    const out = []
    for (let x = start; x < end; ) {
      const l = x,
        v = a[x++]
      while (x < end && a[x] === v) x++
      if (v >= 0) out.push({ l, r: x, v, w: x - l, x: (x + l) / 2 })
    }
    return out
  }
  function edges(signal, gap) {
    let last
    const out = []
    for (const p of signal.runs) {
      if (last && p.v !== last.v && p.l - last.r <= gap)
        out.push({ x: (last.r + p.l) / 2, v: p.v, gap: p.l - last.r })
      last = p
    }
    return out
  }
  function observe(im, opts = {}) {
    const { data, width, height } = im
    const [x0, y0, x1, y1] = opts.roi || [0, 0, width, height]
    const w = x1 - x0,
      h = y1 - y0,
      hist = new Float64Array(72)
    let light = 0
    const hues = new Int16Array(w * h)
    for (let y = y0, k = 0; y < y1; y++)
      for (let x = x0, i = 4 * (y * width + x0); x < x1; x++, i += 4, k++) {
        const r = data[i],
          g = data[i + 1],
          b = data[i + 2]
        if (r > 205 && g > 205 && b > 205) light++
        const u = data[i + 3] < 64 ? -1000 : hue(r, g, b)
        hues[k] = Math.round(u)
        if (u >= 0) hist[Math.round(u / 5) % 72] += (Math.max(r, g, b) - Math.min(r, g, b)) / 255
      }
    const pins = [...new Set([opts.scl, opts.sda].filter(Number.isFinite))]
    const peaks = pins.slice()
    const ranking = Array.from(hist, (n, i) => [
      i * 5,
      2 * n + hist[(i + 71) % 72] + hist[(i + 1) % 72],
    ]).sort((a, b) => b[1] - a[1])
    for (const [u, count] of ranking)
      if (
        count > Math.max(12, ranking[0][1] * 0.012) &&
        peaks.length < 8 &&
        peaks.every((p) => dist(u, p) > 24)
      )
        peaks.push(u)
    // Reuse a typed work buffer so even an almost solid, saturated photograph
    // cannot create a JS array containing millions of boxed point indices.
    const work = new Uint32Array(w * h)
    function channel(u, limit = Infinity, rails = null) {
      const tol = Math.min(
        opts.tol || 17,
        ...peaks.filter((p) => p !== u).map((p) => Math.max(2, dist(u, p) * 0.53)),
      )
      const rows = new Float64Array(h)
      let count = 0
      for (let k = 0; k < hues.length; k++)
        if (hues[k] >= 0 && dist(hues[k], u) <= tol) {
          const i = ((Math.floor(k / w) + y0) * width + x0 + (k % w)) * 4
          const c = Math.max(data[i], data[i + 1], data[i + 2]) - Math.min(data[i], data[i + 1], data[i + 2])
          const wide =
            k > 0 && k + 1 < hues.length && Math.abs(hues[k - 1] - u) < tol && Math.abs(hues[k + 1] - u) < tol
          const contrast = Math.max(data[i], data[i + 1], data[i + 2])
          const step = 4 * width * Math.max(3, Math.floor(h * 0.009))
          const lum = (n) => Math.max(data[n], data[n + 1], data[n + 2])
          const prominence =
            i >= step && i + step < data.length
              ? Math.min(Math.abs(contrast - lum(i - step)), Math.abs(contrast - lum(i + step)))
              : 0
          rows[Math.floor(k / w)] +=
            (0.1 + prominence / 95) *
            (wide ? 1 : 0.45) *
            Math.min(1, c / 145) *
            (light > w * h * 0.4 ? 1 : Math.pow(contrast / 255, 2))
          if (c > 42) work[count++] = k
        }
      const points = work.subarray(0, count)
      const band = Math.max(1, Math.round(h / 350)),
        scores = []
      for (let y = 0; y < h; y++) {
        let s = rows[y] * 0.2
        for (let j = Math.max(0, y - band); j <= Math.min(h - 1, y + band); j++) s += rows[j]
        scores.push({ y, s })
      }
      scores.sort((a, b) => b.s - a.s)
      let hi = scores[0]?.y || 0,
        lo = scores.find((p) => Math.abs(hi - p.y) >= Math.max(6, h * 0.05))?.y || 0
      if (hi > lo) [hi, lo] = [lo, hi]
      // Menus and decoder bars may have higher row totals than thin waveforms.
      // A real pair of rails is complementary in x and alternates repeatedly.
      const vertical = (top, bottom) => {
        const counts = new Uint16Array(width)
        const mid = (top + bottom) / 2,
          span = Math.max(1, (bottom - top) / 2)
        for (const k of points) if (Math.abs(Math.floor(k / w) - mid) < span / 2) counts[(k % w) + x0]++
        return Array.from(counts, (v) => v / span)
      }
      const support = (top, bottom) => vertical(top, bottom).filter((v) => v > 0.12).length
      if ((light > w * h * 0.4 || support(hi, lo) < 3) && !Number.isFinite(limit)) {
        const candidates = []
        for (const { y, s } of scores) {
          if (candidates.length >= 10 || s < scores[0].s * 0.035) break
          if (candidates.every((p) => Math.abs(p.y - y) > Math.max(5, h * 0.025)))
            candidates.push({ y, a: new Uint8Array(w) })
        }
        for (const k of points)
          for (const p of candidates)
            if (Math.abs(Math.floor(k / w) - p.y) < Math.max(3, h * 0.009)) p.a[k % w] = 1
        let best = 0.08
        for (const l of candidates)
          for (const r of candidates) {
            if (l.y + Math.max(6, h * 0.045) > r.y) continue
            let n = 0,
              m = 0,
              both = 0,
              flip = 0,
              prev = -1
            for (let i = 0; i < w; i++) {
              if (l.a[i] && r.a[i]) {
                both++
                continue
              }
              if (!l.a[i] && !r.a[i]) continue
              const v = l.a[i]
              if (v) n++
              else m++
              if (prev >= 0 && prev !== v) flip++
              prev = v
            }
            let score = ((Math.sqrt(n * m) - both * 0.6) / w) * Math.min(1, flip / 7)
            if (light <= w * h * 0.4 && score > best && support(l.y, r.y) < 3) score = 0
            if (score > best) {
              best = score
              hi = l.y
              lo = r.y
            }
          }
      }
      const forced = opts.levels?.[u] || rails
      if (forced) [hi, lo] = forced.map((y) => y - y0)
      const stroke = vertical(hi, lo),
        strokeCount = stroke.filter((v) => v > 0.18).length
      const rad = Math.max(2, Math.min((lo - hi) * 0.27, Math.max(h * 0.022, (lo - hi) * 0.11)))
      const tops = new Uint16Array(width),
        bots = new Uint16Array(width)
      for (const k of points) {
        const y = Math.floor(k / w),
          x = (k % w) + x0
        if (Math.abs(y - hi) <= rad) tops[x]++
        if (Math.abs(y - lo) <= rad) bots[x]++
      }
      // Wider fallback catches low plateaus lifted by an isolator, without
      // letting graticule labels override a clearly visible primary trace.
      const farT = new Uint16Array(width),
        farB = new Uint16Array(width)
      for (const k of points) {
        const y = Math.floor(k / w),
          x = (k % w) + x0
        if (Math.abs(y - hi) < (lo - hi) * 0.29) farT[x]++
        if (Math.abs(y - lo) < (lo - hi) * 0.29) farB[x]++
      }
      const a = new Int8Array(width).fill(-1)
      let all = 0,
        n = 0,
        m = 0
      for (let x = x0; x < x1; x++) {
        if (!tops[x] && !bots[x]) {
          tops[x] = farT[x]
          bots[x] = farB[x]
        }
        if (light < w * h * 0.4 && !Number.isFinite(limit) && lo - hi > 10) {
          // Chroma subsampling can erase the hue at a narrow pulse. Test vertical
          // contrast along both rails only for pixels of similar or washed-out hue.
          const contrastAt = (y) => {
            let peak = 0
            for (let j = Math.max(0, y - 2); j <= Math.min(h - 1, y + 2); j++) {
              const i = ((j + y0) * width + x) * 4
              const u0 = hues[j * w + x - x0]
              if (
                u0 >= 0 &&
                dist(u0, u) > 36 &&
                Math.max(data[i], data[i + 1], data[i + 2]) - Math.min(data[i], data[i + 1], data[i + 2]) > 70
              )
                continue
              peak = Math.max(peak, (data[i] + data[i + 1] + data[i + 2]) / 3)
            }
            return peak
          }
          const delta = contrastAt(hi) - contrastAt(lo)
          if (Math.abs(delta) > 78 && !(tops[x] && bots[x])) {
            if (delta > 0 && !bots[x]) tops[x] += 2
            if (delta < 0 && !tops[x]) bots[x] += 2
          }
        }
        if (tops[x] > 1.4 * bots[x]) {
          a[x] = 1
          n++
        }
        if (bots[x] > 1.4 * tops[x]) {
          a[x] = 0
          m++
        }
        if (a[x] >= 0) all++
      }
      // Reconstruct narrow pulses from the two rail intensities. A dense
      // screenshot can contain both edge colors in every clock column.
      const rail = (x, y, outward) => {
        let value = 0
        for (let dy = -1; dy <= 2; dy++) {
          let yy = y + outward * dy
          if (yy < 0 || yy >= h) continue
          const i = ((yy + y0) * width + x) * 4
          const r = data[i],
            g = data[i + 1],
            b = data[i + 2],
            mx = Math.max(r, g, b),
            ch = mx - Math.min(r, g, b)
          const hu = hues[yy * w + x - x0]
          const distance = hu < 0 ? 90 : dist(hu, u)
          const similar = Math.max(0, 1 - distance / 55)
          const lum = light > w * h * 0.4 ? 255 - Math.min(r, g, b) : mx
          const v =
            (ch * 0.35 + lum * 0.65) * similar +
            (light < w * h * 0.4 ? Math.max(0, lum - 80) * 0.48 * (1 - similar) : 0)
          value = Math.max(value, v * (dy < 0 ? 0.68 : dy === 0 ? 0.92 : dy === 1 ? 1 : 0.74))
        }
        return value
      }
      if (lo - hi >= 12) {
        const hiVal = new Float32Array(width),
          loVal = new Float32Array(width)
        for (let x = x0; x < x1; x++) {
          hiVal[x] = rail(x, hi, -1)
          loVal[x] = rail(x, lo, 1)
        }
        // Estimate a noise floor from the actual rail, independent of the
        // scope's color or graticule. Require a clear peak.
        const quant = (values, q) => values.slice(x0, x1).sort()[Math.floor(q * (w - 1))]
        const top = quant(hiVal, 0.94),
          bottom = quant(loVal, 0.94)
        const ht = Math.max(30, top * 0.47),
          lt = Math.max(30, bottom * 0.47)
        const options = []
        for (let variant = 0; variant < 3; variant++) {
          const v = new Int8Array(width).fill(-1)
          for (let x = x0; x < x1; x++) {
            const t = hiVal[x] / ht,
              b = loVal[x] / lt
            if (t < 1 && b < 1) continue
            if (variant === 0) v[x] = t > b ? 1 : 0
            if (variant === 1) v[x] = t >= 1 ? 1 : 0
            if (variant === 2) v[x] = b >= 1 ? 0 : 1
          }
          options.push(v)
        }
        const measure = (v) => {
          const e = runs(v, x0, x1)
          const high = e.filter((p) => p.v)
          const gaps = high.slice(1).map((p, i) => p.x - high[i].x)
          const base = med(gaps)
          const good = gaps.filter((g) => g > base * 0.71 && g < base * 1.29).length
          const score = base >= 3 && base <= 24 ? good * (good / Math.max(1, gaps.length)) ** 1.8 : 0
          return { v, score, base }
        }
        const prevScore = measure(a)
        const alt = options.map(measure).sort((p, q) => q.score - p.score)[0]
        if (
          !Number.isFinite(limit) &&
          strokeCount >= alt.score * 0.9 &&
          alt.score > Math.max(5, prevScore.score * 1.14) &&
          top > 60 &&
          bottom > 60
        ) {
          for (let x = x0; x < x1; x++) if (alt.v[x] >= 0) a[x] = alt.v[x]
        }
        if (Number.isFinite(limit) && limit <= 24) {
          for (let x = x0; x < x1; x++)
            if (a[x] < 0) {
              const t = hiVal[x] / ht,
                b = loVal[x] / lt
              if (t > 1.25 * b && t > 0.84) a[x] = 1
              else if (b > 1.25 * t && b > 0.84) a[x] = 0
            }
        }
        n = 0
        m = 0
        for (let x = x0; x < x1; x++) {
          if (a[x] === 1) n++
          if (a[x] === 0) m++
        }
        all = n + m
      }
      // Reject isolated color specks, while preserving very narrow clock pulses.
      const rough = runs(a, x0, x1)
      const lens = rough.map((p) => p.w).sort((a, b) => b - a)
      const span = lens[Math.floor(lens.length * 0.26)] || 0
      const noise = Number.isFinite(limit)
        ? Math.floor(limit * 0.21)
        : span >= 6
          ? Math.min(12, Math.floor(span * 0.26))
          : 0
      for (let i = 1; i < rough.length - 1; i++) {
        const p = rough[i],
          l = rough[i - 1],
          r = rough[i + 1]
        if (p.w <= noise && l.v === r.v && p.v !== l.v && r.l - l.r < Math.max(4, span * 0.55, noise * 2))
          a.fill(l.v, l.r, r.l)
      }
      const hole = Math.max(2, Math.min(55, Math.round(span * 0.39)))
      let prev = -1
      for (let x = x0; x < x1; x++)
        if (a[x] >= 0) {
          if (prev >= 0 && x - prev <= hole + 1 && a[x] === a[prev]) a.fill(a[x], prev, x)
          prev = x
        }
      const rr = runs(a, x0, x1)
      const cn = {
        u,
        hi: hi + y0,
        lo: lo + y0,
        a,
        runs: rr,
        coverage: all / w,
        balance: Math.min(n, m) / Math.max(1, all),
      }
      const rs = edges(cn, Math.max(5, w * 0.025)).filter((p) => p.v)
      const gaps = rs.slice(1).map((p, i) => p.x - rs[i].x)
      const per = med(gaps) || med(rr.map((p) => p.w)) * 2 || w / 16
      const regular = gaps.filter((g) => g > per * 0.7 && g < per * 1.3).length
      const quality =
        Math.min(1, Math.sqrt(((scores[0]?.s || 0) * 7) / w)) *
        cn.coverage *
        (0.5 + Math.min(0.5, cn.balance * 3))
      cn.stroke = stroke
      cn.strokeCount = strokeCount
      cn.period = per
      cn.clock = quality * (1 + Math.log2(1 + regular)) * (0.45 + (0.55 * regular) / Math.max(1, gaps.length))
      if (strokeCount < 3 && gaps.length > 4) cn.clock *= 0.45
      cn.signal = quality * (rr.length >= 2 ? 1 : 0.25)
      return cn
    }
    const list = peaks.map((u) => channel(u)).sort((a, b) => b.clock - a.clock)
    const scl = list.find((p) => (opts.scl == null ? p.u !== opts.sda : p.u === opts.scl))
    if (!scl) return { list }
    let per = opts.period || scl.period
    let gap = Math.max(3, 0.47 * per)

    const candidates = list.filter((p) => p !== scl)
    for (const c of candidates) {
      const e = edges(c, gap)
      const duringLow = e.filter((t) => scl.a[Math.floor(t.x)] === 0).length
      const twin =
        dist(c.u, scl.u) < 44 &&
        Math.abs(c.hi - scl.hi) + Math.abs(c.lo - scl.lo) < Math.max(4, (scl.lo - scl.hi) * 0.14)
      c.rank =
        (twin ? 0.16 : 1) *
        (c.strokeCount > w * 0.4 ? 0.25 : 1) *
        c.signal *
        (1 + (0.9 * duringLow) / Math.max(2, e.length))
    }
    let sda = candidates.sort((a, b) => b.rank - a.rank).find((p) => opts.sda == null || p.u === opts.sda)
    if (!sda) return { list, scl }
    sda = channel(sda.u, per, [sda.hi, sda.lo])
    // At identical rail heights an opaque foreground trace can hide the back
    // trace. Only interpolate on the less visible channel and tag the assumption.
    const separation = Math.abs(scl.hi - sda.hi) + Math.abs(scl.lo - sda.lo)
    const overlap = separation < Math.max(4, (scl.lo - scl.hi) * 0.08)
    // If two different colors share both rails, the foreground line can
    // break the clock into specks. Estimate a half-period from long vertical
    // strokes. Permit a missing edge only if it coincides with an SDA edge.
    let verticalFit = false
    if (overlap && !opts.period && opts.recover !== false && scl.strokeCount < 0.25 * w) {
      const xs = []
      for (let x = x0; x < x1; ) {
        const left = x++
        if (scl.stroke[left] < 0.29) continue
        while (x < x1 && scl.stroke[x] >= 0.29) x++
        xs.push((x + left) / 2)
      }
      const gaps = xs.slice(1).map((x, i) => x - xs[i]),
        half = med(gaps)
      if (xs.length >= 10 && half >= 5 && Math.abs(per - 2 * half) > half * 0.6) {
        const transitions = edges(sda, half * 0.6)
        const start = transitions.find((e) => !e.v && e.x < xs[0] && e.x > xs[0] - half * 1.8)
        const boundaries = [xs[0]]
        for (let j = 1; j < xs.length; j++) {
          if (
            Math.abs(gaps[j - 1] - half * 2) < 0.3 * half &&
            transitions.some((e) => Math.abs(e.x - (xs[j] - half)) < half * 0.36)
          )
            boundaries.push(xs[j] - half)
          if (Math.abs(xs[j] - boundaries.at(-1) - half) > 0.3 * half) break
          boundaries.push(xs[j])
        }
        if (start && boundaries.length >= xs.length * 0.94 && boundaries.length >= 11) {
          const end = Math.min(x1, Math.round(boundaries.at(-1) + half * 1.7))
          let last = Math.max(x0, Math.floor(start.x - half * 1.5)),
            state = 1
          scl.a.fill(-1)
          for (const edge of [...boundaries, end]) {
            scl.a.fill(state, last, Math.round(edge))
            last = Math.round(edge)
            state = 1 - state
          }
          scl.runs = runs(scl.a, x0, x1)
          per = 2 * half
          gap = 0.47 * per
          verticalFit = true
        }
      }
    }
    let inferred = 0
    if (overlap && !verticalFit && opts.recover !== false) {
      const [back, front] = scl.coverage < sda.coverage ? [scl, sda] : [sda, scl]
      if (front.coverage > 0.78 && back.coverage > 0.18 && front.coverage - back.coverage > 0.11) {
        for (let x = x0; x < x1; x++)
          if (back.a[x] === -1 && front.a[x] >= 0) {
            const prev = back.a[x - 1]
            if (prev === front.a[x] || back.a[x + 1] === front.a[x] || front.a[x - 1] === front.a[x]) {
              back.a[x] = front.a[x]
              inferred++
            }
          }
        for (let x = x0 + 1; x < x1 - 1; x++)
          if (back.a[x] === -1 && back.a[x - 1] === back.a[x + 1]) back.a[x] = back.a[x - 1]
        back.runs = runs(back.a, x0, x1)
      }
    }
    // Join fragments of one rail only across a short unobserved gap.
    for (let i = 1; i < scl.runs.length; i++) {
      const a = scl.runs[i - 1],
        b = scl.runs[i]
      if (a.v === b.v && b.l - a.r <= per * 0.34) scl.a.fill(a.v, a.r, b.l)
    }
    scl.runs = runs(scl.a, x0, x1)
    const clockEdges = edges(scl, gap)
    const dataEdges = edges(sda, gap)
    const events = [],
      pulses = [],
      rejectedEdges = []
    const autoRegion = !overlap && !opts.period && !opts.roi
    const hasStroke = (ch, x) =>
      ch.stroke.slice(Math.max(0, Math.floor(x) - 2), Math.ceil(x) + 3).some((n) => n > 0.14)
    const trailingMarker = (e) => {
      const r = sda.runs.at(-1)
      return (
        autoRegion &&
        r &&
        r.v === e.v &&
        Math.abs(r.l - e.x) < 2 &&
        r.w < per * 0.17 &&
        r.r < x1 - 2 &&
        !hasStroke(sda, e.x)
      )
    }
    for (const high of scl.runs.filter((p) => p.v)) {
      if (high.w < Math.max(1, per * 0.07) && !opts.period) continue
      const margin = Math.min(high.w * 0.24, per * 0.115)
      const es = dataEdges.filter(
        (t) =>
          t.x > high.l + margin &&
          t.x < high.r - margin &&
          t.x + t.gap * 0.5 < high.r &&
          !opts.marks?.some((m) => m.kind === 'ignore' && Math.abs(t.x - m.x) < per * 0.42),
      )
      if (es.length) {
        const keep = es.filter((t) => !trailingMarker(t))
        if (keep.length < es.length) rejectedEdges.push(es.at(-1).x)
        for (const t of keep)
          events.push({ x: t.x, kind: t.v ? 'STOP' : 'START', weak: t.gap > per * 0.22 || keep.length > 1 })
        if (keep.length) continue
      }
      const near = clockEdges.some((e) => e.v && Math.abs(e.x - high.l) < gap)
      const fall = clockEdges.some((e) => !e.v && Math.abs(e.x - high.r) < gap)
      if ((near || fall || opts.period) && high.w <= per * 1.45)
        pulses.push({ ...high, partial: !near || !fall })
    }
    // A key legend or side panel may appear as clock pulses long after SDA
    // vanishes. Only discard isolated marginal groups. Retain full evidence
    // in cropped/manual mode and expose a review location in automatic mode.
    if (autoRegion && pulses.length >= 8) {
      const left = sda.runs[0]?.l ?? x0,
        right = sda.runs.at(-1)?.r ?? x1
      for (let i = pulses.length - 1; i >= 0; i--) {
        const p = pulses[i],
          l = pulses[i - 1],
          r = pulses[i + 1]
        const isolated = (!l || p.x - l.x > 1.75 * per) && (!r || r.x - p.x > 1.75 * per)
        const outside = p.x < left - 2 * per || p.x > right + 2 * per
        const narrow =
          isolated &&
          p.w < per * 0.2 &&
          !scl.stroke.slice(Math.max(0, p.l - 2), p.r + 3).some((n) => n > 0.32)
        if (narrow || (outside && !hasStroke(scl, p.l) && !hasStroke(scl, p.r))) {
          rejectedEdges.push(p.x)
          pulses.splice(i, 1)
        }
      }
    }
    if (opts.marks)
      for (const t of opts.marks) {
        for (let i = events.length - 1; i >= 0; i--)
          if (Math.abs(events[i].x - t.x) < per * 0.42) events.splice(i, 1)
        if (t.kind !== 'ignore') events.push({ ...t })
      }
    if (opts.period && opts.origin != null) {
      const first = opts.origin + Math.ceil((x0 - opts.origin) / per) * per
      const set = []
      for (let x = first; x < x1; x += per) {
        const start = events.find((t) => t.kind === 'START')
        const stop = events.findLast((t) => t.kind === 'STOP')
        if (start && x < start.x && opts.origin > start.x) continue
        if (stop && x > stop.x && opts.origin < stop.x) continue
        if (events.some((t) => Math.abs(t.x - x) < per * 0.52)) continue
        const p = pulses.find((p) => Math.abs(p.x - x) < per * 0.38)
        set.push(opts.snap && p ? p : { l: x - per * 0.21, r: x + per * 0.21, w: per * 0.42, x, fixed: true })
      }
      if (!opts.snap) pulses.splice(0, pulses.length, ...set)
      else if (!pulses.length) pulses.push(...set)
    }
    events.sort((a, b) => a.x - b.x)
    let started = false
    for (const t of events) {
      if (t.kind === 'START' && started) t.kind = 'Sr'
      started = t.kind !== 'STOP'
    }
    const bits = []
    for (const p of pulses) {
      if (events.some((e) => e.x >= p.l && e.x <= p.r)) continue
      const k = Math.round(p.x * 10),
        x = opts.shifts?.[k] ?? p.x
      let n = 0,
        m = 0
      for (
        let i = Math.max(x0, Math.floor(x - p.w * 0.27));
        i < Math.min(x1, Math.ceil(x + p.w * 0.27));
        i++
      ) {
        if (sda.a[i] === 1) n++
        if (sda.a[i] === 0) m++
      }
      const raw = n > m * 2 ? 1 : m > n * 2 ? 0 : -1
      const v = opts.edits?.[k] ?? raw
      bits.push({ ...p, x, k, v, raw, edited: v !== raw, stretch: false })
    }
    const lows = scl.runs.filter((p) => !p.v && p.w > per * 0.12)
    const typical = med(lows.map((p) => p.w)) || per * 0.5
    for (const p of bits) {
      const low = lows.find((l) => p.l >= l.r && p.l - l.r < gap)
      if (low && low.w > typical * 1.7 && low.w > per * 0.8) p.stretch = low.w
    }
    return {
      list,
      scl,
      sda,
      events,
      bits,
      per,
      x0,
      x1,
      inferred,
      overlap,
      verticalFit,
      clockEdges,
      dataEdges,
      rejectedEdges,
    }
  }
  return { observe, hue, dist, med }
})()
if (typeof module !== 'undefined') module.exports = Vision
