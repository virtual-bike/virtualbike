"""Rebuild the Lake Washington dual-resolution elevation grid from cached Terrarium PNGs."""
import argparse
from pathlib import Path
import warnings
from urllib.request import urlopen

import numpy as np
from pyproj import Transformer
import rasterio
from scipy.ndimage import map_coordinates

# UTM zone 10 north, centred on the published route. North is row zero.
CENTER = (553763, 5274576)
SIDE = 2048


def source_tile(cache, zoom, col, row, fetch):
    name = f"{zoom}/{col}/{row}.png"
    path = cache / name
    if not path.is_file() and fetch:
        with urlopen(f"https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{name}", timeout=30) as response:
            data = response.read(1_048_576)
        if not data.startswith(b"\x89PNG\r\n\x1a\n"):
            raise ValueError(f"Invalid Terrarium tile {name}")
        path.parent.mkdir(exist_ok=True, parents=True)
        path.write_bytes(data)
    with rasterio.open(path) as tile:
        if tile.width != 256 or tile.height != 256 or tile.count < 3:
            raise ValueError(f"Invalid grid size for {name}")
        r, g, b = tile.read((1, 2, 3), out_dtype="float32")
    return 256 * r + g + b / 256 - 32768


def raster(cache, zoom, step, fetch):
    transform = Transformer.from_crs(26910, 4326, always_xy=True)
    pixels = (np.arange(SIDE) - SIDE // 2) * step
    x, y = np.meshgrid(CENTER[0] + pixels, CENTER[1] - pixels)
    lon, lat = transform.transform(x, y)
    size = 256 * 2**zoom
    u = (lon + 180) * (size / 360) - 0.5
    v = (1 - np.arcsinh(np.tan(np.radians(lat))) / np.pi) * (size / 2) - 0.5
    col, row = int(u.min()) // 256, int(v.min()) // 256
    width, height = int(u.max()+1) // 256 + 1 - col, int(v.max()+1) // 256 + 1 - row
    grid = np.empty((height * 256, width * 256), dtype=np.float32)
    for i in range(width):
        for j in range(height):
            heights = source_tile(cache, zoom, col + i, row + j, fetch)
            grid[j*256:(j+1)*256, i*256:(i+1)*256] = heights
    return map_coordinates(grid, [v - row*256, u - col*256], order=1)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--cache', type=Path, default=Path('.local/far/dem'))
    parser.add_argument('--fetch', action='store_true', help='Download missing tiles from AWS')
    parser.add_argument('--output', type=Path, default=Path('public/terrain/washington.png'))
    args = parser.parse_args()
    warnings.filterwarnings('ignore', category=rasterio.errors.NotGeoreferencedWarning)
    regional = raster(args.cache, 10, 108, args.fetch)
    shore = raster(args.cache, 12, 20, args.fetch)
    print('Elevation range (m)', regional.min(), regional.max(), shore.min(), shore.max())
    coarse = np.clip(np.rint(regional / 18), 0, 255).astype('uint8')
    fine = np.clip(np.rint((shore - 4.98) / 2.5), 0, 255).astype('uint8')
    args.output.parent.mkdir(exist_ok=True, parents=True)
    with rasterio.open(args.output, 'w', driver='PNG', width=SIDE, height=SIDE,
                       count=3, dtype='uint8', zlevel=9) as out:
        out.write(coarse, 1)
        out.write(fine, 2)
        out.write(np.zeros_like(fine), 3)
    print(args.output, args.output.stat().st_size, 'bytes')


if __name__ == '__main__':
    main()
