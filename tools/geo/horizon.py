"""Build paired coarse/fine Gaussian terrain samples for the two VirtualBike surveys.

Reads local world data. Pass --fetch to populate the public Terrarium tile cache.
"""
import argparse
from concurrent.futures import ThreadPoolExecutor
import json
import math
from pathlib import Path
import urllib.request

import cv2
import numpy as np
from pyproj import Transformer
from scipy.ndimage import gaussian_filter, map_coordinates
from scipy.spatial import cKDTree
from scipy.spatial.transform import Rotation


def smooth(x):
    t = np.clip(x, 0., 1.)
    return t * t * (3. - 2. * t)


def mosaic(cache, lon, lat, zoom, radius, fetch):
    n = 2**zoom
    x = (lon + 180) / 360 * n
    y = (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n
    d = radius * n / (40075016 * math.cos(math.radians(lat)))
    xs, ys = range(int(x-d), int(x+d)+1), range(int(y-d), int(y+d)+1)
    dem = np.empty((256*len(ys), 256*len(xs)), np.float32)

    def load(pair):
        i, j = pair
        name = f'{zoom}/{i}/{j}.png'
        path = cache / name
        if not path.exists():
            if not fetch:
                raise FileNotFoundError(f'Missing {path}. Pass --fetch to download terrain.')
            url = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/' + name
            with urllib.request.urlopen(url, timeout=30) as response:
                raw = response.read(1024*1024)
            if not raw.startswith(b'\x89PNG'):
                raise ValueError(name)
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(raw)
        b, g, r = cv2.split(cv2.imread(str(path), cv2.IMREAD_COLOR))
        col, row = 256*(i-xs.start), 256*(j-ys.start)
        dem[row:row+256, col:col+256] = r.astype(np.float32)*256 + g + b/256. - 32768

    with ThreadPoolExecutor(6) as pool:
        list(pool.map(load, ((i, j) for i in xs for j in ys)))

    def sample(u, v):
        coords = [(v*n-ys.start)*256-.5, (u*n-xs.start)*256-.5]
        return map_coordinates(dem, coords, order=1, mode='nearest')
    return sample


def heights(args, world):
    origin = world['origin']
    lon, lat = origin['longitudeDeg'], origin['latitudeDeg']
    lake = world['id'] == 'lake-washington-loop'
    crs = 26910 if lake else f'+proj=aeqd +lat_0={lat} +lon_0={lon} +datum=WGS84 +units=m'
    transform = Transformer.from_crs(4326, crs, always_xy=True)
    e, n = transform.transform(lon, lat)
    far = mosaic(args.cache, lon, lat, 10, 118000 if lake else 92000, args.fetch)
    near = mosaic(args.cache, lon, lat, 12, 25000 if lake else 23000, args.fetch)
    if not lake:
        desc = world['environment']['background']
        raster = cv2.imread(str(args.world/desc['path']), cv2.IMREAD_GRAYSCALE)
        relief = gaussian_filter(raster.astype(np.float32)*desc['scaleM']+desc['baseM'], .55)

    def sample(x, z):
        a, b = transform.transform(e+x, n-z, direction='INVERSE')
        u, v = (a+180)/360, (1-np.arcsinh(np.tan(np.radians(b)))/np.pi)/2
        mix = smooth((22000-np.maximum(abs(x), abs(z)))/3500)
        h = near(u, v)*mix+far(u, v)*(1-mix)
        if not lake:
            i, j = (x-desc['x'])/desc['step'], (z-desc['z'])/desc['step']
            weight = smooth(np.minimum.reduce([i, j, raster.shape[1]-1-i, raster.shape[0]-1-j])/20)
            h += weight*(map_coordinates(relief, [j, i], order=1, mode='nearest')-h)
        return np.maximum(0., h)
    return sample


def route_samples(world, folder):
    edges = json.loads((folder/world['roads']).read_text())['edges']
    length, vertices = 0., []
    for step in world['routes'][0]['steps']:
        p = np.array(edges[step['edge']]['samples'])
        length += np.hypot(np.diff(p[:, 0]), np.diff(p[:, 2])).sum()
        vertices.extend(p[::-1, 1:] if step['reverse'] else p[:, 1:])
    return length, np.array(vertices)


def cells(path, lake, sample):
    # A quadtree keeps small splats along the entire corridor and shares the outskirts.
    tree = cKDTree(path[::10, ::2])
    step = 768.
    extent = 99000 if lake else 80000
    axis = np.arange(-extent+step/2, extent, step)
    x, z = [a.ravel() for a in np.meshgrid(axis, axis)]
    leaves = []
    while True:
        d = tree.query(np.stack([x,z], 1), workers=6)[0]
        h = sample(x, z)
        # High ridgelines need finer samples than flat ground at the same distance.
        if lake:
            split = ((d < step*23) & (step > 24) |
                     (h > 1800) & (step > 384) | (h > 2400) & (step > 192) |
                     (d < step*49) & (step > 48) & (h > 5.8))
        else:
            split = ((d < step*26) & (step > 24) |
                     (d < step*128) & (step > 48) & (h > 900) |
                     (h > 1300) & (d < step*245) & (step > 48) |
                     (h > 1520) & (d < step*139) & (step > 24))
        leaves.append(np.stack([x[~split], z[~split], np.full((~split).sum(), step)], 1))
        if not split.any():
            break
        x, z = x[split], z[split]
        step /= 2
        x = (x[:, None]+np.array([-.5,.5,-.5,.5])*step).ravel()
        z = (z[:, None]+np.array([-.5,-.5,.5,.5])*step).ravel()
    return np.concatenate(leaves)


def terrain(x, z, size, sample, lake):
    h = sample(x, z)
    delta = np.maximum(28, size*.5)
    left, right = sample(x-delta, z), sample(x+delta, z)
    north, south = sample(x, z-delta), sample(x, z+delta)
    dx, dz = (right-left)/(2*delta), (south-north)/(2*delta)
    normal = np.stack([-dx, np.ones_like(h), -dz], 1)
    normal /= np.linalg.norm(normal, axis=1, keepdims=True)
    tangent = np.stack([np.ones_like(h), dx, np.zeros_like(h)], 1)
    tangent /= np.linalg.norm(tangent, axis=1, keepdims=True)
    basis = np.stack([tangent, normal, np.cross(tangent, normal)], 2)
    q = Rotation.from_matrix(basis).as_quat(scalar_first=True)
    light = np.clip(normal @ np.array([.72,.56,.40]), 0., 1.)
    slope = 1-normal[:,1]
    rng = np.random.default_rng(len(h))
    texture = rng.normal(0, 1, len(h))
    patch = np.sin(x*.0051+z*.003)*np.cos(z*.0043-x*.002)+.44*texture
    rock = smooth((slope-.035)*5 + (h-1350)/1500)
    albedo = np.array([.041,.118,.077]) + rock[:,None]*[.19,.115,.155]
    if lake:
        town = smooth((300-h)/180)*smooth((17000-abs(x))/4500)*smooth((23000-abs(z))/5000)
        albedo += (town*(.78+.43*texture))[:,None]*[.088,.071,.074]
    color = albedo*(.28+light*1.19+.18*patch)[:,None]
    snowline = 1850 if lake else 1575
    snow = smooth((h-snowline+135*patch-510*slope-90*light+55)/86)
    snow_color = np.array([.29,.43,.64])+light[:,None]*[.82,.71,.53]
    color += snow[:,None]*(snow_color-color)
    water = (h<.75) | (lake & (h<=5.7) & (abs(x)<10500) & (abs(z)<19000))
    color[water] = [.218,.385,.47]
    # Extra vertical variance represents the thickness of canopy and small terrain residuals.
    rms = np.abs(h-(left+right+north+south)*.25)
    thickness = np.minimum(size*.11, size*.022+rms*.38+np.where(water,.1,1.7))
    scale = np.stack([size*.56*np.hypot(1,dx), thickness, size*.56*np.hypot(1,dz)], 1)
    return np.column_stack([x,h,z,q,scale,np.clip(color,.004,1)]).astype('f4')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('world', type=Path)
    parser.add_argument('output', type=Path)
    parser.add_argument('--cache', type=Path, default=Path('.local/far/dem'))
    parser.add_argument('--fetch', action='store_true')
    args = parser.parse_args()
    world = json.loads((args.world/'world.json').read_text())
    if world['id'] not in ('lake-washington-loop','hurricane-ridge'):
        raise ValueError('Expected the Lake Washington or Hurricane Ridge survey')
    lake = world['id']=='lake-washington-loop'
    sample = heights(args, world)
    length, route = route_samples(world, args.world)
    x,z,step = cells(route,lake,sample).T
    print(world['id'],len(x),'cells',length,'m',flush=True)
    args.output.mkdir(parents=True,exist_ok=True)
    plan = dict(routeId=world['routes'][0]['id'], lengthM=length, loop=lake, layer='horizon',
                pages=[dict(scene='.',positionM=[0,0,0],rotation=[0,0,0,1])],
                spans=[dict(endM=length,ids=[0])])
    (args.output/'plan.json').write_text(json.dumps(plan))
    np.save(args.output/'route.npy',route)
    np.save(args.output/'coarse.npy',terrain(x,z,step,sample,lake))
    for k in range(4):
        fine = terrain(x+step*(.25 if k&1 else -.25),z+step*(.25 if k&2 else -.25),step*.5,sample,lake)
        np.save(args.output/f'fine{k}.npy',fine)


if __name__ == '__main__':
    main()
