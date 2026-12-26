import { zh } from './zh-CN.ts'

export type Language = 'en' | 'zh-CN'

export function preferredLanguage(saved: string | null, browser: string): Language {
  if (saved === 'zh-CN' || saved === 'en') return saved
  return /^zh(-|$)/i.test(browser) ? 'zh-CN' : 'en'
}

export let language: Language = 'en'
export function setLanguage(value: Language) {
  language = value
  document.documentElement.lang = value
  document.title = t('VirtualBike — Ride')
}

export function t(source: string, ...values: (string | number)[]) {
  const template = language === 'zh-CN' && Object.hasOwn(zh, source) ? zh[source] : source
  return values.length ? template.replace(/\{(\d+)\}/g, (_, i) => String(values[i])) : template
}

// Bind literal labels only once when mounting each template. Changing language
// updates text in place, preserving focus, form values, and the WebGL context.
// Keep external names and other dynamic content outside these bindings.
export function bindLabels(root: Element) {
  const labels: Array<() => void> = []
  function visit(el: Element) {
    if (el.matches('[translate="no"],style,svg,script')) return
    for (const name of ['aria-label', 'title', 'placeholder', 'alt']) {
      const source = el.getAttribute(name)
      if (source && Object.hasOwn(zh, source)) labels.push(() => el.setAttribute(name, t(source)))
    }
    for (const node of el.childNodes) {
      if (node.nodeType === Node.ELEMENT_NODE) visit(node as Element)
      if (node.nodeType !== Node.TEXT_NODE) continue
      const raw = node.nodeValue!
      const source = raw.trim().replace(/\s+/g, ' ')
      if (Object.hasOwn(zh, source)) {
        labels.push(() => {
          node.nodeValue = language === 'en' ? raw : raw.replace(raw.trim(), zh[source])
        })
      }
    }
  }
  visit(root)
  const refresh = () => labels.forEach((update) => update())
  refresh()
  return refresh
}

// Match variable fields only at the display boundary. API errors remain stable
// for the Strava retry logic and the Linux Bluetooth bridge.
const errors = [
  /^Bluetooth unavailable \((\w+)\)\. Wake the trainer, check BlueZ and close other apps\.$/,
  /^FTMS capability check failed \((\w+)\)\. Slope control unavailable\.$/,
  /^Ride with GPS returned (\d+)\. Check your credentials and route access\.$/,
  /^File unavailable \((\d+)\)\. Check the world address\.$/,
  /^Missing or oversized (.+)$/,
]
export function message(value: string) {
  if (language === 'en') return value
  const match = errors.map((pattern) => value.match(pattern)).find(Boolean)
  if (!match) return t(value)
  const key = value.replace(match[1], '{0}')
  return t(key, match[1])
}
