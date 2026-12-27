# Accounts and local services

[Wiki](Home.md) · [Project home](../../README.md) · [简体中文](Connections.zh-CN.md)

Run the [personal app](Riding.md) from a trusted folder. The app reads local settings and maps from the folder where you run the command. Keep them on loopback. A static build alone supports the simulator, local and public maps, direct Web Bluetooth and FIT export. Ride with GPS, Strava, and Linux Bluetooth require the local service.

To [race friends online](Racing.md), share the race server address. Keep the local server for personal integrations on your own computer.

Use [.env.example](../../.env.example) as a template. Keep secrets in `.env.local` with permissions set to `600`. Restart the server after changes. Each setting is resolved from the process environment, the file in the launch directory, then `~/.env.local`. Never put credentials in a world or a client-side environment variable.

## Ride with GPS

For personal use, configure `RWGPS_API_KEY` and `RWGPS_AUTH_TOKEN` from [API clients](https://ridewithgps.com/api/api_clients). Use a user authentication token. The API secret serves a different purpose. The server reads only the requested route and returns its name and track points. See [authentication](https://ridewithgps.com/api/v1/doc/getting_started/authentication).

## Strava

Create an app under [My API Application](https://www.strava.com/settings/api). For a local installation use the [project page](https://github.com/virtual-bike/virtualbike) as the website and `localhost` as the authorization callback domain. Strava [allows both loopback hosts](https://developers.strava.com/docs/authentication/). Open VirtualBike using the same host each time so the browser can find your previous activities.

Save `STRAVA_CLIENT_ID` and `STRAVA_CLIENT_SECRET` in the project or home `.env.local`.

For [route imports](Routes.md), choose **Change route → Import route → My routes** or paste a route link and select **Import**. Public routes use `read`. Checking **Include my private Strava routes** requests [`read_all`](https://developers.strava.com/docs/authentication/), which also covers private segments and events. VirtualBike only uses it for [routes](https://developers.strava.com/docs/reference/#api-Routes-getRouteAsGPX). Importing a route does not sync or upload activities.

To import past rides, choose **History → Sync Strava**. **Check credentials** picks up newly added settings. The initial sync asks for `activity:read` to retrieve [cycling activities](https://developers.strava.com/docs/reference/#api-Activities-getLoggedInAthleteActivities) and their [recorded streams](https://developers.strava.com/docs/reference/#api-Streams-getActivityStreams). This excludes private activities and privacy-zone data. The local server retains tokens in memory until disconnect or restart. Choose **Settings → Strava connection → Disconnect** to end the session. Local copies remain available.

To [upload](https://developers.strava.com/docs/uploads/) a VirtualBike session, select **Upload to Strava** in its summary. Grant `activity:write` if prompted, return to VirtualBike and confirm the upload in the reopened summary. Each upload is explicit. [FIT files](Activities.md#fit-files) include the route's GPS positions. Simulator rides use synthetic power and cadence.
