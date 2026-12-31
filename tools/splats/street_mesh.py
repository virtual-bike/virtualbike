"""Bake a local, non-commercial KITTI 0039 facade atlas. CPU only."""
import argparse
import json
from pathlib import Path

import cv2
import numpy as np
from scipy.ndimage import gaussian_filter1d

from kitti import path, poses

# Earlier frames provide coverage at the start of the ride.
FRAMES = range(20, 208)
WIDTH, HEIGHT, PAD = 480, 252, 8
SPAN, WALL = 10., 5.25
START = 4
COLS = 8
STRIDE = WIDTH + 2*PAD, HEIGHT + 2*PAD


def sensors():
    k, cameras, lidar = poses(FRAMES)
    views, samples = [], []
    for i, pose in zip(FRAMES, cameras[0]):
        scan = np.fromfile(path(i, 'velodyne_points', 'bin'), '<f4').reshape(-1, 4)
        scan[:, 3] = 1
        cam = scan @ lidar.T
        xyz = cam @ pose.T
        keep = (xyz[:, 1] < -.2) & (abs(xyz[:, 0]) < 14) & (abs(cam[:, 2]) < 24)
        samples.append(xyz[keep, :3])
        if i % 2:
            continue
        photo = cv2.imread(str(path(i, 'image_02', 'png')))
        h, w = photo.shape[:2]
        # Project sparse foreground returns and conservatively fill scan-line gaps.
        front = cam[(cam[:, 2] > 1) & (cam[:, 2] < 45), :3]
        px = front @ k.T
        u, v = np.rint(px[:, :2] / px[:, 2:]).astype(int).T
        ok = (u >= 0) & (v >= 0) & (u < w) & (v < h)
        depth = np.full((h, w), 100., np.float32)
        np.minimum.at(depth, (v[ok], u[ok]), front[ok, 2])
        depth = cv2.erode(depth, np.ones((15, 11), 'u1'))
        views.append((pose[2, 3], (k @ np.linalg.inv(pose)[:3]).astype('f'), photo, depth))
    return cameras[0, FRAMES.index(36):], np.concatenate(samples), views


def project(views, x, y, z):
    # Each texel is assigned to the closest unobstructed forward view.
    # A narrow depth band smooths exposure changes without averaging distant views.
    color = np.zeros((HEIGHT, WIDTH, 3), 'f')
    weight = np.zeros((HEIGHT, WIDTH), 'f')
    best = np.full_like(weight, 100)
    for station, matrix, photo, depth in reversed(views):
        if station > z.max()-4 or station < z.min()-38:
            continue
        u, v, d = [row[0]*x + row[1]*y + row[2]*z + row[3] for row in matrix]
        u, v = u/np.maximum(d, .01), v/np.maximum(d, .01)
        valid = ((d > 4) & (u > 10) & (v > 7) & (u < photo.shape[1]-10)
                 & (v < photo.shape[0]-7) & (d < best+2.5))
        if not valid.any():
            continue
        closest = cv2.remap(depth, u, v, cv2.INTER_NEAREST)
        valid &= closest > d - 1.05
        best = np.where(valid, np.minimum(best, d), best)
        w = np.where(valid, np.clip(1-(d-best)/2.5, 0, 1), 0)
        weight += w
        color += cv2.remap(photo, u, v, cv2.INTER_LINEAR) * w[:, :, None]
    # Occluded lower walls use neutral plaster. Avoid extrapolating car details.
    rgb = color / np.maximum(weight[:, :, None], .001)
    plaster = np.clip(np.median(rgb[(weight > 0) & (y < 0)], axis=0), 65, 205)
    rgb[weight == 0] = plaster
    return np.rint(rgb).astype('u1'), np.mean(weight > 0)


