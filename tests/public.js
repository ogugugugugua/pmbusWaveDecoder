// Run locally on RGBA buffers prepared by corpus.py. No sample-specific settings
// are ever passed to the automatic pass.
const V = require('../src/vision'),
  B = require('../src/protocol'),
  fs = require('fs'),
  path = require('path')
const ref = require('./reference.json'),
  index = require('./sources.json')
const G = require('../src/geometry')
const root = process.argv[2],
  results = []
for (const x of index) {
  const file = path.join(root, String(x.key))
  if (!fs.existsSync(file)) continue
  const im = { data: fs.readFileSync(file), width: x.w, height: x.h }
  const gt = ref[x.key],
    r = V.observe(im),
    a = B.analyze(r)
  const prefixOf = (a) =>
    a.transactions
      .filter((t) => t.start)
      .flatMap((t) => t.words)
      .slice(0, 10)
      .map((w) => B.hex(w.v) + (w.ack === 1 ? 'N' : w.ack === 0 ? 'A' : '?'))
      .join(' ')
  const prefix = prefixOf(a)
  const record = {
    key: x.key,
    clock: r.scl?.u,
    data: r.sda?.u,
    pulses: r.bits?.length || 0,
    edges: r.events?.length || 0,
    prefix,
  }
  if (gt?.prefix != null) {
    record.expected = gt.prefix
    record.match =
      prefix.startsWith(gt.prefix) && (!gt.conflict || a.issues.some((i) => i.msg.includes('应答位与')))
  } else if (gt?.manual) {
    const manual = V.observe(im, gt.manual),
      q = B.analyze(manual, gt.manual)
    record.manualExpected = gt.local
    record.manualObservation = q.marks.find((m) => m.x === gt.manual.origin)?.kind
    record.manualMatch = record.manualObservation === gt.local
  }
  if (gt?.events) {
    record.eventSequence = r.events?.map((e) => e.kind) || []
    record.visibleMatch =
      record.match &&
      prefix === gt.prefix &&
      record.pulses === gt.prefix.split(' ').length * 9 &&
      record.eventSequence.join(' ') === gt.events.join(' ')
  }
  if (gt?.calibration) {
    const c = gt.calibration
    const corrected = c.quad ? G.rectify(im, c.quad) : im
    record.manualObservation = prefixOf(B.analyze(V.observe(corrected, c), c))
    record.manualMatch = record.manualObservation.startsWith(gt.prefix)
    record.manualExpected = gt.prefix
  }
  results.push(record)
  if (gt) console.log(JSON.stringify(record))
}
fs.writeFileSync(path.join(__dirname, 'public-results.json'), JSON.stringify(results, null, 1))
console.log(
  'Loaded',
  results.length,
  'with pulses',
  results.filter((r) => r.pulses > 0).length,
  'with edges',
  results.filter((r) => r.edges > 0).length,
)
console.log(
  'Prefix checks',
  results.filter((r) => r.match).length,
  '/',
  results.filter((r) => r.expected).length,
)

console.log(
  'Visible pulse count, bytes, ACK and events',
  results.filter((r) => r.visibleMatch).length,
  '/',
  results.filter((r) => r.visibleMatch != null).length,
)
console.log(
  'Calibrated checks',
  results.filter((r) => r.manualMatch).length,
  '/',
  results.filter((r) => r.manualExpected).length,
)
