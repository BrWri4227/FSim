import * as THREE from 'three'
import { Terrain } from './Terrain'
import { Sky, cloudTint } from './Sky'
import { Scenery } from './Scenery'
import { WeatherVisuals } from './WeatherVisuals'
import { getWeather, type CloudCover } from '../physics/WeatherState'
import { getTimeOfDayConfig, type TimeOfDayPreset } from './TimeOfDay'
import { setTrailLighting } from './TrailSmoke'
import { HeightFog, densityForVisibility } from './HeightFog'
import { RENDER_QUALITY, type PostFXQuality } from '../postfx/PostFXManager'
import { installLampCulling } from './LampCulling'
import { bakeTerrainLight, setTerrainSunDirection } from './TerrainShading'
import { Forest } from './Forest'
import { setSkyReflection } from '../aircraftmodels/core/SkyReflection'

/**
 * How cloud cover changes the light. Haze reaches higher under a deck, the sun
 * is partly blocked, skylight fills in, and the haze itself goes grey.
 */
const CLOUD_LIGHTING: Record<CloudCover, {
  /** Haze scale height, m. */
  hazeScaleHeightM: number
  sunScale: number
  fillScale: number
  /** 0 = time-of-day fog colour, 1 = fully neutral grey of the same luminance. */
  greyFog: number
}> = {
  CLEAR:     { hazeScaleHeightM: 1800, sunScale: 1.0,  fillScale: 1.0,  greyFog: 0.0 },
  SCATTERED: { hazeScaleHeightM: 2200, sunScale: 0.95, fillScale: 1.05, greyFog: 0.1 },
  BROKEN:    { hazeScaleHeightM: 2600, sunScale: 0.8,  fillScale: 1.15, greyFog: 0.3 },
  OVERCAST:  { hazeScaleHeightM: 3000, sunScale: 0.55, fillScale: 1.3,  greyFog: 0.6 },
}

/** Sun distance from the shadow box centre, m. */
const SHADOW_DIST_M = 20000
const _worldUp = new THREE.Vector3(0, 1, 0)
const _lx = new THREE.Vector3()
const _ly = new THREE.Vector3()
const _snap = new THREE.Vector3()

export class SceneManager {
  readonly scene: THREE.Scene
  readonly renderer: THREE.WebGLRenderer
  readonly camera: THREE.PerspectiveCamera

  private terrain: Terrain
  private forest: Forest
  private readonly shadowExtentM: number
  private readonly shadowMapSize: number
  private sky: Sky
  private scenery: Scenery
  private weatherVisuals: WeatherVisuals
  private sun: THREE.DirectionalLight
  private ambient: THREE.AmbientLight
  private hemi: THREE.HemisphereLight
  get sunlightIntensity(): number { return this.sun.intensity }
  readonly sunDir = new THREE.Vector3(50000, 80000, -20000).normalize()
  private timeOfDay: TimeOfDayPreset = 'DAY'
  private readonly fog = new HeightFog(0x9fd0e6, densityForVisibility(60000), 2200)

