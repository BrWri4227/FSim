import { App } from './App'
import { preloadJetAssets } from './aircraftmodels/core/JetAssets'
import { preloadMunitionAssets } from './weapons/munitions/Munitions'

// Aircraft are built synchronously, so the baked jets have to be in memory first.
// Any jet whose files do not load flies as its code-built version; munitions keep
// their shapes and fall back to paint drawn in code.
await Promise.all([preloadJetAssets(), preloadMunitionAssets()])

const app = new App()
app.start()
