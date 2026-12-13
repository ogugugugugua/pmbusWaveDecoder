const B = require('../src/protocol'),
  V = require('../src/vision'),
  G = require('../src/geometry'),
  F = require('../src/features')
const assert = require('node:assert/strict')
function frame(bytes, sr = 0, read = false) {
  const bits = bytes
    .flatMap((v, i) => [
      ...Array.from({ length: 8 }, (_, j) => (v >> (7 - j)) & 1),
      +(read && i === bytes.length - 1),
    ])
    .map((v, i) => ({ v, x: i + 1, l: i + 0.7, r: i + 1.3 }))
  const events = [
    { kind: 'START', x: 0 },
    ...(sr ? [{ kind: 'Sr', x: sr * 9 + 0.5 }] : []),
    { kind: 'STOP', x: bits.length + 1 },
  ]
  return { bits, events, per: 1 }
}
function crc(bytes) {
  // Independent whole-polynomial reduction in GF(2)
  let n = bytes.reduce((v, b) => (v << 8n) | BigInt(b), 0n) << 8n
  for (let i = bytes.length * 8 - 1; i >= 0; i--) if (n & (256n << BigInt(i))) n ^= 263n << BigInt(i)
  return Number(n)
}
const diag = (result, text) => result.issues.some((i) => i.msg.includes(text))
const check = (obs, config) => B.analyze(obs, config).transactions[0]
let total = 0
for (const type in B.forms)
  for (const pec of ['on', 'off', 'auto'])
    for (let addr = 0; addr <= 127; addr++) {
      const rx = type.includes('Read') || type === 'Receive Byte'
      const sr = type.includes('Read') ? 2 : 0
      const n = B.forms[type],
        len = n < 0 ? (addr & 1 ? 1 : 32) : n
      const words = type === 'Receive Byte' ? [addr * 2 + 1] : [addr * 2, 0xd0, ...(sr ? [addr * 2 + 1] : [])]
      if (n === -1) words.push(len)
      for (let j = 0; j < len; j++) words.push((addr * 37 + j * 117) & 255)
      const protect = pec === 'on' || (pec === 'auto' && addr % 3 !== 1)
      const expected = crc(words)
      assert.equal(B.crc(words), expected)
      if (protect) words.push(expected)
      const a = B.analyze(frame(words, sr, rx), { type, pec, addr })
      const t = a.transactions[0]
      assert.equal(a.transactions.length, 1)
      assert(!t.error && t.complete, JSON.stringify([type, pec, addr, a.issues]))
      assert.deepEqual(
        t.words.map((w) => w.v),
        words,
      )
      assert.equal(t.addr, addr)
      assert.equal(t.read, rx)
      assert.equal(t.pec?.actual, protect ? expected : undefined)
      if (rx) assert(t.words.at(-1).normal)
      if (n === -1) assert.equal(t.words.find((w) => w.kind === 'COUNT').v, len)
      total++
    }
console.log(total, 'valid frames across all forms, PEC policies and 7-bit address patterns')
for (const n of [0, 33, 255]) {
  const a = B.analyze(frame([0x80, 0xd0, n, ...Array(n).fill(128)]), { type: 'Block Write', pec: 'off' })
  assert(diag(a, '长度超出'))
}
assert(diag(B.analyze(frame([128, 1, 2, 3]), { type: 'Block Write', pec: 'off' }), '长度不足'))
assert(diag(B.analyze(frame([128, 1, 1, 3, 4]), { type: 'Block Write', pec: 'off' }), '额外字节'))
assert(diag(B.analyze(frame([128, 1, 131, 1], 2, true), { type: 'Read Byte', pec: 'off' }), '地址不一致'))
assert(diag(B.analyze(frame([128, 1, 128, 1], 2), { type: 'Read Byte', pec: 'off' }), '未见读方向'))
assert(
  diag(B.analyze(frame([128, 1, 4, 129, 1], 3, true), { type: 'Read Byte', pec: 'off' }), '标准读事务不符'),
)
assert(diag(B.analyze(frame([128, 1, 3]), { type: 'Read Byte', pec: 'off' }), '方向与预期'))
assert(diag(B.analyze(frame([128, 1, 3]), { type: 'Write Byte', pec: 'off', addr: 0x20 }), '与设定'))
assert(diag(B.analyze(frame([128, 1, 3]), { type: 'Write Byte' }), '未见 PEC'))
assert(diag(B.analyze(frame([128]), { type: 'Write Byte' }), '未见命令'))
assert(diag(B.analyze(frame([129, 2], 0, true), { type: 'Read Byte', pec: 'off' }), '未见命令及重复'))
assert(diag(B.analyze(frame([128, 1, 0x01, 0]), { pec: 'off' }), '计数为 1'))
assert(diag(B.analyze(frame([128, 1, 0x01]), { time: 20, speed: 1000 }), '标称速率'))
const good = [128, 33, 52, 18, 202],
  config = { type: 'Write Word', pec: 'on' }
