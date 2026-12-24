import { App } from './App'
import { preloadJetAssets } from './aircraftmodels/core/JetAssets'

// Aircraft are built synchronously, so the baked jets have to be in memory first.
// Any jet whose files do not load flies as its code-built version.
await preloadJetAssets()

const app = new App()
app.start()
