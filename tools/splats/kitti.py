"""Calibration shared by the local KITTI 0039 experiments."""
import math
from pathlib import Path

import numpy as np
from scipy.spatial.transform import Rotation

ROOT = Path(__file__).resolve().parents[2]
INPUT = ROOT / '.local/real'
FRAMES = range(36, 208)


def calibration(name):
    data = {}
    for line in (INPUT / '2011_09_26' / f'calib_{name}.txt').read_text().splitlines():
        key, cols = line.split(':', 1)
        if key != 'calib_time':
            data[key] = np.array(cols.split(), float)
    return data


def transform(rot, t):
    m = np.eye(4)
    m[:3, :3], m[:3, 3] = rot, t
    return m


def extrinsic(name):
    c = calibration(name)
    return transform(c['R'].reshape(3, 3), c['T'])


def path(i, folder, ext):
    return INPUT / '0039' / folder / f'{i:010}.{ext}'


def poses(frames=FRAMES):
    c = calibration('cam_to_cam')
    rect = transform(c['R_rect_00'].reshape(3, 3), 0)
    lidar = rect @ extrinsic('velo_to_cam')
    imu = lidar @ extrinsic('imu_to_velo')
    projections = [c[f'P_rect_0{i}'].reshape(3, 4) for i in [2, 3]]
    intrinsic = projections[0][:, :3]
    offsets = [transform(np.eye(3), np.linalg.solve(intrinsic, p[:, 3])) for p in projections]
    gps = np.array([np.loadtxt(path(i, 'oxts', 'txt')) for i in frames])
    lat, lon = np.radians(gps[:, :2]).T
    scale = 6378137 * math.cos(lat[frames.index(36)])
    xyz = np.stack([scale*lon, scale*np.log(np.tan(np.pi/4 + lat/2)), gps[:, 2]], axis=1)
    rotations = Rotation.from_euler('xyz', gps[:, 3:6]).as_matrix()
    world = np.array([transform(r, t) for r, t in zip(rotations, xyz-xyz[0])])
    # Work in the first rectified left camera frame, in metres.
    to_local = offsets[0] @ imu @ np.linalg.inv(world[frames.index(36)])
    cameras = np.array([to_local @ world @ np.linalg.inv(off @ imu) for off in offsets])
    return intrinsic, cameras, offsets[0] @ lidar
