export const profile = ['auto','native','curated'].includes(process.env.JTS_PROFILE) ? process.env.JTS_PROFILE : ''
export const output = profile ? 'target/' + profile : 'target'
export const modulePath = profile ? '../' + output + '/index.js' : 'jts-wasm'
