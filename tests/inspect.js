const fs = require('fs'),
  V = require('../src/vision')
for (const x of require('./sources.json')) {
  if (process.argv.length > 2 && !process.argv.slice(2).includes(String(x.key))) continue
  const data = fs.readFileSync((process.env.SCOPE_BUF || './buf') + '/' + x.key)
  const r = V.observe({ width: x.w, height: x.h, data })
  console.log(
    x.key,
    x.w,
    x.h,
    r.list.map((c) => c.u + ':' + c.hi + '-' + c.lo + '/' + c.clock.toFixed(1)).join(' '),
    '|',
    r.scl?.u,
    r.sda?.u,
    r.per,
    r.events?.map((e) => e.kind + '@' + Math.round(e.x)).join(),
    r.bits
      ?.map((p) => (p.v < 0 ? '?' : p.v))
      .join('')
      .slice(0, 90),
  )
}
