// Validate before creating threads or starting the pool's shared compilation.
export function engineOptions(options) {
  for (const key of ['robustOrientation','robustArea','robustIntersection','robustGrid']) {
    if (options[key] !== undefined) throw TypeError(key+' requires the experimental package')
  }
}

export function taskExtension() {
  return ({robustOverlay}) => {
    if (robustOverlay !== undefined) throw TypeError('robustOverlay requires the experimental package')
  }
}
