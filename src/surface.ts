import * as T from 'three'

export class Surface {
  pos: number[] = []
  uv: number[] = []
  colors: number[] = []
  vertex(x: number, y: number, z: number, col: T.Color, u: number, v: number) {
    this.pos.push(x, y, z)
    this.colors.push(col.r, col.g, col.b)
    this.uv.push(u, v)
  }
  quad(a: T.Vector3, b: T.Vector3, c: T.Vector3, d: T.Vector3, color: T.Color, u = 1, v = 1) {
    this.vertex(a.x, a.y, a.z, color, 0, 0)
    this.vertex(b.x, b.y, b.z, color, u, 0)
    this.vertex(d.x, d.y, d.z, color, 0, v)
    this.vertex(b.x, b.y, b.z, color, u, 0)
    this.vertex(c.x, c.y, c.z, color, u, v)
    this.vertex(d.x, d.y, d.z, color, 0, v)
  }
  mesh(map: T.Texture | null = null, indices?: number[]) {
    const g = new T.BufferGeometry()
    g.setAttribute('position', new T.Float32BufferAttribute(this.pos, 3))
    g.setAttribute('color', new T.Float32BufferAttribute(this.colors, 3))
    g.setAttribute('uv', new T.Float32BufferAttribute(this.uv, 2))
    if (indices) g.setIndex(indices)
    g.computeVertexNormals()
    const mesh = new T.Mesh(
      g,
      new T.MeshLambertMaterial({ map, vertexColors: true, side: T.DoubleSide }),
    )
    mesh.receiveShadow = true
    return mesh
  }
}
