# Activities and photos

[Wiki](Home.md) · [Project home](../../README.md) · [简体中文](Activities.zh-CN.md)

## Ride summary and photos

![Lake Aurora ride summary with simulated power, test heart rate readings and three photos](../ride-summary.png)

Select **Finish** or reach the end of the course. The summary shows distance, time and ascent, followed by average and maximum power, heart rate, cadence and speed. Reopen it from **History**. Power averages include coasting. Average speed uses recorded distance and duration. Paused time is excluded from local rides. Heart rate and cadence are averaged over recorded samples. A dash means no reading is available.

**Automatic ride photos** is on by default. VirtualBike takes up to five photos as you ride, including side and wide views, without switching your camera. Turn this off in Settings. Press **S** for a manual shot even while paused. The limit is 12 photos per ride. Only the 3D scene is captured. Photos stay with the activity in this browser. Use the arrows to choose a photo, then **Save JPEG** or **Save all (ZIP)**.

[Connect Strava](Connections.md) to upload a ride. After a successful upload, select **Open on Strava**. The [public upload API](https://developers.strava.com/docs/uploads/) accepts activity files. Photos must be [added separately on Strava](https://support.strava.com/en-us/articles/15401859-how-do-i-add-videos-and-photos-to-my-activity). On the Strava website choose **Edit → Media**, add the JPEGs and save. Extract the ZIP first if you downloaded the whole set.

## Live heart rate

Click **Heart rate** on the left while riding, or open **Settings → Heart rate → Pair heart rate monitor**. Use Web Bluetooth or choose **Scan via Linux Bluetooth** with the [local bridge](Trainers.md). The bridge can read a trainer and a separate heart rate monitor at the same time.

- **Chest strap** — Wear the strap to wake it, then select it in the device picker.
- **Garmin** — Enable **Broadcast Heart Rate** on a [Bluetooth-compatible model](https://support.garmin.com/en-GB/?faq=Zj1947s6pqAHzBCAhLhrC9). ANT+ alone is unsupported.
- **Apple Watch** — Start a Bluetooth heart rate broadcast with an iPhone relay app such as [HeartCast](https://apps.apple.com/us/app/heartcast-heart-rate-monitor/id1499771124). Select the broadcast in VirtualBike. Keep the relay running during the ride.

The dedicated sensor takes priority. If it stops reporting for five seconds, VirtualBike uses fresh trainer readings when available. Losing the monitor leaves the ride running. Missing samples stay blank in the record. Measured heart rate is saved locally and included in FIT downloads and Strava uploads.

## FIT files

VirtualBike saves an unfinished ride to **History** every ten seconds and whenever you pause. If the page closes, open the ride there and select **Download FIT**.

**Download FIT** and **Upload to Strava** use the same file. It is marked as a virtual cycling activity.

| Data | Contents |
| --- | --- |
| Every second | GPS position, elevation, grade, distance, speed, power, cadence and heart rate |
| With power pedals | Left/right balance, if the pedals send it over Bluetooth |
| In ERG mode | Target power |
| Totals | Time, distance, ascent, descent, calories, work, normalized power, and average and maximum values |

GPS follows the real road on imported routes and geographic maps, so an upload shows where the route is. Fictional routes such as Lake Aurora use an empty area of the South Pacific. Rides saved before GPS support export without positions.

Strava documents that it [may replace elevation](https://developers.strava.com/docs/uploads/) from devices it does not recognize, using GPS positions and its own map. Compare the ascent after your first upload. The original elevation stays in the FIT file.

Pedal position, power phase, torque effectiveness and pedal smoothness are not recorded. Favero sends these over ANT+ or to its own app, not over standard Bluetooth.

## Import an activity

Open **History → Sync Strava** after [configuring Strava](Connections.md). Authorize access in the new tab. Select one activity or sync all new rides on the current page. Pages cover 30 activities before filtering to recorded rides. Use **Older** for earlier pages. Repeated syncs skip Strava IDs already in History.

**History → Import file** accepts uncompressed FIT, timed GPX and TCX files up to 20 MB and 150,000 samples. Keep a copy of the original. The importer extracts time, distance, available GPS coordinates, elevation, power and cadence for playback. For GPX routes without timestamps use **Change route → Import route → Open GPX file**.

Open a ride in History and choose **Race on current route** to compare distance at the same elapsed time on any course. This works for indoor rides without GPS. To use the recording's own route, finish any ride in progress and choose **Ride recorded GPS route**. Scenery is generated. Missing GPS sections, privacy filtering and elevation smoothing can change route length and alignment. Replay ends when the recording or current course ends.

Imports are stored in this browser, including available GPS coordinates. **Delete imported ride** removes the local copy. Imported activities have no upload action. Opening an activity or syncing it never sends it to Strava.
