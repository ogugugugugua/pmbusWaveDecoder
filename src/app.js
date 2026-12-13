'use strict'
const $ = (id) => document.getElementById(id)
const icons = {
  open: 'M3 8V5h7l2 3h9v2M3 8v12h16l3-9H6L3 20',
  save: 'M5 3h12l4 4v14H3V3h2M8 3v6h8V3M8 21v-7h8v7',
  help: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M9 9a3 3 0 1 1 4 3c-1 .6-1 1-1 2M12 17h.01',
  crop: 'M3 7V3h4m10 0h4v4m0 10v4h-4M7 21H3v-4M7 7h10v10H7z',
  pan: 'M8 13V4a1.5 1.5 0 0 1 3 0v7-9a1.5 1.5 0 0 1 3 0v9-7a1.5 1.5 0 0 1 3 0v8-5a1.5 1.5 0 0 1 3 0v8a7 7 0 0 1-7 7H9L3 13c-1-2 1-3 2-2l3 3',
  ruler: 'M2 16 16 2l6 6L8 22zM6 12l3 3m1-7 3 3m1-7 3 3',
  anchor: 'M5 22V3h14l-4 5 4 5H5',
  undo: 'M4 10h11a5 5 0 0 1 0 10H9M9 5l-5 5 5 5',
  minus: 'M5 12h14',
  plus: 'M5 12h14M12 5v14',
  fit: 'M3 9V3h6m6 0h6v6m0 6v6h-6M9 21H3v-6',
  prev: 'm15 6-6 6 6 6',
  next: 'm9 6 6 6-6 6',
  auto: 'M3 12h4l3-8 4 16 3-8h4M18 3v5m-2.5-2.5h5',
  pick: 'm14 5 4-3 4 4-4 4m-7-4 7 7M12 8l-9 9-1 5 5-1 9-9',
  swap: 'M4 8h16l-4-4M20 16H4l4 4',
}
document
  .querySelectorAll('[data-i]')
  .forEach((el) =>
    el.insertAdjacentHTML(
      'afterbegin',
      '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"><path d="' +
        icons[el.dataset.i] +
        '"/></svg>',
    ),
  )
const plot = $('plot'),
  over = $('overview')
const pickColor = (u) => 'hsl(' + u + ' 89% 55%)'
const num = (n) => Number(n).toFixed(1).replace(/\.0$/, '')
const clamp = (v, min, max) => Math.min(max, Math.max(min, v))
const edgeColor = {
  START: '#37d8a7',
  Sr: '#cba1ff',
  STOP: '#ff8079',
  ACK: '#64deb3',
  NACK: '#ff9580',
  'ACK?': '#ffc871',
}
const button = (txt, fn, cls = '') => {
  const b = document.createElement('button')
  b.className = cls
  b.textContent = txt
  b.onclick = fn
  return b
}
function opt(sel, label, v) {
  sel.add(new Option(label, v))
}
let name = '',
  source = '',
  im,
  img,
  vis = {},
  result = {},
  settings = {},
  mode = 'pan',
  hist = [],
  zoom = 1,
  cx = 0,
  cy = 0,
  ratio = 1,
  ox = 0,
  oy = 0,
  chosen = 0,
  selectX = null,
  focusX = null,
  drag,
  navIndex = -1,
  signal = 0
let originalImage,
  originalPixels,
  warpKey,
  corners = [],
  reference = null
