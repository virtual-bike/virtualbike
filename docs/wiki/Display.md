# Display and weather

[Wiki](Home.md) · [Project home](../../README.md) · [简体中文](Display.zh-CN.md)

## Cast directly to TV

Run VirtualBike locally on your Mac, connect the Mac and TV to the same Wi-Fi and press **T** or select **More → TV display**. Choose a destination and click **Cast directly to TV**.

- **Apple TV or AirPlay TV**. Choose a detected display by name. The Mac opens Screen Mirroring and requests that display. If already connected, choose what to share. If the name is missing, wake the TV and select **Search again**, or choose **AirPlay…** to open the system picker. Follow any pairing prompts. Mirroring the whole screen also shares notifications.
- **Google Cast**. In Google Chrome on your Mac, choose **Google Cast…**, then pick your TV in Chrome's Cast dialog. Use the tab source to share just the ride. Keep the ride tab visible.

The local launcher and development server use Bonjour to find AirPlay displays. The button uses macOS Accessibility to operate the system or Chrome menu. If required, allow the app that launched VirtualBike (such as Terminal) in **System Settings → Privacy & Security → Accessibility**. The hosted version has no local helper. The manual options below work without granting this permission.

**Stop sharing in Control Center or Chrome before you press T to leave TV mode.** Leaving the layout does not disconnect your TV.

### Manual sharing and a separate TV window

Choose a layout based on the [display options available on your Mac](https://support.apple.com/guide/mac-help/mchld7e543a0/mac).

- **Open TV window** keeps the controls, map, and dialogs on your Mac. In **Control Center → Screen Mirroring**, select your TV and share the **VirtualBike TV** window if offered. You can also extend the desktop, drag the TV window onto the TV and select **Fullscreen** there. Keep the original ride window visible. The TV window reuses the 3D canvas at up to 30 fps.
- **Mirror this window** works if sharing a single window is unavailable or the browser blocks pop-ups. Select the TV in **Control Center → Screen Mirroring** and mirror your Mac screen. This shares the whole screen, including notifications. Move the pointer to reveal controls. Use **Space** to start or pause and **T** to return to the regular layout.

The TV shows elapsed time, power, speed, cadence, grade, distance and course progress. Close the TV window or leave the mirrored layout to continue riding on your Mac. Stop AirPlay in Control Center.

## Choose a graphics preset

Open **Settings → Graphics**. Opening Settings pauses your ride. Save your selection and resume when ready. The browser remembers the preset locally. The controls and ride data stay at the display's native resolution.

| Preset | Frame limit | Maximum 3D pixels |
| --- | ---: | ---: |
| Adaptive (default) | 60 fps | 2.07 million |
| Power saver | 30 fps | 0.96 million |
| High detail | 60 fps | 3.69 million |

In the browser, Adaptive lowers the 3D resolution during sustained slowdowns and restores it gradually. Power saver limits both frame rate and resolution. Actual frame rates depend on the route and device.

On desktop use **Settings → ThreeRT resolution** to select the render size. The default is 1080p. The iOS preview renders at 540p.

### Weather

Use the weather menu or press **W** to cycle through **Clear**, **Overcast**, **Light rain**, **Rain** and **Fog**. Weather changes light, visibility and road reflections. It leaves trainer resistance, simulated speed, elevation and FIT data unchanged.

The browser remembers manual selections. Open [Lake Aurora in light rain](http://127.0.0.1:5173/?weather=light-rain) to try a temporary override. Links accept `clear`, `overcast`, `light-rain`, `rain` and `fog` on any course.

### Camera filters

Press **F** to compare filters in any camera view, or choose **Settings → Camera filter**. The browser remembers the last filter independently of graphics quality. Only the 3D view changes.

In the browser and desktop app, **Cinema** (default) adds contrast, **Natural** reduces saturation and **Classic** preserves the original ThreeRT colors.
