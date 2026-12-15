# Flight experience checklist

Keep the numbers stable so a request can refer to a section or individual idea. Check a box in the change that implements and verifies the item. Leave partial work unchecked and record what remains. Some items build on existing features.

## 1. Keyboard and control feel

Aim for Accessible, Balanced and Simulation presets with individual overrides.

- [ ] 1. Refine progressive keyboard input and release smoothing.
- [ ] 2. Allow separate pitch, roll and yaw response curves.
- [ ] 3. Adapt precision for formation and landing, retaining manual control.
- [x] 4. Improve automatic trim as speed and configuration change.
- [x] 5. Offer assisted roll arrest when releasing the controls.
- [x] 6. Offer coordinated turn assistance.
- [x] 7. Give throttle detents visible and audible cues.
- [x] 8. Add fine, predictable throttle steps.
- [x] 9. Allow mouse wheel throttle control.
- [ ] 10. Show requested input alongside actual stick deflection in the existing indicator.

## 2. Aircraft weight and energy

- [x] 11. Refine rotational inertia with fuel and external load changes.
- [x] 12. Add optional IAS acceleration, five-second projection and total energy trend.
- [x] 13. Blend in buffet, airflow noise, control loss and nose and wing response near each aircraft's angle-of-attack limit. Signal recovery.
- [x] 14. Add light bumps, ridge effects, thermals, crosswind fluctuations, cloud-layer turbulence and near-ground shear.

## 3. Cockpit motion and immersion

- [x] 15. Add damped head motion for acceleration, braking, load factor, touchdown, roll and gusts. Include intensity and reduced motion controls.
- [x] 16. Add temporary head stabilization while rolling into a bank.
- [x] 17. Distinguish engine vibration, runway rumble, buffet, gear travel, touchdown and high-speed vibration.
- [x] 18. Add an optional animated pilot with gloves, boots, flight suit and breathing motion.
- [x] 19. Add canopy reflections, sunlight glare, fine scratches, moving rain and frame shadows.

### Trying Sections 2 and 3

Open **Pilot Settings** from the main menu. Enable **Pilot body**, start Free Flight and drag downward with the right mouse button held. Move the controls to see the hands and boots follow. Adjust **Head motion** and **Vibration** independently. **Reduced motion** freezes automatic head movement, vibration, breathing and canopy rain travel. Manual look and control animations remain available.

**Speed and energy trends** shows indicated airspeed change in knots per second and a five-second estimate assuming the same trend continues. ENERGY reports the change in altitude plus kinetic energy expressed as equivalent height in metres per second. Trading speed for altitude can give falling IAS with nearly steady energy.

The air model samples a continuous weather layer and terrain slope. It does not track individual cloud sprites. Canopy effects use procedural reflections and a projected frame shadow on the glareshield. Rain follows the game's moderate and severe precipitation conditions below 1,900 m.

## 4. Speed and surroundings

- [x] 20. Add low-level scenery detail including rocks, shrubs, utility lines, roads, vehicles, fences and cliffs.
- [x] 21. Offer speed-sensitive field of view with fixed FOV as the default.
- [x] 22. Improve ground interaction with dust, spray, snow, vegetation movement and shadows.
- [x] 23. Refine chase camera inertia and add view options.

**Pilot Settings** offers Close, Standard and Wide chase views. Press Tab in flight to switch cameras, drag with the right mouse button to orbit and use the wheel to adjust distance. Speed-sensitive field of view defaults to off. Reduced motion also disables speed zoom. Roads and moving traffic follow the field perimeters. Rocks, shrubs and outcrops appear near the ground. Scenery is decorative.

## 5. Sound

- [x] 24. Vary wind noise with airspeed and attitude.
- [x] 25. Add airframe creaks under load.
- [x] 26. Add pilot breathing that responds to exertion.
- [x] 27. Layer canopy buffeting into the existing airflow rumble.
- [x] 28. Add distinct landing gear movement and locking sounds.
- [x] 29. Add hydraulic sounds for moving systems.
- [x] 30. Vary tire rumble by runway surface and speed.
- [x] 31. Improve engine spool-up and spool-down audio.
- [x] 32. Model cockpit sound insulation.
- [x] 33. Add environmental reverberation.
- [x] 34. Add Doppler shifts for passing aircraft.