let toastTimer
function toast(t) {
  $('toast').hidden = false
  $('toast').textContent = t
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => ($('toast').hidden = true), 3600)
}
const settingsIds = [
  'type',
  'pec',
  'address',
  'speed',
  'prior',
  'time',
  'tol',
  'exp',
  'semantics',
  'vHigh',
  'vLow',
]
function values() {
  return Object.fromEntries(settingsIds.map((k) => [k, $(k).value]))
}
function loadSettings(obj) {
  const defaults = { type: 'Auto', pec: 'on', tol: 17, semantics: 'on' }
  for (const k of settingsIds) $(k).value = obj?.[k] ?? defaults[k] ?? ''
}
function checkpoint() {
  hist.push(JSON.stringify(settings))
  if (hist.length > 80) hist.shift()
  $('undo').disabled = false
}
function geometryReset() {
  delete settings.shifts
  delete settings.edits
  delete settings.anchor
  delete settings.offset
}
function clean(v) {
  return v.replace(/0x/gi, '').trim()
}
function decode() {
  const str = clean($('address').value),
    hex = clean($('prior').value).replace(/[ ,\-]+/g, '')
  const addr = /^[0-7]?[a-f\d]$/i.test(str) ? parseInt(str, 16) : null
  $('address').style.borderColor = str && addr == null ? 'red' : ''
  const prior = /^([0-9a-f]{2}){1,64}$/i.test(hex) ? hex.match(/../g).map((s) => parseInt(s, 16)) : []
  if (hex && !prior.length) toast('请输入成对的十六进制字节，如 80 21 34 12')
  result = Bus.analyze(vis, { ...settings, ...values(), addr, prior })
  const exp = $('exp').value
  const contexts = {}
  for (const transaction of result.transactions) {
    if ($('semantics').value === 'off') continue
    const meaning = Features.describe(transaction, contexts, {
      commands: settings.commands,
      exponent: exp === '' ? null : Number(exp),
    })
    transaction.meaning = meaning
    if (meaning?.note?.startsWith('命令表预期'))
      result.issues.push({
        x: transaction.words.find((w) => w.kind === 'CMD').x,
        msg: meaning.note,
        severity: 'warn',
      })
  }
  result.measure = Features.timing(vis, +$('time').value, +$('speed').value)
  result.issues.push(...result.measure.notes)
  result.prior = prior
  navIndex = -1
  chosen = clamp(chosen, 0, Math.max(0, result.transactions.length - 1))
  render()
}
function analyze() {
  if (!im) return
  syncSurface()
  settings.tol = clamp(Number($('tol').value), 2, 48)
  vis = Vision.observe(im, settings)
  for (const k of ['scl', 'sda']) {
    const el = $(k),
      c = vis[k]
    el.replaceChildren()
    opt(el, '自动' + (c ? ' · ' + num(c.u) + '°' : ''), '')
    for (const p of vis.list) opt(el, '色相 ' + num(p.u) + '°', p.u)
    el.value = settings[k] ?? ''
    el.options[0].textContent = '自动' + (c ? ' · ' + num(c.u) + '°' : '')
    $(k + 'Dot').style.background = c ? pickColor(c.u) : '#ccc'
  }
  $('estimate').textContent = vis.per ? '约 ' + num(vis.per) + ' px / 周期' : '请手动选择通道'
  $('levels').replaceChildren()
  for (const k of ['scl', 'sda']) {
    const c = vis[k]
    if (!c) continue
    for (const l of ['hi', 'lo']) {
      const label = document.createElement('label'),
        ip = document.createElement('input')
      label.textContent = k.toUpperCase() + (l === 'hi' ? ' 高' : ' 低') + ' · Y'
      ip.type = 'number'
      ip.value = c[l]
      ip.min = 0
      ip.max = img.height - 1
      ip.onchange = () => {
        checkpoint()
        const a = [c.hi, c.lo]
        a[l === 'hi' ? 0 : 1] = clamp(Math.round(+ip.value), 0, img.height - 1)
        if (a[0] >= a[1]) return toast('高电平 Y 应小于低电平 Y')
        ;(settings.levels ??= {})[c.u] = a
        settings[k] = c.u
        analyze()
      }
      label.append(ip)
      $('levels').append(label)
    }
  }
  $('undo').disabled = !hist.length
  decode()
}
function render() {
  const { transactions: ts, issues, matches } = result,
    t = ts[chosen]
  const bits = vis.bits || []
  $('tx').replaceChildren()
  ts.forEach((v, i) => opt($('tx'), '事务 ' + (i + 1) + ' / ' + ts.length, i))
  $('tx').value = chosen
  $('tx').hidden = !t
  $('frameInfo').textContent = t
    ? (t.type || '片段') + (t.inferred ? ' · 推测' : '') + (t.complete ? '' : ' · 不完整')
    : '等待校准'
  $('quality').textContent =
    bits.length +
    ' 拍 · ' +
    bits.filter((b) => b.v < 0).length +
    ' 未知 · ' +
    bits.filter((b) => b.edited).length +
    ' 修正'
  const ns = Number($('time').value)
  $('timing').textContent =
    ns > 0 && vis.per
      ? '估测频率 ' +
        num(1e6 / (vis.per * ns)) +
        ' kHz，典型高电平 ' +
        num(Vision.med(bits.map((p) => p.w)) * ns) +
        ' ns。'
      : '填写每像素时间后估测总线频率。'
  renderTools(t)
  const list = $('issues')
  list.replaceChildren()
  const order = ['error', 'warn', 'ok', 'info']
  let sev = order.find((l) => issues.some((i) => i.severity === l)) || (bits.length ? 'info' : 'warn')
  $('status').className = sev
  $('status').textContent = { error: '发现异常', warn: '需要复核', ok: '校验通过', info: '观察结果' }[sev]
  for (const { x, msg, severity } of [...issues].sort(
    (a, b) => order.indexOf(a.severity) - order.indexOf(b.severity),
  )) {
    const b = button('', () => jump(x), severity)
    const icon = document.createElement('i')
    icon.textContent = severity === 'ok' ? '✓' : severity === 'info' ? 'i' : '!'
    b.append(icon, document.createTextNode(msg))
    list.append(b)
  }
  const firstError = issues.find((i) => i.severity === 'error')
  if (firstError) {
    const msg = firstError.msg
    const hint = msg.includes('PEC 不匹配')
      ? '核对地址字节的 R/W 位、命令与数据顺序。组合读的两次地址都应参与 CRC。'
      : msg.includes('未见 PEC')
        ? '确认器件是否要求 PEC，再检查发送长度和主机驱动配置。'
        : msg.includes('ADDR 阶段')
          ? '复核 7 位地址、器件供电与复位状态，再检查第九拍的 SDA 电平。'
          : msg.includes('未见从机')
            ? '核对器件命令、写保护状态、数据长度及应答位的电平。'
            : ''
    if (hint) list.append(button(hint, () => jump(firstError.x), 'info'))
  }
  if (!issues.length)
    list.append(button('未发现明确的结构异常。请核对帧型及 PEC 设置。', () => fit(), 'info'))
  $('hits').replaceChildren()
  if (result.prior.length) {
    if (!matches.length) $('hits').textContent = '可见位数不足'
    for (const m of matches) {
      $('hits').append(
        button(
          'x ' +
            num(m.x) +
            ' · ' +
            (!m.miss.length && !m.unknown ? '精确匹配' : m.miss.length + ' 位不同，' + m.unknown + ' 位未知'),
          () => jump(m.miss[0] ?? m.x),
        ),
      )
    }
  }
  const box = $('tokens')
  box.replaceChildren()
  const add = (b) => {
    const el = document.createElement('div')
    el.className = 'item'
    el.append(b)
    box.append(el)
    return el
  }
  function event(e) {
    add(
      button(
        e.kind + (e.weak ? ' ?' : ''),
        () => jump(e.x),
        'edge ' + (e.kind === 'STOP' ? 'end' : e.kind === 'Sr' ? 'cmd' : ''),
      ),
    )
  }
  const active = t?.bits.find((b) => b.x === focusX)
  const current = active
    ? t.words.find((w) => w.bits.includes(active))
    : t?.words.find((w) => w.x === selectX) || t?.words[0]
  for (const s of t?.segments || []) {
    if (s.start) event(s.start)
    for (const b of s.bits.slice(0, s.skip))
      if (b.index === 8) {
        add(
          button(
            (b.v < 0 ? 'ACK?' : b.v === 0 ? 'ACK' : 'NACK') + (b.speculative ? ' ?' : ''),
            () => jump(b.x),
            'ack ' + (b.v === 1 ? 'bad' : ''),
          ),
        )
      }
    for (const w of s.words) {
      const wrong = w.kind === 'PEC' && t.pec && t.pec.expected !== t.pec.actual
      const b = button(
        '',
        () => jump(w.x, true),
        (wrong ? 'bad' : w.kind === 'CMD' ? 'cmd' : '') + (w === current ? ' sel' : ''),
      )
      const label = document.createElement('small'),
        val = document.createElement('b')
      label.textContent = w.kind + (w.manual ? ' *' : w.speculative ? ' ?' : '')
      val.textContent = w.label
      b.append(label, val)
      const el = add(b)
      if (w.bits[8]) {
        const a = button(
          w.ack === 0 ? 'ACK' : w.ack === 1 ? 'NACK' : 'ACK?',
          () => jump(w.bits[8].x, true),
          'ack ' + (w.ack === 1 && !w.normal ? 'bad' : ''),
        )
        el.append(a)
      } else {
        el.append(button('ACK?', () => jump(w.bits.at(-1).x), 'ack bad'))
      }
    }
  }
  if (t?.stop) event(t.stop)
  if (!box.children.length) box.append('未定位到完整字节。可设置锚点或使用标尺。')
  const det = $('details')
  det.replaceChildren()
  const segment =
    current?.bits ||
    (active
      ? t.bits.slice(
          Math.max(0, t.bits.indexOf(active) - active.index),
          t.bits.indexOf(active) + 9 - active.index,
        )
      : t?.bits) ||
    []
  if (segment.length) {
    const head = document.createElement('strong')
    head.textContent = current ? current.kind + '  ' + Bus.fmt(current.v) : '局部位'
    det.append(head)
    for (const b of segment.slice(0, 9)) {
      const v = b.v < 0 ? 'X' : b.v
      const node = button(
        (b.index === 8 ? 'A · ' : '') + v,
        () => {
          checkpoint()
          ;(settings.edits ??= {})[b.k] = b.v === 1 ? -1 : b.v + 1
          analyze()
        },
        b.edited ? 'active' : '',
      )
      node.title = '点击循环修正 0 / 1 / X，原始值 ' + (b.raw < 0 ? 'X' : b.raw)
      det.append(node)
    }
    const note = document.createElement('small')
    note.textContent = '点击位值修正'
    det.append(note)
  } else det.textContent = '请检查通道颜色、有效区域或图像清晰度。'
  $('partial').replaceChildren()
  const s = t?.segments.find((v) => v.options)
  if (s) {
    const select = document.createElement('select')
    s.options.forEach((p) =>
      opt(
        select,
        '偏移 ' +
          p.skip +
          ' 位  ' +
          p.words
            .map((w) => Bus.hex(w.v))
            .slice(0, 5)
            .join(' '),
        p.skip,
      ),
    )
    select.value = s.skip
    select.onchange = () => {
      checkpoint()
      settings.offset = +select.value
      delete settings.anchor
      analyze()
    }
    $('partial').append('局部帧对齐　', select, '　可用锚点指定已知位。')
  }
  draw()
}
function jump(x, byteZoom = false) {
  if (!Number.isFinite(x)) return
  focusX = x
  const i = result.transactions.findIndex(
    (t) => (t.start?.x ?? t.bits[0]?.l) <= x && (t.stop?.x ?? t.bits.at(-1)?.r ?? t.start?.x) >= x,
  )
  if (i >= 0) chosen = i
  const t = result.transactions[chosen]
  const w = t?.words.find((w) => w.bits[0].l <= x && x <= w.bits.at(-1).r)
  if (w) selectX = w.x
  const p = vis.per || 20
  const view = Math.max(
    plot.clientWidth / Math.max(1, p * (byteZoom ? 16 : 21)),
    Math.min(2 * base(), plot.clientWidth / (p * 2)),
  )
  zoom = clamp(view / base(), 1, 32)
  cx = w && byteZoom && w.x === x ? (w.x + w.bits.at(-1).x) / 2 : x
  cy = vis.sda ? (vis.sda.lo + vis.sda.hi) / 2 : img.height / 2
  render()
  const el = $('tokens').querySelector('.sel')
  if (el)
    $('tokens').scrollLeft += el.getBoundingClientRect().left - $('tokens').getBoundingClientRect().left - 45
}
function filtered() {
  return (
    result.marks?.filter((m) =>
      $('event').value === 'edges' ? ['START', 'Sr', 'STOP'].includes(m.kind) : m.kind === $('event').value,
    ) || []
  )
}
function navigate(delta) {
  const a = filtered()
  if (!a.length) return
  navIndex = navIndex < 0 ? (delta > 0 ? 0 : a.length - 1) : (navIndex + delta + a.length) % a.length
  jump(a[navIndex].x)
}
function base() {
  return Math.min(plot.clientWidth / img.width, (plot.clientHeight - 70) / img.height)
}
function fit() {
  zoom = 1
  cx = img.width / 2
  cy = img.height / 2
  focusX = null
  draw()
}
function scaleBy(f, x = plot.clientWidth / 2, y = plot.clientHeight / 2) {
  if (!img) return
  const old = zoom
  zoom = clamp(zoom * f, 1, 40)
  cx += ((x - plot.clientWidth / 2) * (1 - old / zoom)) / ratio
  cy += ((y - plot.clientHeight / 2) * (1 - old / zoom)) / ratio
  draw()
}
function surface(canvas) {
  const d = devicePixelRatio || 1,
    w = canvas.clientWidth,
    h = canvas.clientHeight
  if (canvas.width !== Math.round(w * d) || canvas.height !== Math.round(h * d)) {
    canvas.width = Math.round(w * d)
    canvas.height = Math.round(h * d)
  }
  const c = canvas.getContext('2d')
  c.setTransform(d, 0, 0, d, 0, 0)
  c.clearRect(0, 0, w, h)
  return c
}
function draw() {
  if (!img || !result.marks) return
  const c = surface(plot),
    w = plot.clientWidth,
    h = plot.clientHeight
  ratio = base() * zoom
  const bounds = (v, size, span) => (size <= span ? size / 2 : clamp(v, span / 2, size - span / 2))
  cx = bounds(cx, img.width, w / ratio)
  cy = bounds(cy, img.height, (h - 70) / ratio)
  ox = w / 2 - cx * ratio
  oy = h / 2 - cy * ratio
  const X = (x) => ox + x * ratio,
    Y = (y) => oy + y * ratio
  const line = (x, y, x2, y2, color, l = 1) => {
    c.beginPath()
    c.moveTo(x, y)
    c.lineTo(x2, y2)
    c.strokeStyle = color
    c.lineWidth = l
    c.stroke()
  }
  c.fillStyle = '#111b2b'
  c.fillRect(0, 0, w, h)
  c.save()
  c.beginPath()
  c.rect(0, 34, w, h - 68)
  c.clip()
  c.imageSmoothingEnabled = ratio < 2
  c.drawImage(img, ox, oy, img.width * ratio, img.height * ratio)
  if (mode === 'quad' && corners.length) {
    c.fillStyle = '#68b7ff36'
    c.beginPath()
    corners.forEach(([x, y], i) => (i ? c.lineTo(X(x), Y(y)) : c.moveTo(X(x), Y(y))))
    if (corners.length === 4) c.closePath()
    c.fill()
    c.strokeStyle = '#69c3ff'
    c.lineWidth = 2
    c.stroke()
    corners.forEach(([x, y], i) => {
      c.fillStyle = '#2168dc'
      c.beginPath()
      c.arc(X(x), Y(y), 10, 0, 7)
      c.fill()
      c.fillStyle = 'white'
      c.font = 'bold 12px sans-serif'
      c.fillText(String(i + 1), X(x) - 3, Y(y) + 4)
    })
  }
  if (settings.roi) {
    let [l, t, r, b] = settings.roi
    c.strokeStyle = '#70a4ff'
    c.strokeRect(X(l), Y(t), ratio * (r - l), ratio * (b - t))
  }
  if ($('cal').open)
    for (const a of [vis.scl, vis.sda])
      if (a)
        for (const y of [a.hi, a.lo]) {
          c.setLineDash([6, 5])
          line(0, Y(y), w, Y(y), pickColor(a.u))
          c.setLineDash([])
        }
  if (drag?.kind === 'level') line(0, drag.ey, w, drag.ey, '#fff', 2)
  if (drag?.kind === 'shift') line(drag.ex, 20, drag.ex, h, '#ffd257', 2)
  if (drag?.kind === 'crop') {
    c.fillStyle = '#75a9ff44'
    c.fillRect(drag.x, drag.y, drag.ex - drag.x, drag.ey - drag.y)
  }
  c.restore()
  c.fillStyle = '#0c1524'
  c.fillRect(0, 0, w, 34)
  c.fillRect(0, h - 34, w, 34)
  c.font = '600 12px Consolas, monospace'
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  const px = (vis.per || 15) * ratio
  if ($('overlay').checked && mode !== 'quad') {
    for (const b of vis.bits || []) {
      const x = X(b.x)
      if (x < 0 || x > w) continue
      const ack = b.index === 8
      const color = b.edited
        ? '#ffbe58'
        : b.v < 0
          ? '#ffb45d'
          : ack
            ? b.v === 0
              ? edgeColor.ACK
              : edgeColor.NACK
            : '#c2d3ed'
      if (px >= 8 || ack) {
        if (b.speculative) c.setLineDash([4, 4])
        line(x, 34, x, h - 34, ack ? '#50e1ba66' : '#a3b8d62e')
        c.setLineDash([])
        if (vis.sda && b.v >= 0) {
          c.fillStyle = color
          c.beginPath()
          c.arc(x, Y(b.v ? vis.sda.hi : vis.sda.lo), px < 14 ? 1.5 : 2.6, 0, 7)
          c.fill()
        }
        c.fillStyle = color
        c.fillText(
          ack
            ? b.v < 0
              ? '?'
              : b.v === 0
                ? px > 27
                  ? 'ACK'
                  : 'A'
                : px > 36
                  ? 'NACK'
                  : 'N'
            : b.v < 0
              ? 'X'
              : b.v,
          x,
          h - 16,
        )
      }
      if (b.stretch) line(x - px * 0.5, 37, x + px * 0.25, 37, '#ffab50', 3)
    }
    for (const t of result.tokens) {
      if (t.bits) {
        const left = X(t.x) - px * 0.45,
          right = X(t.bits.at(-1).x) + px * 0.44
        if (right < 0 || left > w || right - left < 14) continue
        const k =
          t.kind === 'CMD'
            ? '#c6acff'
            : t.kind === 'PEC'
              ? '#ffc578'
              : t.kind === 'ADDR'
                ? '#8fb5ff'
                : '#81d9fb'
        c.fillStyle = k + '22'
        c.fillRect(left, 5, right - left, 24)
        c.fillStyle = k
        const caption = t.kind + '  ' + t.label + (t.speculative ? ' ?' : '')
        c.fillText(
          c.measureText(caption).width < right - left - 4 ? caption : t.label,
          (left + right) / 2,
          17,
          right - left - 3,
        )
      }
    }
    for (const t of vis.events || []) {
      const x = X(t.x)
      if (x < 0 || x > w) continue
      const color = edgeColor[t.kind]
      line(x, 32, x, h - 30, color, 1.5)
      c.fillStyle = color
      c.fillText(t.kind + (t.weak ? '?' : ''), clamp(x, 24, w - 24), 48)
    }
  }
  if (settings.anchor) line(X(settings.anchor.x), 30, X(settings.anchor.x), h - 24, '#a997ff', 2)
  if (focusX != null) line(X(focusX), 0, X(focusX), h, '#fff', 1.6)
  if (drag?.kind === 'ruler' || (mode === 'ruler' && settings.origin != null)) {
    const temp = drag?.kind === 'ruler',
      a = temp ? drag.x : X(settings.origin),
      count = +($('span')?.value || 8)
    const gap = temp ? (drag.ex - drag.x) / count : settings.period * ratio
    for (let j = 0; j <= count; j++)
      line(a + j * gap, 65, a + j * gap, h - 32, '#ffb83e', j === 0 || j === count ? 2 : 1)
    line(a, 65, a + count * gap, 65, '#ffb83e', 2)
  }
  $('scale').textContent = Math.round(zoom * 100) + '%'
  const o = surface(over),
    ow = over.clientWidth,
    oh = over.clientHeight
  o.fillStyle = '#f0f4fa'
  o.fillRect(0, 0, ow, oh)
  const f = ow / img.width
  for (const p of vis.bits || []) {
    o.fillStyle = '#b6c5dc'
    o.fillRect(p.x * f, 8, 1, 11)
  }
  for (const m of result.marks)
    if (!m.kind.includes('ACK') || m.kind === $('event').value) {
      o.fillStyle = edgeColor[m.kind]
      o.fillRect(m.x * f - 1, 2, 3, oh - 4)
    }
  o.strokeStyle = '#618afa'
  o.strokeRect(Math.max(0.5, (-ox / ratio) * f), 0.5, Math.min(ow - 1, (w / ratio) * f), oh - 1)
  if (focusX != null) {
    o.fillStyle = '#153eb2'
    o.fillRect(focusX * f, 0, 2, oh)
  }
  const a = filtered()
  $('counter').textContent = (navIndex < 0 ? '–' : navIndex + 1) + ' / ' + a.length
  $('prev').disabled = $('next').disabled = !a.length
}
function tool(k) {
  mode = k
  document.querySelectorAll('[data-mode]').forEach((b) => b.classList.toggle('active', b.dataset.mode === k))
  plot.style.cursor = k === 'pan' ? 'grab' : 'crosshair'
  const drawer = $('drawer')
  drawer.hidden = k === 'pan'
  drawer.innerHTML =
    k === 'anchor'
      ? '锚点类型 <select id="kind"><option value="8">ACK / NACK</option><option value="0">D7 · 首位</option>' +
        [1, 2, 3, 4, 5, 6, 7].map((i) => '<option value="' + i + '">D' + (7 - i) + '</option>').join('') +
        '<option>CMD</option><option>DATA</option><option>ADDR</option><option>PEC</option><option>START</option><option>STOP</option><option value="ignore">忽略边沿</option></select> 点击对应采样中心或边沿。'
      : k === 'ruler'
        ? '拖动两个采样中心，间隔 <select id="span"><option value="8">8 拍 · D7 到 ACK</option><option value="1">1 拍</option><option value="9">9 拍</option><option value="18">18 拍</option><option value="27">27 拍</option></select><select id="snap"><option value="1">跟随 SCL</option><option value="0">固定周期</option></select>'
        : k === 'crop'
          ? '拖框圈出有效波形，包含两个通道的高低电平。'
          : k === 'pan'
            ? ''
            : '点击 ' + k.toUpperCase() + ' 轨迹的彩色部分。'
  if (k === 'quad') {
    corners = []
    drawer.replaceChildren()
    if (settings.quad) {
      drawer.append(
        '当前已校正。',
        button('恢复原图', () => setQuad(null)),
      )
    } else {
      drawer.append(
        '按左上、右上、右下、左下点选波形区。',
        button('估计四角', () => {
          corners = Geometry.suggest(originalPixels) || []
          if (!corners.length) toast('无法估计，请手动点选四角')
          draw()
        }),
        button('重选', () => {
          corners = []
          draw()
        }),
        button('应用校正', () => setQuad(corners), 'sub'),
      )
    }
  }
  if ($('snap')) $('snap').value = settings.snap === false ? '0' : '1'
  draw()
}
function coords(e) {
  const rect = plot.getBoundingClientRect(),
    x = e.clientX - rect.left,
    y = e.clientY - rect.top
  return {
    x,
    y,
    ix: clamp((x - ox) / ratio, 0, img.width - 1),
    iy: clamp((y - oy) / ratio, 0, img.height - 1),
  }
}
plot.onpointerdown = (e) => {
  if (!img || e.button !== 0) return
  const p = coords(e),
    near = vis.bits?.[Bus.nearest(vis.bits, p.ix)]
  let level = null
  if (mode === 'pan' && $('cal').open)
    for (const k of ['scl', 'sda']) {
      const a = vis[k]
      if (!a) continue
      for (const y of ['hi', 'lo']) if (Math.abs(a[y] - p.iy) * ratio < 5) level = { k, y }
    }
  const shift = mode === 'pan' && e.shiftKey && near
  drag = { ...p, kind: level ? 'level' : shift ? 'shift' : mode, level, ex: p.x, ey: p.y, cx, cy, near }
  plot.setPointerCapture(e.pointerId)
  $('readout').hidden = true
}
plot.onpointermove = (e) => {
  if (!img) return
  const p = coords(e)
  if (drag) {
    drag.ex = p.x
    drag.ey = p.y
    if (drag.kind === 'pan') {
      cx = drag.cx - (p.x - drag.x) / ratio
      cy = drag.cy - (p.y - drag.y) / ratio
    }
    if (['pan', 'crop', 'ruler', 'level', 'shift'].includes(drag.kind)) draw()
    return
  }
  const a = $('readout'),
    idx = Bus.nearest(vis.bits || [], p.ix),
    b = vis.bits?.[idx]
  a.hidden = false
  a.style.left = clamp(p.x + 15, 4, plot.clientWidth - 200) + 'px'
  a.style.top = Math.max(0, p.y - 43) + 'px'
  a.textContent =
    'x ' +
    Math.round(p.ix) +
    '  y ' +
    Math.round(p.iy) +
    (b && Math.abs(b.x - p.ix) < vis.per * 0.6
      ? '  ' +
        (b.index === 8 ? (b.v < 0 ? 'ACK?' : b.v === 0 ? 'ACK' : 'NACK') : 'D' + (7 - b.index)) +
        ' = ' +
        (b.v < 0 ? 'X' : b.v)
      : '')
  const vh = $('vHigh').value,
    vl = $('vLow').value
  if (vh && vl && Number(vh) > Number(vl) && vis.sda) {
    const voltage = (c) =>
      (Number(vl) + ((Number(vh) - Number(vl)) * (c.lo - p.iy)) / (c.lo - c.hi)).toFixed(2) + 'V'
    a.textContent += '  SCL ' + voltage(vis.scl) + '  SDA ' + voltage(vis.sda)
    a.style.left = clamp(p.x + 15, 4, plot.clientWidth - 440) + 'px'
  }
}
plot.onpointerleave = () => ($('readout').hidden = true)
plot.onpointercancel = () => {
  drag = null
  draw()
}
plot.onpointerup = (e) => {
  if (!drag) return
  const p = coords(e),
    d = drag
  drag = null
  if (d.kind === 'pan') {
    if (Math.hypot(p.x - d.x, p.y - d.y) < 4) {
      const b = d.near
      if (b) {
        chosen = b.tx
        focusX = b.x
        selectX = result.transactions[chosen]?.words.find((w) => w.bits.includes(b))?.x
        render()
      }
    }
    return
  }
  if (d.kind === 'quad') {
    if (!settings.quad) {
      if (corners.length < 4) corners.push([p.ix, p.iy])
      else {
        const nearest = corners
          .map(([x, y], i) => [Math.hypot(x - d.ix, y - d.iy), i])
          .sort((a, b) => a[0] - b[0])[0]
        corners[nearest[1]] = [p.ix, p.iy]
      }
      draw()
    }
    return
  }
  checkpoint()
  if (d.kind === 'level') {
    const c = vis[d.level.k],
      rails = [c.hi, c.lo]
    rails[d.level.y === 'hi' ? 0 : 1] = Math.round(p.iy)
    if (rails[0] >= rails[1]) return toast('高电平应在低电平上方')
    ;(settings.levels ??= {})[c.u] = rails
    settings[d.level.k] = c.u
  } else if (d.kind === 'crop') {
    const roi = [Math.min(p.ix, d.ix), Math.min(p.iy, d.iy), Math.max(p.ix, d.ix), Math.max(p.iy, d.iy)].map(
      Math.round,
    )
    if (roi[2] - roi[0] < 8 || roi[3] - roi[1] < 8) {
      toast('请拖出更大的波形区域')
      draw()
      return
    }
    settings.roi = roi
    geometryReset()
  } else if (d.kind === 'ruler') {
    const count = +$('span').value,
      per = Math.abs(p.ix - d.ix) / count
    if (per < 1) {
      toast('请拉长标尺')
      draw()
      return
    }
    geometryReset()
    Object.assign(settings, {
      period: per,
      origin: d.ix,
      snap: $('snap').value === '1',
      anchor: { x: d.ix, bit: 0 },
    })
  } else if (d.kind === 'shift') {
    ;(settings.shifts ??= {})[d.near.k] = clamp(p.ix, d.near.l, d.near.r)
  } else if (d.kind === 'anchor') {
    const kind = $('kind').value
    if (['START', 'STOP', 'ignore'].includes(kind)) {
      ;(settings.marks ??= []).push({ kind, x: p.ix, manual: true })
    } else {
      const b = d.near
      if (!b) return toast('未找到时钟，请先校准通道或拉尺')
      settings.anchor = { x: b.x, bit: Number(kind) || 0, role: Number.isNaN(+kind) ? kind : null }
    }
  } else {
    let best = 0,
      u
    for (let y = Math.max(0, Math.floor(p.iy) - 2); y <= Math.min(img.height - 1, Math.floor(p.iy) + 2); y++)
      for (
        let x = Math.max(0, Math.floor(p.ix) - 2);
        x <= Math.min(img.width - 1, Math.floor(p.ix) + 2);
        x++
      ) {
        const i = (y * img.width + x) * 4,
          [r, g, b] = im.data.subarray(i, i + 3)
        const s = (Math.max(r, g, b) - Math.min(r, g, b)) / (1 + Math.hypot(x - p.ix, y - p.iy) * 0.5)
        if (s > best) {
          u = Vision.hue(r, g, b)
          best = s
        }
      }
    if (!(u >= 0)) return toast('未取到有效颜色，请点击彩色线条')
    settings[d.kind] = Math.round(u) % 360
    geometryReset()
  }
  if (d.kind !== 'ruler') tool('pan')
  analyze()
}
plot.onwheel = (e) => {
  e.preventDefault()
  const p = coords(e)
  scaleBy(e.deltaY > 0 ? 0.81 : 1.24, p.x, p.y)
}
plot.ondblclick = fit
over.onclick = (e) => {
  if (img) jump(((e.clientX - over.getBoundingClientRect().left) / over.clientWidth) * img.width)
}
for (const k of ['scl', 'sda'])
  $(k).onchange = () => {
    checkpoint()
    geometryReset()
    settings[k] = $(k).value === '' ? null : +$(k).value
    analyze()
  }
