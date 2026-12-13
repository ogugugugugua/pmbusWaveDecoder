const Bus = (() => {
  const hex = (v) => (v == null || v < 0 ? '??' : v.toString(16).toUpperCase().padStart(2, '0'))
  const fmt = (v) => '0x' + hex(v)
  const forms = {
    'Send Byte': 0,
    'Receive Byte': 1,
    'Write Byte': 1,
    'Read Byte': 1,
    'Write Word': 2,
    'Read Word': 2,
    'Block Write': -1,
    'Block Read': -1,
  }
  function crc(bytes) {
    let c = 0
    for (const v of bytes) {
      if (v == null || v < 0) return null
      c ^= v
      for (let j = 0; j < 8; j++) c = ((c << 1) ^ (c & 128 ? 7 : 0)) & 255
    }
    return c
  }
  function byte(bits) {
    if (bits.length < 8 || bits.slice(0, 8).some((p) => p.v < 0)) return null
    return bits.slice(0, 8).reduce((n, b) => n * 2 + b.v, 0)
  }
  function nearest(a, x) {
    return a.reduce((best, p, i) => (best < 0 || Math.abs(p.x - x) < Math.abs(a[best].x - x) ? i : best), -1)
  }
  function alignments(bits, anchor, prior = []) {
    const idx = anchor ? nearest(bits, anchor.x) : -1
    const align = idx < 0 ? null : (idx - (anchor.bit ?? 0) + 9) % 9
    const out = [],
      hits = search(bits, prior)
    for (let skip = 0; skip < 9; skip++) {
      let score = 0
      const words = []
      for (let j = skip; j + 7 < bits.length; j += 9) {
        const group = bits.slice(j, j + 9)
        const v = byte(group),
          ack = group[8]?.v
        words.push({ bits: group, v, ack, x: group[0].x })
        score += (ack === 0 ? 2 : ack === 1 ? -0.5 : 0) + (v == null ? 0 : 0.3)
      }
      const match = hits.find((p) => p.pos % 9 === skip)
      if (match) score += match.score * 5
      if (align === skip) score += 1e4
      out.push({ skip, words, score, anchor: align === skip })
    }
    return out.sort((a, b) => b.score - a.score)
  }
  function search(bits, prior) {
    if (!prior?.length) return []
    const target = prior.flatMap((n) => Array.from({ length: 8 }, (_, i) => (n >> (7 - i)) & 1))
    const out = []
    for (let j = 0; j + prior.length * 9 - 1 <= bits.length; j++) {
      let same = 0,
        miss = [],
        unknown = 0
      target.forEach((v, i) => {
        const p = bits[j + i + Math.floor(i / 8)]
        if (p.v < 0) unknown++
        else if (p.v !== v) miss.push(p.x)
        else same++
      })
      out.push({ pos: j, x: bits[j].x, score: (same - miss.length) / target.length, unknown, miss })
    }
    return out.sort((a, b) => b.score - a.score)
  }
  function analyze(obs, opt = {}) {
    const { events = [], bits = [] } = obs
    const transactions = [],
      marks = [...events],
      issues = [],
      tokens = [],
      matches = []
    const byX = (a, b) => a.x - b.x
    const warn = (x, msg, severity = 'warn') => issues.push({ x, msg, severity })
    let txn
    function newTxn(start) {
      txn = { start, segments: [], words: [], bits: [], complete: false }
      transactions.push(txn)
    }
    let open
    const seq = [...events, ...bits].sort(byX)
    for (const t of seq) {
      if (t.kind === 'STOP') {
        if (txn) txn.stop = t
        else warn(t.x, '只看到 STOP 候选，缺少前序波形。')
        txn = open = null
      } else if (t.kind) {
        if (!txn || t.kind === 'START') newTxn(t)
        open = { start: t, bits: [] }
        txn.segments.push(open)
      } else {
        if (!txn) newTxn(null)
        if (!open) {
          open = { bits: [] }
          txn.segments.push(open)
        }
        open.bits.push(t)
        txn.bits.push(t)
      }
    }
    for (const e of events) {
      tokens.push(e)
      if (e.weak) warn(e.x, e.kind + ' 边沿附近有遮挡或多次跳变，请核实。')
    }
    for (const [ti, t] of transactions.entries()) {
      const at = t.start?.x ?? t.bits[0]?.x ?? 0
      const type = opt.type || 'Auto',
        pec = opt.pec || 'on'
      t.pecRequired = pec === 'on'
      const status = (x, msg, lvl) => {
        warn(x, msg, lvl)
        if (lvl === 'error') t.error = true
      }
      let intact = !!t.start && !!t.stop
      let addr,
        read = false,
        head = 0
      for (const [si, s] of t.segments.entries()) {
        const sb = s.bits
        const end = t.segments[si + 1]?.start || t.stop
        const manual =
          opt.anchor && sb.length && opt.anchor.x >= sb[0].l && opt.anchor.x <= sb.at(-1).r
            ? opt.anchor
            : null
        const a = alignments(sb, manual, opt.prior)
        if (opt.prior?.length) matches.push(...search(sb, opt.prior).slice(0, 5))
        if (!s.start) {
          if (opt.addr != null && !manual && !opt.prior?.length) {
            for (const choice of a)
              if (choice.words.some((w) => w.v != null && w.v >> 1 === opt.addr)) choice.score += 2.5
            a.sort((l, r) => r.score - l.score)
          }
          t.partial = true
          s.options = a
          if (end && !manual && !opt.prior?.length)
            a.sort((l, r) => Number(r.skip === sb.length % 9) - Number(l.skip === sb.length % 9))
        }
        let chosen = a.find((p) => p.anchor) || a.find((p) => p.skip === (s.start ? 0 : opt.offset)) || a[0]
        s.skip = chosen.skip
        s.words = chosen.words
        for (let j = 0; j < sb.length; j++) {
          const b = sb[j]
          b.index = (j - s.skip + 9) % 9
          b.speculative = !s.start && !chosen.anchor
          b.tx = ti
          if (b.index === 8)
            marks.push({ x: b.x, kind: b.v === 0 ? 'ACK' : b.v === 1 ? 'NACK' : 'ACK?', weak: b.speculative })
        }
        if (!s.start)
          status(
            sb[0].x,
            '左侧缺少 START，字节边界' + (chosen.anchor ? '已按锚点对齐。' : '为候选，仍需确认。'),
          )
        if (!sb.length) {
          intact = false
          status(s.start.x, '起始条件之后没有可见时钟。')
          continue
        }
        const remain = (sb.length - s.skip + 9) % 9
        if (remain || !s.words.length || s.skip) {
          intact = false
          if (s.start && end && remain === 8) {
            status(
              end.x,
              '应答位与 ' + end.kind + ' 候选冲突，第 9 拍可能有 SDA 跳变，ACK/NACK 待确认。',
              'error',
            )
            marks.push({ x: end.x, kind: 'ACK?', weak: true })
          } else if (remain || !s.words.length)
            status(
              sb.at(-1).x,
              '字节不完整，末段可见 ' + (remain || sb.length) + ' 位。',
              s.start && end ? 'error' : 'warn',
            )
        }
        for (const [i, w] of s.words.entries()) {
          w.kind = '字节'
          w.tx = ti
          w.speculative = !s.start
          if (s.start && i === 0) {
            if (si && (read || si > 1 || t.words.length !== 2 || t.words[1]?.kind !== 'CMD')) {
              intact = false
              status(w.x, '重复起始前的字节数或方向与标准读事务不符，请检查是否为其他事务。', 'error')
            }
            w.kind = 'ADDR'
            if (w.v != null) {
              const a7 = w.v >> 1
              w.label = fmt(a7) + (w.v & 1 ? ' R' : ' W')
              if (addr != null && addr !== a7) status(w.x, '重复起始前后的地址不一致。', 'error')
              if (opt.addr != null && a7 !== opt.addr)
                status(w.x, '地址 ' + fmt(a7) + ' 与设定 ' + fmt(opt.addr) + ' 不一致。', 'error')
              addr = a7
              read = !!(w.v & 1)
              if (si && !read) {
                intact = false
                status(w.x, '重复起始后未见读方向，请核对事务。', 'error')
              }
            } else {
              intact = false
              addr = undefined
              read = false
              status(w.x, '地址或读写方向不确定。')
            }
            head = t.words.length + 1
          } else if (s.start && i === 1 && !read && addr != null) {
            w.kind = 'CMD'
            head = t.words.length + 1
          } else if (s.start && addr != null) {
            w.kind = 'DATA'
            w.rx = read
          }
          if (manual && w.bits.includes(sb[nearest(sb, manual.x)]) && manual.role) {
            w.kind = manual.role
            w.manual = true
          }
          t.words.push(w)
        }
        // Only suggest roles adjacent to a known field in a clipped segment.
        // This never supplies missing bits, ACKs or a CRC input.
        if (!s.start && manual?.role && type !== 'Auto') {
          const j = s.words.findIndex((w) => w.manual)
          const set = (i, kind) => {
            const w = s.words[i]
            if (w && !w.manual && w.kind === '字节') w.kind = kind
          }
          const body = (at) => {
            let len = forms[type]
            if (len < 0) {
              set(at, 'COUNT')
              len = s.words[at]?.v
              if (!len || len > 32) return
              at++
            }
            for (let i = 0; i < len; i++)
              set(at + i, type.endsWith('Word') ? (i ? 'DATA H' : 'DATA L') : 'DATA')
            if (pec === 'on') set(at + len, 'PEC')
          }
          if (j >= 0) {
            const isWrite = type.includes('Write') || type === 'Send Byte'
            if (manual.role === 'CMD') {
              set(j - 1, 'ADDR')
              if (isWrite) body(j + 1)
            } else if (manual.role === 'ADDR' && s.words[j].v != null) {
              if (s.words[j].v & 1) {
                if (!isWrite) body(j + 1)
              } else {
                set(j + 1, 'CMD')
                if (isWrite) body(j + 2)
              }
            } else if (manual.role === 'PEC' && forms[type] >= 0) {
              const start = j - forms[type]
              body(start)
              if (isWrite) set(start - 1, 'CMD')
              set(start - (isWrite ? 2 : 1), 'ADDR')
            }
          }
        }
      }
      const words = t.words,
        last = words.at(-1)
      t.addr = addr
      t.read = read
      t.complete = intact
      if (!t.stop) status(t.bits.at(-1)?.x ?? at, '右侧没有可确认的 STOP，事务结束和 PEC 暂不判定。')
      if (!last) continue
      const dir = read ? 'Read' : 'Write'
      const tail = words.slice(head),
        n = tail.length
      // A slave can reject a bad PEC itself. Check that byte even when
      // its ninth clock is high, provided the expected length is known.
      const configuredLength = forms[type] === -1 ? (tail[0]?.v ?? -2) + 1 : forms[type]
      const completePec =
        type !== 'Auto' && pec !== 'off' && !read && configuredLength >= 0 && n === configuredLength + 1
      const rejected = words.some((w) => !w.rx && w.ack === 1 && !(w === last && completePec))
      const expected = crc(words.slice(0, -1).map((w) => w.v))
      const validCRC = expected != null && expected === last.v
      if (read && t.segments.at(-1).words.length === 1 && !rejected && intact)
        status(last.x, '读地址之后没有返回数据。', 'error')
      t.type = type === 'Auto' ? '未定' : type
      if (type !== 'Auto' && !intact && !t.partial && !rejected && head && addr != null) {
        const block = forms[type] === -1
        if (block && tail[0]) tail[0].kind = 'COUNT'
        else if (type.endsWith('Word'))
          tail.slice(0, 2).forEach((w, i) => {
            if (w.kind === 'DATA') w.kind = i ? 'DATA H' : 'DATA L'
          })
      }
      if (intact && !rejected && addr != null && !t.partial) {
        const receive = read && t.segments.length === 1
        if (!read && head < 2) status(last.x, '写地址之后未见命令字节。', 'error')
        if (type !== 'Auto') {
          if ((type.includes('Read') || type === 'Receive Byte') !== read)
            status(at, '读写方向与预期的 ' + type + ' 不符。', 'error')
          if (read && receive !== (type === 'Receive Byte'))
            status(
              at,
              receive ? '未见命令及重复起始，可能为 Receive Byte。' : 'Receive Byte 不应包含命令阶段。',
              'error',
            )
        }
        let need = forms[type],
          block = need === -1
        if (type === 'Auto') {
          const size = n - (pec === 'on' || (pec === 'auto' && validCRC && n > 0) ? 1 : 0)
          if (receive) {
            need = 1
            t.type = 'Receive Byte'
          } else if (size === 0 && !read && head >= 2) {
            need = 0
            t.type = 'Send Byte'
          } else if (size === 1 || size === 2) {
            if (size === 2 && tail[0]?.v === 1)
              status(tail[0].x, '也可能是计数为 1 的 Block 事务，请核对帧型。')
            need = size
            t.type = dir + (size === 1 ? ' Byte' : ' Word')
          } else if (size > 2 && tail[0]?.v === size - 1) {
            block = true
            t.type = 'Block ' + dir
          } else if (pec === 'on' && n === 0 && head >= 2) {
            need = 0
            t.type = 'Send Byte'
          } else if (n > 0) status(last.x, '长度无法唯一匹配，建议指定帧类型。')
          t.inferred = true
        }
        if (block) {
          if (tail[0]) tail[0].kind = 'COUNT'
          need = tail[0]?.v == null ? null : tail[0].v + 1
          if (need === 1 || need > 33) status(tail[0].x, 'Block 长度超出 1–32 字节，请核对器件。', 'error')
          if (need == null) status(at, '缺少有效的 Block 长度。', tail.length ? 'warn' : 'error')
        }
        if (need != null) {
          const extra = n - need
          if (extra < 0)
            status(
              last.x,
              '长度不足，数据区还需至少 ' + -extra + ' 字节。' + (pec === 'on' ? '末尾还应有 PEC。' : ''),
              'error',
            )
          if (extra === 0 && pec === 'on')
            status(
              last.x,
              type === 'Auto'
                ? '推测未见 PEC，请确认帧类型及设备设置。'
                : '当前设置要求 PEC，未见 PEC 字节。',
              type === 'Auto' ? 'warn' : 'error',
            )
          if (extra > 1 || (extra > 0 && pec === 'off'))
            status(last.x, '出现额外字节，请检查长度与 PEC 设置。', 'error')
          if (extra === 1 && pec !== 'off') {
            last.kind = 'PEC'
            t.pec = { expected, actual: last.v }
            if (expected == null || last.v == null) status(last.x, '存在未知位，PEC 无法验证。')
            else if (!validCRC)
              status(
                last.x,
                'PEC 不匹配，计算值 ' +
                  fmt(expected) +
                  '，图中为 ' +
                  fmt(last.v) +
                  (type === 'Auto' ? '。帧型为推测，请核对长度和 PEC 设置。' : '。'),
                type === 'Auto' ? 'warn' : 'error',
              )
            else status(last.x, 'PEC 校验通过，CRC-8 = ' + fmt(expected) + '。', 'ok')
          }
        }
        if (t.type.includes('Word'))
          tail.slice(0, 2).forEach((w, i) => {
            if (w.kind === 'DATA') w.kind = i ? 'DATA H' : 'DATA L'
          })
      }
      for (const w of words) {
        const x = w.bits[8]?.x ?? w.bits.at(-1).x
        w.label ??= fmt(w.v)
        if (w.v == null || w.ack < 0) status(x, '存在未知位 X，请放大或手动校准。')
        if (w.ack === 1) {
          if (w.speculative) status(x, '局部 NACK 候选，无法仅凭此处确定应答方。')
          else if (w.rx && w === last && t.stop && intact && !t.error) {
            w.normal = true
            status(x, '读末尾主机 NACK，正常结束。', 'ok')
          } else if (w.rx && w === last) status(x, '读末尾 NACK，需结合帧长和 STOP 确认。')
          else status(x, w.kind + ' 阶段 ' + (w.rx ? '主机提前 NACK' : '未见从机 ACK') + '。', 'error')
        } else if (w.rx && w === last && t.stop && w.ack === 0)
          status(x, '读末尾仍为 ACK，请核对主机的结束操作。', 'error')
        tokens.push(w)
      }
    }
    if (bits.some((b) => b.fixed))
      warn(bits.find((b) => b.fixed).x, '正在使用固定周期采样，需检查时钟延展或暂停造成的错位。', 'info')
    if (obs.rejectedEdges?.length)
      warn(
        obs.rejectedEdges[0],
        '已排除 ' + obs.rejectedEdges.length + ' 处疑似菜单或孤立标记。可框选波形区重新核对。',
        'info',
      )
    if (obs.verticalFit) warn(bits[0]?.x ?? 0, '重叠区域按垂直边沿间距重建时钟，需核对被遮挡的脉冲。')
    if (obs.overlap)
      warn(
        bits[0]?.x ?? 0,
        obs.inferred
          ? '两条轨迹共用电平高度，部分被遮挡的列按同电平推测，请核对原图。'
          : '两条轨迹高度重叠，需检查遮挡。',
      )
    const stretches = bits.filter((b) => b.stretch)
    if (stretches.length)
      warn(
        stretches[0].x,
        '发现 ' + stretches.length + ' 处较长 SCL 低电平。可能是低时钟延展或主机暂停。',
        'info',
      )
    if (opt.time > 0 && opt.speed > 0 && obs.per > 0) {
      const khz = 1e6 / (opt.time * obs.per)
      if (Math.abs(khz / opt.speed - 1) > 0.15)
        warn(
          bits[0]?.x ?? 0,
          '估测频率 ' + khz.toFixed(1) + ' kHz 与标称速率相差超过 15%，请检查时间标定及延展。',
          'info',
        )
    }
    if (!bits.length) warn(0, '未找到可采样时钟。可框选、指定颜色或手动拉尺。')
    else if (obs.per < 6 || bits.some((b) => b.v < 0))
      warn(bits.find((b) => b.v < 0)?.x ?? bits[0].x, '分辨率或通道覆盖不足，建议复核采样点。')
    return {
      transactions,
      tokens: tokens.sort(byX),
      marks: marks.sort(byX),
      issues,
      matches: matches.sort((a, b) => b.score - a.score).slice(0, 5),
    }
  }
  return { analyze, crc, hex, fmt, forms, search, alignments, nearest, byte }
})()
if (typeof module !== 'undefined') module.exports = Bus
