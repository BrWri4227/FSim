import * as THREE from "three";
import { createPanelTexture, type PanelStyle } from "./PanelTexture";

export type DisplaySpec = {
  name: string;
  position: [number, number, number];
  size: [number, number];
  rotationX?: number;
  buttons?: boolean;
};

export type GaugeSpec = {
  position: [number, number, number];
  radius?: number;
};

export type DetailedCockpitConfig = {
  name: string;
  tubWidth?: number;
  tubLength?: number;
  panelWidth?: number;
  panelHeight?: number;
  panelPosition?: [number, number, number];
  panelRotationX?: number;
  displays: DisplaySpec[];
  gauges?: GaugeSpec[];
  ufc?: boolean;
  panoramicDisplay?: boolean;
  sideStick?: boolean;
  dualThrottle?: boolean;
  russianStyle?: boolean;
  canopyGold?: boolean;
  canopyHeight?: number;
  canopyLength?: number;
  seatScale?: number;
  consoleRows?: number;
  consoleColumns?: number;
  hud?: boolean;
  /**
   * Windscreen arch ahead of the pilot. Off for one-piece bubble canopies
   * (F-16, F-22), which have no frame in the forward view.
   */
  windscreenFrame?: boolean;
};

export class DetailedCockpit extends THREE.Group {
  protected readonly materials = {
    cockpit: new THREE.MeshStandardMaterial({ color: 0x4a4f52, roughness: 0.82, metalness: 0.08 }),
    panel: new THREE.MeshStandardMaterial({ color: 0x2a2e31, roughness: 0.9, metalness: 0.05 }),
    screen: new THREE.MeshStandardMaterial({ color: 0x07130d, emissive: 0x1f9e55, emissiveIntensity: 0.16, roughness: 0.7 }),
    screenBlue: new THREE.MeshStandardMaterial({ color: 0x071018, emissive: 0x2a78b8, emissiveIntensity: 0.16, roughness: 0.7 }),
    screenFrame: new THREE.MeshStandardMaterial({ color: 0x24282b, roughness: 0.72, metalness: 0.15 }),
    button: new THREE.MeshStandardMaterial({ color: 0x3a3d3e, roughness: 0.8 }),
    redButton: new THREE.MeshStandardMaterial({ color: 0x8c1717, roughness: 0.65 }),
    greenButton: new THREE.MeshStandardMaterial({ color: 0x175c2b, roughness: 0.65 }),
    seat: new THREE.MeshStandardMaterial({ color: 0x303533, roughness: 0.95 }),
    cushion: new THREE.MeshStandardMaterial({ color: 0x48503f, roughness: 1 }),
    metal: new THREE.MeshStandardMaterial({ color: 0x5d6264, roughness: 0.45, metalness: 0.65 }),
    glass: new THREE.MeshPhysicalMaterial({ color: 0x91d6d8, transparent: true, opacity: 0.19, roughness: 0.08, metalness: 0, transmission: 0.55, depthWrite: false, side: THREE.DoubleSide }),
    goldGlass: new THREE.MeshPhysicalMaterial({ color: 0xb78e52, transparent: true, opacity: 0.27, roughness: 0.08, metalness: 0.06, transmission: 0.42, depthWrite: false, side: THREE.DoubleSide }),
    hudGlass: new THREE.MeshPhysicalMaterial({ color: 0x64ffab, transparent: true, opacity: 0.24, roughness: 0.04, transmission: 0.4, depthWrite: false, side: THREE.DoubleSide }),
    gaugeFace: new THREE.MeshStandardMaterial({ color: 0x0b0d0e, emissive: 0xd8e6d0, emissiveIntensity: 0.12, roughness: 0.6 }),
    warning: new THREE.MeshStandardMaterial({ color: 0xffb300, emissive: 0xff6a00, emissiveIntensity: 0.35, roughness: 0.55 }),
    /** Painted canopy frame and sills: dark and matte so it doesn't flare in the forward view. */
    frame: new THREE.MeshStandardMaterial({ color: 0x33383c, roughness: 0.62, metalness: 0.25 }),
    /** Rubberised black on stick and throttle grips. */
    grip: new THREE.MeshStandardMaterial({ color: 0x1b1d1f, roughness: 0.88, metalness: 0.05 }),
    /** Flat-black anti-glare finish on the glareshield. */
    antiGlare: new THREE.MeshStandardMaterial({ color: 0x141618, roughness: 0.96, metalness: 0.02 }),
  };