def build(out):
    cameras, points, views = sensors()
    x, y, z = cameras[:, :3, 3].T
    # Match the existing roadside demo's 1.24 m rider offset and 1.75 m camera.
    centre = gaussian_filter1d(x, 2, mode='nearest') - 1.24
    road = gaussian_filter1d(-y, 5, mode='nearest')
    def at(t):
        return np.interp(t, z, centre)
    station = np.arange(8., 144.)
    pos = np.column_stack([at(station), np.interp(station, z, road), -station])
    run = np.r_[0., np.cumsum(np.linalg.norm(np.diff(pos[:, ::2], axis=0), axis=1))]
    samples = np.column_stack([run, pos]).tolist()
    px, _, pz = points.T
    offset = px - at(pz)
    atlas = np.zeros((4*STRIDE[1], COLS*STRIDE[0], 3), 'u1')
    buildings, coverage = [], []
    for side in (-1, 1):
        # Estimate parallel street walls with the dominant LiDAR range per slab.
        # The 10 m cuts approximate row houses, not cadastral boundaries.
        breaks = START + np.arange(17)*SPAN
        distances = []
        for start in breaks[:-1]:
            slab = (pz >= start) & (pz < start+SPAN)
            hits, bins = np.histogram(side*offset[slab], np.arange(5, 8, .05))
            if hits.max() < 20:
                raise ValueError('Insufficient facade support')
            distances.append(bins[hits.argmax()]+.025)
        edge = np.interp(breaks, breaks[:-1]+SPAN/2, distances)
        for i, start in enumerate(breaks[:-1]):
            stop = start+SPAN
            a = at(start) + side*edge[i]
            b = at(stop) + side*edge[i+1]
            t = (np.arange(WIDTH, dtype='f')+.5)/WIDTH
            h = WALL*(1-(np.arange(HEIGHT, dtype='f')[:, None]+.5)/HEIGHT)
            along = (start+t*SPAN).astype('f')
            across = (a+(b-a)*t).astype('f')
            base = np.interp(start+SPAN/2, z, road)
            tex, ratio = project(views, across, (1.75-base-h).astype('f'), along)
            coverage.append(ratio)
            row, col = divmod(len(buildings), COLS)
            u, v = col*STRIDE[0], row*STRIDE[1]
            atlas[v:v+STRIDE[1], u:u+STRIDE[0]] = cv2.copyMakeBorder(
                tex, PAD, PAD, PAD, PAD, cv2.BORDER_REPLICATE)
            uv = [(u+PAD)/atlas.shape[1], (v+PAD)/atlas.shape[0],
                  (u+PAD+WIDTH)/atlas.shape[1], (v+PAD+HEIGHT)/atlas.shape[0]]
            buildings.append(dict(height=WALL, frontUV=uv, ring=[
                [a, -start], [b, -stop], [b+side*7, -stop], [a+side*7, -start]]))
    rng = np.random.default_rng(39)
    trees = [[float(sign*rng.uniform(15, 26)), -s, float(rng.uniform(8, 16)), 'deciduous']
             for sign in (-1, 1) for s in range(-40, 220, 6)]
    trees.extend([[x, -202, 12, 'deciduous'] for x in range(-20, 21, 5)])
    out.mkdir(parents=True)
    def write(name, data):
        (out/name).write_text(json.dumps(data, separators=(',', ':'), allow_nan=False))
    if not cv2.imwrite(str(out/'fronts.png'), atlas):
        raise IOError('Cannot write atlas')
    write('roads.json', dict(nodes={'a': samples[0][1:], 'b': samples[-1][1:]},
          edges={'street': {'from':'a', 'to':'b', 'widthM':5.8, 'surface':'asphalt',
                            'bidirectional':False, 'samples':samples}}))
    write('ground.json',dict(x=-320,z=-400,cols=161,rows=161,step=4,
          heights=[-.28]*(161*161),trees=trees,buildings=buildings))
    write('world.json', dict(formatVersion='0.1', id=out.name,
        name='Karlsruhe · Mesh', origin=None, roads='roads.json', tiles=[],
        routes=[dict(id='forward',name='Karlsruhe · KITTI Mesh',
                     steps=[dict(edge='street',reverse=False)])],
        environment=dict(kind='geographic',waterLevelM=-1000,sidewalkM=2.7,
            attribution='KITTI 0039 · CC BY-NC-SA 3.0 · Estimated street and buildings',
            tiles=[dict(path='ground.json',facadeAtlas='fronts.png',
                        positionM=[0,0,-80],radiusM=453)]),
        credits=[dict(author='KITTI 2011_09_26_drive_0039 · A. Geiger, P. Lenz, C. Stiller, R. Urtasun',
                      source='https://www.cvlibs.net/datasets/kitti/raw_data.php',
                      license='https://creativecommons.org/licenses/by-nc-sa/3.0/',
                      files=['world.json','roads.json','ground.json','fronts.png'])]))
    print(dict(frames=len(views), scans=len(FRAMES), fronts=len(buildings),
               coverage=np.mean(coverage).item(), worst=min(coverage).item(),
               bytes=sum(p.stat().st_size for p in out.iterdir())))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('output', type=Path)
    build(parser.parse_args().output)
