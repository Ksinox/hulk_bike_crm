// При сборке привязываем светлые заливки и текст старых экранов к палитре.
// Фотографии, штрихкоды, редактор печати и печатная версия сохраняют исходные цвета.
const postcss = require('postcss')
module.exports = function stockPalette(css) {
  const tree = postcss.parse(css)
  tree.walkDecls((d) => {
    const fg = d.prop === 'color',
      bg = /^background(-color)?$/.test(d.prop),
      border = d.prop.startsWith('border')
    if (!fg && !bg && !border) return
    if (
      d.parent.type !== 'rule' ||
      /pfSheet|pfPaper|pfSticker|\.printonly|\.qr|\.codePreview|\.reticle|\.lesson|\.picCrop/.test(
        d.parent.selector,
      )
    )
      return
    const wrap = (key, value) => 'var(--stock-' + key + ', ' + value + ')'
    if (fg && d.value === 'var(--blue)') {
      d.value = wrap('link', d.value)
      return
    }
    if (!/^(white|black|#[a-f0-9]{3,6})$/i.test(d.value) && !border) return
    d.value = d.value.replace(/\bwhite\b|\bblack\b|#(?:[a-f0-9]{3}|[a-f0-9]{6})\b/gi, (value) => {
      let hex = { white: 'ffffff', black: '000000' }[value] || value.slice(1)
      if (hex.length === 3)
        hex = hex
          .split('')
          .map((x) => x + x)
          .join('')
      const [r, g, b] = hex.match(/../g).map((x) => parseInt(x, 16))
      const max = Math.max(r, g, b),
        min = Math.min(r, g, b)
      if (bg && min >= 208) {
        if (/\.option|:checked|::before|::after/.test(d.parent.selector) && min === 255) return value
        const base =
          r > b + 14 && r > g + 15
            ? 'danger-bg'
            : g > r + 15 && g > b + 5
              ? 'ok-bg'
              : min >= 250
                ? 'paper'
                : min > 236
                  ? 'float'
                  : 'tint'
        return wrap(base, value)
      }
      if (border && min >= 160) return wrap('border', value)
      if (fg && min < 155 && max < 253) {
        const name =
          max - min < 55
            ? max < 95
              ? 'text'
              : 'sub'
            : b > r && b > g
              ? 'link'
              : g > r
                ? 'ok'
                : g > 80 && g > b
                  ? 'amber'
                  : 'red'
        return wrap(name, value)
      }
      return value
    })
  })
  return tree.toString()
}
