"""Regenerate the self-contained glTF 2.0 test tile with Python 3."""
import json
import math
from pathlib import Path
import struct


def tier(vertices, x, z, bottom, top, radius, taper):
    def ring(y, r):
        return [(x + r * math.cos(i * math.tau / 9), y,
                 z + r * math.sin(i * math.tau / 9)) for i in range(9)]

    base = ring(bottom, radius)
    crown = ring(top, radius * taper)
    for i, a in enumerate(base):
        b, c, d = base[i - 1], crown[i], crown[i - 1]
        vertices.extend([a, b, c, a, (x, bottom, z), b])
        if taper:
            vertices.extend([b, d, c, c, d, (x, top, z)])


def build():
    colors = [(0.19, 0.09, 0.04), (0.023, 0.12, 0.083),
              (0.041, 0.20, 0.126), (0.085, 0.28, 0.155)]
    parts = [[] for _ in colors]
    for x, z, h in [(0, 0, 10), (-3.5, -4, 8), (1, 4, 6)]:
        tier(parts[0], x, z, -0.5, h * 0.6, h * 0.028, 0.65)
        for i in range(3):
            tier(parts[i+1], x, z, h*(0.18+i*0.2), h*(0.62+i*0.19),
                 h*(0.19-i*0.038), 0)

    data = bytearray()
    primitives, views, accessors, materials = [], [], [], []
    for i, points in enumerate(parts):
        views.append(dict(buffer=0, byteOffset=len(data), byteLength=12*len(points),
                          target=34962))
        for point in points:
            data.extend(struct.pack('<3f', *point))
        axes = list(zip(*struct.iter_unpack('<3f', data[views[-1]['byteOffset']:])))
        accessors.append(dict(bufferView=i, componentType=5126, count=len(points),
                              type='VEC3', min=list(map(min, axes)), max=list(map(max, axes))))
        materials.append(dict(pbrMetallicRoughness=dict(
            baseColorFactor=[*colors[i], 1], metallicFactor=0, roughnessFactor=1)))
        primitives.append(dict(attributes=dict(POSITION=i), material=i))

    model = dict(asset=dict(version='2.0'), scene=0, scenes=[dict(nodes=[0])],
                 nodes=[dict(mesh=0)], meshes=[dict(primitives=primitives)],
                 materials=materials, accessors=accessors, bufferViews=views,
                 buffers=[dict(byteLength=len(data))])
    header = json.dumps(model, separators=(',', ':')).encode()
    header += b' ' * (-len(header) % 4)
    return (struct.pack('<4sIII4s', b'glTF', 2, 28+len(header)+len(data), len(header), b'JSON')
            + header + struct.pack('<I4s', len(data), b'BIN\0') + data)


if __name__ == '__main__':
    Path(__file__).resolve().parents[1].joinpath('pines.glb').write_bytes(build())
