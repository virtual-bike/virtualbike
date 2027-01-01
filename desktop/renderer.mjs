// Extend only the pinned sample host's offscreen presentation step. Keep
// the SDK checkout and its standalone window executable untouched.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import {
  cpSync,
  readFileSync,
  mkdirSync,
  writeFileSync,
  existsSync,
  symlinkSync,
  copyFileSync,
} from 'node:fs'
import { join, resolve } from 'node:path'

export function buildRenderer(dest) {
  const sdk = resolve(process.env.THREERT_ROOT ?? '.local/ThreeRT')
  const stage = resolve(
    '.local/desktop-renderer',
    createHash('sha256').update(sdk).digest('hex').slice(0, 16),
  )
  const cwd = join(stage, 'webgpu')
  const cache = join(stage, 'virtualbike-renderer')
  const stamp = join(stage, 'version')
  const id = createHash('sha256')
    .update(readFileSync(fileURLToPath(import.meta.url)))
    .update(readFileSync('.local/VirtualBike/ThreeRT.version'))
    .update(process.platform + process.arch + sdk)
    .digest('hex')
  if (existsSync(cache) && existsSync(stamp) && readFileSync(stamp, 'utf8') === id)
    return copyFileSync(cache, dest)
  mkdirSync(cwd, { recursive: true })
  // Use the same Rust toolchain as the SDK even when staging outside its tree.
  copyFileSync(join(sdk, 'rust-toolchain.toml'), join(stage, 'rust-toolchain.toml'))
  for (const dir of ['gpu', 'renderer', 'runtime', 'contracts', 'raster', 'path']) {
    if (!existsSync(join(stage, dir))) symlinkSync(join(sdk, dir), join(stage, dir), 'dir')
  }
  for (const name of ['Cargo.lock', 'Cargo.toml', 'sample', 'src']) {
    cpSync(join(sdk, 'webgpu', name), join(cwd, name), {
      recursive: true,
      preserveTimestamps: true,
    })
  }
  const main = join(cwd, 'sample/src/main.rs')
  const original = readFileSync(main, 'utf8')
  const init = 'let mut last_opaque = true;'
  const present = 'last_opaque = fr.opaque;'
  if (!original.includes(init) || !original.includes(present))
    throw Error('ThreeRT offscreen host changed')
  writeFileSync(
    main,
    original
      .replace(
        init,
        init +
          `
    use std::io::Write;
    let mut output = std::os::unix::net::UnixStream::connect(
        std::env::var_os("VB_PRESENT").expect("missing presentation socket")
    ).expect("connect to VirtualBike");
  `,
      )
      .replace(
        present,
        present +
          `
            if sys.get(c, "userEntry").to_i32(c) == 1 {
                let rgba = off.read_rgba(true).expect("read ThreeRT frame");
                if output.write_all(&rgba).is_err() { std::process::exit(0); }
            }
  `,
      ),
  )
  const manifest = join(cwd, 'sample/Cargo.toml')
  writeFileSync(
    manifest,
    readFileSync(manifest, 'utf8').replace(
      '[[bin]]\nname = "threert-webgpu-sample"',
      '[[bin]]\nname = "virtualbike-renderer"',
    ),
  )
  const target = resolve(sdk, 'webgpu', process.env.CARGO_TARGET_DIR || 'target')
  execFileSync(
    'cargo',
    [
      'build',
      '--locked',
      '--release',
      '--target-dir',
      target,
      '-p',
      'threert-webgpu-sample',
      '--features',
      'hybrid,audio,net',
    ],
    { cwd, stdio: 'inherit' },
  )
  copyFileSync(join(target, 'release/virtualbike-renderer'), cache)
  writeFileSync(stamp, id)
  copyFileSync(cache, dest)
}
