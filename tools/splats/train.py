"""Train a local, non-commercial KITTI residential street demo. See README.md."""
import base64
import json
import math
import random
from pathlib import Path

import cv2
import numpy as np
import torch
from gsplat import DefaultStrategy, rasterization
from scipy.spatial import cKDTree

from kitti import FRAMES, INPUT, ROOT, path, poses

OUTPUT = ROOT / '.local/worlds/kitti-0039'
STEPS = 10000
BACKGROUND = [0.52, 0.74, 0.97]
rng = np.random.default_rng(33)


def prepare():
    k, cameras, lidar = poses()
    points, colors, images, train = [], [], [], []
    stereo = cv2.StereoSGBM_create(
        minDisparity=0, numDisparities=96, blockSize=5, P1=200, P2=800,
        uniquenessRatio=12, disp12MaxDiff=1, speckleWindowSize=60, speckleRange=2)
    baseline = np.linalg.norm(cameras[1, 0, :3, 3])
    for j, i in enumerate(FRAMES):
        holdout = i % 10 == 0
        for side in range(2):
            img = cv2.imread(str(path(i, f'image_0{side+2}', 'png')))
            if img is None:
                raise FileNotFoundError(i)
            images.append(cv2.cvtColor(img, cv2.COLOR_BGR2RGB))
            if not holdout:
                train.append(len(images)-1)
        if holdout:
            continue
        # Seed from co-registered LiDAR scans. No held-out image contributes colour.
        scan = np.fromfile(path(i, 'velodyne_points', 'bin'), np.float32).reshape(-1, 4)
        scan[:, 3] = 1
        xyz = (scan @ lidar.T)[:, :3]
        xyz = xyz[(xyz[:, 2] > 3.5) & (xyz[:, 2] < 72)]
        uv = (xyz @ k.T)[:, :2] / xyz[:, 2:]
        h, w = images[-2].shape[:2]
        ok = (uv[:, 0] > 1) & (uv[:, 0] < w-1) & (uv[:, 1] > 1) & (uv[:, 1] < h-1)
        keep = rng.choice(np.where(ok)[0], 5800, replace=False)
        u, v = np.rint(uv[keep]).astype(int).T
        cam = cameras[0, j]
        points.append(xyz[keep] @ cam[:3, :3].T + cam[:3, 3])
        colors.append(images[-2][v, u])
        # Above the LiDAR horizon use rectified stereo correspondences.
        gray = [cv2.cvtColor(img[:178], cv2.COLOR_RGB2GRAY) for img in images[-2:]]
        disp = stereo.compute(*gray) / 16.
        sy, sx = np.where((disp > 7) & (disp < 91))
        take = rng.choice(len(sy), min(2700, len(sy)), replace=False)
        sy, sx = sy[take], sx[take]
        depth = baseline * k[0, 0] / disp[sy, sx]
        rays = np.c_[sx, sy, np.ones(len(sy))] @ np.linalg.inv(k).T
        points.append((rays * depth[:, None]) @ cam[:3, :3].T + cam[:3, 3])
        colors.append(images[-2][sy, sx])
    # Limit duplicates on surfaces observed in many successive frames.
    points = np.concatenate(points)
    cells = np.floor(points / .086).astype(np.int64)
    keys = cells @ np.array([1, 10000, 100000000])
    _, idx = np.unique(keys, return_index=True)
    p, c = points[idx], np.concatenate(colors)[idx]
    dist = cKDTree(p).query(p, k=4, workers=5)[0][:, 1:].mean(1)
    print('Seed points', len(p), 'spacing', np.percentile(dist, [25, 50, 90]))
    return k, cameras, np.stack(images), train, p, c, np.clip(dist*.65, .018, .45)


def export(params, k, cameras):
    # 32 bytes per Gaussian. Positions and scales are float32, colour, alpha
    # and the normalised wxyz quaternion are quantised to 8 bits.
    p = {key: val.detach().cpu().numpy() for key, val in params.items()}
    mask = p['opacities'] > -4
    q = p['quats'][mask]
    q /= np.linalg.norm(q, axis=1, keepdims=True)
    data = np.zeros((len(q), 32), dtype=np.uint8)
    data[:, :24].view('<f4')[:] = np.c_[p['means'][mask], np.exp(p['scales'][mask])]
    data[:, 24:28] = np.rint(255/(1+np.exp(-np.c_[p['colors'][mask], p['opacities'][mask]])))
    data[:, 28:] = np.rint(q*127+128)
    OUTPUT.mkdir(parents=True, exist_ok=True)
    chunks = np.array_split(data, math.ceil(len(data)/450000))
    for n, chunk in enumerate(chunks):
        (OUTPUT / f'points-{n}.json').write_text(json.dumps(base64.b64encode(chunk).decode()))
    meta = dict(cameras=cameras[0].tolist(), focal=k[0, 0], background=BACKGROUND,
                count=len(data), chunks=len(chunks),
                source='https://www.cvlibs.net/datasets/kitti/raw_data.php',
                credits='KITTI 2011_09_26_drive_0039 · A. Geiger, P. Lenz, C. Stiller, R. Urtasun · VirtualBike 3DGS reconstruction',
                license='https://creativecommons.org/licenses/by-nc-sa/3.0/')
    (OUTPUT / 'street.json').write_text(json.dumps(meta))
    print('Exported', len(data))