$('swap').onclick = () => {
  if (!vis.sda) return
  checkpoint()
  geometryReset()
  settings.scl = vis.sda.u
  settings.sda = vis.scl.u
  analyze()
}
$('auto').onclick = () => {
  checkpoint()
  settings = { commands: settings.commands, quad: settings.quad }
  $('tol').value = 17
  tool('pan')
  chosen = 0
  analyze()
  fit()
}
$('resetEdit').onclick = () => {
  checkpoint()
  settings = {
    roi: settings.roi,
    scl: settings.scl,
    sda: settings.sda,
    commands: settings.commands,
    quad: settings.quad,
  }
  tool('pan')
  analyze()
}
$('uncrop').onclick = () => {
  checkpoint()
  delete settings.roi
  analyze()
}
$('undo').onclick = () => {
  if (hist.length) {
    settings = JSON.parse(hist.pop())
    $('tol').value = settings.tol ?? 17
    analyze()
  }
}
$('tx').onchange = () => {
  chosen = +$('tx').value
  selectX = null
  const t = result.transactions[chosen]
  jump(t.start?.x ?? t.bits[0]?.x)
}
$('event').onchange = () => {
  navIndex = -1
  navigate(1)
  draw()
}
$('next').onclick = () => navigate(1)
$('prev').onclick = () => navigate(-1)
$('fit').onclick = fit
$('plus').onclick = () => scaleBy(1.4)
$('minus').onclick = () => scaleBy(1 / 1.4)
$('overlay').onchange = draw
$('cal').ontoggle = draw
$('match').onclick = () => {
  decode()
  if (result.matches[0]) jump(result.matches[0].x)
}
$('prior').onkeydown = (e) => {
  if (e.key === 'Enter') $('match').click()
}
for (const k of settingsIds) $(k).onchange = k === 'tol' ? analyze : decode
document
  .querySelectorAll('[data-mode]')
  .forEach((b) => (b.onclick = () => tool(mode === b.dataset.mode ? 'pan' : b.dataset.mode)))
