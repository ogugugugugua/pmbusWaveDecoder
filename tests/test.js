const V = require('../src/vision'),
  B = require('../src/protocol'),
  fs = require('fs'),
  assert = require('node:assert/strict')
const fixtures = require('./fixtures/truth.json')
assert.equal(B.crc([...Buffer.from('123456789')]), 244)
const results = []
const expectedDiagnostics = {
  bad: 'PEC 不匹配',
  missing: '未见 PEC',
  nack: '未见从机 ACK',
  short: '长度不足',
  endack: '读末尾仍为 ACK',
  early: '提前 NACK',
  occlusion: '部分被遮挡',
}
for (const t of fixtures) {
  const data = fs.readFileSync(__dirname + '/fixtures/' + t.file + '.rgba')
  const r = V.observe({ width: data.length / 1800, height: 450, data })
  const a = B.analyze(r, { type: t.form, pec: t.pec || t.fault === 'missing' ? 'on' : 'off' })
  const bits = r.bits || []
  const correct = t.samples.filter(
    ([x, v], i) => bits[i]?.v === v && Math.abs(x - bits[i].x) < t.period * 0.34,
  ).length
  const evs = t.events.filter(
    ([k, x], i) => r.events?.[i]?.kind === k && Math.abs(r.events[i].x - x) < t.period * 0.34,
  ).length
  const ok =
    correct === t.samples.length &&
    evs === t.events.length &&
    bits.length === correct &&
    r.events?.length === evs
  const d = a.issues.map((i) => i.msg).join(' ')
  console.log(
    t.file,
    ok ? 'OK' : 'FAIL',
    correct + '/' + t.samples.length,
    bits.length,
    evs + '/' + t.events.length,
    r.scl?.u,
    r.sda?.u,
    r.per,
    d.slice(0, 90),
  )
  if (ok && !t.crop) {
    assert.equal(a.transactions.length, t.repeat, t.file)
    for (const transaction of a.transactions) {
      assert.deepEqual(
        transaction.words.map((w) => w.v),
        t.words,
        t.file,
      )
      assert.deepEqual(
        transaction.words.map((w) => w.ack),
        t.acks,
        t.file,
      )
      if (t.pec && !['short', 'bad'].includes(t.fault))
        assert.equal(transaction.pec.expected, t.words.at(-1), t.file)
    }
    if (t.stretch)
      assert(
        bits.some((p) => p.stretch),
        t.file,
      )
    if (t.fault) assert(d.includes(expectedDiagnostics[t.fault]), t.file)
    else assert(!a.issues.some((i) => i.severity === 'error'), t.file)
  }
  if (t.crop) {
    assert.equal(B.alignments(bits, null).length, 9)
    const hits = B.search(bits, [0x21, 0x34])
    assert.equal(hits[0].score, 1)
    const aligned = B.alignments(bits, { x: bits[hits[0].pos + 8].x, bit: 8 })
    assert.equal(aligned[0].words[0].v, 0x21)
    assert(!a.transactions[0].pec)
  }
  results.push({
    case: t.file,
    ok,
    correct,
    expected: t.samples.length,
    detected: bits.length,
    events: evs,
    diagnostic: d,
  })
}
fs.writeFileSync(__dirname + '/synthetic-results.json', JSON.stringify(results, null, 2))

assert.deepEqual(
  results.filter((r) => !r.ok),
  [],
)
console.log('Complete pixel-to-bit/event matches', results.filter((r) => r.ok).length, '/', results.length)
// A failed PEC and an unacknowledged PEC are independent observations.
function frame(bytes, acks) {
  const bits = bytes
    .flatMap((v, i) => [...Array.from({ length: 8 }, (_, j) => (v >> (7 - j)) & 1), acks[i]])
    .map((v, i) => ({ v, x: i + 1, l: i + 0.5, r: i + 1.5 }))
  return {
    bits,
    events: [
      { kind: 'START', x: 0 },
      { kind: 'STOP', x: bits.length + 1 },
    ],
  }
}
const failed = B.analyze(frame([128, 33, 52, 18, 206], [0, 0, 0, 0, 1]), { type: 'Write Word', pec: 'on' })
assert.equal(failed.transactions[0].pec.expected, 202)
assert(failed.issues.some((i) => i.msg.includes('PEC 阶段')))
assert(failed.issues.some((i) => i.msg.includes('PEC 不匹配')))
assert(B.analyze(frame([129], [0])).issues.some((i) => i.msg.includes('没有返回数据')))
assert(
  B.analyze(frame([128, 33, 52, 18], [0, 0, 0, 0]), { type: 'Write Word', pec: 'off' }).issues.every(
    (i) => i.severity !== 'error',
  ),
)
