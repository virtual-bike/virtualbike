# Your first solo ride

[Wiki](Home.md) · [Project home](../../README.md) · [简体中文](Riding.zh-CN.md)

## Run locally

Use Node.js 22.18 or later with npm and a browser with WebGL 2 and hardware acceleration. No account or trainer is required to ride the included courses.

```sh
npx virtualbike
```

Keep the terminal open while you ride. If the browser does not open, visit [VirtualBike on this computer](http://127.0.0.1:5173/). Use **Start ride** on Lake Aurora, a fictional 12.8 km route. Set your weight in Settings. The simulator starts at 180 W and adds a 9 kg bicycle to the rider's mass.

Press `Ctrl+C` to stop. Append `--no-open` to skip opening a browser or `--port 5174` to change ports. The Linux Bluetooth bridge uses the default port 5173.

The interface starts in Simplified Chinese for Chinese browser locales and English otherwise. Use **Settings → Language** to choose English, 简体中文 or **Follow system**. The browser remembers your choice. The TV window follows the ride language. Route, activity and device names keep their original spelling.

| Control | Action |
| --- | --- |
| Elevation profile | Click or drag to preview the route before starting. Start ride returns to the start line. |
| Space | Start, pause, or resume |
| Up / Down | Adjust simulated power (10 W), the ERG target (5 W) or the virtual gear |
| C or More → Change camera | Cycle through chase, first person, wide and side views |
| S or Photo | Save a photo of the current view during a ride |
| F | Cycle camera filters without pausing |
| P or More → Ride partners | Configure other cyclists, a pace rider or a recorded opponent |
| W or weather menu | Switch weather during a ride |
| T or More → TV display | Open TV display options or leave the mirrored TV layout |
| Finish | Finish and save the ride |
| History | Sync Strava, import an activity, compare rides, download FIT or upload a virtual ride |

The browser keeps completed activities in IndexedDB on the current origin. Save a FIT copy before clearing site data. An unfinished ride is saved there every ten seconds, so a reload does not lose it. Keep the ride tab in the foreground. Switching tabs pauses the ride and disables slope control.

The timer runs only while you move. Press **Start ride** before getting on, and it starts with your first pedal stroke. When you stop pedaling, the bike brakes after five seconds, except downhill, and the timer waits at a standstill. Pedal to continue. In ERG mode, resistance eases while you are stopped. Races use one shared clock that does not stop.

## Descending and cornering

On Lake Aurora, the 12.8 km ride climbs about 270 m. The steepest descent is 8.4%. In slope mode, stop pedaling to coast downhill. ERG mode calculates speed as if the road were flat.

The simulation estimates your riding posture from speed, gradient and power. It increases air resistance for hard standing climbs and reduces it for fast downhill tucks. It looks ahead along the road, brakes before tight bends and lets you accelerate again on exit. Gravel adds rolling resistance and lowers cornering speeds.

The same rules apply to imported routes, pace riders, other simulated riders and multiplayer races. Braking only changes virtual speed. It sends no brake commands to your trainer and leaves recorded power unchanged.

## Ride with others

For a live race with friends, choose **More → Race friends**. See [multiplayer](Racing.md) for invitations and server setup.

Press **P** to open **Ride partners**. Opening this panel pauses an active session. Select **Apply** and resume when ready. Your choices for traffic and the pacer are saved on this device.

- **Other cyclists** start at different positions and vary their effort on the same grade as you. The game reuses distant riders outside the camera view. Their colored dots appear on the minimap.
- **Pace rider** adds a lime jersey. Choose 50–600 W in 5 W increments. The pacer uses your configured weight, the same 9 kg bike and the same slope and resistance model. The power target affects the pacer only. You can drop the pacer or fall behind. Use **Bring riders back to me** to regroup while paused.
- **Ride with a past activity** lets you race a saved ride. The blue jersey follows the recording's elapsed time and distance, including stops. Imported cadence drives its pedals where available. The gap display reports the rider's position relative to yours. Your pause also pauses the replay.

The partners in this menu are local simulations. They do not change trainer control, contribute to your FIT file, block your path or provide aerodynamic drafting.