document.onkeydown = (e) => {
  if ($("guide").open) return
  if (e.key === 'Escape') {
    drag = null
    tool('pan')
  }
  if (['INPUT', 'SELECT'].includes(e.target.tagName)) return
  if (e.key === 'ArrowRight') navigate(1)
  if (e.key === 'ArrowLeft') navigate(-1)
  if (e.ctrlKey && e.key === 'z') $('undo').click()
}
$('help').onclick = () => document.querySelector('dialog').showModal()
$('close').onclick = () => document.querySelector('dialog').close()
$('upload').onclick = () => $('file').click()
$('save').onclick = () => {
  if (!source) return
  const data = JSON.stringify({
    version: 1,
    name,
    source,
    settings,
    controls: values(),
    view: { zoom, cx, cy, chosen, selectX, focusX },
  })
  const u = URL.createObjectURL(new Blob([data], { type: 'application/octet-stream' }))
  const a = document.createElement('a')
  a.href = u
  a.download = name.replace(/\.[^.]+$/, '') + '.pmbus'
  a.click()
  setTimeout(() => URL.revokeObjectURL(u), 10000)
}
async function openImage(url, label, project = null, job = ++signal) {
  if (job !== signal) return
  if (!/^data:image\/(png|jpe?g|bmp|webp|x-ms-bmp);base64,/i.test(url))
    throw Error('仅支持 PNG、JPEG、BMP、WebP')
  const image = new Image()
  image.src = url
  await image.decode()
  if (job !== signal) return
  if (Math.max(image.width, image.height) > 32767) throw Error('单边超过 32767 像素，请先截取有效区域')
  if (image.width * image.height > 32000000) throw Error('原图超过 3200 万像素，请先截取有效区域')
  const cv = document.createElement('canvas')
  cv.width = image.width
  cv.height = image.height
  const ctx = cv.getContext('2d')
  ctx.drawImage(image, 0, 0)
  const pixels = ctx.getImageData(0, 0, cv.width, cv.height)
  if (project) validate(project, cv.width, cv.height)
  originalImage = img = image
  originalPixels = im = pixels
  warpKey = ''
  source = url
  name = label
  hist = []
  settings = project?.settings || { commands: settings.commands }
  chosen = 0
  selectX = focusX = null
  $('fileName').textContent = label
  $('size').textContent = image.width + ' × ' + image.height
  loadSettings(project?.controls)
  tool('pan')
  analyze()
  fit()
  if (!project?.view) {
    const idx = result.transactions.findIndex((t) => t.start && t.words.length)
    if (idx > 0) {
      chosen = idx
      render()
    }
  }
  if (project?.view) {
    const v = project.view
    zoom = clamp(v.zoom, 1, 40)
    cx = v.cx
    cy = v.cy
    chosen = clamp(v.chosen, 0, Math.max(0, result.transactions.length - 1))
    selectX = v.selectX
    focusX = v.focusX
    render()
  }
}
function validate(p, w, h) {
  const s = p.settings
  if (s?.commands) Features.validateMap(s.commands)
  if (s?.quad && !Geometry.check(s.quad, w, h)) throw Error('无效四角坐标')
  if (s?.quad) {
    const [a, b, c, d] = s.quad
    const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1])
    w = Math.round((dist(a, b) + dist(c, d)) / 2)
    h = Math.round((dist(a, d) + dist(b, c)) / 2)
    if (w < 10 || h < 10 || Math.max(w, h) > 32767 || w * h > 32000000) throw Error('校正区域大小不合适')
  }
  const ok = (v) => Number.isFinite(v)
  if (
    !s ||
    typeof s !== 'object' ||
    Array.isArray(s) ||
    [s.sda, s.scl].some((v) => v != null && (!ok(v) || v < 0 || v >= 360)) ||
    (s.levels &&
      Object.values(s.levels).some(
        (a) =>
          !Array.isArray(a) ||
          a.length !== 2 ||
          !a.every(Number.isInteger) ||
          a[0] < 0 ||
          a[0] >= a[1] ||
          a[1] >= h,
      )) ||
    (s.offset != null && (!Number.isInteger(s.offset) || s.offset < 0 || s.offset > 8)) ||
    (s.edits && Object.values(s.edits).some((v) => ![-1, 0, 1].includes(v))) ||
    (s.shifts && Object.values(s.shifts).some((v) => !ok(v) || v < 0 || v > w)) ||
    (s.anchor &&
      (!ok(s.anchor.x) ||
        s.anchor.x < 0 ||
        s.anchor.x > w ||
        !Number.isInteger(s.anchor.bit) ||
        s.anchor.bit < 0 ||
        s.anchor.bit > 8)) ||
    (s.period != null && (s.period > w || s.origin < 0 || s.origin > w)) ||
    (p.view &&
      (!Number.isInteger(p.view.chosen) ||
        [p.view.focusX, p.view.selectX].some((v) => v != null && !ok(v)))) ||
    (p.controls &&
      (typeof p.controls !== 'object' ||
        Array.isArray(p.controls) ||
        Object.values(p.controls).some((v) => !['string', 'number'].includes(typeof v)) ||
        (p.controls.type != null && !['Auto', ...Object.keys(Bus.forms)].includes(p.controls.type)) ||
        (p.controls.pec != null && !['on', 'off', 'auto'].includes(p.controls.pec)))) ||
    (s.marks && s.marks.length > 32768) ||
    (s.snap != null && typeof s.snap !== 'boolean') ||
    (s.origin != null && s.period == null) ||
    [s.levels, s.edits, s.shifts, s.anchor].some(
      (v) => v != null && (typeof v !== 'object' || Array.isArray(v)),
    ) ||
    typeof p.name !== 'string' ||
    (s.period != null && (!ok(s.period) || s.period < 1 || !ok(s.origin))) ||
    (s.roi &&
      (!Array.isArray(s.roi) ||
        s.roi.length !== 4 ||
        !s.roi.every(Number.isInteger) ||
        s.roi[0] < 0 ||
        s.roi[1] < 0 ||
        s.roi[2] > w ||
        s.roi[3] > h ||
        s.roi[2] <= s.roi[0] ||
        s.roi[3] <= s.roi[1])) ||
    (s.marks &&
      (!Array.isArray(s.marks) ||
        s.marks.some(
          (m) => !ok(m.x) || m.x < 0 || m.x > w || !['START', 'STOP', 'ignore'].includes(m.kind),
        ))) ||
    (s.anchor && s.anchor.role && !['ADDR', 'CMD', 'DATA', 'PEC'].includes(s.anchor.role)) ||
    (p.view && ![p.view.zoom, p.view.cx, p.view.cy, p.view.chosen].every(ok))
  )
    throw Error('工程参数无效')
}
async function openFile(f) {
  if (!f) return
  const job = ++signal
  try {
    if (f.size > (f.name.toLowerCase().endsWith('.pmbus') ? 120e6 : 80e6)) throw Error('文件过大，请先裁剪')
    if (f.name.toLowerCase().endsWith('.pmbus')) {
      const p = JSON.parse(await f.text())
      if (p.version !== 1) throw Error('无法识别的工程版本')
      await openImage(p.source, p.name, p, job)
    } else {
      const fr = new FileReader()
      const url = await new Promise((resolve, reject) => {
        fr.onload = () => resolve(fr.result)
        fr.onerror = reject
        fr.readAsDataURL(f)
      })
      await openImage(url, f.name, null, job)
    }
    if (job === signal) $('examples').value = ''
  } catch (e) {
    if (job === signal) toast('加载失败 · ' + e.message)
  }
}
$('file').onchange = (e) => {
  openFile(e.target.files[0])
  e.target.value = ''
}
document.onpaste = (e) => {
  const f = e.clipboardData.files[0]
  if (f) {
    e.preventDefault()
    openFile(f)
  }
}
document.ondragover = (e) => {
  e.preventDefault()
  $('drop').hidden = false
}
document.ondragleave = (e) => {
  if (!e.relatedTarget) $('drop').hidden = true
}
document.ondrop = (e) => {
  e.preventDefault()
  $('drop').hidden = true
  openFile(e.dataTransfer.files[0])
}
for (const form in Bus.forms) opt($('type'), form, form)
opt($('examples'), '加载示例…', '')
demos.forEach((d, i) => opt($('examples'), '示例 · ' + d.name, i))
function syncSurface() {
  const key = JSON.stringify(settings.quad || null)
  if (!originalPixels || warpKey === key) return
  if (!settings.quad) {
    im = originalPixels
    img = originalImage
  } else {
    im = Geometry.rectify(originalPixels, settings.quad)
    img = document.createElement('canvas')
    img.width = im.width
    img.height = im.height
    img.getContext('2d').putImageData(new ImageData(im.data, im.width, im.height), 0, 0)
  }
  warpKey = key
  $('size').textContent = im.width + ' × ' + im.height + (settings.quad ? ' · 已校正' : '')
  zoom = 1
  cx = img.width / 2
  cy = img.height / 2
}
function setQuad(quad) {
  if (quad && !Geometry.check(quad, originalPixels.width, originalPixels.height))
    return toast('请依次点选四角，避免交叉。')
  checkpoint()
  settings = { quad, commands: settings.commands }
  try {
    syncSurface()
  } catch (e) {
    settings = JSON.parse(hist.pop())
    toast(e.message)
    return
  }
  $('time').value = ''
  chosen = 0
  selectX = focusX = null
  tool('pan')
  analyze()
  fit()
}
function renderTools(t) {
  const m = t?.meaning
  $('meaning').textContent = m
    ? [
        m.cmd + '  ' + m.name,
        m.page != null ? 'PAGE ' + m.page : '',
        m.phase != null ? 'PHASE ' + m.phase : '',
        m.raw,
        m.value != null ? m.format + '  ' + m.value : '',
        m.note && !m.note.startsWith('命令表预期') ? m.note : '',
        !m.trusted ? '仅供复核' : '',
      ]
        .filter(Boolean)
        .join('　·　')
    : ''
  $('mapInfo').textContent = settings.commands
    ? Object.keys(settings.commands).length + ' 条自定义命令'
    : '内置常用命令'
  $('measure').replaceChildren()
  const ns = +$('time').value
  if (result.measure.rows.length) {
    const label = document.createElement('small')
    label.textContent = '最小 / 中位 / 最大（' + (ns > 0 ? 'ns' : 'px') + '），点击定位最小值'
    $('measure').append(label)
    for (const r of result.measure.rows) {
      const b = button(
        r.k + '  ' + [r.min, r.median, r.max].map((v) => num(v * (ns > 0 ? ns : 1))).join(' / '),
        () => jump(r.x),
      )
      $('measure').append(b)
    }
  }
  $('comparison').replaceChildren()
  $('pin').disabled = !t?.bits.length
  $('removePin').hidden = !reference
  if (reference && t) {
    const diff = Features.compare(reference.sequence, t)
    const desc = diff.equal
      ? '可见位及事件一致'
      : diff.at
        ? '第 ' + diff.at + ' 项不同，预期 ' + diff.expected + '，实际 ' + diff.observed
        : '无可确认的差异'
    const b = button(
      reference.name + ' · ' + desc + (diff.unknown ? '，' + diff.unknown + ' 位未知' : ''),
      () => jump(diff.x),
    )
    b.title = '比较目标为 ' + reference.name + ' 的第 ' + (reference.tx + 1) + ' 个事务'
    $('comparison').append(b)
  }
}
$('pin').onclick = () => {
  const t = result.transactions[chosen]
  if (!t) return
  reference = { sequence: Features.sequence(t), name, tx: chosen }
  renderTools(t)
  toast('已保留参考帧，打开另一张图片或选择不同事务即可比较')
}
$('removePin').onclick = () => {
  reference = null
  renderTools(result.transactions[chosen])
}
$('loadMap').onclick = () => $('mapFile').click()
$('mapFile').onchange = async (e) => {
  const f = e.target.files[0]
  e.target.value = ''
  if (!f) return
  try {
    if (f.size > 1024 * 1024) throw Error('命令表超过 1 MB')
    const commands = Features.validateMap(JSON.parse(await f.text()))
    checkpoint()
    settings.commands = commands
    decode()
  } catch (e) {
    toast('加载命令表失败 · ' + e.message)
  }
}
$('resetMap').onclick = () => {
  checkpoint()
  delete settings.commands
  decode()
}

