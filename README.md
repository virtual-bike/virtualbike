# VirtualBike

Ride a GPX track, a Ride with GPS route, or a community-built world in a browser. The local prototype includes a power simulator, Bluetooth FTMS trainer support, four camera views, adjustable weather, a route map, an elevation profile, local ride history, and FIT export.

![Three cyclists riding along Lake Aurora beneath sunlit peaks](docs/lake-aurora-group.jpg)

## Run locally

Use Node.js 22.18 or later with npm and a browser with WebGL 2 and hardware acceleration. No account or trainer is required to ride the included courses.

```sh
npm ci
npm run dev
```

Open [VirtualBike on this computer](http://127.0.0.1:5173/). Use **Start ride** on Lake Aurora, a fictional 12.8 km route. Set your weight in Settings. The simulator starts at 180 W and adds a 9 kg bicycle to the rider's mass.

| Control | Action |
| --- | --- |
| Elevation profile | Click or drag to preview the route before starting. Start ride returns to the start line. |
| Space | Start, pause, or resume |
| Up / Down | Adjust simulated power in 10 W steps |
| C or switch-camera button | Cycle through chase, first person, wide and side views |
| S or camera button | Save a photo of the current view during a ride |
| F | Cycle camera filters without pausing |
| P or the two-person button | Configure other cyclists, a pace rider or a recorded opponent |
| W or weather menu | Switch weather during a ride |
| T or AirPlay button | Open TV display options or leave the mirrored TV layout |
| Flag | Finish and save the ride |
| History | Sync Strava, import an activity, compare rides, download FIT or upload a virtual ride |

The browser keeps completed activities in IndexedDB on the current origin. Save a FIT copy before clearing site data. An unfinished ride is lost on reload. Keep the ride tab in the foreground. Switching tabs pauses the ride and disables slope control.

## Ride summary and photos

![Lake Aurora ride summary with simulated power, test heart rate readings and three photos](docs/ride-summary.png)

Finish with the flag or reach the end of the course. The summary shows distance, time and ascent, followed by average and maximum power, heart rate, cadence and speed. Reopen it from **History**. Power averages include coasting. Average speed uses recorded distance and duration. Paused time is excluded from local rides. Heart rate and cadence are averaged over recorded samples. A dash means no reading is available.

Select **Settings → Pair heart rate monitor** to connect a separate Bluetooth heart rate sensor in a browser with Web Bluetooth. VirtualBike also reads heart rate when a trainer sends it in Indoor Bike Data. The dedicated sensor takes priority. Readings expire after five seconds. Missing heart rate is never estimated. Available heart rate is saved locally and included in FIT downloads and Strava uploads. New imports read heart rate from FIT, GPX, TCX and Strava when available.

**Automatic ride photos** is on by default. VirtualBike takes up to five photos as you ride, including side and wide views, without switching your camera. Turn this off in Settings. Press **S** for a manual shot even while paused. The limit is 12 photos per ride. Only the 3D scene is captured. Photos stay with the activity in this browser. Use the arrows to choose a photo, then **Save JPEG** or **Save all (ZIP)**.

After a successful upload, select **Open on Strava**. The [public upload API](https://developers.strava.com/docs/uploads/) accepts activity files. Photos must be [added separately on Strava](https://support.strava.com/en-us/articles/15401859-how-do-i-add-videos-and-photos-to-my-activity). On the Strava website choose **Edit → Media**, add the JPEGs and save. Extract the ZIP first if you downloaded the whole set.

## Ride on a TV with AirPlay

Run VirtualBike and pair your trainer on the Mac. Put the Mac and Apple TV or AirPlay-compatible TV on the same Wi-Fi network. Press **T** or select the AirPlay icon beside the camera. Choose a layout based on the [display options available on your Mac](https://support.apple.com/guide/mac-help/mchld7e543a0/mac).

- **Open TV window** keeps the controls, map, and dialogs on your Mac. In **Control Center → Screen Mirroring**, select your TV and share the **VirtualBike TV** window if offered. You can also extend the desktop, drag the TV window onto the TV and select **Fullscreen** there. Keep the original ride window visible. The TV window reuses the 3D canvas at up to 30 fps.
- **Mirror this window** works if sharing a single window is unavailable or the browser blocks pop-ups. Select the TV in **Control Center → Screen Mirroring** and mirror your Mac screen. This shares the whole screen, including notifications. Move the pointer to reveal controls. Use **Space** to start or pause and **T** to return to the regular layout.

The TV shows elapsed time, power, speed, cadence, grade, distance and course progress. Close the TV window or leave the mirrored layout to continue riding on your Mac. Stop AirPlay in Control Center. VirtualBike does not discover receivers or control the AirPlay connection.

## Ride with others

Press **P** to open **Ride partners**. Opening this panel pauses an active session. Select **Apply** and resume when ready. Your choices for traffic and the pacer are saved on this device.

- **Other cyclists** start at different positions and vary their effort on the same grade as you. The game reuses distant riders outside the camera view. Their colored dots appear on the minimap.
- **Pace rider** adds a lime jersey. Choose 50–600 W in 5 W increments. The pacer uses your configured weight, the same 9 kg bike and the same slope and resistance model. The power target affects the pacer only. You can drop the pacer or fall behind. Use **Bring riders back to me** to regroup while paused.
- **Ride with a past activity** lets you race a saved ride. The blue jersey follows the recording's elapsed time and distance, including stops. Imported cadence drives its pedals where available. The gap display reports the rider's position relative to yours. Your pause also pauses the replay.

Riders are local simulations. They do not change trainer control, contribute to your FIT file, block your path or provide aerodynamic drafting.

### Import an activity

Open **History → Sync Strava** after [configuring Strava](#local-service-configuration). Authorize access in the new tab. Select one activity or sync all new rides on the current page. Pages cover 30 activities before filtering to recorded rides. Use **Older** for earlier pages. Repeated syncs skip Strava IDs already in History.

**History → Import file** accepts uncompressed FIT, timed GPX and TCX files up to 20 MB and 150,000 samples. Keep a copy of the original. The importer extracts time, distance, available GPS coordinates, elevation, power and cadence for playback. For GPX routes without timestamps use **Routes → GPX / .vbike**.

Open a ride in History and choose **Race on current route** to compare distance at the same elapsed time on any course. This works for indoor rides without GPS. To use the recording's own route, finish any ride in progress and choose **Ride recorded GPS route**. Scenery is generated. Missing GPS sections, privacy filtering and elevation smoothing can change route length and alignment. Replay ends when the recording or current course ends.

Imports are stored in this browser, including available GPS coordinates. **Delete imported ride** removes the local copy. Imported activities have no upload action. Opening an activity or syncing it never sends it to Strava.

## Choose a graphics preset

Open **Settings → Graphics**. Opening Settings pauses your ride. Save your selection and resume when ready. The browser remembers the preset locally. The controls and ride data stay at the display's native resolution.

| Preset | Frame limit | Maximum 3D pixels | Shadow map |
| --- | ---: | ---: | ---: |
| Adaptive (default) | 60 fps | 2.07 million | 1536 × 1536 |
| Power saver | 30 fps | 0.96 million | 768 × 768 |
| High detail | 60 fps | 3.69 million | 2048 × 2048 |

Adaptive lowers the 3D resolution during sustained slowdowns and restores it gradually. Power saver also skips light scattering and screen-space contact shading. Try it on battery or an integrated GPU. High detail keeps a fixed resolution for the current window and is intended for faster GPUs. Actual frame rates depend on the route and device.

The nearest [trees](docs/trees.md) use 3D models, with up to eight in full detail or four in Power saver outside transitions. Grass, ferns and flowers use instanced geometry. The side camera shows the full [rider](tools/rider/README.md) and bicycle. Other views share their vertices with simplified meshes. The renderer reuses the scene depth for lighting and skips unchanged frames when stopped.

### Weather

Use the weather menu beside the camera button or press **W** to cycle through **Clear**, **Overcast**, **Light rain**, **Rain** and **Fog**. The light, visibility and wet road surface change gradually. Rain streaks move in 3D and disappear behind closer objects. Power saver draws half as many drops. Weather only affects the view. It leaves trainer resistance, simulated speed, elevation and FIT data unchanged.

The browser remembers manual selections. Open [Lake Aurora in light rain](http://127.0.0.1:5173/?weather=light-rain) to try a temporary override. Links accept `clear`, `overcast`, `light-rain`, `rain` and `fog` on any course.

### Camera filters

Press **F** to compare filters in any camera view, or choose **Settings → Camera filter**. The browser remembers the last filter independently of graphics quality. Only the 3D view changes.

- **Cinema** is the default. It pairs cool shadows with warm highlights, softens distant detail and adds a light haze when riding toward the sun.
- **Natural** keeps neutral grays and crisper distant scenery.
- **Classic** uses the previous color curve and glow.

Cinema and Natural use 33 × 33 × 33 color lookup tables generated locally. The renderer uses a packed floating-point buffer for bright reflections on devices with `EXT_color_buffer_float` and falls back to an eight-bit sRGB buffer elsewhere. Both paths produce a standard sRGB image. Power saver keeps the color transform and skips the additional light diffusion and backlit haze.

## Connect a trainer

Wake the trainer and close other apps controlling it. Select **Connect trainer**. Pairing starts in read-only mode. Pedal and verify the live watts and cadence before starting a ride.

- **Web Bluetooth** — Select **Choose trainer** in a browser that supports Web Bluetooth on your platform. Select a trainer advertising the FTMS service.
- **Linux with BlueZ** — Install the optional local bridge below, then select **Scan via Linux Bluetooth**. Select your trainer from the eight-second scan. The bridge runs on the computer hosting VirtualBike. It works even when the browser has no Web Bluetooth API.

From the project root, with Bluetooth enabled and Python 3.11 or newer available, run the following once.

```sh
python3 -m venv .venv
.venv/bin/python -m pip install -r server/requirements.txt
```

Alternatively, use `uv venv .venv` followed by `uv pip install -r server/requirements.txt`. The server looks for `.venv/bin/python`. BlueZ must be running and accessible to the current Linux user.

The Linux bridge subscribes to Cycling Power when available, allows three seconds for the connection to settle, then checks FTMS capability and adds Indoor Bike Data. A live **0 W** means the trainer has sent a power reading. A stalled signal means the browser has received no power for five seconds.

If Linux drops the connection seconds after pairing, check `journalctl -k --since "5 minutes ago" | grep -E "hci[0-9]+: (command|Resetting)"`. A controller timeout followed by a USB reset interrupts all links on that adapter. Close other Bluetooth discovery tools and try again. If resets persist, try a different Bluetooth adapter or run the client in desktop Chrome on another computer.

**Optional slope control** appears only when the trainer reports support for FTMS indoor bike simulation. It requires explicit opt-in after pairing. The prototype sends at most one grade adjustment per second, limited to one percentage point per update and a range of −6% to +8%. The physics engine still uses the road's actual grade. Pausing requests a return to flat and a stop. A broken Bluetooth link cannot guarantee a reset. Stop pedaling and check the trainer if resistance behaves unexpectedly. Hardware compatibility is still being tested.

![Chase view of the group climbing toward a bend, with the 205 W pacer seven meters ahead](docs/lake-aurora-chase.jpg)

## Ride a different route

Open **Routes** or click the course name.

| Source | How to load it |
| --- | --- |
| Pine Ridge | Choose one of three routes through the [sample road network](examples/worlds/ridge/README.md). |
| GPX | Select a local file with a continuous track or route. Missing heights are interpolated. Tracks with no elevation are flat. |
| Ride with GPS | Configure credentials below. Select Lake Washington Loop or enter a route ID or URL. |
| Hugging Face | Enter a public dataset URL, `owner/world`, or `owner/world@<full-commit-hash>`. The loader resolves a revision once and reads roads and nearby terrain and GLB tiles from that revision. |
| Local library | Place each built world under `.local/worlds/<id>/` and open **Routes**. The folder name is the ID used in `?world=<id>`. |
| World folder | Select a directory containing `world.json`. |
| Offline map | Load a ZIP renamed to `.vbike` with `world.json` at the root. The app itself still needs to be served. |

Direct GPX and Ride with GPS imports use the track geometry and filtered elevation. The mountains, water, vegetation, roadside terrain, and minimap contours are illustrative. Elevation gain can differ from the source because sampling and smoothing differ. Tight switchbacks, bridges, intersections, and route sections that overlap can have visible clipping.

### Ride Lake Washington

The [Seattle map builder](tools/geo/README.md) creates two local worlds from Ride with GPS route 42329875. After building, choose the entry marked **Local 3D terrain** under **Routes** or open one of these links.

| World | Ride |
| --- | --- |
| [Lake Washington Loop](http://127.0.0.1:5173/?world=lake-washington-loop) · [Light rain](http://127.0.0.1:5173/?world=lake-washington-loop&weather=light-rain) | One lap of about 77.36 km with 588 m of ascent and 804 terrain tiles. Try the lakefront around 10.5 km, Juanita Drive around 53 km and Montlake Bridge around 76.4 km. |
| [Lake Washington Boulevard](http://127.0.0.1:5173/?world=lake-washington) | A 3.68 km sample beginning 9.78 km into the original track, with about 51 m of climbing up to S Juneau Street. |

The loop uses USGS elevation, King County tree and shoreline data, and road and building geometry from [© OpenStreetMap contributors](https://www.openstreetmap.org/copyright). The browser streams nearby 320 m tiles with a 4 m terrain grid. Road elevations come from a 1 m ground model with smoothing and interpolation across gaps and bridge approaches. Lap closure and corner smoothing shorten the raw track slightly. Bridge decks, street names, building heights, [facades](docs/buildings.md), tree species and the skyline are approximate. The **Ride with GPS** entry still loads the source track with generated scenery.

Generated worlds and caches stay local. Review the [source terms](tools/geo/README.md#data-provenance-and-reuse) before sharing any map. Other regions can use the [same world format](docs/world-format.md#geographic-environments) with their own data sources.

### Make a world

Copy [Pine Ridge](examples/worlds/ridge) and edit the roads and routes according to the [world format](docs/world-format.md). Start with an empty tile list. The client generates a rideable road and default scenery. Add geographic tiles or static GLB scenery, check the route locally, then publish the world directory as a dataset on your own Hugging Face account. There is no central registration step. The project's [Hugging Face organization](https://huggingface.co/virtualbike) is reserved for shared assets and worlds.

To build a sample offline archive with Python, run this from the repository root.

```sh
python3 -m zipfile -c ridge.vbike examples/worlds/ridge/world.json examples/worlds/ridge/roads.json examples/worlds/ridge/pines.glb
```

## Local service configuration

The development and preview servers are intended for one rider on a trusted computer. Keep them on loopback. A static build alone supports the simulator, local and public maps, direct Web Bluetooth and FIT export. Ride with GPS, Strava, and Linux Bluetooth require the local service.

Use [.env.example](.env.example) as a template. Keep secrets in `.env.local` with permissions set to `600`. Restart the server after changes. Each setting is resolved from the process environment, the project file, then `~/.env.local`. Never put credentials in a world or a client-side environment variable.

**Ride with GPS** — For personal use, configure `RWGPS_API_KEY` and `RWGPS_AUTH_TOKEN` from [API clients](https://ridewithgps.com/api/api_clients). Use a user authentication token. The API secret serves a different purpose. The server reads only the requested route and returns its name and track points. See [authentication](https://ridewithgps.com/api/v1/doc/getting_started/authentication).

**Strava** — Create an app under [My API Application](https://www.strava.com/settings/api). For a local installation use the [project page](https://github.com/yzh119/virtualbike) as the website and `localhost` as the authorization callback domain. Strava [allows both loopback hosts](https://developers.strava.com/docs/authentication/). Open VirtualBike using the same host each time so the browser can find your previous activities.

Save `STRAVA_CLIENT_ID` and `STRAVA_CLIENT_SECRET` in the project or home `.env.local`. Choose **History → Sync Strava**. **Check credentials** picks up newly added settings. The initial sync asks for `activity:read` to retrieve [cycling activities](https://developers.strava.com/docs/reference/#api-Activities-getLoggedInAthleteActivities) and their [recorded streams](https://developers.strava.com/docs/reference/#api-Streams-getActivityStreams). This excludes private activities and privacy-zone data. The local server retains tokens in memory until disconnect or restart. Choose **Settings → Strava connection → Disconnect** to end the session. Local copies remain available.

To [upload](https://developers.strava.com/docs/uploads/) a VirtualBike session, select **Upload to Strava** in its summary. Grant `activity:write` if prompted, return to VirtualBike and confirm the upload in the reopened summary. Each upload is explicit. FIT exports omit GPS positions. Simulator rides use synthetic power and cadence.

## Development

```sh
npm test
# Optional bridge tests after installing Bleak
.venv/bin/python -m unittest discover -s tests
npm run build
npx playwright install chromium --only-shell
npm run test:browser
npm run preview
```

Stop the dev server before running preview on the same port. Browser tests use a simulated trainer and never upload activities.

| Module | Role |
| --- | --- |
| [Geography](src/geography.ts) and [terrain renderer](src/northwest.ts) | Validate and mesh terrain separately from road grades and trainer physics |
| [World](src/world.ts) and [loaders](src/load.ts) | Validate and traverse road networks, project tracks, load local archives and pinned datasets |
| [Ride](src/ride.ts) | Model power, drag, rolling resistance, gravity and inertia, and encode FIT |
| [Trainer](src/trainer.ts) | Decode FTMS packets and serialize control procedures over either Bluetooth transport |
| [Scene](src/scene.ts), [landscape](src/landscape.ts) and [rider](src/rider.ts) | Render with Three.js, stream road segments and scenery, and solve rider joints against the pedals and bars |
| [Local server](server/api.mjs) | Keep account credentials server-side and broker optional Linux Bluetooth access |

## License

Project code is under [Apache-2.0](LICENSE). Original artwork and the Pine Ridge sample data are under [CC BY 4.0](LICENSE-ART). Third-party assets retain their own terms. See [asset credits](docs/credits.md).
