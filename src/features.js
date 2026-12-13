const Features = (() => {
  const hex = (n) => '0x' + n.toString(16).toUpperCase().padStart(2, '0')
  const signed = (n, w) => (n >= 2 ** (w - 1) ? n - 2 ** w : n)
  const table = {
    0x00: ['PAGE', 'raw', '', 1],
    0x01: ['OPERATION', 'raw', '', 1],
    0x02: ['ON_OFF_CONFIG', 'raw', '', 1],
    0x03: ['CLEAR_FAULTS', 'raw', '', 0],
    0x04: ['PHASE', 'raw', '', 1],
    0x20: ['VOUT_MODE', 'mode', '', 1],
    0x21: ['VOUT_COMMAND', 'vout', 'V', 2],
    0x22: ['VOUT_TRIM', 'voutSigned', 'V', 2],
    0x23: ['VOUT_CAL_OFFSET', 'voutSigned', 'V', 2],
    0x24: ['VOUT_MAX', 'vout', 'V', 2],
    0x25: ['VOUT_MARGIN_HIGH', 'vout', 'V', 2],
    0x26: ['VOUT_MARGIN_LOW', 'vout', 'V', 2],
    0x40: ['VOUT_OV_FAULT_LIMIT', 'vout', 'V', 2],
    0x44: ['VOUT_UV_FAULT_LIMIT', 'vout', 'V', 2],
    0x78: ['STATUS_BYTE', 'status', '', 1],
    0x79: ['STATUS_WORD', 'status', '', 2],
    0x7a: ['STATUS_VOUT', 'raw', '', 1],
    0x7b: ['STATUS_IOUT', 'raw', '', 1],
    0x7c: ['STATUS_INPUT', 'raw', '', 1],
    0x7d: ['STATUS_TEMPERATURE', 'raw', '', 1],
    0x7e: ['STATUS_CML', 'raw', '', 1],
    0x88: ['READ_VIN', 'linear11', 'V', 2],
    0x89: ['READ_IIN', 'linear11', 'A', 2],
    0x8b: ['READ_VOUT', 'vout', 'V', 2],
    0x8c: ['READ_IOUT', 'linear11', 'A', 2],
    0x8d: ['READ_TEMPERATURE_1', 'linear11', '°C', 2],
    0x8e: ['READ_TEMPERATURE_2', 'linear11', '°C', 2],
    0x8f: ['READ_TEMPERATURE_3', 'linear11', '°C', 2],
    0x96: ['READ_POUT', 'linear11', 'W', 2],
    0x97: ['READ_PIN', 'linear11', 'W', 2],
    0x98: ['PMBUS_REVISION', 'raw', '', 1],
    0x99: ['MFR_ID', 'text'],
    0x9a: ['MFR_MODEL', 'text'],
    0x9b: ['MFR_REVISION', 'text'],
    0x9c: ['MFR_LOCATION', 'text'],
    0x9d: ['MFR_DATE', 'text'],
    0x9e: ['MFR_SERIAL', 'text'],
  }
  const flags = [
    'NONE_OF_THE_ABOVE',
    'CML',
    'TEMPERATURE',
    'VIN_UV_FAULT',
    'IOUT_OC_FAULT',
    'VOUT_OV_FAULT',
    'OFF',
    'BUSY',
    'UNKNOWN',
    'OTHER',
    'FANS',
    'POWER_GOOD#',
    'MFR_SPECIFIC',
    'INPUT',
    'IOUT/POUT',
    'VOUT',
  ]
  const formats = [
    'raw',
    'text',
    'linear11',
    'linear16',
    'direct',
    'vid',
    'status',
    'mode',
    'vout',
    'voutSigned',
  ]
  function validateMap(map) {
    if (!map || typeof map !== 'object' || Array.isArray(map) || Object.keys(map).length > 256)
      throw Error('命令表应为 JSON 对象')
    for (const [key, d] of Object.entries(map)) {
      const ok =
        /^0x[0-9A-F]{2}$/.test(key) &&
        d &&
        typeof d.name === 'string' &&
        d.name.length <= 80 &&
        formats.includes(d.format) &&
        (d.unit == null || typeof d.unit === 'string') &&
        (d.bytes == null || (Number.isInteger(d.bytes) && d.bytes >= 0 && d.bytes <= 32)) &&
        (d.format !== 'linear16' ||
          (Number.isInteger(d.exponent) && d.exponent >= -16 && d.exponent <= 15)) &&
        (d.format !== 'direct' ||
          ([d.m, d.b, d.R].every(Number.isFinite) && d.m !== 0 && Math.abs(d.R) <= 127)) &&
        (d.format !== 'vid' ||
          (d.values &&
            typeof d.values === 'object' &&
            Object.entries(d.values).every(([k, v]) => /^\d{1,5}$/.test(k) && Number.isFinite(v))))
      if (!ok) throw Error('命令配置无效，请检查 ' + key)
    }
    return map
  }
  function describe(t, contexts, config = {}) {
    const cmd = t.words.find((w) => w.kind === 'CMD')
    if (cmd?.v == null) return null
    const raw = cmd.v,
      key = hex(raw),
      custom = config.commands?.[key]
    const [name, format, unit = '', bytes] = table[raw] || ['未收录命令', 'raw']
    const def = custom || { name, format, unit, bytes }
    const payload = t.words.filter((w) => w.kind.startsWith('DATA'))
    const values = payload.map((w) => w.v)
    const ctx = (contexts[t.addr] ??= { modes: {} })
    const out = { name: def.name, cmd: key, custom: !!custom, page: ctx.page, phase: ctx.phase, values }
    const trusted =
      (!t.pecRequired || !!t.pec) &&
      !t.words.some((w) => w.manual) &&
      t.complete &&
      !t.error &&
      !t.partial &&
      t.addr != null &&
      t.words.every((w) => w.v != null && [0, 1].includes(w.ack)) &&
      (!t.pec || t.pec.expected === t.pec.actual) &&
      !t.segments.some((s) => s.start?.weak) &&
      !t.stop?.weak
    out.trusted = trusted
    if (def.bytes != null && def.bytes !== values.length) {
      out.trusted = false
      if (!t.complete) {
        out.note = '数据尚不完整，暂不换算。'
        return out
      }
      out.note = '命令表预期 ' + def.bytes + ' 字节，实际 ' + values.length + ' 字节。请核对帧型和器件定义。'
      return out
    }
    if (!values.length || values.some((v) => v == null) || !t.complete) return out
    const v = values[0] + (values[1] || 0) * 256
    out.raw =
      values.length <= 2
        ? '0x' +
          v
            .toString(16)
            .toUpperCase()
            .padStart(values.length * 2, '0')
        : values.map(hex).join(' ')
    if (trusted && !custom) {
      if (raw === 0) {
        ctx.page = v
        delete ctx.phase
        delete out.phase
        out.page = v
      }
      if (raw === 4) {
        ctx.phase = v
        out.phase = v
      }
      if (raw === 0x20) ctx.modes[ctx.page ?? 'unknown'] = v
    }
    let number
    out.format = def.format
    if (def.format === 'linear11' && values.length === 2)
      number = signed(v & 2047, 11) * 2 ** signed(v >> 11, 5)
    if (def.format === 'linear16' && values.length === 2) number = v * 2 ** def.exponent
    if (def.format === 'vout' || def.format === 'voutSigned') {
      if (values.length !== 2) return out
      const mode = ctx.modes[ctx.page ?? 'unknown']
      const exp = mode != null ? (mode >> 5 === 0 ? signed(mode & 31, 5) : null) : config.exponent
      if (Number.isInteger(exp) && exp >= -16 && exp <= 15) {
        number = (def.format === 'voutSigned' ? signed(v, 16) : v) * 2 ** exp
        out.format = 'Linear16 · N=' + exp
      } else
        out.note =
          mode == null
            ? '缺少 VOUT_MODE，可填写已知的 Linear16 指数。'
            : '需要对应的 VID 映射或 Direct 系数。'
    }
    if (def.format === 'direct' && values.length <= 2)
      number = (signed(v, 8 * values.length) * 10 ** -def.R - def.b) / def.m
    if (def.format === 'vid') {
      number = def.values[v]
      if (number == null) out.note = '此 VID 未配置。'
    }
    if (def.format === 'text')
      out.value = values.map((x) => (x >= 32 && x < 127 ? String.fromCharCode(x) : '·')).join('')
    if (def.format === 'mode')
      out.value =
        v >> 5 === 0
          ? 'Linear · N=' + signed(v & 31, 5)
          : v >> 5 === 1
            ? 'VID'
            : v >> 5 === 2
              ? 'Direct'
              : '模式 ' + (v >> 5)
    if (def.format === 'status') out.value = flags.filter((_, i) => v & (1 << i)).join(' · ') || '无置位'
    if (Number.isFinite(number)) out.value = (Number(number.toPrecision(7)) + ' ' + (def.unit || '')).trim()
    return out
  }
  function sequence(t) {
    if (!t) return []
    const seq = []
    for (const s of t.segments) {
      if (s.start) seq.push({ label: s.start.kind, x: s.start.x })
      for (const b of s.bits) {
        seq.push({
          label: (b.index === 8 ? 'ACK' : 'D' + (7 - b.index)) + '=' + (b.v === -1 ? 'X' : b.v),
          x: b.x,
          unknown: b.v < 0,
        })
      }
    }
    if (t.stop) seq.push({ label: 'STOP', x: t.stop.x })
    return seq
  }
  function compare(ref, t) {
    const cur = sequence(t)
    let unknown = 0
    for (let i = 0; i < Math.max(ref.length, cur.length); i++) {
      const a = ref[i],
        b = cur[i]
      if (a && b && (a.unknown || b.unknown) && a.label.split('=')[0] === b.label.split('=')[0]) {
        unknown++
        continue
      }
      if (a?.label !== b?.label)
        return {
          at: i + 1,
          x: b?.x ?? cur.at(-1)?.x,
          expected: a?.label ?? '结束',
          observed: b?.label ?? '结束',
          unknown,
        }
    }
    return { equal: !!cur.length && !unknown, unknown }
  }
  // Physical estimates are always in source pixels first. Only compare timing
  // when a time calibration and speed have been supplied.
  function timing(obs, ns, speed) {
    const samples = {},
      notes = []
    const take = (k, x, v) => {
      if (v >= 0) (samples[k] ??= []).push({ x, v })
    }
    const scl = obs.clockEdges || [],
      sda = obs.dataEdges || []
    let j = 0
    for (let i = 0; i < scl.length; i++) {
      const e = scl[i],
        next = scl[i + 1]
      if (next && next.v !== e.v && next.x - e.x < obs.per * 1.5) {
        take(e.v ? 'tHIGH' : 'tLOW', e.x, next.x - e.x)
        if (next.x - e.x < obs.per * 0.14)
          notes.push({
            x: e.x,
            msg: 'SCL 窄脉冲候选，宽 ' + (next.x - e.x).toFixed(1) + ' px。',
            severity: 'warn',
          })
      }
      while (j < sda.length && sda[j].x < e.x) j++
      const a = sda[j - 1],
        b = sda[j]
      if (e.v && a && scl[i - 1]?.v === 0 && a.x >= scl[i - 1].x) take('tSU:DAT', a.x, e.x - a.x)
      if (!e.v && b && next?.v === 1 && b.x <= next.x) take('tHD:DAT', b.x, b.x - e.x)
    }
    let lastStop = null
    for (const t of obs.events || []) {
      const i = scl.findIndex((e) => e.x > t.x)
      if (t.kind === 'STOP') {
        if (i > 0 && scl[i - 1].v) take('tSU:STO', t.x, t.x - scl[i - 1].x)
        else if (i === -1 && scl.at(-1)?.v) take('tSU:STO', t.x, t.x - scl.at(-1).x)
        lastStop = t.x
      } else {
        if (lastStop != null && t.kind === 'START') take('tBUF', t.x, t.x - lastStop)
        lastStop = null
        if (i >= 0 && !scl[i].v) take('tHD:STA', t.x, scl[i].x - t.x)
        if (t.kind === 'Sr' && i > 0 && scl[i - 1]?.v) take('tSU:STA', t.x, t.x - scl[i - 1].x)
      }
    }
    for (let i = 1; i < sda.length; i++)
      if (sda[i].x - sda[i - 1].x < obs.per * 0.12)
        notes.push({ x: sda[i].x, msg: 'SDA 窄脉冲或反复跳变，请核查毛刺。', severity: 'warn' })
    const rows = Object.entries(samples).map(([k, vals]) => {
      const sorted = vals.sort((a, b) => a.v - b.v)
      return {
        k,
        x: sorted[0].x,
        min: sorted[0].v,
        median: sorted[Math.floor(sorted.length / 2)].v,
        max: sorted.at(-1).v,
      }
    })
    const freq = ns > 0 && obs.per > 0 ? 1e6 / (ns * obs.per) : null
    return { rows, notes: notes.slice(0, 8), freq, nominal: speed }
  }
  return { validateMap, describe, sequence, compare, timing }
})()
if (typeof module !== 'undefined') module.exports = Features
