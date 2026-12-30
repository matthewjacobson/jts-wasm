// Validate before creating threads or starting the pool's shared compilation.
export function engineOptions(options) {
  for (const key of ['robustOrientation','robustArea','robustIntersection','robustGrid']) {
    if (options[key] !== undefined) throw TypeError(key+' requires the experimental package')
  }
  const {overlay}=options
  if (overlay === undefined) return
  if (overlay !== 'ng' && overlay !== 'default') throw TypeError('Expected overlay "default" or "ng"')
  return {overlay}
}

export function taskExtension() {
  return ({robustOverlay}) => {
    if (robustOverlay !== undefined) throw TypeError('robustOverlay requires the experimental package')
  }
}