  constructor(
    canvas: HTMLCanvasElement,
    timeOfDay: TimeOfDayPreset = 'DAY',
    quality: PostFXQuality = 'HIGH',
  ) {
    installLampCulling()
    this.scene = new THREE.Scene()
    this.scene.fog = this.fog
    const rq = RENDER_QUALITY[quality]

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      // The post chain draws the scene into its own targets, so the canvas only
      // ever receives a full-screen copy. Multisampling it smoothed nothing and
      // cost hundreds of megabytes at 4K.
      antialias: false,
      powerPreference: 'high-performance',
      // View distance is ~200 km but ground detail (runway markings, lights,
      // parked jets) sits centimetres above the terrain. A linear depth buffer
      // has metres of slop at that range and the ground z-fights violently;
      // a logarithmic buffer keeps precision usable across the whole frustum.
      logarithmicDepthBuffer: true,
    })
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, rq.maxPixelRatio))
    this.renderer.setSize(window.innerWidth, window.innerHeight)
    this.renderer.shadowMap.enabled = rq.shadows
    this.renderer.shadowMap.type = rq.softShadows ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    this.renderer.toneMappingExposure = 1.1
    this.renderer.outputColorSpace = THREE.SRGBColorSpace
    // The player's exterior is clipped around the cockpit tub in first person.
    this.renderer.localClippingEnabled = true

    this.camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.5, 200000)

    // Sun — tight shadow frustum centred on the player (updated each frame by updateSunFollow)
    const sun = new THREE.DirectionalLight(0xfff8e8, 3.0)
    sun.position.set(50000, 80000, -20000)
    sun.castShadow = rq.shadows
    sun.shadow.mapSize.set(rq.shadowMapSize, rq.shadowMapSize)
    // A tight box around the camera: sharp aircraft / tree / building shadows
    // nearby. Mountains shadow the far landscape through the terrain heightmap
    // instead (TerrainShading), which no shadow map could cover.
    const ext = rq.shadowExtentM
    this.shadowExtentM = ext
    this.shadowMapSize = rq.shadowMapSize
    sun.shadow.camera.near   = 100
    sun.shadow.camera.far    = SHADOW_DIST_M + 6000
    sun.shadow.camera.left   = -ext
    sun.shadow.camera.right  =  ext
    sun.shadow.camera.top    =  ext
    sun.shadow.camera.bottom = -ext
    sun.shadow.bias = -0.0002
    sun.shadow.normalBias = 0.6
    this.scene.add(sun)
    this.scene.add(sun.target)  // target must be in scene for follow to work
    this.sun = sun

    this.ambient = new THREE.AmbientLight(0x8090b0, 0.6)
    this.scene.add(this.ambient)

    this.hemi = new THREE.HemisphereLight(0x3ab8f0, 0x4a7c3f, 0.8)
    this.scene.add(this.hemi)

    this.terrain = new Terrain(this.scene)
    this.forest = new Forest(this.scene, { radiusM: rq.treeRadiusM, shadows: rq.shadows && rq.treeShadows, detailM: rq.treeDetailM })
    this.sky = new Sky(this.scene)
    this.scenery = new Scenery(this.scene)
    this.weatherVisuals = new WeatherVisuals(this.scene)
    this.applyTimeOfDay(timeOfDay)

    window.addEventListener('resize', this.onResize)
  }

  /** Apply a time-of-day lighting preset to the sun, ambient, sky, fog and bloom. */
  applyTimeOfDay(preset: TimeOfDayPreset): void {
    this.timeOfDay = preset
    const cfg = getTimeOfDayConfig(preset)

    this.sunDir.set(cfg.sunDirThree[0], cfg.sunDirThree[1], cfg.sunDirThree[2]).normalize()
    setTerrainSunDirection(this.sunDir)
    bakeTerrainLight(this.renderer)
    this.sun.color.setHex(cfg.sunColor)
    this.ambient.color.setHex(cfg.ambientColor)
    this.hemi.color.setHex(cfg.hemiSky)
    this.hemi.groundColor.setHex(cfg.hemiGround)
    this.renderer.toneMappingExposure = cfg.exposure

    this.sky.applyTimeOfDay(cfg)
    setSkyReflection(cfg.sky)
    this.scenery.setTimeOfDay(preset)
    this.weatherVisuals.setCloudTint(cloudTint(cfg))
    this.applyWeatherFog()
    // Unlit smoke particles take their brightness from the sky instead.
    setTrailLighting(this.scene, cfg.sunIntensity / 3 * 0.8 + cfg.ambientIntensity * 0.4, this.sun.color, this.sunDir)
  }

  /** UnrealBloom strength — driven by the time-of-day preset. */
  getBloomStrength(): number {
    return getTimeOfDayConfig(this.timeOfDay).bloomStrength
  }

  /**
   * Move the directional light's shadow camera to track the player each frame,
   * keeping high-quality shadows in the local combat area.
   */
  updateSunFollow(playerPos: THREE.Vector3): void {
    // Snap the box to whole shadow-map texels in light space so shadow edges
    // stay still instead of crawling as the camera moves.
    const texel = (2 * this.shadowExtentM) / this.shadowMapSize
    const lz = this.sunDir
    const lx = _lx.crossVectors(_worldUp, lz)
    if (lx.lengthSq() < 1e-6) lx.set(1, 0, 0)
    lx.normalize()
    const ly = _ly.crossVectors(lz, lx)
    const px = Math.round(playerPos.dot(lx) / texel) * texel
    const py = Math.round(playerPos.dot(ly) / texel) * texel
    const pz = playerPos.dot(lz)
    _snap.copy(lx).multiplyScalar(px).addScaledVector(ly, py).addScaledVector(lz, pz)

    this.sun.position.copy(_snap).addScaledVector(this.sunDir, SHADOW_DIST_M)
    this.sun.target.position.copy(_snap)
    this.sun.target.updateMatrixWorld()
    this.sun.shadow.camera.updateProjectionMatrix()
  }

  private onResize = () => {
    this.camera.aspect = window.innerWidth / window.innerHeight
    this.camera.updateProjectionMatrix()
    this.renderer.setSize(window.innerWidth, window.innerHeight)
  }

  /**
   * Leave the sea out of the main view while none of it shows. Call `showSea`
   * after drawing: the pod and Maverick cameras look elsewhere.
   */
  cullSea(): void { this.terrain.cullWater(this.camera) }

  showSea(): void { this.terrain.showWater() }

  /** `dt` is the frame's real time in seconds, 0 while paused. */
  updateSky(camera: THREE.Camera, dt: number): void {
    this.sky.update(camera.position)
    this.scenery.update(camera.position)
    this.terrain.update(camera.position)
    this.forest.update(camera.position)
    this.weatherVisuals.update(camera.position, dt)
  }

  /**
   * Sync haze and light with WeatherState: visibility sets haze density,
   * cloud cover sets how deep the haze layer is, how grey it looks and how much
   * of the sun gets through. Sky and terrain share one set of values so the
   * horizon has no seam.
   */
  applyWeatherFog(): void {
    const weather = getWeather()
    const cfg = getTimeOfDayConfig(this.timeOfDay)
    const cloud = CLOUD_LIGHTING[weather.cloudCover] ?? CLOUD_LIGHTING.CLEAR

    this.sun.intensity = cfg.sunIntensity * cloud.sunScale
    this.ambient.intensity = cfg.ambientIntensity * cloud.fillScale
    this.hemi.intensity = cfg.hemiIntensity * cloud.fillScale

    const color = new THREE.Color(cfg.fogColor)
    const lum = color.r * 0.2126 + color.g * 0.7152 + color.b * 0.0722
    color.lerp(new THREE.Color(lum, lum, lum), cloud.greyFog)

    this.fog.color.copy(color)
    this.fog.density = densityForVisibility(weather.visibilityM)
    this.fog.scaleHeight = cloud.hazeScaleHeightM
    this.sky.setHaze(color, this.fog.density, this.fog.scaleHeight, cloud.greyFog)
  }

  refreshWeatherVisuals(): void {
    this.weatherVisuals.refresh()
    this.sky.refresh()
    this.applyWeatherFog()
  }

  render(camera: THREE.Camera): void {
    this.renderer.render(this.scene, camera)
  }

  dispose(): void {
    window.removeEventListener('resize', this.onResize)
    this.terrain.dispose()
    this.forest.dispose()
    this.sky.dispose()
    this.scenery.dispose()
    this.weatherVisuals.dispose()
    this.renderer.dispose()
  }
}
