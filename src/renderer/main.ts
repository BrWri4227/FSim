import { App } from './App'
import { preloadF16Assets } from './aircraftmodels/f16c/F16Assets'

// Aircraft are built synchronously, so the baked F-16 has to be in memory first.
// If its files do not load, the game flies the code-built one.
await preloadF16Assets()

const app = new App()
app.start()