async function demo(i) {
  if (i === '') return
  const d = demos[i]
  $('examples').value = i
  const job = ++signal
  await openImage(d.url, d.file, null, job)
  if (job !== signal) return
  $('type').value = d.form
  $('speed').value = d.speed
  decode()
}
$('examples').onchange = (e) => demo(e.target.value)
new ResizeObserver(draw).observe(plot)
demo(0)

// Logical levels, transition positions and annotated intervals share one time axis.
const diagrams = [
 ['START','起始条件','总线空闲时两线都为高。SCL 保持高电平，SDA 先下降，随后 SCL 拉低，开始发送地址最高位。',
 [1,330,415,500,585,670],[1,255,365,535],[[200,310,'START ↓'],[415,500,'A6 = 1'],[585,670,'A5 = 0']]],
 ['STOP','停止条件','应答结束后，主机在 SCL 为低时确保 SDA 为低。SCL 升高后，SDA 再由低变高，总线回到空闲。',
 [0,160,245,340,425,510],[1,285,580],[[160,245,'第 8 拍'],[340,425,'ACK'],[530,630,'STOP ↑']]],
 ['ACK','应答 · 第九拍为低','发送方在第八拍结束后释放 SDA，接收方在第九拍高电平期间将 SDA 保持为低。图中末位为 1，若末位为 0，进入 ACK 时可能看不到下降沿。',
 [0,150,255,335,440,520,625],[0,295,475,665],[[150,255,'第 7 拍'],[335,440,'D0 = 1'],[520,625,'ACK · 0']]],
 ['NACK','无应答 · 第九拍为高','第九拍 SCL 为高时，SDA 保持高。地址写入时这通常表示未收到从机应答。读操作的最后一个字节由主机发出 NACK，表示正常结束。图中随后产生 STOP。',
 [0,160,245,340,425,510],[0,285,465,580],[[160,245,'D0 = 0'],[340,425,'NACK · 1'],[530,630,'STOP ↑']]],
 ['Sr','重复起始 · Repeated START','命令应答后，主机在 SCL 为低时释放 SDA，再升高 SCL，随后拉低 SDA。中间没有 STOP，常用于从写命令切换到读地址。',
 [0,155,250,355,500,600,695],[0,300,425,550],[[155,250,'命令 ACK'],[375,475,'Sr ↓'],[600,695,'地址 A6']]],
 ['RESEND','失败后重发 · 一种常见顺序','示例中地址未获应答，主机发出 STOP，等待总线空闲后重新 START，再发送地址。重发由主机策略决定，没有专用分隔符。要确认重发，还需比较两次地址和命令。',
 [0,140,210,300,575,650,720],[1,255,350,525,610],[[140,210,'NACK'],[315,385,'STOP ↑'],[395,480,'空闲'],[490,560,'START ↓'],[650,720,'地址 A6']]],
 ['低时钟延展','SCL 低电平延长','比较相邻时钟的低电平宽度。等待 SCL 实际升高后再采样 SDA，固定周期标尺可能错位。仅凭两条波形无法区分从机延展与主机暂停。',
 [0,140,225,305,390,640,725],[1,265,455],[[140,225,'1'],[305,390,'0'],[390,640,'低电平延长'],[640,725,'1']]]
]
function showDiagram(i){
 const [key,title,desc,clock,data,regions]=diagrams[i]
 const color=(k,f)=>vis[k]?pickColor(vis[k].u):f
 const trace=(name,seq,y,c)=>{
  let [v,...edges]=seq
  let path='M100 '+(y-v*58)
  for(const x of edges){v=1-v;path+=' H'+x+' V'+(y-v*58)}
  return '<g fill="'+c+'"><text x="14" y="'+(y-24)+'" font-weight="bold">'+name+'</text><text x="76" y="'+(y-53)+'">1</text><text x="76" y="'+(y+5)+'">0</text><path d="'+path+' H770" stroke="'+c+'" fill="none" stroke-width="3.5" stroke-linejoin="round"/></g>'
 }
 const bands=regions.map(([l,r,label])=>'<rect x="'+l+'" y="42" width="'+(r-l)+'" height="200" fill="#86baff" opacity=".13"/><text fill="#ddecff" text-anchor="middle" x="'+((l+r)/2)+'" y="28">'+label+'</text><path stroke="#8bb6e8" stroke-dasharray="4 5" opacity=".6" d="M'+((l+r)/2)+' 42v200"/>').join('')
 $('guideGraph').innerHTML='<svg viewBox="0 0 790 260" role="img" aria-label="'+title+'" font-size="14">'+bands+trace('SCL',clock,115,color('scl','#ffda44'))+trace('SDA',data,222,color('sda','#36e1f1'))+'</svg>'
 $('guideName').textContent=title
 $('guideText').textContent=desc
 $('guideNote').textContent=(vis.scl&&vis.sda?'沿用当前通道色相':'未识别的通道使用默认色')+' · 阴影标出关键时段，虚线标出观察位置。逻辑示意图，时间未按比例绘制。'
 Array.from($('guideTabs').children).forEach((b,j)=>b.setAttribute('aria-pressed',String(i===j)))
}
diagrams.forEach(([key],i)=>$('guideTabs').append(button(key,()=>showDiagram(i))))
$('guideOpen').onclick=()=>{
 showDiagram(Math.max(0,diagrams.findIndex(([k])=>k===$('event').value)))
 $('guide').showModal()
}
$('guideClose').onclick=()=>$('guide').close()
