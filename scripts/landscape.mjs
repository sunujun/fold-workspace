// Original landscape, generated once at 2x so the board doesn't animate SVG filters.
import sharp from 'sharp'
let state = 9405
function rnd() {
  state = (Math.imul(state, 1664525) + 1013904223) >>> 0
  return state / 4294967296
}
let svg = `<svg width="2520" height="396" viewBox="0 0 1260 198" xmlns="http://www.w3.org/2000/svg">
<defs>
 <linearGradient id="sky" x2="0" y2="1"><stop stop-color="#9fb3f9"/><stop offset=".37" stop-color="#cfcafb"/><stop offset=".62" stop-color="#ffd6cb"/><stop offset="1" stop-color="#ffdfab"/></linearGradient>
 <linearGradient id="wash"><stop stop-color="#ebeaff"/><stop offset=".26" stop-color="#e9e8fe"/><stop offset=".42" stop-color="#e8e8ff" stop-opacity=".9"/><stop offset=".64" stop-color="#ebeaff" stop-opacity=".08"/><stop offset=".8" stop-color="#eef0ff" stop-opacity="0"/></linearGradient>
 <radialGradient id="glow"><stop stop-color="#fff2c2" stop-opacity=".9"/><stop offset="1" stop-color="#ffd2c2" stop-opacity="0"/></radialGradient>
 <linearGradient id="water" x2="0" y2="1"><stop stop-color="#f6d6da"/><stop offset="1" stop-color="#979ee8"/></linearGradient>
</defs><path fill="url(#sky)" d="M0 0H1260V198H0Z"/><ellipse cx="958" cy="83" rx="211" ry="151" fill="url(#glow)"/>
<circle cx="958" cy="85" r="37" fill="#fff9db"/>`
function edge(a, b, scale) {
  const [x, y] = a,
    [X, Y] = b
  if (X - x < 2.4) return 'L' + X.toFixed(1) + ' ' + Y.toFixed(1) + ' '
  const mid = [(x + X) / 2, (y + Y) / 2 + (rnd() - 0.5) * scale]
  return edge(a, mid, scale * 0.62) + edge(mid, b, scale * 0.62)
}
function ridge(fill, pts, floor = 198) {
  let d = 'M' + pts[0].join(' ')
  for (let i = 1; i < pts.length; i++)
    d += edge(pts[i - 1], pts[i], Math.min(19, (pts[i][0] - pts[i - 1][0]) * 0.22))
  svg += '<path fill="' + fill + '" d="' + d + ' V' + floor + ' H' + pts[0][0] + ' Z"/>'
}
for (let i = 0; i < 25; i++) {
  const x = 450 + rnd() * 810,
    y = 12 + rnd() * 96,
    len = 26 + rnd() * 136
  svg +=
    '<path fill="#fffcfa" opacity="' +
    (0.12 + rnd() * 0.24) +
    '" d="M' +
    x +
    ' ' +
    y +
    'q' +
    len * 0.23 +
    ' -4 ' +
    len * 0.4 +
    ' -2 t' +
    len * 0.6 +
    ' 1q-' +
    len * 0.5 +
    ' 2 -' +
    len +
    ' 1"/>'
}
ridge('#c1bce8', [
  [275, 86],
  [490, 122],
  [692, 68],
  [766, 111],
  [802, 84],
  [854, 113],
  [891, 96],
  [933, 117],
  [984, 95],
  [1012, 107],
  [1093, 68],
  [1176, 102],
  [1260, 77],
])
ridge('#989cde', [
  [268, 113],
  [564, 70],
  [638, 109],
  [714, 85],
  [795, 130],
  [827, 107],
  [882, 126],
  [926, 116],
  [974, 127],
  [1023, 94],
  [1040, 101],
  [1120, 59],
  [1161, 82],
  [1220, 35],
  [1260, 70],
])
ridge('#7b83cf', [
  [215, 144],
  [487, 134],
  [593, 105],
  [646, 126],
  [693, 108],
  [783, 140],
  [854, 118],
  [956, 142],
  [995, 128],
  [1037, 113],
  [1078, 88],
  [1093, 94],
  [1143, 63],
  [1180, 84],
  [1237, 48],
  [1260, 66],
])
ridge('#646cbd', [
  [224, 180],
  [570, 136],
  [687, 149],
  [745, 129],
  [830, 149],
  [900, 139],
  [970, 148],
  [1038, 124],
  [1064, 129],
  [1108, 106],
  [1160, 91],
  [1193, 102],
  [1260, 67],
])
svg += '<path d="M0 145H1260V198H0Z" fill="url(#water)"/>'
for (let i = 0; i < 190; i++) {
  const x = 564 + rnd() * 640,
    y = 146 + rnd() * 52
  svg +=
    '<rect x="' +
    x +
    '" y="' +
    y +
    '" width="' +
    rnd() * 52 +
    '" height="' +
    (0.25 + rnd() * 0.95) +
    '" fill="' +
    (Math.abs(x - 937) < 43 ? '#fff3c8' : '#686fc5') +
    '" opacity="' +
    (0.12 + rnd() * 0.4) +
    '"/>'
}
ridge(
  '#686ac0',
  [
    [200, 98],
    [530, 109],
    [657, 156],
    [698, 145],
    [797, 156],
    [857, 164],
  ],
  165,
)
ridge(
  '#474c9b',
  [
    [954, 169],
    [1006, 158],
    [1065, 145],
    [1139, 120],
    [1188, 131],
    [1260, 101],
  ],
  171,
)
ridge('#5253ab', [
  [300, 121],
  [588, 138],
  [668, 167],
  [755, 172],
  [830, 188],
  [880, 198],
])
ridge('#303875', [
  [1034, 198],
  [1123, 158],
  [1186, 147],
  [1220, 134],
  [1260, 128],
])
function pine(x, y, h, color) {
  svg +=
    '<g fill="' +
    color +
    '" transform="translate(' +
    x +
    ' ' +
    y +
    ') scale(' +
    h / 50 +
    ')"><path d="M0 -51 -4 -34 -2 -35 -7 -24 -4 -26 -9 -13 -5 -15 -11 -2 -1 -3 -1 2 1 2 1 -3 10 -2 6 -15 9 -13 4 -26 7 -24 2 -35 4 -34 Z"/></g>'
}
for (let i = 0; i < 169; i++) {
  const x = 1039 + rnd() * 221
  pine(x, 179 - (x - 1039) * 0.29, 3 + rnd() * 22, '#484d9d')
}
for (let i = 0; i < 155; i++) {
  const x = 1039 + rnd() * 221
  pine(x, 207 - (x - 1039) * 0.316, 4 + rnd() * 35, '#303875')
}
for (let i = 0; i < 110; i++) {
  const x = 489 + rnd() * 311
  pine(x, 132 + (x - 489) * 0.212, 6 + rnd() * 18, '#5253ab')
}
for (const [x, y, h] of [
  [1181, 174, 72],
  [1225, 169, 98],
  [1201, 179, 48],
  [1257, 172, 135],
  [1101, 199, 42],
  [1150, 180, 39],
])
  pine(x, y, h, '#303875')
for (const [x, y, s] of [
  [824, 56, 1.2],
  [850, 47, 1],
  [812, 38, 0.8],
  [869, 66, 0.7],
  [838, 70, 0.7],
]) {
  svg +=
    '<path d="M0 0q5 -1 9 3 2 -5 8 -6 -5 2 -8 8Q5 1 0 0" transform="translate(' +
    x +
    ' ' +
    y +
    ') scale(' +
    s +
    ')" fill="#3c4780"/>'
}
svg += '<path d="M0 0H1260V198H0Z" fill="url(#wash)"/></svg>'
const data = await sharp(Buffer.from(svg)).removeAlpha().raw().toBuffer()
for (let p = 0; p < data.length; p += 3) {
  const grain = (rnd() + rnd() - 1) * 13
  for (let j = 0; j < 3; j++) data[p + j] = Math.min(255, Math.max(0, data[p + j] + grain))
}
await sharp(data, { raw: { width: 2520, height: 396, channels: 3 } })
  .webp({ quality: 82, effort: 6, smartSubsample: true })
  .toFile('public/covers/ridge.webp')
