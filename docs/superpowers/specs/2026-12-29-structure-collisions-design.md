# Structure collisions

**Why:** jets and weapons only tested against the terrain, so low flying and airfield attacks passed straight through buildings.

**Solid:** home base buildings, masts and floodlight poles; satellite-field hangars and towers; Lake Bridge, South Dam, Ocean Platform. Jets also hit standing enemy STRUCTURE targets (weapons already do).

**Rules**
- A jet touching a structure at more than 10 m/s is destroyed; wingtips, nose, tail and fins count. Slower, it stops against the wall with minor fuselage damage.
- Missiles, bombs, rockets and gun rounds go off where their path first meets a structure (swept, so nothing tunnels).
- Shelters stay hollow and the bridge can be flown under.
- AI terrain avoidance treats structures as obstacles.

**Not included:** destructible scenery; trees, fences, power lines, road traffic, windsock, small lights, and the close-up detail layer (railings, bracing, bridge hangers).

**Approaches**
- *Chosen:* simple convex shapes produced by running the same builders that draw the buildings (`scene/ColliderKit.ts`), so the two cannot drift apart. Cheap, render-free, and keeps openings open.
- Raycasting the render meshes: exact, but slow and ties physics to rendering.
- Raising the terrain height under buildings: simplest, but fills in shelters and the bridge span.