for (let i = 0; i < 45; i++) {
  const im = frame(good)
  im.bits[i].v = -1
  const t = B.analyze(im, config)
  assert(diag(t, '未知位') || diag(t, '读写方向不确定'))
  if (i % 9 !== 8) assert(!diag(t, '校验通过'))
  const clip = frame(good)
  clip.events.pop()
  clip.bits = clip.bits.slice(0, i)
  const p = check(clip, config)
  assert(!p.complete && !p.pec)
}
for (let skip = 0; skip < 9; skip++) {
  const a = frame(good)
  a.bits = a.bits.slice(9 - skip)
  a.events = []
  const t = check(a, { prior: [33, 52, 18] })
  assert.equal(t.segments[0].skip, skip)
  assert(!t.pec && t.partial)
  for (let bit = 0; bit < 9; bit++) {
    const t = check(a, { anchor: { x: a.bits[skip + bit].x, bit } })
    assert.equal(t.segments[0].skip, skip)
  }
}
const contexts = {}
function write(cmd, body, addr = 64, change = '') {
  const a = [addr * 2, cmd, ...body]
  if (change !== 'missing') a.push(crc(a) ^ (change === 'corrupt' ? 1 : 0))
  const f = frame(a)
  if (change === 'nack') f.bits.at(-1).v = 1
  if (change === 'cut') f.events.pop()
  if (change === 'weak') f.events[0].weak = true
  if (change === 'unknown') f.bits[8].v = -1
  return check(f, { type: body.length === 1 ? 'Write Byte' : 'Write Word' })
}
function desc(cmd, body, addr = 64, change = '', config = {}) {
  return F.describe(write(cmd, body, addr, change), contexts, config)
}
assert.equal(desc(0, [2]).page, 2)
assert.equal(desc(4, [3]).phase, 3)
assert.equal(desc(32, [23]).value, 'Linear · N=-9')
assert.equal(desc(33, [0, 2]).value, '1 V')
for (const fail of ['missing', 'corrupt', 'cut', 'nack', 'weak', 'unknown']) {
  assert(!desc(0, [5], 64, fail).trusted)
  assert(!desc(32, [25], 64, fail).trusted)
  assert.equal(desc(33, [0, 2]).page, 2)
  assert.equal(desc(33, [0, 2]).value, '1 V')
}
assert.equal(desc(33, [0, 2], 65).value, undefined)
assert.equal(desc(33, [0, 2], 65, '', { exponent: -8 }).value, '2 V')
assert.equal(desc(0, [1]).phase, undefined)
assert.equal(desc(33, [0, 2]).value, undefined)
assert.equal(desc(32, [32]).value, 'VID')
assert.equal(desc(33, [0, 2]).value, undefined)
assert.equal(desc(0, [2]).page, 2)
assert.equal(desc(34, [0, 254]).value, '-1 V')
assert.equal(desc(0x88, [0xfa, 0xff]).value, '-3 V')
assert.equal(desc(0x88, [2, 8]).value, '4 V')
assert.equal(desc(0x79, [2, 128]).value, 'CML · VOUT')
assert.equal(desc(33, [0], 64, 'cut').value, undefined)
const cm = { commands: F.validateMap(require('../commands.example.json')) }
assert.equal(desc(0xd0, [200, 0], 64, '', cm).value, '1 V')
assert.equal(desc(0xd0, [56, 255], 64, '', cm).value, '-1 V')
assert.equal(desc(0xd1, [2], 64, '', cm).value, '0.81 V')
assert.equal(desc(0xd2, [0, 2], 64, '', cm).value, '1 V')
assert.equal(desc(0xd4, [65, 66], 64, '', cm).value, 'AB')
for (const m of [
  [],
  null,
  { '0x0A': { name: 'a', format: 'direct', b: 0, m: 0, R: 1 } },
  { '0xD0': { name: 'x', format: 'vid', values: true } },
  { foo: 1 },
])
  assert.throws(() => F.validateMap(m))