The aircraft audio slider in **Pilot Settings** controls the new mechanical and environmental layers. The cockpit muffles engine and passing-aircraft sounds. Breathing, creaks and canopy buffet respond to load and airflow. The nearest aircraft within 1.8 km drives the passing sound. Reflections use a short generated impulse scaled by height and proximity to an airport. Tire rumble distinguishes the runway from terrain outside its painted limits.

## 6. Ground operations and landing

- [x] 35. Refine suspension, tire grip, braking, tire smoke and bounce.
- [x] 36. Add approach guidance for glide path, centerline, vertical speed, weight-adjusted speed and touchdown prediction, with optional flare help.
- [x] 37. Expand tower radio into interactive taxi, departure, landing, weather and go-around exchanges.
- [x] 38. Expand beyond the primary field with coastal, valley, remote and island airports.

### Trying the airports

In **Pilot Settings**, choose a **Solo Free Flight start** and launch Free Flight. Cruise keeps the usual airborne start. Choosing a field starts a 6 km final with landing flaps and gear down. All fields use runway 36 northbound and 18 southbound.

| Field | Runway length | Elevation | Setting |
| --- | ---: | ---: | --- |
| Home | 5,000 m | 50 m | Primary airbase |
| Cape Coast | 3,500 m | 32 m | Shoreline |
| Pine Valley | 3,200 m | 480 m | Mountain valley |
| West Outpost | 2,900 m | 190 m | Remote strip |
| Gull Island | 2,600 m | 19 m | Overwater approach |

With ground crew radio enabled, press **Home** to cycle requests and **End** to send. Weather, taxi, departure, landing and go-around replies use local flight state and traffic. The radio does not reserve a runway or sequence other players.

Approach guidance appears on final with the gear down. REF estimates speed at the current mass with landing flaps. VS is vertical speed. TD extrapolates the current velocity to runway height over the next 45 seconds. The optional flare prompt is a visual cue. The pilot retains control.

## 7. Free flight and exploration

- [x] 39. Configure airport, spawn position, speed, altitude, fuel, weather, wind, time, AI traffic and assists.
- [x] 40. Add optional dynamic events.
- [x] 41. Build scenic routes around bridges, passes, coasts, dams, offshore landmarks, mountains and lakes.
- [x] 42. Add formation assistance for relative distance, closure, altitude, position and time in formation.

### Planning a solo flight

Expand **Free Flight / Instructor / Displays** in **Pilot Settings** and select **Use custom solo setup**. Cruise coordinates are kilometres north and east of Home. Positive values move north and east. Speed is initial ground speed in knots. The game raises starts to at least 450 m above terrain. Selecting a field instead of Cruise sets the final approach position and speed.

The traffic setting adds up to three friendly AI wingmen. Formation cues track the first wingman or a partner in Formation Relay. The timer accumulates within 60 to 700 m, with less than 100 m of vertical separation and closure below 10 m/s in either direction. Changing winds introduces a gust front after 20 seconds and repeats every 90 seconds.

Press **Insert** in flight to open the map. Click a point to fly directly there or select a scenic route. The map covers 160 by 120 km centered on Home, with 20 km grid lines. White marks the player and the gold line shows the remaining route. Passing within 850 m horizontally advances the waypoint. Coastal crossing passes Lake Bridge and Cape Coast en route to Ocean Platform and Gull Island. Mountain circuit visits West Outpost, High Pass, Pine Valley, South Dam and Blue Lake.

## 8. Polish and customization

