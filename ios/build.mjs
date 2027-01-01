import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { execFileSync } from 'node:child_process'
import { bundleWorlds } from '../tools/bundle-worlds.mjs'
import project from '../package.json' with { type: 'json' }

const metal = process.argv.includes('--metal')
const simulator = process.argv.includes('--simulator')
const assetsOnly = process.argv.includes('--assets-only')
if (assetsOnly && process.argv.includes('--check'))
  throw Error('--check requires a native build. Remove --assets-only.')
const base = resolve('.local/ios')
const web = join(base, 'Web')
const run = (name, args) => execFileSync(name, args, { stdio: 'inherit' })
if (metal) {
  const flags = ['--ios']
  if (simulator) flags.push('--simulator')
  if (assetsOnly) flags.push('--assets-only')
  run(process.execPath, ['native/build.mjs', ...flags])
}
mkdirSync(base, { recursive: true })
rmSync(web, { recursive: true, force: true })
cpSync('dist', web, { recursive: true })
const worlds = bundleWorlds(join(web, 'api/worlds'))
writeFileSync(join(web, 'worlds.json'), JSON.stringify(worlds))
const html = readFileSync(join(web, 'index.html'), 'utf8')
writeFileSync(
  join(web, 'index.html'),
  html.replace(
    '<head>',
    '<head><script src="/bridge.js"></script><link rel="stylesheet" href="/ios.css">',
  ),
)
writeFileSync(
  join(web, 'bridge.js'),
  'window.bikeMetal=' +
    metal +
    ';window.desktopWorlds=' +
    JSON.stringify(worlds.map((w) => w.id)) +
    ';\n' +
    readFileSync('ios/bridge.js', 'utf8'),
)
cpSync('ios/ios.css', join(web, 'ios.css'))
const notices = join(base, 'Notices')
cpSync('build/licenses', notices, { recursive: true })
for (const file of [
  'LICENSE',
  'LICENSE-ART',
  'docs/credits.md',
  'docs/landscape-credits.md',
  'docs/trees.md',
  'node_modules/fflate/LICENSE',
])
  cpSync(file, join(notices, file))

const folders = ['Web', 'Notices']
const settings = {
  PRODUCT_BUNDLE_IDENTIFIER: process.env.VB_IOS_ID || 'org.virtualbike.ios',
  SWIFT_VERSION: '5.0',
  TARGETED_DEVICE_FAMILY: '1,2',
  CODE_SIGN_STYLE: 'Automatic',
  ASSETCATALOG_COMPILER_APPICON_NAME: 'AppIcon',
  ...(process.env.VB_IOS_TEAM ? { DEVELOPMENT_TEAM: process.env.VB_IOS_TEAM } : {}),
}
const frameworks = ['WebKit', 'CoreBluetooth', 'Network']
if (metal) {
  folders.push('MetalRuntime', 'MetalGame')
  frameworks.push(
    'Metal',
    'QuartzCore',
    'UIKit',
    'CoreGraphics',
    'CoreText',
    'ImageIO',
    'JavaScriptCore',
    'GameController',
    'Security',
    'SystemConfiguration',
    'CFNetwork',
    'IOSurface',
    'AudioToolbox',
    'CoreAudio',
    'AVFAudio',
  )
  Object.assign(settings, {
    SWIFT_ACTIVE_COMPILATION_CONDITIONS: '$(inherited) RIDE_METAL',
    SWIFT_OBJC_BRIDGING_HEADER: '$(SRCROOT)/threert.h',
    LIBRARY_SEARCH_PATHS: ['$(inherited)', '$(SRCROOT)/lib/' + (simulator ? 'simulator' : 'device')],
    OTHER_LDFLAGS: [
      '$(inherited)',
      '-lthreert_android',
      '-lc++',
      '-liconv',
      '-lresolv',
      '-lcompression',
    ],
    SUPPORTED_PLATFORMS: simulator ? 'iphonesimulator' : 'iphoneos',
    ...(simulator ? { 'EXCLUDED_ARCHS[sdk=iphonesimulator*]': 'x86_64' } : {}),
  })
}
const orientations = [
  'UIInterfaceOrientationLandscapeLeft',
  'UIInterfaceOrientationLandscapeRight',
  'UIInterfaceOrientationPortrait',
]
const spec = {
  name: 'VirtualBike',
  options: { deploymentTarget: { iOS: '17.4' } },
  targets: {
    VirtualBike: {
      type: 'application',
      platform: 'iOS',
      sources: [
        { path: '../../ios/App' },
        { path: '../../ios/Assets.xcassets' },
        ...folders.map((path) => ({ path, type: 'folder', buildPhase: 'resources' })),
      ],
      info: {
        path: 'Info.plist',
        properties: {
          CFBundleDisplayName: 'VirtualBike',
          CFBundleShortVersionString: project.version.split(/[-+]/)[0],
          CFBundleVersion: '1',
          UILaunchScreen: {},
          UIUserInterfaceStyle: 'Dark',
          UISupportedInterfaceOrientations: orientations,
          'UISupportedInterfaceOrientations~ipad': [
            ...orientations,
            'UIInterfaceOrientationPortraitUpsideDown',
          ],
          NSBluetoothAlwaysUsageDescription:
            'Connect your indoor trainer, heart monitor, power meter or gear controls for this ride.',
          NSAppTransportSecurity: { NSAllowsLocalNetworking: true },
        },
      },
      settings: { base: settings },
      dependencies: frameworks.map((f) => ({ sdk: f + '.framework' })),
    },
  },
  schemes: {
    VirtualBike: {
      build: { targets: { VirtualBike: 'all' } },
      run: { config: 'Debug' },
      archive: { config: 'Release' },
    },
  },
}
if (!metal || simulator) {
  spec.targets.RideTests = {
    type: 'bundle.unit-test',
    platform: 'iOS',
    sources: ['../../ios/Tests/RideTests.swift'],
    dependencies: [{ target: 'VirtualBike' }],
    settings: {
      base: {
        PRODUCT_BUNDLE_IDENTIFIER: settings.PRODUCT_BUNDLE_IDENTIFIER + '.tests',
        GENERATE_INFOPLIST_FILE: 'YES',
        SWIFT_VERSION: '5.0',
      },
    },
  }
  spec.schemes.VirtualBike.test = { targets: ['RideTests'] }
}
const path = join(base, 'project.json')
writeFileSync(path, JSON.stringify(spec, null, 2))
console.log(
  'Staged',
  metal ? 'ThreeRT + WebGL' : 'WebGL',
  worlds.map((w) => w.id),
  path,
)
if (process.platform === 'darwin') {
  run('xcodegen', ['generate', '--spec', path, '--project', base])
  if (process.argv.includes('--check'))
    run('xcodebuild', [
      '-project',
      join(base, 'VirtualBike.xcodeproj'),
      '-scheme',
      'VirtualBike',
      '-destination',
      'generic/platform=' + (metal && !simulator ? 'iOS' : 'iOS Simulator'),
      '-derivedDataPath',
      join(base, 'DerivedData'),
      'CODE_SIGNING_ALLOWED=NO',
      'build',
    ])
}
