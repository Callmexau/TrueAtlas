/**
 * A.T.L.A.S. 3D Holoform, Realistic Particle Human-Face Avatar, Walker & Planetary Renderer
 * Modes:
 *  - 'abstract': continuously morphing 3D undulating particle-grid holoform (default)
 *  - 'face': pure 3D holographic human visage sculpted from chiaroscuro surface normals, eyelids, gaze & lip motion
 *  - 'walker': articulated 3D particle figure that walks, thinks, gestures & greets
 *  - 'planet': 3D tactical Earth globe
 */
(function () {
  // ---------------- Planet Geometry Data ----------------
  const CONTINENTS = [
    [[-168,65],[-140,70],[-95,70],[-80,62],[-65,45],[-75,35],[-82,25],[-95,18],[-85,10],[-78,9],[-88,16],[-105,20],[-117,32],[-125,48],[-150,60]],
    [[-52,60],[-22,70],[-18,81],[-55,82],[-70,76]],
    [[-78,10],[-62,10],[-50,2],[-35,-6],[-39,-18],[-48,-28],[-62,-40],[-68,-54],[-74,-48],[-72,-30],[-78,-12],[-80,0]],
    [[-9,36],[-9,43],[-2,48],[2,51],[8,56],[5,61],[18,69],[32,69],[42,66],[45,52],[38,45],[28,41],[22,38],[14,40],[8,44],[2,42]],
    [[-17,15],[-6,35],[10,37],[25,32],[33,30],[43,12],[51,12],[41,-2],[40,-15],[32,-28],[20,-35],[15,-25],[12,-12],[9,4],[-5,5],[-15,10]],
    [[28,41],[40,45],[55,55],[70,68],[105,75],[140,70],[170,66],[160,55],[142,50],[130,40],[122,30],[115,22],[105,10],[100,2],[96,16],[88,22],[78,8],[68,23],[58,25],[48,30],[36,33]],
    [[130,31],[142,44],[145,42],[136,34]],
    [[96,5],[118,2],[135,-4],[115,-8],[105,-6]],
    [[114,-22],[130,-12],[142,-11],[153,-25],[149,-37],[138,-35],[122,-34],[115,-30]],
  ];

  const BEACONS = [
    { name: 'BRAZZAVILLE', lat: -4.27, lon: 15.28, accent: '#d4b483' },
    { name: 'PARIS', lat: 48.85, lon: 2.35, accent: '#e8d7b0' },
    { name: 'NEW YORK', lat: 40.71, lon: -74.0, accent: '#d4b483' },
    { name: 'TOKYO', lat: 35.68, lon: 139.69, accent: '#c4a46a' },
    { name: 'LONDRES', lat: 51.5, lon: -0.12, accent: '#c8cdd4' },
    { name: 'SINGAPOUR', lat: 1.35, lon: 103.82, accent: '#d4b483' },
    { name: 'LE CAIRE', lat: 30.04, lon: 31.23, accent: '#e8d7b0' },
    { name: 'SÃO PAULO', lat: -23.55, lon: -46.63, accent: '#c4a46a' },
  ];

  const ARCS = [
    [0, 1],
    [0, 6],
    [1, 2],
    [1, 3],
    [2, 7],
    [3, 5],
    [4, 2],
  ];

  function pointInPoly(lon, lat, poly) {
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const xi = poly[i][0], yi = poly[i][1];
      const xj = poly[j][0], yj = poly[j][1];
      const intersect = yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi + 1e-9) + xi;
      if (intersect) inside = !inside;
    }
    return inside;
  }

  function isLand(lon, lat) {
    for (const poly of CONTINENTS) {
      if (pointInPoly(lon, lat, poly)) return true;
    }
    return false;
  }

  const landPoints = [];
  for (let lat = -75; lat <= 80; lat += 4.2) {
    const stepLon = Math.max(4.5, 4.5 / Math.cos((lat * Math.PI) / 180));
    for (let lon = -180; lon < 180; lon += stepLon) {
      if (isLand(lon, lat)) {
        landPoints.push({
          latRad: (lat * Math.PI) / 180,
          lonRad: (lon * Math.PI) / 180,
        });
      }
    }
  }

  function latLonToVec(latRad, lonRad, rotY, tiltX) {
    const lon = lonRad + rotY;
    const x0 = Math.cos(latRad) * Math.sin(lon);
    const y0 = Math.sin(latRad);
    const z0 = Math.cos(latRad) * Math.cos(lon);

    const cosT = Math.cos(tiltX);
    const sinT = Math.sin(tiltX);
    const y = y0 * cosT - z0 * sinT;
    const z = y0 * sinT + z0 * cosT;
    return { x: x0, y: -y, z };
  }

  // ---------------- High-Density Particle Mesh (6,144 micro-particles) ----------------
  const LAT_STEPS = 64;
  const LON_STEPS = 96;
  const PARTICLE_COUNT = LAT_STEPS * LON_STEPS; // 6,144

  const pTheta = new Float32Array(PARTICLE_COUNT);
  const pPhi = new Float32Array(PARTICLE_COUNT);
  const pBaseX = new Float32Array(PARTICLE_COUNT);
  const pBaseY = new Float32Array(PARTICLE_COUNT);
  const pBaseZ = new Float32Array(PARTICLE_COUNT);

  const curX = new Float32Array(PARTICLE_COUNT);
  const curY = new Float32Array(PARTICLE_COUNT);
  const curZ = new Float32Array(PARTICLE_COUNT);
  const curCrest = new Float32Array(PARTICLE_COUNT);
  const tgtX = new Float32Array(PARTICLE_COUNT);
  const tgtY = new Float32Array(PARTICLE_COUNT);
  const tgtZ = new Float32Array(PARTICLE_COUNT);
  const tgtCrest = new Float32Array(PARTICLE_COUNT);

  const startX = new Float32Array(PARTICLE_COUNT);
  const startY = new Float32Array(PARTICLE_COUNT);
  const startZ = new Float32Array(PARTICLE_COUNT);

  const pRandA = new Float32Array(PARTICLE_COUNT);
  const pRandB = new Float32Array(PARTICLE_COUNT);
  const pRandC = new Float32Array(PARTICLE_COUNT);

  {
    let idx = 0;
    let seed = 1337;
    const nextRand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    for (let i = 0; i < LAT_STEPS; i++) {
      const theta = ((i + 0.5) / LAT_STEPS) * Math.PI;
      const sinT = Math.sin(theta);
      const cosT = Math.cos(theta);
      for (let j = 0; j < LON_STEPS; j++) {
        const phi = (j / LON_STEPS) * Math.PI * 2;
        pTheta[idx] = theta;
        pPhi[idx] = phi;
        pBaseX[idx] = sinT * Math.cos(phi);
        pBaseY[idx] = cosT;
        pBaseZ[idx] = sinT * Math.sin(phi);
        curX[idx] = pBaseX[idx];
        curY[idx] = pBaseY[idx];
        curZ[idx] = pBaseZ[idx];
        curCrest[idx] = 0.5;
        pRandA[idx] = nextRand();
        pRandB[idx] = nextRand();
        pRandC[idx] = nextRand();
        idx += 1;
      }
    }
  }

  // ---------------- Realistic Pure-Holoform 3D Human Face Sculpting ----------------
  // Allocation out of 6,144 particles:
  //  - 0 .. 4,949 (4,950 = 90 rows x 55 cols): Structured chiaroscuro head, jaw, neck & shoulders contour
  //  - 4,950 .. 5,349 (400): Sculpted recessed eyes (eyelids, iris, specular catchlight)
  //  - 5,350 .. 5,749 (400): Natural facial hair / beard & hairline texture
  //  - 5,750 .. 6,143 (394): Subtle ethereal halo particles floating around the head
  const FACE_ROWS = 90;
  const FACE_COLS = 55;
  const FACE_GRID_COUNT = FACE_ROWS * FACE_COLS; // 4,950
  const EYES_START = FACE_GRID_COUNT;
  const EYES_COUNT = 400; // 200 left + 200 right
  const BEARD_START = EYES_START + EYES_COUNT; // 5,350
  const BEARD_COUNT = 400;
  const HALO_START = BEARD_START + BEARD_COUNT; // 5,750

  // Analytical 3D human head surface heightfield (proportioned after strong male bust silhouette)
  // Coordinates: u in [-1, 1] (azimuth around face front), v in [-1, 1] (-1 crown -> +1 collar)
  function evalHumanHeadPoint(u, v) {
    // Cylindrical wrap across [-112deg, +112deg] so temples, cheekbones, ears & jaw curve cleanly in 3D!
    const azim = u * 1.38;
    const sinA = Math.sin(azim);
    const cosA = Math.cos(azim);

    // Base head-to-neck-to-shoulder radial envelope
    let radX = 0.54;
    let radZ = 0.52;
    let y = v * 0.96;

    if (v < -0.52) {
      // Cranium dome tapering nicely to crown
      const domeT = (-v - 0.52) / 0.48;
      const domeCurve = Math.sqrt(Math.max(0.02, 1 - domeT * domeT * 0.92));
      radX *= domeCurve * 0.96;
      radZ *= domeCurve * 0.98;
    } else if (v <= 0.36) {
      // Strong upper face tapering cleanly to defined jaw angle
      const jawT = Math.max(0, (v - 0.05) / 0.31);
      radX *= 1.0 - 0.24 * Math.pow(jawT, 1.35);
      radZ *= 1.0 - 0.14 * Math.pow(jawT, 1.4);
    } else if (v <= 0.56) {
      // Chin & jawline under-curve into neck
      const neckT = (v - 0.36) / 0.20;
      radX = lerp(0.54 * 0.76, 0.27, Math.pow(neckT, 0.85));
      radZ = lerp(0.52 * 0.86, 0.25, Math.pow(neckT, 0.85));
    } else if (v <= 0.72) {
      // Cylindrical neck
      const tN = (v - 0.56) / 0.16;
      radX = lerp(0.27, 0.29, tN);
      radZ = lerp(0.25, 0.26, tN);
    } else {
      // Natural shoulder / collarbone flare fading cleanly at bottom
      const sT = (v - 0.72) / 0.28;
      radX = lerp(0.29, 0.88, Math.pow(sT, 0.72));
      radZ = lerp(0.26, 0.34, sT);
      y = 0.69 + sT * 0.22;
    }

    let x = sinA * radX;
    let z = cosA * radZ;

    // Anatomical front facial topography (only modulated on front hemisphere cosA > 0)
    const frontMask = Math.max(0, cosA);
    const frontFace = frontMask * (v > -0.62 && v < 0.52 ? 1 : 0);

    let aoShadow = 0; // Ambient occlusion for realistic recesses

    if (frontFace > 0.01) {
      // 1. Hairline step & crown subtlety
      if (v > -0.56 && v < -0.46 && Math.abs(azim) < 0.95) {
        const hl = Math.exp(-Math.pow((v + 0.51) / 0.035, 2));
        z += hl * 0.016 * frontMask;
      }

      // 2. Supraorbital Brow Ridge (arched masculine brow)
      const browY = -0.26 + Math.abs(azim) * 0.04;
      const browArch = Math.exp(-Math.pow((v - browY) / 0.055, 2)) * Math.exp(-Math.pow(azim / 0.62, 2));
      z += browArch * 0.068 * frontMask;

      // Glabella slight furrow between brows
      const glab = Math.exp(-Math.pow(azim / 0.09, 2) - Math.pow((v + 0.25) / 0.06, 2));
      z -= glab * 0.014;
      aoShadow += glab * 0.14;

      // 3. Deep Orbital Eye Sockets (critical for realistic shadows!)
      const dEyeL = Math.hypot((azim + 0.27) / 0.155, (v + 0.165) / 0.095);
      const dEyeR = Math.hypot((azim - 0.27) / 0.155, (v + 0.165) / 0.095);
      const socket = Math.exp(-dEyeL * dEyeL * 1.45) + Math.exp(-dEyeR * dEyeR * 1.45);
      z -= socket * 0.088 * frontMask;
      aoShadow += socket * 0.34;

      // 4. Sculpted Nose Bridge, Rounded Tip & Alae (Nostrils)
      const noseProfile = v > -0.23 && v < 0.09 ? clamp((v + 0.23) / 0.32, 0, 1) : 0;
      const noseBridge = Math.exp(-Math.pow(azim / 0.075, 2)) * noseProfile;
      const noseTip = Math.exp(-Math.pow(azim / 0.092, 2) - Math.pow((v - 0.06) / 0.055, 2));
      const nostrilL = Math.exp(-Math.pow((azim + 0.092) / 0.052, 2) - Math.pow((v - 0.065) / 0.042, 2));
      const nostrilR = Math.exp(-Math.pow((azim - 0.092) / 0.052, 2) - Math.pow((v - 0.065) / 0.042, 2));
      z += (noseBridge * 0.115 + noseTip * 0.105 + (nostrilL + nostrilR) * 0.048) * frontMask;

      // Under-nose shadow & philtrum
      const underNose = Math.exp(-Math.pow(azim / 0.095, 2) - Math.pow((v - 0.115) / 0.025, 2));
      z -= underNose * 0.03;
      aoShadow += underNose * 0.38;

      const philtrum = Math.exp(-Math.pow(azim / 0.032, 2)) * Math.exp(-Math.pow((v - 0.145) / 0.035, 2));
      z -= philtrum * 0.016;

      // 5. Zygomatic Cheekbones & Sub-cheek Sculpting
      const cheekL = Math.exp(-Math.pow((azim + 0.36) / 0.16, 2) - Math.pow((v + 0.01) / 0.12, 2));
      const cheekR = Math.exp(-Math.pow((azim - 0.36) / 0.16, 2) - Math.pow((v + 0.01) / 0.12, 2));
      z += (cheekL + cheekR) * 0.068 * frontMask;

      // Subtle hollow below cheekbones
      const hollowL = Math.exp(-Math.pow((azim + 0.34) / 0.13, 2) - Math.pow((v - 0.16) / 0.09, 2));
      const hollowR = Math.exp(-Math.pow((azim - 0.34) / 0.13, 2) - Math.pow((v - 0.16) / 0.09, 2));
      z -= (hollowL + hollowR) * 0.028;
      aoShadow += (hollowL + hollowR) * 0.18;

      // 6. Full Sculpted Lips (Upper Cupid's Bow + Lower Lip + Lip Line AO)
      const mouthWidthMask = Math.exp(-Math.pow(azim / 0.19, 2));
      const upperLip = Math.exp(-Math.pow((v - (0.188 + Math.abs(azim) * 0.03)) / 0.024, 2)) * mouthWidthMask;
      const lowerLip = Math.exp(-Math.pow((v - 0.238) / 0.028, 2)) * mouthWidthMask * 0.92;
      const lipPartLine = Math.exp(-Math.pow((v - 0.213) / 0.011, 2)) * mouthWidthMask;
      z += (upperLip * 0.056 + lowerLip * 0.062 - lipPartLine * 0.032) * frontMask;
      aoShadow += lipPartLine * 0.42;

      // Mentolabial fold under lower lip & sculpted chin
      const mentoFold = Math.exp(-Math.pow(azim / 0.12, 2) - Math.pow((v - 0.285) / 0.032, 2));
      z -= mentoFold * 0.026;
      aoShadow += mentoFold * 0.25;

      const chinProminence = Math.exp(-Math.pow(azim / 0.17, 2) - Math.pow((v - 0.355) / 0.075, 2));
      z += chinProminence * 0.065 * frontMask;
    }

    // Clavicle & neck hollow (sternocleidomastoid suggestion)
    if (v > 0.56 && v < 0.84 && frontMask > 0.2) {
      const neckHollow = Math.exp(-Math.pow(azim / 0.16, 2) - Math.pow((v - 0.72) / 0.06, 2));
      z -= neckHollow * 0.04;
      aoShadow += neckHollow * 0.28;
    }

    return { x, y, z, aoShadow, cosA };
  }

  // Precompute local face base positions & real surface normals for 3-point chiaroscuro lighting
  const faceLocX = new Float32Array(FACE_GRID_COUNT);
  const faceLocY = new Float32Array(FACE_GRID_COUNT);
  const faceLocZ = new Float32Array(FACE_GRID_COUNT);
  const faceLight = new Float32Array(FACE_GRID_COUNT);
  const faceU = new Float32Array(FACE_GRID_COUNT);
  const faceV = new Float32Array(FACE_GRID_COUNT);

  {
    const eps = 0.022;
    let idx = 0;
    for (let r = 0; r < FACE_ROWS; r++) {
      const v = (r / (FACE_ROWS - 1)) * 2 - 1;
      for (let c = 0; c < FACE_COLS; c++) {
        const u = (c / (FACE_COLS - 1)) * 2 - 1;
        const p0 = evalHumanHeadPoint(u, v);
        const pu = evalHumanHeadPoint(u + eps, v);
        const pv = evalHumanHeadPoint(u, v + eps);

        // Tangent vectors & outward surface normal
        const ux = pu.x - p0.x, uy = pu.y - p0.y, uz = pu.z - p0.z;
        const vx = pv.x - p0.x, vy = pv.y - p0.y, vz = pv.z - p0.z;
        let nx = uy * vz - uz * vy;
        let ny = uz * vx - ux * vz;
        let nz = ux * vy - uy * vx;
        const nLen = Math.hypot(nx, ny, nz) || 1;
        nx /= nLen; ny /= nLen; nz /= nLen;
        if (nz < 0 && p0.cosA > 0) { nx = -nx; ny = -ny; nz = -nz; }

        // Three-point holographic studio lighting:
        //  1) Key light from upper-left-front (-0.42, -0.52, 0.74)
        //  2) Fill light from right-front (0.55, -0.15, 0.55)
        //  3) Grazing rim light along silhouette edge
        const keyDot = Math.max(0, nx * -0.42 + ny * -0.52 + nz * 0.74);
        const fillDot = Math.max(0, nx * 0.55 + ny * -0.15 + nz * 0.55);
        const rimFactor = Math.pow(1 - Math.max(0, nz), 2.2) * (v < 0.75 ? 1 : 0.35);

        // Soft bottom fade on shoulders so bust floats smoothly out of emptiness
        const bottomFade = v > 0.78 ? Math.max(0.05, 1 - (v - 0.78) / 0.24) : 1;
        const lum = clamp((0.14 + keyDot * 0.62 + fillDot * 0.22 + rimFactor * 0.42 - p0.aoShadow * 0.55) * bottomFade, 0.04, 0.96);

        faceLocX[idx] = p0.x;
        faceLocY[idx] = p0.y;
        faceLocZ[idx] = p0.z;
        faceLight[idx] = lum;
        faceU[idx] = u;
        faceV[idx] = v;
        idx += 1;
      }
    }
  }

  // Depth buckets
  const DEPTH_BUCKETS = 28;
  const bucketLists = Array.from({ length: DEPTH_BUCKETS }, () => []);
  const projX = new Float32Array(PARTICLE_COUNT);
  const projY = new Float32Array(PARTICLE_COUNT);
  const projZ = new Float32Array(PARTICLE_COUNT);
  const projCrest = new Float32Array(PARTICLE_COUNT);

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function clamp(v, min, max) {
    return v < min ? min : v > max ? max : v;
  }

  function easeInOutCubic(t) {
    return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  }

  function paletteSample(t, coolBlend) {
    const warmR = t < 0.38 ? lerp(62, 168, t / 0.38) : t < 0.72 ? lerp(168, 246, (t - 0.38) / 0.34) : lerp(246, 255, (t - 0.72) / 0.28);
    const warmG = t < 0.38 ? lerp(44, 58, t / 0.38) : t < 0.72 ? lerp(58, 148, (t - 0.38) / 0.34) : lerp(148, 224, (t - 0.72) / 0.28);
    const warmB = t < 0.38 ? lerp(138, 128, t / 0.38) : t < 0.72 ? lerp(128, 46, (t - 0.38) / 0.34) : lerp(46, 168, (t - 0.72) / 0.28);

    if (coolBlend <= 0.001) {
      return [Math.round(warmR), Math.round(warmG), Math.round(warmB)];
    }

    const coolR = t < 0.4 ? lerp(48, 126, t / 0.4) : t < 0.75 ? lerp(126, 86, (t - 0.4) / 0.35) : lerp(86, 198, (t - 0.75) / 0.25);
    const coolG = t < 0.4 ? lerp(54, 98, t / 0.4) : t < 0.75 ? lerp(98, 178, (t - 0.4) / 0.35) : lerp(178, 232, (t - 0.75) / 0.25);
    const coolB = t < 0.4 ? lerp(158, 236, t / 0.4) : t < 0.75 ? lerp(236, 255, (t - 0.4) / 0.35) : lerp(255, 255, (t - 0.75) / 0.25);

    return [
      Math.round(lerp(warmR, coolR, coolBlend)),
      Math.round(lerp(warmG, coolG, coolBlend)),
      Math.round(lerp(warmB, coolB, coolBlend)),
    ];
  }

  let currentMode = 'idle';
  let currentEnergy = 0;
  let visualMode = 'abstract'; // 'abstract' | 'planet' | 'face' | 'walker'
  let avatarExpression = 'neutral';
  let pointerTargetX = 0;
  let pointerTargetY = 0;
  let pointerActive = false;
  let reactionPulse = 0;

  const morphAnim = {
    active: false,
    progress: 1,
    duration: 1.5,
    fromMode: 'abstract',
    toMode: 'abstract',
  };

  let walkerX = 0;
  let walkerDir = 1;
  let walkerYaw = 0.22;
  let walkerStride = 0;
  let walkerPoseTime = 0;
  let walkerInspectUntil = 0;
  let stepRippleTime = -10;
  let stepRippleX = 0;
  let lastFootSign = 1;

  window.AtlasVisuals = {
    setState(mode, energy) {
      currentMode = mode;
      currentEnergy = energy;
    },
    setVisualMode(mode) {
      const allowed = new Set(['abstract', 'planet', 'face', 'walker']);
      const next = allowed.has(mode) ? mode : 'abstract';
      if (next !== visualMode) {
        for (let i = 0; i < PARTICLE_COUNT; i++) {
          startX[i] = curX[i];
          startY[i] = curY[i];
          startZ[i] = curZ[i];
        }
        morphAnim.fromMode = visualMode;
        morphAnim.toMode = next;
        morphAnim.active = next !== 'planet' && visualMode !== 'planet';
        morphAnim.progress = 0;
        morphAnim.duration = next === 'face' || morphAnim.fromMode === 'face' ? 1.55 : 1.15;

        visualMode = next;
        if (next === 'walker') {
          walkerX = clamp(walkerX, -0.5, 0.5);
          walkerPoseTime = 0;
        }
      }
    },
    getVisualMode() {
      return visualMode;
    },
    setExpression(expr) {
      avatarExpression = expr || 'neutral';
    },
    setPointer(nx, ny, active = true) {
      pointerTargetX = clamp(nx, -1, 1);
      pointerTargetY = clamp(ny, -1, 1);
      pointerActive = Boolean(active);
    },
    triggerReaction() {
      reactionPulse = 1.0;
    },
  };

  // ---------------- Main 3D Stage Loop ----------------
  const stageCanvas = document.getElementById('reactorCanvas');
  if (stageCanvas) {
    const ctx = stageCanvas.getContext('2d');
    let rotY = -0.35;
    let pulsePhase = 0;
    let time = 0;
    let smoothEnergy = 0;
    let coolBlend = 0;
    let smoothPtrX = 0;
    let smoothPtrY = 0;
    let nextBlinkAt = 2.9;
    let blinkAmount = 0;

    function computeAbstractTargets(t) {
      const rotA = t * 0.34;
      const rotB = Math.sin(t * 0.23) * 0.35 + 0.25;
      const cosY = Math.cos(rotA), sinY = Math.sin(rotA);
      const cosX = Math.cos(rotB), sinX = Math.sin(rotB);

      const waveAmp = 0.2 + smoothEnergy * 0.24 + (currentMode === 'thinking' ? 0.06 : 0);
      const t1 = t * 1.15;
      const t2 = t * 1.55;
      const t3 = t * 0.85;

      for (let i = 0; i < PARTICLE_COUNT; i++) {
        const th = pTheta[i];
        const ph = pPhi[i];
        const w1 = Math.sin(ph * 3 + t1) * Math.cos(th * 2 - t3);
        const w2 = Math.sin(th * 4 - ph * 2 + t2) * 0.65;
        const w3 = Math.cos(ph * 5 + th * 3 - t1 * 1.2) * 0.42;
        const w4 = Math.sin(th * 6 + ph * 2 + t2 * 0.8) * (0.22 + smoothEnergy * 0.25);

        const disp = (w1 + w2 + w3 + w4) * 0.44 * waveAmp;
        const radiusScale = 1 + disp;

        const x0 = pBaseX[i] * radiusScale;
        const y0 = pBaseY[i] * radiusScale;
        const z0 = pBaseZ[i] * radiusScale;

        const x1 = x0 * cosY - z0 * sinY;
        const z1 = x0 * sinY + z0 * cosY;
        const y2 = y0 * cosX - z1 * sinX;
        const z2 = y0 * sinX + z1 * cosX;

        const crestRaw = (disp / Math.max(0.05, waveAmp)) * 0.55 + 0.5;
        const rimFactor = 1 - Math.abs(z2) * 0.45;

        tgtX[i] = x1;
        tgtY[i] = y2;
        tgtZ[i] = z2;
        tgtCrest[i] = clamp(crestRaw * 0.78 + rimFactor * 0.28, 0, 1);
      }
    }

    function computeRealisticFaceTargets(t) {
      const isThinking = currentMode === 'thinking' || avatarExpression === 'thinking';
      const isSpeaking = currentMode === 'speaking' || avatarExpression === 'speaking' || smoothEnergy > 0.08;
      const isGreeting = reactionPulse > 0.1 || avatarExpression === 'greeting';

      const gazeX = isThinking
        ? 0.28 + Math.sin(t * 0.8) * 0.06
        : pointerActive
          ? smoothPtrX * 0.35
          : Math.sin(t * 0.5) * 0.12;
      const gazeY = isThinking
        ? -0.2 + Math.cos(t * 0.65) * 0.05
        : pointerActive
          ? smoothPtrY * 0.24
          : Math.sin(t * 0.4) * 0.06;

      // Subtle living 3D head orientation (no rigid stiffness)
      const headYaw = (pointerActive ? smoothPtrX * 0.26 : Math.sin(t * 0.42) * 0.09) + (isThinking ? -0.14 : 0);
      const headPitch = (pointerActive ? smoothPtrY * 0.14 : Math.sin(t * 0.58) * 0.03)
        + (isSpeaking ? Math.sin(t * 4.5) * smoothEnergy * 0.07 : 0)
        + (isThinking ? -0.07 : 0)
        + (reactionPulse > 0 ? Math.sin(reactionPulse * Math.PI) * 0.1 : 0);
      const headRoll = isThinking ? 0.07 : Math.sin(t * 0.35) * 0.02;

      const cosY = Math.cos(headYaw), sinY = Math.sin(headYaw);
      const cosP = Math.cos(headPitch), sinP = Math.sin(headPitch);
      const cosR = Math.cos(headRoll), sinR = Math.sin(headRoll);
      const levitateY = Math.sin(t * 1.15) * 0.018;

      const mouthOpen = isSpeaking
        ? clamp(smoothEnergy * 0.78 * (0.62 + 0.38 * Math.sin(t * 16)), 0.02, 0.85)
        : isGreeting
          ? 0.08
          : 0;
      const browExpr = isThinking ? -0.018 : isGreeting ? 0.018 : 0;

      const rotateHead = (lx, ly, lz) => {
        const rx = lx * cosR - ly * sinR;
        const ry = lx * sinR + ly * cosR;
        const py = ry * cosP - lz * sinP;
        const pz = ry * sinP + lz * cosP;
        const yx = rx * cosY + pz * sinY;
        const yz = -rx * sinY + pz * cosY;
        return [yx, py + levitateY, yz];
      };

      // 1. Primary 3D Sculpted Face & Bust Topography (4,950 pts)
      for (let i = 0; i < FACE_GRID_COUNT; i++) {
        let x = faceLocX[i];
        let y = faceLocY[i];
        let z = faceLocZ[i];
        let crest = faceLight[i];
        const u = faceU[i];
        const v = faceV[i];

        // Subtle animated brow expression
        if (v > -0.32 && v < -0.20 && Math.abs(u) < 0.48) {
          const bMask = 1 - Math.abs(u) / 0.48;
          y += browExpr * bMask * (isThinking ? 1 : -1);
          crest = clamp(crest + (isThinking ? 0.08 : 0.04) * bMask, 0, 1);
        }

        // Dynamic jaw & lower-lip speech articulation
        if (mouthOpen > 0.01 && v > 0.19 && v < 0.46 && Math.abs(u) < 0.34) {
          const mMask = Math.exp(-Math.pow(u / 0.22, 2)) * clamp((v - 0.19) / 0.14, 0, 1) * clamp((0.46 - v) / 0.18, 0, 1);
          y += mouthOpen * 0.068 * mMask;
          // Deepen inside mouth cavity when open
          if (v > 0.20 && v < 0.26 && Math.abs(u) < 0.15) {
            z -= mouthOpen * 0.045;
            crest *= (1 - mouthOpen * 0.55);
          }
        }

        // Gentle eye-lid blink shading on orbital patch
        if (blinkAmount > 0.05 && v > -0.21 && v < -0.12 && Math.abs(u) > 0.10 && Math.abs(u) < 0.32) {
          crest *= (1 - blinkAmount * 0.35);
        }

        // Subtle ripple shimmer when spoken to / clicked
        if (reactionPulse > 0.05) {
          const dRing = Math.abs(Math.hypot(x, y + 0.15) - (1 - reactionPulse) * 1.1);
          if (dRing < 0.14) crest = clamp(crest + (0.14 - dRing) * 2.0 * reactionPulse, 0, 1);
        }

        const [fx, fy, fz] = rotateHead(x, y, z);
        tgtX[i] = fx;
        tgtY[i] = fy;
        tgtZ[i] = fz;
        tgtCrest[i] = crest;
      }

      // 2. Sculpted Recessed Eyes (subtle natural eyelids, recessed iris + crisp pinpoint catchlight — NO cartoon rings!)
      const eyeOpen = 1 - blinkAmount * 0.92;
      for (let k = 0; k < EYES_COUNT; k++) {
        const idx = EYES_START + k;
        const isRight = k >= 200;
        const localK = isRight ? k - 200 : k;
        const side = isRight ? 1 : -1;
        // Exact anatomical eye coordinates matching evalHumanHeadPoint socket (azim=±0.27, v=-0.165)
        const cxEye = side * 0.142;
        const cyEye = -0.158;
        const czEye = 0.422;

        let ex, ey, ez, eCrest;
        if (localK < 95) {
          // Subtle almond eyelid crease & lash rim
          const a = (localK / 95) * Math.PI * 2;
          const upperCurve = Math.sin(a) < 0 ? 0.025 * eyeOpen : 0.017 * eyeOpen;
          ex = cxEye + Math.cos(a) * 0.056;
          ey = cyEye + Math.sin(a) * upperCurve;
          ez = czEye + Math.cos(a) * 0.008;
          eCrest = Math.sin(a) < 0 ? 0.72 : 0.46; // Upper lid catches key light naturally
        } else {
          // Sculpted iris sphere & dark pupil with single tiny specular catchlight
          const pIdx = localK - 95;
          const radFrac = (pIdx % 7) / 6;
          const ang = (pIdx / 105) * Math.PI * 2 + pRandA[idx] * 0.3;
          const rad = radFrac * 0.024;
          ex = cxEye + gazeX * 0.022 + Math.cos(ang) * rad;
          ey = cyEye + (gazeY * 0.014 + Math.sin(ang) * rad) * eyeOpen;
          ez = czEye + 0.006 + Math.sqrt(Math.max(0, 1 - radFrac * radFrac)) * 0.009;
          // Dark pupil center, subtle luminous iris ring, tiny upper-left catchlight
          const isCatchlight = radFrac > 0.35 && radFrac < 0.7 && Math.cos(ang) < -0.25 && Math.sin(ang) < -0.25;
          eCrest = isCatchlight ? 0.94 : radFrac < 0.42 ? 0.18 : 0.56;
        }

        const [fx, fy, fz] = rotateHead(ex, ey, ez);
        tgtX[idx] = fx;
        tgtY[idx] = fy;
        tgtZ[idx] = fz;
        tgtCrest[idx] = eCrest;
      }

      // 3. Textured Beard, Jawline & Crown Grain (400 sculpted micro-points inspired by bust texture)
      for (let k = 0; k < BEARD_COUNT; k++) {
        const idx = BEARD_START + k;
        const isHairCrown = k < 150;
        let u, v;
        if (isHairCrown) {
          u = (pRandA[idx] * 2 - 1) * 0.85;
          v = -0.92 + pRandB[idx] * 0.38;
        } else {
          // Sculpted jawline & chin beard region
          u = (pRandA[idx] * 2 - 1) * 0.68;
          v = 0.08 + pRandB[idx] * 0.32;
        }
        const p = evalHumanHeadPoint(u, v);
        // Offset infinitesimally outward along textured curl micro-relief
        const lift = 0.008 + pRandC[idx] * 0.012;
        let bx = p.x * (1 + lift);
        let by = p.y;
        let bz = p.z * (1 + lift);
        if (!isHairCrown && mouthOpen > 0.01 && v > 0.19 && Math.abs(u) < 0.34) {
          by += mouthOpen * 0.06 * (1 - Math.abs(u) / 0.34);
        }
        const [fx, fy, fz] = rotateHead(bx, by, bz);
        tgtX[idx] = fx;
        tgtY[idx] = fy;
        tgtZ[idx] = fz;
        tgtCrest[idx] = isHairCrown ? 0.38 + pRandC[idx] * 0.18 : 0.42 + pRandC[idx] * 0.22;
      }

      // 4. Subtle Ethereal Mirror Halo & Drifting Energy Mist (394 particles — delicate frame only!)
      const haloTotal = PARTICLE_COUNT - HALO_START;
      for (let k = 0; k < haloTotal; k++) {
        const idx = HALO_START + k;
        const frac = k / haloTotal;
        const angle = frac * Math.PI * 2 + t * (k % 2 === 0 ? 0.09 : -0.14);
        const layer = k % 3;
        if (layer === 0) {
          // Fine oval holographic frame
          tgtX[idx] = Math.cos(angle) * 0.88;
          tgtY[idx] = Math.sin(angle) * 1.12 + levitateY * 0.4;
          tgtZ[idx] = Math.sin(angle * 3 + t) * 0.06 - 0.14;
          tgtCrest[idx] = 0.55 + Math.sin(angle * 4 - t * 1.8) * 0.18 + smoothEnergy * 0.15;
        } else {
          // Soft ambient stardust around the holographic head
          const spread = 0.92 + pRandA[idx] * 0.32 + Math.sin(t + pRandB[idx] * 6.28) * 0.06;
          tgtX[idx] = Math.cos(angle) * 0.86 * spread;
          tgtY[idx] = Math.sin(angle) * 1.08 * spread + levitateY * 0.3;
          tgtZ[idx] = (pRandC[idx] - 0.5) * 0.45 - 0.18;
          tgtCrest[idx] = 0.18 + pRandC[idx] * 0.25 + smoothEnergy * 0.15;
        }
      }
    }

    function fillSegment(startIdx, count, ax, ay, az, bx, by, bz, radiusA, radiusB, crestVal) {
      const dx = bx - ax, dy = by - ay, dz = bz - az;
      const len = Math.hypot(dx, dy, dz) || 1e-4;
      const ux = dx / len, uy = dy / len, uz = dz / len;
      const px = Math.abs(ux) < 0.8 ? 1 : 0;
      const py = Math.abs(ux) < 0.8 ? 0 : 1;
      let nx = -uz * py;
      let ny = uz * px;
      let nz = ux * py - uy * px;
      const nLen = Math.hypot(nx, ny, nz) || 1;
      nx /= nLen; ny /= nLen; nz /= nLen;
      const qx = uy * nz - uz * ny;
      const qy = uz * nx - ux * nz;
      const qz = ux * ny - uy * nx;

      for (let k = 0; k < count; k++) {
        const idx = startIdx + k;
        const frac = k / count;
        const angle = pRandA[idx] * Math.PI * 2 + k * 0.618 * Math.PI * 2;
        const r = lerp(radiusA, radiusB, frac) * (0.82 + pRandB[idx] * 0.24);
        const cx = ax + dx * frac;
        const cy = ay + dy * frac;
        const cz = az + dz * frac;
        const cosA = Math.cos(angle), sinA = Math.sin(angle);
        tgtX[idx] = cx + (nx * cosA + qx * sinA) * r;
        tgtY[idx] = cy + (ny * cosA + qy * sinA) * r;
        tgtZ[idx] = cz + (nz * cosA + qz * sinA) * r;
        tgtCrest[idx] = clamp(crestVal + pRandC[idx] * 0.14 - 0.06, 0.1, 1);
      }
    }

    function computeWalkerTargets(t, dt) {
      const isThinking = currentMode === 'thinking' || avatarExpression === 'thinking';
      const isSpeaking = currentMode === 'speaking' || avatarExpression === 'speaking' || smoothEnergy > 0.08;
      const isGreeting = reactionPulse > 0.08 || avatarExpression === 'greeting';

      walkerPoseTime += dt;
      if (!isThinking && !isSpeaking && !isGreeting && walkerPoseTime > 9.5 && t > walkerInspectUntil) {
        walkerInspectUntil = t + 2.4;
        walkerPoseTime = 0;
      }
      const isInspecting = !isThinking && !isSpeaking && !isGreeting && t < walkerInspectUntil;

      let behavior = 'walk';
      if (isGreeting) behavior = 'greet';
      else if (isThinking) behavior = 'think';
      else if (isSpeaking) behavior = 'speak';
      else if (isInspecting) behavior = 'inspect';

      if (behavior === 'walk') {
        const targetDest = pointerActive ? smoothPtrX * 0.65 : null;
        if (targetDest !== null && Math.abs(targetDest - walkerX) > 0.12) {
          walkerDir = targetDest > walkerX ? 1 : -1;
        }
        walkerX += walkerDir * 0.28 * dt;
        if (walkerX > 0.62) { walkerX = 0.62; walkerDir = -1; }
        else if (walkerX < -0.62) { walkerX = -0.62; walkerDir = 1; }
        walkerStride += dt * 4.4;
        const targetYaw = walkerDir > 0 ? 0.58 : -0.58;
        walkerYaw += (targetYaw - walkerYaw) * 0.08;

        const footSign = Math.sin(walkerStride) >= 0 ? 1 : -1;
        if (footSign !== lastFootSign) {
          lastFootSign = footSign;
          stepRippleTime = t;
          stepRippleX = walkerX;
        }
      } else {
        const faceYaw = pointerActive ? smoothPtrX * 0.35 : (behavior === 'think' ? -0.26 : 0.08);
        walkerYaw += (faceYaw - walkerYaw) * 0.1;
        walkerStride = Math.round(walkerStride / Math.PI) * Math.PI;
      }

      const cosYaw = Math.cos(walkerYaw), sinYaw = Math.sin(walkerYaw);
      const strideSin = behavior === 'walk' ? Math.sin(walkerStride) : 0;
      const strideCos = behavior === 'walk' ? Math.cos(walkerStride) : 0;
      const bounceY = behavior === 'walk'
        ? -Math.abs(strideSin) * 0.038
        : behavior === 'greet'
          ? -Math.abs(Math.sin(reactionPulse * Math.PI * 2)) * 0.04
          : Math.sin(t * 1.8) * 0.015;

      const hipY = 0.16 + bounceY;
      const shoulderY = -0.26 + bounceY;
      const headCenterY = -0.49 + bounceY;
      const hipW = 0.095;
      const shoulderW = 0.185;

      const placeChar = (lx, ly, lz) => [walkerX + lx * cosYaw + lz * sinYaw, ly, -lx * sinYaw + lz * cosYaw];
      const segmentWorld = (startIdx, count, a, b, rA, rB, crest) => {
        const [ax, ay, az] = placeChar(a[0], a[1], a[2]);
        const [bx, by, bz] = placeChar(b[0], b[1], b[2]);
        fillSegment(startIdx, count, ax, ay, az, bx, by, bz, rA, rB, crest);
      };

      const rippleAge = t - stepRippleTime;
      const rippleR = rippleAge > 0 && rippleAge < 1.2 ? rippleAge * 0.75 : -1;
      for (let i = 0; i < 1100; i++) {
        const gx = (i % 44) / 43 * 2 - 1;
        const gz = Math.floor(i / 44) / 24 * 2 - 1;
        const scrollShift = behavior === 'walk' ? ((walkerX * 0.4) % (2 / 43)) : 0;
        const fx = gx * 1.15 - scrollShift;
        const fz = gz * 0.68;
        let fy = 0.88;
        let fCrest = 0.2 + (1 - Math.abs(gz)) * 0.18;
        const dFoot = Math.hypot(fx - stepRippleX, fz);
        if (rippleR > 0 && Math.abs(dFoot - rippleR) < 0.09) {
          const wave = Math.cos(((dFoot - rippleR) / 0.09) * Math.PI * 0.5);
          fy -= wave * 0.025 * (1 - rippleAge / 1.2);
          fCrest = Math.max(fCrest, 0.75 * (1 - rippleAge / 1.2));
        }
        tgtX[i] = fx; tgtY[i] = fy; tgtZ[i] = fz; tgtCrest[i] = fCrest;
      }

      const headTiltZ = behavior === 'think' ? 0.14 : behavior === 'inspect' ? -0.12 : 0;
      const headNodX = behavior === 'speak' ? Math.sin(t * 5) * smoothEnergy * 0.16 : behavior === 'inspect' ? 0.18 : behavior === 'think' ? -0.06 : 0;
      const headTurnY = pointerActive && behavior !== 'walk' ? smoothPtrX * 0.25 : 0;

      for (let k = 0; k < 900; k++) {
        const idx = 1100 + k;
        let hx, hy, hz, hCrest;
        if (k < 800) {
          const phi = pRandA[idx] * Math.PI * 2;
          const cosTh = pRandB[idx] * 2 - 1;
          const sinTh = Math.sqrt(Math.max(0, 1 - cosTh * cosTh));
          const rad = 0.155 * (0.9 + pRandC[idx] * 0.12);
          hx = rad * sinTh * Math.cos(phi) * 0.92;
          hy = rad * cosTh * 1.06;
          hz = rad * sinTh * Math.sin(phi) * 0.96;
          hCrest = 0.65 + (hz > 0 ? 0.18 : 0);
        } else {
          const eyeK = k - 800;
          const isRight = eyeK >= 50;
          const ang = ((isRight ? eyeK - 50 : eyeK) / 50) * Math.PI * 2;
          hx = (isRight ? 0.052 : -0.052) + Math.cos(ang) * 0.022;
          hy = -0.015 + Math.sin(ang) * 0.012 * (1 - blinkAmount * 0.85);
          hz = 0.145;
          hCrest = 0.96;
        }
        const ty = hy * Math.cos(headNodX) - hz * Math.sin(headNodX);
        const tz = hy * Math.sin(headNodX) + hz * Math.cos(headNodX);
        const rx = hx * Math.cos(headTiltZ) - ty * Math.sin(headTiltZ);
        const ry = hx * Math.sin(headTiltZ) + ty * Math.cos(headTiltZ);
        const fx = rx * Math.cos(headTurnY) + tz * Math.sin(headTurnY);
        const fz = -rx * Math.sin(headTurnY) + tz * Math.cos(headTurnY);
        const [wx, wy, wz] = placeChar(fx, headCenterY + ry, fz);
        tgtX[idx] = wx; tgtY[idx] = wy; tgtZ[idx] = wz; tgtCrest[idx] = hCrest;
      }

      const torsoLeanZ = behavior === 'inspect' ? 0.12 : 0;
      segmentWorld(2000, 180, [0, shoulderY, 0], [0, headCenterY + 0.14, 0], 0.055, 0.05, 0.58);
      segmentWorld(2180, 1020, [0, hipY, 0], [0, shoulderY, torsoLeanZ], 0.105, 0.165, 0.72);
      for (let k = 0; k < 244; k++) {
        const idx = 3200 + k;
        const a = (k / 244) * Math.PI * 2 + t * 2.2;
        const r = 0.045 + (k % 3) * 0.015 + smoothEnergy * 0.02;
        const [wx, wy, wz] = placeChar(Math.cos(a) * r, shoulderY + 0.11 + Math.sin(a) * r, 0.13);
        tgtX[idx] = wx; tgtY[idx] = wy; tgtZ[idx] = wz; tgtCrest[idx] = 0.96;
      }

      let lElb, lHand, rElb, rHand;
      if (behavior === 'walk') {
        const armSwing = strideSin * 0.24;
        lElb = [-shoulderW - 0.03, shoulderY + 0.18, armSwing * 0.55];
        lHand = [-shoulderW - 0.02, shoulderY + 0.35 - Math.max(0, armSwing) * 0.1, armSwing];
        rElb = [shoulderW + 0.03, shoulderY + 0.18, -armSwing * 0.55];
        rHand = [shoulderW + 0.02, shoulderY + 0.35 - Math.max(0, -armSwing) * 0.1, -armSwing];
      } else if (behavior === 'think') {
        lElb = [-shoulderW - 0.02, shoulderY + 0.16, 0.06];
        lHand = [0.06, shoulderY + 0.18, 0.14];
        rElb = [shoulderW + 0.04, shoulderY + 0.10, 0.14];
        rHand = [0.04, headCenterY + 0.12 + Math.sin(t * 2.4) * 0.012, 0.14];
      } else if (behavior === 'greet') {
        const wave = Math.sin(t * 10) * 0.12;
        lElb = [-shoulderW - 0.04, shoulderY + 0.18, 0.03];
        lHand = [-shoulderW - 0.05, shoulderY + 0.35, 0.06];
        rElb = [shoulderW + 0.10, shoulderY - 0.04, 0.08];
        rHand = [shoulderW + 0.14 + wave, headCenterY - 0.08, 0.12];
      } else if (behavior === 'speak') {
        const gA = Math.sin(t * 5.2) * (0.04 + smoothEnergy * 0.12);
        const gB = Math.cos(t * 4.4) * (0.04 + smoothEnergy * 0.12);
        lElb = [-shoulderW - 0.05, shoulderY + 0.16, 0.06];
        lHand = [-shoulderW + 0.02, shoulderY + 0.12 + gA, 0.22 + smoothEnergy * 0.06];
        rElb = [shoulderW + 0.05, shoulderY + 0.16, 0.06];
        rHand = [shoulderW - 0.02, shoulderY + 0.10 + gB, 0.24 + smoothEnergy * 0.06];
      } else {
        lElb = [-shoulderW - 0.03, shoulderY + 0.18, -0.04];
        lHand = [-shoulderW - 0.04, shoulderY + 0.34, -0.06];
        rElb = [shoulderW + 0.04, shoulderY + 0.14, 0.12];
        rHand = [shoulderW * 0.5, shoulderY + 0.08, 0.26];
      }

      segmentWorld(3444, 320, [-shoulderW, shoulderY + 0.02, 0], lElb, 0.048, 0.038, 0.72);
      segmentWorld(3764, 320, lElb, lHand, 0.038, 0.032, 0.85);
      segmentWorld(4084, 320, [shoulderW, shoulderY + 0.02, 0], rElb, 0.048, 0.038, 0.72);
      segmentWorld(4404, 320, rElb, rHand, 0.038, 0.032, 0.85);

      let lKnee, lFoot, rKnee, rFoot;
      if (behavior === 'walk') {
        const legL = strideSin, legR = -strideSin;
        const liftL = Math.max(0, -strideCos) * 0.09;
        const liftR = Math.max(0, strideCos) * 0.09;
        lKnee = [-hipW, hipY + 0.34 - liftL * 0.4, legL * 0.18 + 0.04];
        lFoot = [-hipW, 0.86 - liftL, legL * 0.28];
        rKnee = [hipW, hipY + 0.34 - liftR * 0.4, legR * 0.18 + 0.04];
        rFoot = [hipW, 0.86 - liftR, legR * 0.28];
      } else {
        lKnee = [-hipW - 0.01, hipY + 0.35, 0.02];
        lFoot = [-hipW - 0.02, 0.86, 0.02];
        rKnee = [hipW + 0.01, hipY + 0.35, 0.02];
        rFoot = [hipW + 0.02, 0.86, 0.02];
      }

      segmentWorld(4724, 355, [-hipW, hipY, 0], lKnee, 0.062, 0.046, 0.68);
      segmentWorld(5079, 355, lKnee, lFoot, 0.046, 0.038, 0.78);
      segmentWorld(5434, 355, [hipW, hipY, 0], rKnee, 0.062, 0.046, 0.68);
      segmentWorld(5789, 355, rKnee, rFoot, 0.046, 0.038, 0.78);
    }

    function drawTransitionShockwave(cx, cy, R, p, coolBlend) {
      const rgb = coolBlend > 0.5 ? '110, 178, 255' : '236, 168, 72';
      if (p < 0.72) {
        const rp = p / 0.72;
        const rad = R * (0.28 + rp * 1.4);
        const alpha = Math.sin(rp * Math.PI) * 0.48;
        ctx.save();
        ctx.strokeStyle = `rgba(${rgb}, ${alpha.toFixed(3)})`;
        ctx.lineWidth = Math.max(1, (1 - rp) * 3.5);
        ctx.beginPath();
        ctx.arc(cx, cy, rad, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
      if (p > 0.44 && p < 0.98) {
        const sp = (p - 0.44) / 0.54;
        const scanY = cy - R * 1.05 + sp * R * 2.1;
        const beamAlpha = Math.sin(sp * Math.PI) * 0.55;
        const grad = ctx.createLinearGradient(cx - R, scanY, cx + R, scanY);
        grad.addColorStop(0, `rgba(${rgb}, 0)`);
        grad.addColorStop(0.5, `rgba(${rgb}, ${beamAlpha.toFixed(3)})`);
        grad.addColorStop(1, `rgba(${rgb}, 0)`);
        ctx.fillStyle = grad;
        ctx.fillRect(cx - R * 1.1, scanY - 3, R * 2.2, 6);
      }
    }

    function renderParticleMorphFrame(w, h, dpr, dt) {
      const cx = w / 2;
      const cy = h / 2;
      const scaleFactor = visualMode === 'walker' ? 0.36 : visualMode === 'face' ? 0.39 : 0.31;
      const R = Math.min(w, h) * (scaleFactor + smoothEnergy * 0.035);

      const targetCool = currentMode === 'thinking' || avatarExpression === 'thinking'
        ? 1
        : currentMode === 'idle'
          ? 0.14
          : 0.0;
      coolBlend += (targetCool - coolBlend) * 0.05;

      if (time >= nextBlinkAt) {
        blinkAmount = 1;
        nextBlinkAt = time + 2.8 + Math.random() * 2.6;
      }
      blinkAmount *= 0.78;

      const aura = ctx.createRadialGradient(cx, cy, R * 0.12, cx, cy, R * 1.55);
      if (coolBlend > 0.5) {
        aura.addColorStop(0, `rgba(92, 148, 255, ${0.13 + smoothEnergy * 0.15})`);
        aura.addColorStop(0.55, 'rgba(110, 68, 210, 0.06)');
      } else {
        aura.addColorStop(0, `rgba(218, 128, 56, ${0.12 + smoothEnergy * 0.16})`);
        aura.addColorStop(0.55, 'rgba(92, 46, 132, 0.06)');
      }
      aura.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = aura;
      ctx.beginPath();
      ctx.arc(cx, cy, R * 1.55, 0, Math.PI * 2);
      ctx.fill();

      if (visualMode === 'face') {
        computeRealisticFaceTargets(time);
      } else if (visualMode === 'walker') {
        computeWalkerTargets(time, dt);
      } else {
        computeAbstractTargets(time);
      }

      if (morphAnim.active) {
        morphAnim.progress = Math.min(1, morphAnim.progress + dt / morphAnim.duration);
        if (morphAnim.progress >= 1) {
          morphAnim.active = false;
        }
      }
      const p = morphAnim.active ? morphAnim.progress : 1;
      const eased = easeInOutCubic(p);
      const burstBell = morphAnim.active ? Math.sin(p * Math.PI) : 0;

      for (let b = 0; b < DEPTH_BUCKETS; b++) bucketLists[b].length = 0;

      for (let i = 0; i < PARTICLE_COUNT; i++) {
        if (!morphAnim.active) {
          curX[i] = tgtX[i];
          curY[i] = tgtY[i];
          curZ[i] = tgtZ[i];
          curCrest[i] = tgtCrest[i];
        } else {
          const bx = lerp(startX[i], tgtX[i], eased);
          const by = lerp(startY[i], tgtY[i], eased);
          const bz = lerp(startZ[i], tgtZ[i], eased);

          const expand = 1 + burstBell * (0.38 + pRandC[i] * 0.45);
          const twistAngle = burstBell * (2.8 + pRandA[i] * 2.2) * (i % 2 === 0 ? 1 : -0.6);
          const cT = Math.cos(twistAngle), sT = Math.sin(twistAngle);

          curX[i] = (bx * cT - bz * sT) * expand;
          curY[i] = by * expand + Math.sin(pRandB[i] * 14 + p * 8) * burstBell * 0.14;
          curZ[i] = (bx * sT + bz * cT) * expand;
          curCrest[i] = clamp(tgtCrest[i] + burstBell * 0.42, 0, 1);
        }

        const z2 = curZ[i];
        const perspective = 2.65 / (2.65 - z2 * 0.72);
        projX[i] = cx + curX[i] * R * perspective;
        projY[i] = cy + curY[i] * R * perspective;
        projZ[i] = z2;
        projCrest[i] = curCrest[i];

        const normZ = clamp((z2 + 1.35) / 2.7, 0, 0.999);
        const bucket = Math.floor(normZ * DEPTH_BUCKETS);
        bucketLists[bucket].push(i);
      }

      for (let b = 0; b < DEPTH_BUCKETS; b++) {
        const list = bucketLists[b];
        if (!list.length) continue;
        const depthNorm = b / (DEPTH_BUCKETS - 1);
        const baseAlpha = 0.12 + depthNorm * 0.86;

        for (let k = 0; k < list.length; k++) {
          const i = list[k];
          const crest = projCrest[i];
          const [r, g, bl] = paletteSample(crest, coolBlend);
          const alpha = Math.min(1, baseAlpha * (0.42 + crest * 0.68));
          const dotRadius = (0.58 + depthNorm * 0.72 + crest * 0.48) * dpr;

          ctx.fillStyle = `rgba(${r}, ${g}, ${bl}, ${alpha.toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(projX[i], projY[i], dotRadius, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      if (morphAnim.active) {
        drawTransitionShockwave(cx, cy, R, p, coolBlend);
      }

      const speedMul = currentMode === 'thinking' ? 1.55 : currentMode === 'speaking' ? 1.35 : currentMode === 'listening' ? 1.15 : 0.78;
      time += dt * (speedMul + smoothEnergy * 0.9);
    }

    function renderPlanetFrame(w, h, dpr) {
      const cx = w / 2;
      const cy = h / 2;
      const R = Math.min(w, h) * 0.34 + smoothEnergy * (8 * dpr);
      const tiltX = 0.28;

      let primary = '214, 218, 224';
      const secondary = '212, 180, 131';
      if (currentMode === 'listening') primary = '212, 180, 131';
      else if (currentMode === 'speaking') primary = '196, 122, 106';
      else if (currentMode === 'thinking') primary = '176, 182, 190';

      const halo = ctx.createRadialGradient(cx, cy, R * 0.55, cx, cy, R * 1.48);
      halo.addColorStop(0, `rgba(${primary}, ${0.14 + smoothEnergy * 0.16})`);
      halo.addColorStop(0.68, `rgba(${primary}, 0.08)`);
      halo.addColorStop(1, 'rgba(2, 6, 15, 0)');
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(cx, cy, R * 1.48, 0, Math.PI * 2);
      ctx.fill();

      const sphereGrad = ctx.createRadialGradient(cx - R * 0.32, cy - R * 0.3, R * 0.12, cx, cy, R);
      sphereGrad.addColorStop(0, 'rgba(28, 30, 34, 0.92)');
      sphereGrad.addColorStop(0.65, 'rgba(10, 11, 13, 0.96)');
      sphereGrad.addColorStop(1, 'rgba(4, 5, 6, 0.98)');
      ctx.fillStyle = sphereGrad;
      ctx.beginPath();
      ctx.arc(cx, cy, R, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = `rgba(${primary}, ${0.55 + smoothEnergy * 0.3})`;
      ctx.lineWidth = 1.6 * dpr;
      ctx.beginPath();
      ctx.arc(cx, cy, R, 0, Math.PI * 2);
      ctx.stroke();

      ctx.lineWidth = 0.7 * dpr;
      for (let lat = -60; lat <= 60; lat += 30) {
        const latR = (lat * Math.PI) / 180;
        ctx.beginPath();
        let started = false;
        for (let lon = 0; lon <= 360; lon += 8) {
          const p = latLonToVec(latR, (lon * Math.PI) / 180, rotY, tiltX);
          if (p.z > -0.1) {
            const sx = cx + p.x * R;
            const sy = cy + p.y * R;
            if (!started) { ctx.moveTo(sx, sy); started = true; }
            else ctx.lineTo(sx, sy);
          } else {
            started = false;
          }
        }
        ctx.strokeStyle = `rgba(${primary}, 0.14)`;
        ctx.stroke();
      }

      for (let lon = 0; lon < 360; lon += 30) {
        const lonR = (lon * Math.PI) / 180;
        ctx.beginPath();
        let started = false;
        for (let lat = -85; lat <= 85; lat += 6) {
          const p = latLonToVec((lat * Math.PI) / 180, lonR, rotY, tiltX);
          if (p.z > -0.05) {
            const sx = cx + p.x * R;
            const sy = cy + p.y * R;
            if (!started) { ctx.moveTo(sx, sy); started = true; }
            else ctx.lineTo(sx, sy);
          } else {
            started = false;
          }
        }
        ctx.strokeStyle = `rgba(${primary}, 0.13)`;
        ctx.stroke();
      }

      for (let i = 0; i < landPoints.length; i++) {
        const pt = landPoints[i];
        const p = latLonToVec(pt.latRad, pt.lonRad, rotY, tiltX);
        if (p.z < -0.15) continue;
        const depth = (p.z + 0.15) / 1.15;
        const sx = cx + p.x * R;
        const sy = cy + p.y * R;
        const dotR = (1.05 + depth * 0.95) * dpr;
        ctx.fillStyle = `rgba(${primary}, ${0.15 + depth * 0.72})`;
        ctx.beginPath();
        ctx.arc(sx, sy, dotR, 0, Math.PI * 2);
        ctx.fill();
      }

      const projectedBeacons = BEACONS.map((b) => {
        const latR = (b.lat * Math.PI) / 180;
        const lonR = (b.lon * Math.PI) / 180;
        return { ...b, latR, lonR, v: latLonToVec(latR, lonR, rotY, tiltX) };
      });

      for (let idx = 0; idx < ARCS.length; idx++) {
        const [aIdx, bIdx] = ARCS[idx];
        const ba = projectedBeacons[aIdx];
        const bb = projectedBeacons[bIdx];
        if (ba.v.z < -0.2 && bb.v.z < -0.2) continue;

        const steps = 22;
        ctx.beginPath();
        let hasPrev = false;
        for (let s = 0; s <= steps; s++) {
          const t = s / steps;
          const x = ba.v.x * (1 - t) + bb.v.x * t;
          const y = ba.v.y * (1 - t) + bb.v.y * t;
          const z = ba.v.z * (1 - t) + bb.v.z * t;
          const norm = Math.hypot(x, y, z) || 1;
          const lift = 1 + Math.sin(t * Math.PI) * (0.18 + smoothEnergy * 0.12);
          const px = (x / norm) * lift;
          const py = (y / norm) * lift;
          const pz = (z / norm) * lift;
          if (pz > -0.1) {
            const sx = cx + px * R;
            const sy = cy + py * R;
            if (!hasPrev) { ctx.moveTo(sx, sy); hasPrev = true; }
            else ctx.lineTo(sx, sy);
          } else {
            hasPrev = false;
          }
        }
        ctx.strokeStyle = `rgba(${secondary}, ${0.35 + smoothEnergy * 0.4})`;
        ctx.lineWidth = 1.2 * dpr;
        ctx.stroke();
      }

      for (let i = 0; i < projectedBeacons.length; i++) {
        const b = projectedBeacons[i];
        if (b.v.z <= 0) continue;
        const sx = cx + b.v.x * R;
        const sy = cy + b.v.y * R;
        const spike = 1 + 0.08 + Math.sin(pulsePhase * 2 + i) * 0.03 + smoothEnergy * 0.18;
        const ex = cx + b.v.x * R * spike;
        const ey = cy + b.v.y * R * spike;

        ctx.strokeStyle = b.accent;
        ctx.lineWidth = 1.5 * dpr;
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.lineTo(ex, ey);
        ctx.stroke();

        ctx.fillStyle = b.accent;
        ctx.beginPath();
        ctx.arc(ex, ey, 2.6 * dpr, 0, Math.PI * 2);
        ctx.fill();
      }

      const orbits = [
        { rx: R * 1.28, ry: R * 0.34, rot: -0.32, speed: 1, dash: [6 * dpr, 6 * dpr] },
        { rx: R * 1.38, ry: R * 0.28, rot: 0.42, speed: -1.3, dash: [] },
      ];
      for (const orb of orbits) {
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(orb.rot);
        ctx.setLineDash(orb.dash);
        ctx.strokeStyle = `rgba(${primary}, ${0.32 + smoothEnergy * 0.35})`;
        ctx.lineWidth = 1.1 * dpr;
        ctx.beginPath();
        ctx.ellipse(0, 0, orb.rx, orb.ry, 0, 0, Math.PI * 2);
        ctx.stroke();

        const satAngle = pulsePhase * orb.speed;
        const ox = Math.cos(satAngle) * orb.rx;
        const oy = Math.sin(satAngle) * orb.ry;
        ctx.setLineDash([]);
        ctx.fillStyle = `rgba(${secondary}, 0.95)`;
        ctx.beginPath();
        ctx.arc(ox, oy, 3.2 * dpr, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      const speed = currentMode === 'thinking' ? 0.016 : currentMode === 'speaking' ? 0.01 : 0.004;
      rotY += speed;
      pulsePhase += 0.025 + smoothEnergy * 0.05;
    }

    let lastNow = performance.now();

    function renderFrame(now) {
      const dt = clamp((now - lastNow) / 1000, 0.008, 0.05);
      lastNow = now;

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const rect = stageCanvas.getBoundingClientRect();
      const w = Math.max(300, Math.round(rect.width * dpr));
      const h = Math.max(300, Math.round(rect.height * dpr));
      if (stageCanvas.width !== w || stageCanvas.height !== h) {
        stageCanvas.width = w;
        stageCanvas.height = h;
      }

      ctx.clearRect(0, 0, w, h);
      smoothEnergy += (currentEnergy - smoothEnergy) * 0.18;
      smoothPtrX += ((pointerActive ? pointerTargetX : 0) - smoothPtrX) * 0.1;
      smoothPtrY += ((pointerActive ? pointerTargetY : 0) - smoothPtrY) * 0.1;
      reactionPulse = reactionPulse > 0.01 ? reactionPulse * 0.94 : 0;

      if (visualMode === 'planet') {
        renderPlanetFrame(w, h, dpr);
      } else {
        renderParticleMorphFrame(w, h, dpr, dt);
      }

      requestAnimationFrame(renderFrame);
    }

    requestAnimationFrame(renderFrame);
  }

  // ---------------- Left Panel Audio Spectrum Wave ----------------
  const waveCanvas = document.getElementById('signalWaveCanvas');
  if (waveCanvas) {
    const wctx = waveCanvas.getContext('2d');
    let phase = 0;

    function renderWave() {
      const w = waveCanvas.width;
      const h = waveCanvas.height;
      wctx.clearRect(0, 0, w, h);

      wctx.strokeStyle = 'rgba(220, 224, 230, 0.08)';
      wctx.lineWidth = 1;
      for (let y = h * 0.25; y < h; y += h * 0.25) {
        wctx.beginPath();
        wctx.moveTo(0, y);
        wctx.lineTo(w, y);
        wctx.stroke();
      }

      const amp = 4 + currentEnergy * (h * 0.36);
      const color = currentMode === 'speaking' ? '196, 122, 106' : currentMode === 'listening' ? '212, 180, 131' : '214, 218, 224';

      for (let layer = 0; layer < 2; layer++) {
        wctx.beginPath();
        for (let x = 0; x <= w; x += 3) {
          const nx = x / w;
          const env = Math.sin(nx * Math.PI);
          const y =
            h / 2 +
            Math.sin(nx * 10 + phase * (layer === 0 ? 1 : -1.3) + layer) * amp * env * (layer === 0 ? 1 : 0.6);
          if (x === 0) wctx.moveTo(x, y);
          else wctx.lineTo(x, y);
        }
        wctx.strokeStyle = `rgba(${color}, ${layer === 0 ? 0.85 : 0.4})`;
        wctx.lineWidth = layer === 0 ? 1.8 : 1;
        wctx.stroke();
      }

      wctx.fillStyle = `rgba(${color}, 0.75)`;
      for (let x = 8; x < w; x += 12) {
        const nx = x / w;
        const env = Math.sin(nx * Math.PI);
        const y = h / 2 + Math.sin(nx * 10 + phase) * amp * env;
        wctx.fillRect(x, y - 1, 2, 2);
      }

      phase += 0.06 + currentEnergy * 0.14;
      requestAnimationFrame(renderWave);
    }

    requestAnimationFrame(renderWave);
  }
})();