const r = check(frame(good), config),
  seq = F.sequence(r)
assert(F.compare(seq, r).equal)
const ref = frame(good)
ref.bits[7].v = -1
assert.equal(F.compare(seq, check(ref, config)).unknown, 1)
ref.bits[7].v = 1
assert.equal(F.compare(seq, check(ref, config)).at, 9)
const tm = F.timing(
  {
    per: 10,
    clockEdges: [
      { x: 2, v: 0 },
      { x: 6, v: 1 },
      { x: 12, v: 0 },
      { x: 13, v: 1 },
    ],
    dataEdges: [{ x: 3, v: 1 }],
    events: [
      { x: 0, kind: 'START' },
      { x: 16, kind: 'STOP' },
    ],
  },
  250,
  400,
)
assert.equal(tm.freq, 400)
for (const [key, n] of Object.entries({
  tHIGH: 6,
  tLOW: 1,
  'tSU:DAT': 3,
  'tHD:DAT': 1,
  'tHD:STA': 2,
  'tSU:STO': 3,
}))
  assert.equal(tm.rows.find((r) => r.k === key).min, n)
assert(tm.notes.length)
const im = { width: 80, height: 50, data: new Uint8ClampedArray(80 * 50 * 4) }
assert(!V.observe(im).bits?.length)
for (let i = 0; i < im.data.length; i += 4) {
  im.data[i] = 255
  im.data[i + 3] = 255
}
assert(!V.observe(im).bits?.length)
const quad = [
  [0, 0],
  [80, 0],
  [80, 50],
  [0, 50],
]
for (const q of [
  [],
  quad.slice().reverse(),
  [
    [0, 0],
    [80, 50],
    [80, 0],
    [0, 50],
  ],
  [
    [0, 0],
    [90, 0],
    [80, 50],
    [0, 50],
  ],
])
  assert.throws(() => G.rectify(im, q))
for (let i = 0; i < im.data.length; i++) im.data[i] = (i * 13) % 256
const out = G.rectify(im, quad)
assert(out.data.every((v, i) => Math.abs(v - im.data[i]) <= 1))
let seed = 628
function rand(n) {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
  return seed % n
}
for (let k = 0; k < 1000; k++) {
  const bits = [],
    events = []
  for (let i = 0; i < rand(150) + 10; i++) {
    const x = i * 10
    if (rand(10) === 0) events.push({ kind: ['START', 'Sr', 'STOP'][rand(3)], x })
    else bits.push({ x, l: x - 3, r: x + 3, v: rand(3) - 1 })
  }
  const a = B.analyze(
    { bits, events },
    { type: ['Auto', ...Object.keys(B.forms)][rand(9)], pec: ['auto', 'on', 'off'][rand(3)] },
  )
  for (const t of a.transactions) {
    assert(t.bits.length >= t.words.length * 8)
    assert(!t.pec || (t.start && t.stop))
    F.describe(t, {})
  }
}
console.log(
  'Invalid transactions, all offsets, state isolation, conversions, timing, calibration, reference and 1000 malformed or truncated input sequences OK',
)
const clipped = frame(good)
clipped.events = []
clipped.bits = clipped.bits.slice(9)
for (const role of ['CMD', 'PEC']) {
  const tx = check(clipped, {
    ...config,
    anchor: { x: clipped.bits[role === 'CMD' ? 0 : 27].x, bit: 0, role },
  })
  assert.deepEqual(
    tx.words.map((w) => w.kind),
    ['CMD', 'DATA L', 'DATA H', 'PEC'],
  )
  assert(!tx.complete && !tx.pec && tx.words.every((w) => w.speculative))
}
console.log('Cropped role anchors keep inferred fields provisional')
