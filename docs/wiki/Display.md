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

| Preset | Frame limit | Maximum 3D pixels | Shadow map |
| --- | ---: | ---: | ---: |
| Adaptive (default) | 60 fps | 2.07 million | 1536 × 1536 |
| Power saver | 30 fps | 0.96 million | 768 × 768 |
| High detail | 60 fps | 3.69 million | 2048 × 2048 |

Adaptive lowers the 3D resolution during sustained slowdowns and restores it gradually. Power saver also skips light scattering and screen-space contact shading. Try it on battery or an integrated GPU. High detail keeps a fixed resolution for the current window and is intended for faster GPUs. Actual frame rates depend on the route and device.

The nearest [trees](../trees.md) use 3D models, with up to eight in full detail or four in Power saver outside transitions. Grass, ferns and flowers use instanced geometry. The side camera shows the full [rider](../../tools/rider/README.md) and bicycle. Other views share their vertices with simplified meshes. The renderer reuses the scene depth for lighting and skips unchanged frames when stopped.

### Weather

Use the weather menu beside the camera button or press **W** to cycle through **Clear**, **Overcast**, **Light rain**, **Rain** and **Fog**. The light, visibility and wet road surface change gradually. Rain streaks move in 3D and disappear behind closer objects. Power saver draws half as many drops. Weather only affects the view. It leaves trainer resistance, simulated speed, elevation and FIT data unchanged.

The browser remembers manual selections. Open [Lake Aurora in light rain](http://127.0.0.1:5173/?weather=light-rain) to try a temporary override. Links accept `clear`, `overcast`, `light-rain`, `rain` and `fog` on any course.

### Camera filters

Press **F** to compare filters in any camera view, or choose **Settings → Camera filter**. The browser remembers the last filter independently of graphics quality. Only the 3D view changes.

- **Cinema** is the default. It pairs cool shadows with warm highlights, softens distant detail and adds a light haze when riding toward the sun.
- **Natural** keeps neutral grays and crisper distant scenery.
- **Classic** uses the previous color curve and glow.

Cinema and Natural use 33 × 33 × 33 color lookup tables generated locally. The renderer uses a packed floating-point buffer for bright reflections on devices with `EXT_color_buffer_float` and falls back to an eight-bit sRGB buffer elsewhere. Both paths produce a standard sRGB image. Power saver keeps the color transform and skips the additional light diffusion and backlit haze.