def main():
    torch.manual_seed(33)
    random.seed(33)
    k, cameras, images, train, p, c, sizes = prepare()
    def gpu(x):
        return torch.as_tensor(x, device='cuda', dtype=torch.float32)
    h, w = images.shape[1:3]
    views = gpu(np.linalg.inv(cameras.transpose(1, 0, 2, 3).reshape(-1, 4, 4)))
    images = torch.tensor(images, device='cuda')
    intrinsics = gpu(k)[None]
    bg = gpu([BACKGROUND])
    n = len(p)
    params = torch.nn.ParameterDict({
        'means': torch.nn.Parameter(gpu(p)),
        'colors': torch.nn.Parameter(torch.logit(gpu(c)/255, eps=.02)),
        'opacities': torch.nn.Parameter(gpu(np.full(n, -1.5))),
        'scales': torch.nn.Parameter(gpu(sizes).log()[:, None].repeat(1, 3)),
        'quats': torch.nn.Parameter(torch.randn(n, 4, device='cuda')),
    })
    rates = dict(means=.0022, colors=.034, opacities=.038, scales=.009, quats=.003)
    opts = {key: torch.optim.Adam([params[key]], lr=rate, eps=1e-15, fused=True)
            for key, rate in rates.items()}
    strat = DefaultStrategy(refine_start_iter=500, refine_stop_iter=6700,
                            refine_every=200, reset_every=15000, prune_opa=.025,
                            grow_grad2d=.00019, grow_scale3d=.004)
    state = strat.initialize_state(scene_scale=16.)
    def render(i):
        return rasterization(params['means'], params['quats'], params['scales'].exp(),
                             params['opacities'].sigmoid(), params['colors'].sigmoid(),
                             views[i:i+1], intrinsics, w, h, backgrounds=bg,
                             near_plane=1.0, packed=False)
    for step in range(1, STEPS+1):
        if (step-1) % len(train) == 0:
            random.shuffle(train)
        i = train[(step-1) % len(train)]
        opts['means'].param_groups[0]['lr'] = rates['means'] * .05**(step/STEPS)
        pred, _, info = render(i)
        strat.step_pre_backward(params, opts, state, step, info)
        error = pred[0] - images[i].float()/255
        loss = error.abs().mean() + .35*error.square().mean()
        # Penalise local contrast loss so windows and roof edges stay sharp.
        pair = torch.cat([pred[0], images[i].float()/255], -1)
        moments = torch.cat([pair, pair.square(), pair[:, :, :3]*pair[:, :, 3:]], -1)
        avg = torch.nn.functional.avg_pool2d(moments.permute(2, 0, 1), 5, 4)
        x, y, xx, yy, xy = avg.chunk(5)
        structural = (2*(xy-x*y)+.0009) / (xx+yy-x*x-y*y+.0009)
        loss = loss + .085*(1-structural.mean())
        loss.backward()
        for opt in opts.values():
            opt.step()
            opt.zero_grad(set_to_none=True)
        if len(params['means']) > 930000:
            strat.grow_grad2d = 1.
        strat.step_post_backward(params, opts, state, step, info, packed=False)
        if step == 1 or step % 500 == 0:
            with torch.no_grad():
                mse = []
                for frame in range(40, 201, 10):
                    idx = (frame-FRAMES.start)*2
                    result = render(idx)[0][0]
                    mse.append((result-images[idx].float()/255).square().mean())
                    if frame == 100:
                        cv2.imwrite(str(INPUT/f'check-{step}.png'),
                                    (result.cpu().numpy()[:, :, ::-1]*255).clip(0,255).astype('uint8'))
                score = (-10*torch.stack(mse).log10()).mean().item()
                print(step, len(params['means']), 'held out left PSNR', round(score, 2))
        if step == STEPS:
            export(params, k, cameras)


if __name__ == '__main__':
    main()
