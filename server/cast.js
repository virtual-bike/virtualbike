// JavaScript for Automation, run by macOS osascript. Only press known system
// controls. A receiver name is data, never script text or a menu command.
ObjC.import('AppKit')
ObjC.import('ApplicationServices')
ObjC.bindFunction('AXUIElementCopyAttributeValue', ['int', ['id', 'id', 'id*']])
ObjC.bindFunction('AXUIElementPerformAction', ['int', ['id', 'id']])

function get(element, key) {
  if (!element) return null
  const value = Ref()
  if ($.AXUIElementCopyAttributeValue(element, $('AX' + key), value) !== 0) return null
  return ObjC.unwrap(value[0])
}

function ui(app) {
  return ObjC.castRefToObject($.AXUIElementCreateApplication(app.processIdentifier))
}

function press(element) {
  return !!element && $.AXUIElementPerformAction(element, $('AXPress')) === 0
}

function children(element) {
  return get(element, 'Children') || []
}

function findById(elements, id, depth) {
  for (const element of elements) {
    if (get(element, 'Identifier') === id) return element
    if (depth) {
      const match = findById(children(element), id, depth - 1)
      if (match) return match
    }
  }
}

function waitFor(read) {
  for (let i = 0; i < 25; i++) {
    const element = read()
    if (element) return element
    delay(0.1)
  }
}

function airplayAction(list, name) {
  const rows = children(list)
  const matches = rows.filter(
    (row) =>
      /^screen-mirroring-device-AirPlay:/.test(get(row, 'Identifier')) &&
      ['AXCheckBox', 'AXDisclosureTriangle'].includes(get(row, 'Role')) &&
      get(row, 'Description') === name,
  )
  if (matches.length !== 1) return null
  const device = matches[0]
  if (get(device, 'Role') === 'AXCheckBox' && get(device, 'Value') === 0) return device
  // Connected rows also have a Disconnect button. Never toggle a connected
  // checkbox, guess a button by position or click an unknown localized label.
  return rows.find(
    (row) =>
      get(row, 'Identifier') === get(device, 'Identifier') &&
      get(row, 'Role') === 'AXButton' &&
      ['Choose Content', '选择内容', '選擇內容'].includes(get(row, 'Description')),
  )
}

function airplay(name) {
  const app =
    $.NSRunningApplication.runningApplicationsWithBundleIdentifier(
      'com.apple.controlcenter',
    ).firstObject
  if (app.isNil()) return 'unavailable'
  const center = ui(app)
  const menu = children(get(center, 'ExtrasMenuBar'))
  const panel = (id) => findById(get(center, 'Windows') || [], id, 6)
  const list = () => panel('screen-mirroring-device-list')
  if (!list() && !press(findById(menu, 'com.apple.menuextra.screen-mirroring', 0))) {
    if (!press(findById(menu, 'com.apple.menuextra.controlcenter', 0))) return 'unavailable'
    if (!press(waitFor(() => panel('controlcenter-screen-mirroring')))) return 'unavailable'
  }
  if (!waitFor(list)) return 'unavailable'
  if (!name) return 'picker'
  const action = waitFor(() => airplayAction(list(), name))
  if (!action || !press(action)) return 'picker'
  return 'requested'
}

function chromeCast() {
  const app = $.NSWorkspace.sharedWorkspace.frontmostApplication
  if (ObjC.unwrap(app.bundleIdentifier) !== 'com.google.Chrome') return 'chrome'
  const browser = ui(app)
  if (!/^VirtualBike\b/.test(get(get(browser, 'FocusedWindow'), 'Title'))) return 'chrome'
  const view = children(get(browser, 'MenuBar')).find((item) =>
    ['View', '显示', '视图', '檢視'].includes(get(item, 'Title')),
  )
  const cast = children(children(view)[0]).find((item) =>
    /^(Cast|投放|投射)(…|\.\.\.)?$/.test(get(item, 'Title')),
  )
  return press(cast) ? 'picker' : 'chrome'
}

function run(args) {
  if (!$.AXIsProcessTrusted()) return 'permission'
  if (args[0] === 'chrome') return chromeCast()
  if (args[0] === 'airplay') return airplay(args[1])
  return 'unavailable'
}
