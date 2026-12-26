# Activities and photos

[Wiki](Home.md) · [Project home](../../README.md) · [简体中文](Activities.zh-CN.md)

## Ride summary and photos

![Lake Aurora ride summary with simulated power, test heart rate readings and three photos](../ride-summary.png)

Finish with the flag or reach the end of the course. The summary shows distance, time and ascent, followed by average and maximum power, heart rate, cadence and speed. Reopen it from **History**. Power averages include coasting. Average speed uses recorded distance and duration. Paused time is excluded from local rides. Heart rate and cadence are averaged over recorded samples. A dash means no reading is available.

Select **Settings → Pair heart rate monitor** to connect a separate Bluetooth heart rate sensor in a browser with Web Bluetooth. VirtualBike also reads heart rate when a trainer sends it in Indoor Bike Data. The dedicated sensor takes priority. Readings expire after five seconds. Missing heart rate is never estimated. Available heart rate is saved locally and included in FIT downloads and Strava uploads. New imports read heart rate from FIT, GPX, TCX and Strava when available.

**Automatic ride photos** is on by default. VirtualBike takes up to five photos as you ride, including side and wide views, without switching your camera. Turn this off in Settings. Press **S** for a manual shot even while paused. The limit is 12 photos per ride. Only the 3D scene is captured. Photos stay with the activity in this browser. Use the arrows to choose a photo, then **Save JPEG** or **Save all (ZIP)**.

[Connect Strava](Connections.md) to upload a ride. After a successful upload, select **Open on Strava**. The [public upload API](https://developers.strava.com/docs/uploads/) accepts activity files. Photos must be [added separately on Strava](https://support.strava.com/en-us/articles/15401859-how-do-i-add-videos-and-photos-to-my-activity). On the Strava website choose **Edit → Media**, add the JPEGs and save. Extract the ZIP first if you downloaded the whole set.

## Import an activity

Open **History → Sync Strava** after [configuring Strava](Connections.md). Authorize access in the new tab. Select one activity or sync all new rides on the current page. Pages cover 30 activities before filtering to recorded rides. Use **Older** for earlier pages. Repeated syncs skip Strava IDs already in History.

**History → Import file** accepts uncompressed FIT, timed GPX and TCX files up to 20 MB and 150,000 samples. Keep a copy of the original. The importer extracts time, distance, available GPS coordinates, elevation, power and cadence for playback. For GPX routes without timestamps use **Routes → Open GPX file**.

Open a ride in History and choose **Race on current route** to compare distance at the same elapsed time on any course. This works for indoor rides without GPS. To use the recording's own route, finish any ride in progress and choose **Ride recorded GPS route**. Scenery is generated. Missing GPS sections, privacy filtering and elevation smoothing can change route length and alignment. Replay ends when the recording or current course ends.

Imports are stored in this browser, including available GPS coordinates. **Delete imported ride** removes the local copy. Imported activities have no upload action. Opening an activity or syncing it never sends it to Strava.
