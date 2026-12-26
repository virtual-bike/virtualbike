"""Build an open VirtualBike course from a GPX file or Ride with GPS route."""

import argparse
import re
import xml.etree.ElementTree as ET
from pathlib import Path

import rasterio
import requests
from pyproj.exceptions import ProjError
from sources import Sources
from worldwide import build_world


def gpx(path):
    if path.stat().st_size > 24 * 1024 * 1024:
        raise ValueError("Select a GPX smaller than 24 MiB.")
    root = ET.parse(path).getroot()
    tracks = root.findall(".//{*}trkseg") or root.findall(".//{*}rte")
    if len(tracks) != 1:
        raise ValueError("Select one continuous GPX segment or route.")
    return [
        (
            float(pt.get("lon", "nan")),
            float(pt.get("lat", "nan")),
            float(h) if (h := pt.findtext("{*}ele")) else None,
        )
        for pt in tracks[0]
        if pt.tag.split("}")[-1] in ("trkpt", "rtept")
    ]


def main(loop=False):
    parser = argparse.ArgumentParser(description="Build a closed lap." if loop else __doc__)
    source = parser.add_mutually_exclusive_group(required=not loop)
    source.add_argument("--gpx", type=Path, help="One continuous GPX track or route")
    source.add_argument("--rwgps", type=int, help="Ride with GPS route ID")
    parser.add_argument("--name", help="Display name (defaults to the route or file name)")
    parser.add_argument("--output", type=Path, help="World directory (required for custom routes)")
    parser.add_argument(
        "--provider",
        choices=["auto", "global", "track", "seattle"],
        default="auto",
        help="Global map tiles by default, local track approximation, or Seattle survey data",
    )
    parser.add_argument(
        "--elevation",
        choices=["auto", "track", "dem"],
        default="auto",
        help="Global builds prefer supplied elevations when available",
    )
    parser.add_argument("--cache", type=Path, default=Path(".local/cache/geo"))
    parser.add_argument(
        "--offline", action="store_true", help="Read only local files and cached responses"
    )
    if not loop:
        parser.add_argument("--start-km", type=float, default=0)
        parser.add_argument("--length-km", type=float, help="Default: continue to the end")
    args = parser.parse_args()
    try:
        from seattle import reference, select_survey

        if not args.gpx and args.rwgps is None:
            if args.provider in ("track", "global") or args.elevation == "track":
                raise ValueError("Select --gpx or --rwgps for a custom lap.")
            args.rwgps, args.output = reference(args.output)
        if not args.output or not re.fullmatch(r"[A-Za-z0-9_-]{1,96}", args.output.name):
            raise ValueError(
                "Provide --output with a folder name of 1–96 letters, digits, '-' or '_'."
            )
        if args.rwgps is not None and args.rwgps <= 0:
            raise ValueError("Expected a positive Ride with GPS route ID.")
        db = Sources(args.cache, args.offline)
        survey = select_survey(args, loop)
        if survey and loop:
            from seattle import build_loop

            build_loop(db, args.output, args.name)
            return
        if args.gpx:
            points, label, source = gpx(args.gpx), args.gpx.stem, "Local GPX"
        else:
            data = db.route(args.rwgps)
            points, label, source = (
                data["points"],
                data["name"],
                f"https://ridewithgps.com/routes/{args.rwgps}",
            )
        name = args.name or label
        start = 0 if loop else args.start_km * 1000
        length = None if loop or args.length_km is None else args.length_km * 1000
        if survey:
            from seattle import build

            build(db, points, start, length, args.output, name, source)
        else:
            build_world(
                db,
                points,
                args.output,
                name,
                source,
                loop=loop,
                start=start,
                length=length,
                track_only=args.provider == "track",
                elevation=args.elevation,
            )
    except (
        ValueError,
        OSError,
        ET.ParseError,
        ProjError,
        rasterio.errors.RasterioError,
        requests.RequestException,
    ) as error:
        parser.error(str(error))


if __name__ == "__main__":
    main()