- [x] 43. Smooth the transition between cockpit and chase views.
- [x] 44. Adjust seat height and position.
- [x] 45. Add camera zoom.
- [x] 46. Store camera settings per aircraft.
- [x] 47. Add a HUD-free cinematic mode.
- [x] 48. Make control surface animation respond to airflow.
- [x] 49. Show fuel burn and estimated time remaining.
- [x] 50. Add a clickable waypoint map.
- [x] 51. Customize HUD brightness and color.
- [x] 52. Add aircraft-specific startup sequences.
- [x] 53. Add working cockpit switches and adjustable instrument lighting.
- [x] 54. Make the flight instructor configurable.
- [x] 55. Expand the rolling replay and debrief into automatic flight recording with postflight statistics.
- [x] 56. Add a cinematic flyby camera.
- [x] 57. Offer metric and imperial display units.
- [x] 58. Add solo time acceleration.
- [x] 59. Offer a landing replay after touchdown.
- [x] 60. Add a hangar walkaround.

### Views, assists and playback

- **Insert** opens the live flight panel. Adjust the seat and zoom for the current aircraft, set instrument lighting, toggle the HUD, operate gear, flaps and speed brake, or start a seven-second flyby. The panel does not pause the simulation. Solo time cycles through 1x, 2x and 4x.
- **Pilot Settings** controls the primary HUD tint and brightness. Metric mode changes primary speed and altitude displays, route distance, replay and flight statistics. Some specialized instruments and radio messages retain their labeled aviation units.
- Coach adds situational hints for sideslip, gear speed and descent. Quiet hides approach guidance. The optional solo ground checklist adds a simplified power and engine startup sequence based on the selected aircraft's engine count. Skip to Ready remains available.
- **Insert** offers landing replay after a solo touchdown. Debrief includes full-flight playback, the most recent 20 seconds and the landing clip when available. Recordings stay in memory for the current sortie and debrief. Long flights are sampled less frequently after 30 minutes. Replay reconstructs the player's aircraft and path, without other traffic or recorded audio.
- **Hangar** opens from the main menu. Choose a model, drag to orbit, scroll to zoom, or use Ground View and WASD to walk around. Escape returns to the menu.

## 9. Weapon impact presentation

- [x] 61. Give cannon, missile, and bomb impacts distinct visual signatures.
- [x] 62. Differentiate impacts on water, soil, runway pavement, and aircraft skin.
- [ ] 63. Convey existing aircraft damage through handling and cockpit feedback.
- [x] 64. Give near misses a distinct sound.
- [x] 65. Bookmark impacts on the replay timeline.
- [x] 66. Add a post-flight damage inspection with links to replay moments.
- [x] 67. Keep visible damage consistent across cockpit, chase, multiplayer, and replay views.
- [x] 68. Give distant impacts a sense of scale through sound delay and cockpit mixing.
- [x] 69. Give spray, dust, smoke, and scorch marks distinct settling times.

### Hearing and reviewing impacts

- Rounds that pass within 22 m make a sharp crack and a falling whine. Missiles that pass within 90 m make a rushing roar. Both pan to the side they passed. Near misses come from weapons this client simulates, which includes AI, SAMs and wingmen. A remote player's rounds and missiles are not tested.
- Impact sound arrives at the speed of sound out to about 3 km, then caps at 9 s. It dulls with distance and pans by direction. Cannon strikes are audible to about 1 km and bombs to about 8 km. In cockpit view, the canopy muffles impacts, but a close blast still thumps.
- Water spray falls back within about 2 s. Soil and concrete dust hangs for 2 to 16 s, depending on the weapon. Bomb smoke lingers for about 36 s, and a missile's detonation cloud for about 20 s. Scorch marks stay for 18 s (cannon), 75 s (missile) or 140 s (bomb), then fade.
- The replay timeline marks hits taken (red), hits dealt (yellow), near misses (blue), kills (white) and big impacts within 3 km (orange). Click a mark, or use **◀ MARK** and **MARK ▶**, to jump 2 s before it. A burst of the same event within 1.5 s is a single mark with a count.
- The debrief's **Damage inspection** lists each damaged zone with its condition and hit count, then the hits and near misses in order. **VIEW** opens the full-flight replay at that moment.
- Lost wings, fins, engine fire and engine smoke look the same in chase, first person, the replay and on other players' screens. The wingtip rail and nav light now break away with their wing.