  protected readonly config: Required<Omit<DetailedCockpitConfig, "gauges">> & { gauges: GaugeSpec[] };

  constructor(config: DetailedCockpitConfig) {
    super();
    this.config = {
      tubWidth: 1.3, tubLength: 2.9, panelWidth: 1.14, panelHeight: 0.76,
      panelPosition: [0, 1.02, -0.91], panelRotationX: -0.11,
      gauges: [], ufc: true, panoramicDisplay: false, sideStick: false,
      dualThrottle: true, russianStyle: false, canopyGold: false,
      canopyHeight: 1.0, canopyLength: 2.55, seatScale: 1,
      consoleRows: 9, consoleColumns: 4, hud: true, windscreenFrame: true,
      ...config,
    };
    this.name = this.config.name;
    // Soviet-school cockpits are painted turquoise rather than western grey.
    if (this.config.russianStyle) {
      this.materials.panel.color.set(0x2c5f5b);
      this.materials.cockpit.color.set(0x3f716c);
    }
    this.createCockpitTub();
    this.createSeat();
    this.createMainInstrumentPanel();
    this.createSideConsoles();
    this.createControlStick();
    this.createThrottle();
    this.createRudderPedals();
    this.createGlareshield();
    if (this.config.hud) this.createHUD();
    this.createCanopyFrame();
    this.createCanopyGlass();
    this.createRearDeck();
  }

  /** Per-jet seed so two aircraft don't share identical panel artwork. */
  private skinSeed():number { let h=2166136261; for(const ch of this.config.name){h^=ch.charCodeAt(0);h=Math.imul(h,16777619);} return h>>>0; }
  /**
   * Give one face of a box a painted panel skin (seams, fasteners, legends).
   * BoxGeometry face order: +X, −X, +Y, −Y, +Z, −Z. The other faces keep the
   * plain material. No-op where there is no 2D canvas (tests).
   */
  protected skinFace(mesh:THREE.Mesh,face:number,widthM:number,heightM:number,style:PanelStyle,salt:number):void {
    const base=mesh.material as THREE.MeshStandardMaterial;
    const tex=createPanelTexture(widthM,heightM,base.color,style,this.skinSeed()+salt,this.config.russianStyle);
    if(!tex) return;
    const skin=new THREE.MeshStandardMaterial({map:tex,roughness:base.roughness,metalness:base.metalness});
    const mats:THREE.Material[]=Array.from({length:6},()=>base); mats[face]=skin; mesh.material=mats;
  }
  protected box(name:string,size:THREE.Vector3,position:THREE.Vector3,material:THREE.Material,rotation=new THREE.Euler()):THREE.Mesh {
    const mesh=new THREE.Mesh(new THREE.BoxGeometry(size.x,size.y,size.z),material);
    mesh.name=name; mesh.position.copy(position); mesh.rotation.copy(rotation); mesh.castShadow=true; mesh.receiveShadow=true; this.add(mesh); return mesh;
  }
  protected cylinder(name:string,rt:number,rb:number,h:number,position:THREE.Vector3,material:THREE.Material,rotation=new THREE.Euler(),segments=16):THREE.Mesh {
    const mesh=new THREE.Mesh(new THREE.CylinderGeometry(rt,rb,h,segments),material);
    mesh.name=name; mesh.position.copy(position); mesh.rotation.copy(rotation); mesh.castShadow=true; mesh.receiveShadow=true; this.add(mesh); return mesh;
  }
  /** Half the instrument panel's depth (its box is 0.11 m deep). */
  private static readonly PANEL_HALF_DEPTH = 0.055;
  /**
   * Centre position for an item `depth` deep mounted flush on the
   * pilot-facing (+Z) side of the main instrument panel at height `y`.
   *
   * The aircraft configs give display positions that sit behind the panel's
   * front face, which hid every MFD in first person. Snapping to the face keeps
   * each config's x/y layout and fixes the depth for all of them at once.
   */
  protected panelMount(x:number,y:number,depth:number):THREE.Vector3 {
    const [,py,pz]=this.config.panelPosition, t=this.config.panelRotationX, h=DetailedCockpit.PANEL_HALF_DEPTH;
    const sin=Math.sin(t), cos=Math.cos(t);
    const ly=(y-py+h*sin)/cos;
    const faceY=py+ly*cos-h*sin, faceZ=pz+ly*sin+h*cos;
    // Out along the panel normal (0, -sin, cos) by half the item's depth, plus 2 mm clearance.
    const off=depth/2+.002;
    return new THREE.Vector3(x,faceY-sin*off,faceZ+cos*off);
  }
  private createCockpitTub():void {
    const w=this.config.tubWidth, l=this.config.tubLength;
    this.box("CockpitFloor",new THREE.Vector3(w,.1,l),new THREE.Vector3(0,.05,.1),this.materials.cockpit);
    this.box("LeftWall",new THREE.Vector3(.12,.92,l-.15),new THREE.Vector3(-w/2-.06,.47,.05),this.materials.cockpit,new THREE.Euler(0,0,-.05));
    this.box("RightWall",new THREE.Vector3(.12,.92,l-.15),new THREE.Vector3(w/2+.06,.47,.05),this.materials.cockpit,new THREE.Euler(0,0,.05));
    this.box("FrontBulkhead",new THREE.Vector3(w+.02,.95,.12),new THREE.Vector3(0,.47,-l/2+.11),this.materials.cockpit);
    this.box("RearBulkhead",new THREE.Vector3(w+.02,1.1,.12),new THREE.Vector3(0,.55,l/2-.03),this.materials.cockpit);
    // Cheeks between each side wall and the instrument panel, up to the
    // windscreen base, so the forward corners aren't open to the sky.
    for(const side of [-1,1]) this.box("ForwardSidePanel",new THREE.Vector3(.06,.5,.62),new THREE.Vector3(side*(w/2+.02),1.1,-l/2+.42),this.materials.cockpit,new THREE.Euler(0,0,side*.06));
    const knee=this.box("LowerKneePanel",new THREE.Vector3(this.config.panelWidth*.9,.58,.16),new THREE.Vector3(0,.52,-1.13),this.materials.panel,new THREE.Euler(-.32,0,0));
    this.skinFace(knee,4,this.config.panelWidth*.9,.58,"panel",3);
  }
  private createSeat():void {
    const s=this.config.seatScale;
    this.box("SeatBase",new THREE.Vector3(.62*s,.16*s,.7*s),new THREE.Vector3(0,.31,.48),this.materials.seat,new THREE.Euler(-.08,0,0));
    this.box("SeatBottomCushion",new THREE.Vector3(.53*s,.11*s,.58*s),new THREE.Vector3(0,.43,.45),this.materials.cushion,new THREE.Euler(-.08,0,0));
    this.box("SeatBack",new THREE.Vector3(.62*s,1.02*s,.18*s),new THREE.Vector3(0,.88,.88),this.materials.seat,new THREE.Euler(-.18,0,0));
    this.box("BackCushion",new THREE.Vector3(.5*s,.75*s,.1*s),new THREE.Vector3(0,.84,.76),this.materials.cushion,new THREE.Euler(-.18,0,0));
    this.box("Headrest",new THREE.Vector3(.45*s,.3*s,.25*s),new THREE.Vector3(0,1.47,1.02),this.materials.seat,new THREE.Euler(-.12,0,0));
    this.box("LeftSeatRail",new THREE.Vector3(.07,1.2,.08),new THREE.Vector3(-.35,.89,1.04),this.materials.metal,new THREE.Euler(-.16,0,0));
    this.box("RightSeatRail",new THREE.Vector3(.07,1.2,.08),new THREE.Vector3(.35,.89,1.04),this.materials.metal,new THREE.Euler(-.16,0,0));
    this.createHarnessStrap(-.16); this.createHarnessStrap(.16);
    this.box("EjectionHandleLeft",new THREE.Vector3(.04,.04,.22),new THREE.Vector3(-.2,.43,.04),this.materials.warning,new THREE.Euler(0,.35,0));
    this.box("EjectionHandleRight",new THREE.Vector3(.04,.04,.22),new THREE.Vector3(.2,.43,.04),this.materials.warning,new THREE.Euler(0,-.35,0));
  }
  private createHarnessStrap(x:number):void { this.box("HarnessStrap",new THREE.Vector3(.075,.7,.025),new THREE.Vector3(x,1.02,.68),this.materials.metal,new THREE.Euler(-.23,0,x<0?-.14:.14)); }
  private createMainInstrumentPanel():void {
    const [x,y,z]=this.config.panelPosition;
    const panel=this.box("MainInstrumentPanel",new THREE.Vector3(this.config.panelWidth,this.config.panelHeight,.11),new THREE.Vector3(x,y,z),this.materials.panel,new THREE.Euler(this.config.panelRotationX,0,0));
    this.skinFace(panel,4,this.config.panelWidth,this.config.panelHeight,"panel",7);
    if(this.config.panoramicDisplay) this.createPanoramicDisplay(); else for(const d of this.config.displays) this.createMFD(d);
    if(this.config.ufc) this.createUFC();
    for(const g of this.config.gauges) this.createGauge(g);
    this.createMasterArmPanel();
  }
  private createMFD(spec:DisplaySpec):void {
    const group=new THREE.Group(); group.name=spec.name; group.position.copy(this.panelMount(spec.position[0],spec.position[1],.065)); group.rotation.x=spec.rotationX??this.config.panelRotationX;
    const [w,h]=spec.size;
    const frame=new THREE.Mesh(new THREE.BoxGeometry(w+.09,h+.09,.065),this.materials.screenFrame);
    // Screen and bezel keys face the pilot (+Z).
    const screen=new THREE.Mesh(new THREE.PlaneGeometry(w,h),this.config.russianStyle?this.materials.screenBlue:this.materials.screen); screen.position.z=.036;
    group.add(frame,screen);
    if(spec.buttons!==false){ const sx=5,sy=4,bs=.028; for(let i=0;i<sx;i++){const ox=-w/2+i/(sx-1)*w;group.add(this.makeMFDButton(ox,h/2+.055,bs),this.makeMFDButton(ox,-h/2-.055,bs));} for(let i=0;i<sy;i++){const oy=-h/2+i/(sy-1)*h;group.add(this.makeMFDButton(-w/2-.055,oy,bs),this.makeMFDButton(w/2+.055,oy,bs));}}
    this.add(group);
  }
  private createPanoramicDisplay():void {
    const g=new THREE.Group(); g.name="PanoramicCockpitDisplay"; g.position.copy(this.panelMount(0,1.04,.07)); g.rotation.x=this.config.panelRotationX;
    const frame=new THREE.Mesh(new THREE.BoxGeometry(1.03,.46,.07),this.materials.screenFrame); const screen=new THREE.Mesh(new THREE.PlaneGeometry(.94,.38),this.materials.screenBlue); screen.position.z=.041; g.add(frame,screen);
    // One divider between the two halves; the sim draws a page on each side.
    const divider=new THREE.Mesh(new THREE.BoxGeometry(.012,.38,.012),this.materials.screenFrame);divider.position.set(0,0,.044);g.add(divider); this.add(g);
  }
  private makeMFDButton(x:number,y:number,size:number):THREE.Mesh { const b=new THREE.Mesh(new THREE.BoxGeometry(size,size,.025),this.materials.button); b.position.set(x,y,.045); b.castShadow=true; return b; }
  private createUFC():void {
    const group=new THREE.Group(); group.name="UpFrontController"; group.position.copy(this.panelMount(0,1.29,.08)); group.rotation.x=this.config.panelRotationX;
    group.add(new THREE.Mesh(new THREE.BoxGeometry(.34,.2,.08),this.materials.panel));
    const display=new THREE.Mesh(new THREE.PlaneGeometry(.25,.055),this.materials.screen); display.position.set(0,.04,.045); group.add(display);
    for(let r=0;r<2;r++) for(let c=0;c<5;c++){const b=new THREE.Mesh(new THREE.BoxGeometry(.04,.035,.025),this.materials.button);b.position.set(-.12+c*.06,-.03-r*.052,.05);group.add(b);} this.add(group);
  }
  private createGauge(spec:GaugeSpec):void { const [x,y]=spec.position,r=spec.radius??.05; const at=this.panelMount(x,y,.025); this.cylinder("AnalogGaugeBezel",r,r,.025,at,this.materials.metal,new THREE.Euler(Math.PI/2+this.config.panelRotationX,0,0),24); const n=new THREE.Vector3(0,-Math.sin(this.config.panelRotationX),Math.cos(this.config.panelRotationX)); const face=new THREE.Mesh(new THREE.CircleGeometry(r*.78,24),this.materials.gaugeFace);face.position.copy(at).addScaledVector(n,.014);face.rotation.set(this.config.panelRotationX,0,0);this.add(face); }
  private createMasterArmPanel():void { const t=this.config.panelRotationX, at=this.panelMount(.45,1.345,.05), n=new THREE.Vector3(0,-Math.sin(t),Math.cos(t)); this.box("MasterArmPanel",new THREE.Vector3(.16,.12,.05),at,this.materials.panel,new THREE.Euler(t,0,0)); this.box("MasterArmSwitch",new THREE.Vector3(.025,.07,.025),at.clone().addScaledVector(n,.035),this.materials.redButton,new THREE.Euler(t,0,.25)); }
  private createSideConsoles():void { this.createConsole(-1); this.createConsole(1); }
  private createConsole(side:-1|1):void {
    const x=side*(this.config.tubWidth*.415);
    const consoleBox=this.box(side===-1?"LeftConsole":"RightConsole",new THREE.Vector3(.31,.23,1.75),new THREE.Vector3(x,.52,.12),this.materials.panel,new THREE.Euler(.02,0,side*-.05));
    this.skinFace(consoleBox,2,.31,1.75,"console",side===-1?11:13);
    for(let r=0;r<this.config.consoleRows;r++) for(let c=0;c<this.config.consoleColumns;c++){const z=-.58+r*(1.3/Math.max(1,this.config.consoleRows-1));const lx=x+(c-(this.config.consoleColumns-1)/2)*.055;const mat=(r+c)%11===0?this.materials.redButton:(r+c)%7===0?this.materials.greenButton:this.materials.button;this.box("ConsoleButton",new THREE.Vector3(.035,.025,.045),new THREE.Vector3(lx,.655,z),mat,new THREE.Euler(0,0,side*-.05));}
    for(let i=0;i<5;i++) this.createToggleSwitch(x+(i-2)*.055,.69,.55+i*.15,side);
  }
  private createToggleSwitch(x:number,y:number,z:number,side:number):void { this.cylinder("ToggleSwitchBase",.025,.025,.018,new THREE.Vector3(x,y,z),this.materials.metal,new THREE.Euler(0,0,Math.PI/2),12); this.box("ToggleSwitchLever",new THREE.Vector3(.015,.055,.015),new THREE.Vector3(x,y+.035,z),this.materials.metal,new THREE.Euler(.2,0,side*.12)); }
  private createControlStick():void {
    const x = this.config.sideStick ? 0.28 : 0;
    this.cylinder("ControlStickShaft",.035,.05,.5,new THREE.Vector3(x,.58,-.2),this.materials.metal,new THREE.Euler(.15,0,this.config.sideStick?-.17:0),16);
    const grip=new THREE.Mesh(new THREE.CapsuleGeometry(.042,.12,6,12),this.materials.grip); grip.name="ControlStickGrip"; grip.position.set(x-.01,.88,-.17); grip.rotation.set(.08,0,this.config.sideStick?-.16:0); grip.castShadow=true; this.add(grip);
    this.cylinder("StickHatSwitch",.014,.014,.02,new THREE.Vector3(x-.01,.97,-.18),this.materials.button,new THREE.Euler(0,0,0),12);
    this.box("StickTrigger",new THREE.Vector3(.016,.045,.02),new THREE.Vector3(x-.01,.88,-.22),this.materials.redButton,new THREE.Euler(.15,0,this.config.sideStick?-.16:0));
  }
  private createThrottle():void {
    this.box("ThrottleTrack",new THREE.Vector3(.13,.07,.5),new THREE.Vector3(-.53,.71,.05),this.materials.metal);
    for(const dx of this.config.dualThrottle?[-.035,.035]:[0]){this.box("ThrottleLever",new THREE.Vector3(.045,.32,.045),new THREE.Vector3(-.53+dx,.87,.03),this.materials.metal,new THREE.Euler(-.18,0,0));const grip=new THREE.Mesh(new THREE.CapsuleGeometry(.04,.1,5,10),this.materials.grip);grip.name="ThrottleGrip";grip.position.set(-.53+dx,1.02,-.02);grip.rotation.z=Math.PI/2;grip.castShadow=true;this.add(grip);}
  }
  private createRudderPedals():void { for(const side of [-1,1]){this.box("RudderPedalArm",new THREE.Vector3(.045,.045,.48),new THREE.Vector3(side*.22,.23,-.75),this.materials.metal,new THREE.Euler(-.2,0,0));this.box("RudderPedal",new THREE.Vector3(.24,.08,.17),new THREE.Vector3(side*.22,.33,-1),this.materials.metal,new THREE.Euler(-.38,0,0));} }
  /**
   * HUD frame: base on the glareshield and two posts with a top bar framing
   * the combiner. Kept entirely below the pilot's sight line (sim eye y≈1.55, level with the combiner centre)
   * except the thin posts, so the forward view through the HUD is clear.
   */
  private createHUD():void {
    this.box("HUDBase",new THREE.Vector3(.7,.12,.23),new THREE.Vector3(0,1.34,-1.0),this.materials.panel);
    this.box("HUDLeftSupport",new THREE.Vector3(.03,.3,.03),new THREE.Vector3(-.33,1.55,-.96),this.materials.metal,new THREE.Euler(-.08,0,0));
    this.box("HUDRightSupport",new THREE.Vector3(.03,.3,.03),new THREE.Vector3(.33,1.55,-.96),this.materials.metal,new THREE.Euler(-.08,0,0));
    this.box("HUDTopBar",new THREE.Vector3(.69,.018,.03),new THREE.Vector3(0,1.70,-.95),this.materials.metal);
    const glass=new THREE.Mesh(new THREE.PlaneGeometry(.64,.3),this.materials.hudGlass);glass.name="HUDCombinerGlass";glass.position.set(0,1.55,-.95);glass.rotation.set(-.08,Math.PI,0);glass.renderOrder=3;this.add(glass);
  }
  /**
   * Canopy framing as the pilot sees it: a sill along each side at shoulder
   * height rising toward the rear bow behind the seat, plus the windscreen
   * arch for framed canopies. The arch's crown sits above the HUD so the
   * combiner view stays clear.
   */
  private createCanopyFrame():void {
    const h=this.config.canopyHeight,l=this.config.canopyLength,w=this.config.tubWidth*.52;
    for(const side of [-1,1]){
      const sill=new THREE.CatmullRomCurve3([new THREE.Vector3(side*w,1.34,-l*.43),new THREE.Vector3(side*w*1.01,1.0,-l*.27),new THREE.Vector3(side*w*1.02,.97,-l*.1),new THREE.Vector3(side*w,1.04,l*.25),new THREE.Vector3(side*w*.92,1.2,l*.47)]);
      this.addTube(side<0?"LeftCanopySill":"RightCanopySill",sill,.032);
    }
    if(this.config.windscreenFrame){
      const front=new THREE.CatmullRomCurve3([new THREE.Vector3(-w,1.32,-l*.43),new THREE.Vector3(-w*.84,1.5,-l*.41),new THREE.Vector3(-w*.46,1.8,-l*.385),new THREE.Vector3(0,1.9,-l*.375),new THREE.Vector3(w*.46,1.8,-l*.385),new THREE.Vector3(w*.84,1.5,-l*.41),new THREE.Vector3(w,1.32,-l*.43)]);
      this.addTube("FrontCanopyBow",front,.026);
    }
    const rear=new THREE.CatmullRomCurve3([new THREE.Vector3(-w*.92,1.2,l*.47),new THREE.Vector3(-w*.6,.9+h,l*.47),new THREE.Vector3(0,1.02+h,l*.46),new THREE.Vector3(w*.6,.9+h,l*.47),new THREE.Vector3(w*.92,1.2,l*.47)]);this.addTube("RearCanopyBow",rear,.045);
  }
  /**
   * Flat-black hood over the top of the instrument panel, with a rounded lip
   * toward the pilot and cheeks down each side. Its top stays at or below the
   * panel top (y 1.40) so the line of sight to the bottom of the HUD is clear.
   */
  private createGlareshield():void {
    const [,py,pz]=this.config.panelPosition, t=this.config.panelRotationX, pw=this.config.panelWidth, ph=this.config.panelHeight;
    const topY=py+ph/2*Math.cos(t)-.012, lipZ=pz+ph/2*Math.sin(t)+.095;
    const depth=.42;
    this.box("Glareshield",new THREE.Vector3(pw+.08,.025,depth),new THREE.Vector3(0,topY,lipZ-depth/2),this.materials.antiGlare);
    const lip=new THREE.Mesh(new THREE.CylinderGeometry(.02,.02,pw+.08,12),this.materials.antiGlare);lip.name="GlareshieldLip";lip.rotation.z=Math.PI/2;lip.position.set(0,topY-.008,lipZ);this.add(lip);
    for(const side of [-1,1]) this.box("GlareshieldCheek",new THREE.Vector3(.025,.2,depth*.8),new THREE.Vector3(side*(pw/2+.04),topY-.1,lipZ-depth*.42),this.materials.antiGlare,new THREE.Euler(0,0,side*.12));
  }
  private addTube(name:string,curve:THREE.Curve<THREE.Vector3>,radius:number):void { const tube=new THREE.Mesh(new THREE.TubeGeometry(curve,40,radius,10,false),this.materials.frame);tube.name=name;tube.castShadow=true;this.add(tube); }
  private createCanopyGlass():void {
    const h=this.config.canopyHeight,l=this.config.canopyLength,w=this.config.tubWidth*.5;
    const vertices=new Float32Array([-w,.95,-l*.4,-w*.7,.94+h,-l*.18,-w*.62,.88+h,l*.34,-w,.95,-l*.4,-w*.62,.88+h,l*.34,-w*.78,1.5,l*.48,w,.95,-l*.4,w*.62,.88+h,l*.34,w*.7,.94+h,-l*.18,w,.95,-l*.4,w*.78,1.5,l*.48,w*.62,.88+h,l*.34,-w,.95,-l*.4,w,.95,-l*.4,w*.7,.94+h,-l*.18,-w,.95,-l*.4,w*.7,.94+h,-l*.18,-w*.7,.94+h,-l*.18,-w*.7,.94+h,-l*.18,w*.7,.94+h,-l*.18,w*.62,.88+h,l*.34,-w*.7,.94+h,-l*.18,w*.62,.88+h,l*.34,-w*.62,.88+h,l*.34]);
    const g=new THREE.BufferGeometry();g.setAttribute("position",new THREE.BufferAttribute(vertices,3));g.computeVertexNormals();const glass=new THREE.Mesh(g,this.config.canopyGold?this.materials.goldGlass:this.materials.glass);glass.name="CanopyGlass";glass.renderOrder=2;this.add(glass);
  }
  /** Avionics deck behind the seat, level with the canopy sills so it doesn't wall off the view aft. */
  private createRearDeck():void { this.box("RearAvionicsDeck",new THREE.Vector3(1.05,.12,.65),new THREE.Vector3(0,1.1,1.3),this.materials.cockpit,new THREE.Euler(-.08,0,0));for(let i=0;i<6;i++)this.box("RearDeckVent",new THREE.Vector3(.07,.012,.34),new THREE.Vector3(-.3+i*.12,1.165,1.3),this.materials.panel,new THREE.Euler(-.08,0,0)); }
}
