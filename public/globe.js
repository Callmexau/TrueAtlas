/**
 * A.T.L.A.S. 3D Holoform, Realistic Particle Human-Face Avatar, Walker & Planetary Renderer
 * Modes:
 *  - 'abstract': continuously morphing 3D undulating particle-grid holoform (default)
 *  - 'face': volumetric human head as a luminous 3D particle cloud (anatomical relief, gaze, blink, lip sync)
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
  //  - 0 .. 6,099: Full-surface scanned face point cloud
  const FACE_ROWS = 100;
  const FACE_COLS = 61;
  const FACE_GRID_COUNT = FACE_ROWS * FACE_COLS;
  const EYES_START = FACE_GRID_COUNT;
  const EYES_COUNT = 0;
  const BROW_START = EYES_START + EYES_COUNT; // 5,350
  const BROW_COUNT = 0;
  const SURFACE_DETAIL_START = FACE_GRID_COUNT;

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
      const jawT = clamp((v + 0.28) / 0.64, 0, 1);
      radX *= 1.0 - 0.26 * Math.pow(jawT, 1.25);
      radZ *= 1.0 - 0.16 * Math.pow(jawT, 1.35);
    } else if (v <= 0.56) {
      // Chin & jawline under-curve into neck
      const neckT = (v - 0.36) / 0.20;
      radX = lerp(0.54 * 0.74, 0.27, Math.pow(neckT, 0.85));
      radZ = lerp(0.52 * 0.84, 0.25, Math.pow(neckT, 0.85));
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
    const ear = Math.exp(-Math.pow((Math.abs(azim) - 1.14) / 0.15, 2)
      - Math.pow((v + 0.015) / 0.17, 2));
    x += Math.sign(sinA) * ear * 0.085;
    z += ear * 0.012 * Math.max(0, cosA);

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
      const browY = -0.39 + Math.abs(azim) * 0.04;
      const browArch = Math.exp(-Math.pow((v - browY) / 0.055, 2)) * Math.exp(-Math.pow(azim / 0.62, 2));
      z += browArch * 0.068 * frontMask;

      const earConcha = Math.exp(-Math.pow((Math.abs(azim) - 1.11) / 0.055, 2)
        - Math.pow((v + 0.015) / 0.085, 2));
      z -= earConcha * 0.032 * frontMask;
      aoShadow += earConcha * 0.22;

      // Glabella slight furrow between brows
      const glab = Math.exp(-Math.pow(azim / 0.09, 2) - Math.pow((v + 0.25) / 0.06, 2));
      z -= glab * 0.014;
      aoShadow += glab * 0.14;

      // 3. Deep Orbital Eye Sockets (critical for realistic shadows!)
      const dEyeL = Math.hypot((azim + 0.27) / 0.155, (v + 0.31) / 0.095);
      const dEyeR = Math.hypot((azim - 0.27) / 0.155, (v + 0.31) / 0.095);
      const socket = Math.exp(-dEyeL * dEyeL * 1.45) + Math.exp(-dEyeR * dEyeR * 1.45);
      z -= socket * 0.102 * frontMask;
      aoShadow += socket * 0.4;

      // 4. Sculpted Nose Bridge, Rounded Tip & Alae (Nostrils)
      const noseProfile = v > -0.35 && v < -0.035 ? clamp((v + 0.35) / 0.315, 0, 1) : 0;
      const noseBridge = Math.exp(-Math.pow(azim / 0.085, 2)) * noseProfile;
      const noseTip = Math.exp(-Math.pow(azim / 0.105, 2) - Math.pow((v + 0.08) / 0.06, 2));
      const noseWingL = Math.exp(-Math.pow((azim + 0.095) / 0.062, 2) - Math.pow((v + 0.065) / 0.052, 2));
      const noseWingR = Math.exp(-Math.pow((azim - 0.095) / 0.062, 2) - Math.pow((v + 0.065) / 0.052, 2));
      const nostrilL = Math.exp(-Math.pow((azim + 0.072) / 0.03, 2) - Math.pow((v + 0.034) / 0.021, 2));
      const nostrilR = Math.exp(-Math.pow((azim - 0.072) / 0.03, 2) - Math.pow((v + 0.034) / 0.021, 2));
      z += (noseBridge * 0.21 + noseTip * 0.2 + (noseWingL + noseWingR) * 0.055) * frontMask;
      z -= (nostrilL + nostrilR) * 0.032 * frontMask;
      aoShadow += (noseWingL + noseWingR) * 0.08 + (nostrilL + nostrilR) * 0.52;

      // Under-nose shadow & philtrum
      const underNose = Math.exp(-Math.pow(azim / 0.095, 2) - Math.pow((v + 0.005) / 0.027, 2));
      z -= underNose * 0.026;
      aoShadow += underNose * 0.38;

      const philtrum = Math.exp(-Math.pow(azim / 0.032, 2)) * Math.exp(-Math.pow((v - 0.035) / 0.035, 2));
      z -= philtrum * 0.016;

      // 5. Zygomatic Cheekbones & Sub-cheek Sculpting
      const cheekL = Math.exp(-Math.pow((azim + 0.36) / 0.16, 2) - Math.pow((v + 0.12) / 0.12, 2));
      const cheekR = Math.exp(-Math.pow((azim - 0.36) / 0.16, 2) - Math.pow((v + 0.12) / 0.12, 2));
      z += (cheekL + cheekR) * 0.08 * frontMask;

      // Subtle hollow below cheekbones
      const hollowL = Math.exp(-Math.pow((azim + 0.34) / 0.13, 2) - Math.pow((v - 0.05) / 0.09, 2));
      const hollowR = Math.exp(-Math.pow((azim - 0.34) / 0.13, 2) - Math.pow((v - 0.05) / 0.09, 2));
      z -= (hollowL + hollowR) * 0.034;
      aoShadow += (hollowL + hollowR) * 0.18;

      // 6. Full Sculpted Lips (Upper Cupid's Bow + Lower Lip + Lip Line AO)
      const mouthWidthMask = Math.exp(-Math.pow(azim / 0.22, 4));
      const cupidBow = Math.exp(-Math.pow(azim / 0.052, 2)) * 0.008;
      const upperLip = Math.exp(-Math.pow((v - (0.04 + Math.abs(azim) * 0.032 + cupidBow)) / 0.03, 2)) * mouthWidthMask;
      const lowerLip = Math.exp(-Math.pow((v - 0.1) / 0.036, 2)) * mouthWidthMask * 0.94;
      const lipPartLine = Math.exp(-Math.pow((v - 0.072) / 0.016, 2)) * mouthWidthMask;
      z += (upperLip * 0.075 + lowerLip * 0.085 - lipPartLine * 0.045) * frontMask;
      aoShadow += lipPartLine * 0.34;

      // Mentolabial fold under lower lip & sculpted chin
      const mentoFold = Math.exp(-Math.pow(azim / 0.12, 2) - Math.pow((v - 0.155) / 0.032, 2));
      z -= mentoFold * 0.026;
      aoShadow += mentoFold * 0.25;

      const chinProminence = Math.exp(-Math.pow(azim / 0.17, 2) - Math.pow((v - 0.24) / 0.075, 2));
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

  const HEAD_PROFILE_V = [-1, -0.9, -0.82, -0.6, -0.36, -0.08, 0.12, 0.28, 0.44, 0.66, 1];
  const HEAD_PROFILE_RX = [0.025, 0.2, 0.36, 0.5, 0.545, 0.53, 0.45, 0.31, 0.22, 0.19, 0.13];
  const HEAD_PROFILE_RZ = [0.03, 0.22, 0.4, 0.5, 0.5, 0.48, 0.45, 0.37, 0.26, 0.21, 0.14];

  function sampleHeadKey(v, keys) {
    const vs = HEAD_PROFILE_V;
    if (v <= vs[0]) return keys[0];
    const last = vs.length - 1;
    if (v >= vs[last]) return keys[last];
    let hi = 1;
    while (hi < last && v > vs[hi]) hi += 1;
    const span = vs[hi] - vs[hi - 1];
    const t = span > 0 ? (v - vs[hi - 1]) / span : 0;
    const s = t * t * (3 - 2 * t);
    return keys[hi - 1] + (keys[hi] - keys[hi - 1]) * s;
  }

  function faceGauss(dx, dy, sx, sy) {
    const ex = dx / sx;
    const ey = dy / sy;
    return Math.exp(-(ex * ex + ey * ey));
  }

  function sculptEye(az, v, centerAz, gazeX, gazeY, blinkAmount) {
    const dx = az - centerAz;
    const dy = v + 0.275;
    const bowl = faceGauss(dx, dy, 0.15, 0.075);
    const lidOpen = Math.max(0.07, 1 - blinkAmount * 0.94);
    const eyeShape = Math.exp(-Math.pow(dx / 0.12, 4) - Math.pow(dy / (0.046 * lidOpen + 0.004), 2));
    const fissure = Math.exp(-Math.pow(dx / 0.12, 4) - Math.pow(dy / (0.011 * lidOpen + 0.003), 2));
    const upperLid = faceGauss(dx, dy + 0.027, 0.12, 0.018);
    const lowerLid = faceGauss(dx, dy - 0.026, 0.115, 0.016);
    const lash = Math.exp(-Math.pow(dx / 0.11, 4) - Math.pow((dy + 0.004) / 0.009, 2));
    const pdx = dx - gazeX * 0.032;
    const pdy = dy - gazeY * 0.018;
    const iris = faceGauss(pdx, pdy, 0.041, 0.032) * lidOpen;
    const pupil = faceGauss(pdx, pdy, 0.016, 0.018) * lidOpen;
    const catchlight = faceGauss(pdx + 0.012, pdy + 0.01, 0.007, 0.007) * lidOpen;
    return {
      z: -bowl * 0.024 + eyeShape * 0.05 + upperLid * (0.024 + blinkAmount * 0.016)
        + lowerLid * 0.016 - iris * 0.012 - pupil * 0.022,
      ao: bowl * 0.14 + fissure * 0.1 * lidOpen + lash * 0.2 + iris * 0.24 + pupil * 0.62 - catchlight * 1.4,
    };
  }

  // Volumetric human head. +Y is downward (screen space), +Z is toward the camera.
  function evalScannedFacePoint(u, v, mouthOpen, browExpr, blinkAmount, gazeX, gazeY) {
    mouthOpen = mouthOpen || 0;
    browExpr = browExpr || 0;
    blinkAmount = blinkAmount || 0;
    gazeX = gazeX || 0;
    gazeY = gazeY || 0;

    const az = u * 1.2;
    const sinA = Math.sin(az);
    const cosA = Math.cos(az);
    const rx = sampleHeadKey(v, HEAD_PROFILE_RX);
    const rz = sampleHeadKey(v, HEAD_PROFILE_RZ);
    let y = v * 0.9;
    if (v > 0.46) y = 0.414 + (v - 0.46) * 0.62;

    const front = Math.max(0, cosA);
    let x = sinA * rx;
    let z = (cosA >= 0 ? Math.pow(cosA, 0.52) : -Math.pow(-cosA, 1.12)) * rz;
    let aoShadow = 0;

    const ear = faceGauss(Math.abs(az) - 1.22, v + 0.02, 0.15, 0.18);
    x += Math.sign(sinA || 1) * ear * 0.085;
    z += ear * 0.018 * Math.max(front, 0.15);
    const concha = faceGauss(Math.abs(az) - 1.2, v + 0.02, 0.055, 0.08);
    z -= concha * 0.04;
    aoShadow += concha * 0.4;

    if (front > 0.02 && v > -0.72 && v < 0.5) {
      const temporal = faceGauss(Math.abs(az) - 0.62, v + 0.32, 0.16, 0.14);
      z -= temporal * 0.04 * front;
      aoShadow += temporal * 0.18;

      const browY = -0.35 + Math.abs(az) * 0.04;
      const brow = Math.exp(-Math.pow((v - browY) / 0.042, 2) - Math.pow(az / 0.55, 2));
      z += brow * 0.042 * front;
      aoShadow += brow * 0.1;
      const glabella = faceGauss(az, v + 0.355, 0.07, 0.045);
      z -= glabella * 0.018;
      aoShadow += glabella * 0.22;

      const eyeL = sculptEye(az, v, -0.3, gazeX, gazeY, blinkAmount);
      const eyeR = sculptEye(az, v, 0.3, gazeX, gazeY, blinkAmount);
      z += (eyeL.z + eyeR.z) * front;
      aoShadow += (eyeL.ao + eyeR.ao) * front;

      if (v > -0.36 && v < 0.07) {
        const nt = (v + 0.36) / 0.43;
        const rise = nt < 0.8
          ? 0.025 + 0.12 * Math.sin((nt / 0.8) * Math.PI * 0.5)
          : 0.145 * (1 - Math.pow((nt - 0.8) / 0.2, 2));
        const ridgeWidth = 0.045 + nt * 0.055;
        const ridge = Math.exp(-Math.pow(az / ridgeWidth, 2));
        z += rise * ridge * front;
        const side = Math.exp(-Math.pow((Math.abs(az) - ridgeWidth * 1.25) / (ridgeWidth * 0.42), 2));
        aoShadow += side * (1 - ridge) * 0.5 * clamp(nt * 1.4, 0, 1);
      }

      const alaL = faceGauss(az + 0.092, v - 0.008, 0.042, 0.03);
      const alaR = faceGauss(az - 0.092, v - 0.008, 0.042, 0.03);
      z += (alaL + alaR) * 0.04 * front;
      const nostrilL = faceGauss(az + 0.055, v - 0.02, 0.02, 0.014);
      const nostrilR = faceGauss(az - 0.055, v - 0.02, 0.02, 0.014);
      z -= (nostrilL + nostrilR) * 0.036 * front;
      aoShadow += (nostrilL + nostrilR) * 0.9;

      const philtrum = Math.exp(-Math.pow(az / 0.026, 2) - Math.pow((v - 0.055) / 0.032, 2));
      z -= philtrum * 0.022 * front;
      aoShadow += philtrum * 0.32;

      const cheek = faceGauss(Math.abs(az) - 0.4, v + 0.06, 0.18, 0.12);
      z += cheek * 0.045 * front;
      const hollow = faceGauss(Math.abs(az) - 0.3, v - 0.06, 0.12, 0.075);
      z -= hollow * 0.016 * front;
      aoShadow += hollow * 0.12;

      const fold = Math.exp(-Math.pow((Math.abs(az) - (0.1 + Math.max(0, v - 0.01) * 0.85)) / 0.028, 2)
        - Math.pow((v - 0.08) / 0.07, 2));
      z -= fold * 0.016 * front;
      aoShadow += fold * 0.34;

      const mouthWidth = Math.exp(-Math.pow(az / 0.24, 4));
      const cupid = faceGauss(az - 0.042, 0, 0.038, 1) + faceGauss(az + 0.042, 0, 0.038, 1);
      const upperEdge = 0.1 + Math.abs(az) * 0.038 - cupid * 0.012;
      const lowerEdge = 0.158 + Math.abs(az) * 0.028;
      const upperLip = Math.exp(-Math.pow((v - upperEdge) / 0.02, 2)) * mouthWidth;
      const lowerLip = Math.exp(-Math.pow((v - lowerEdge) / 0.026, 2)) * mouthWidth;
      const partLine = Math.exp(-Math.pow((v - (0.126 + Math.abs(az) * 0.02)) / 0.009, 2)) * mouthWidth;
      z += (upperLip * 0.05 + lowerLip * 0.064 - partLine * 0.034) * front;
      aoShadow += partLine * 0.5;
      aoShadow -= (upperLip * 0.12 + lowerLip * 0.16) * front;

      const mentolabial = faceGauss(az, v - 0.205, 0.11, 0.022);
      z -= mentolabial * 0.028 * front;
      aoShadow += mentolabial * 0.42;
      const chin = faceGauss(az, v - 0.285, 0.13, 0.065);
      z += chin * 0.055 * front;

      const jawEdge = Math.exp(-Math.pow((v - (0.14 + Math.abs(az) * 0.12)) / 0.028, 2)
        - Math.pow((Math.abs(az) - 0.42) / 0.22, 2));
      aoShadow -= jawEdge * 0.12;

      if (mouthOpen > 0.001 && v > 0.1 && v < 0.46) {
        const jawMask = Math.exp(-Math.pow(az / 0.32, 2))
          * clamp((v - 0.1) / 0.08, 0, 1)
          * clamp((0.46 - v) / 0.12, 0, 1);
        y += mouthOpen * 0.12 * jawMask;
        const cavity = Math.exp(-Math.pow(az / 0.11, 2) - Math.pow((v - 0.132) / 0.034, 2));
        z -= mouthOpen * 0.1 * cavity * front;
        aoShadow += mouthOpen * cavity * 0.95;
      }

      if (browExpr !== 0 && v > -0.48 && v < -0.32 && Math.abs(az) < 0.55) {
        const browMask = 1 - Math.abs(az) / 0.55;
        y += browExpr * browMask;
        z += browExpr * 0.35 * browMask * Math.exp(-Math.pow((v + 0.4) / 0.04, 2));
      }
    }

    if (v > 0.42 && v < 0.78 && front > 0.15) {
      const neckHollow = faceGauss(az, v - 0.55, 0.12, 0.07);
      z -= neckHollow * 0.03;
      aoShadow += neckHollow * 0.28;
      const clavicle = faceGauss(Math.abs(az) - 0.28, v - 0.7, 0.16, 0.04);
      z += clavicle * 0.02 * front;
    }

    return { x, y, z, aoShadow, cosA };
  }

  const faceU = new Float32Array(PARTICLE_COUNT);
  const faceV = new Float32Array(PARTICLE_COUNT);
  const faceLight = new Float32Array(PARTICLE_COUNT);

  function faceSurfaceLight(u, v, variation) {
    const eps = 0.012;
    const p0 = evalScannedFacePoint(u, v, 0, 0, 0);
    const pu = evalScannedFacePoint(u + eps, v, 0, 0, 0);
    const pv = evalScannedFacePoint(u, v + eps, 0, 0, 0);
    const ux = pu.x - p0.x, uy = pu.y - p0.y, uz = pu.z - p0.z;
    const vx = pv.x - p0.x, vy = pv.y - p0.y, vz = pv.z - p0.z;
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const normalLength = Math.hypot(nx, ny, nz) || 1;
    nx /= normalLength;
    ny /= normalLength;
    nz /= normalLength;
    if (nz < 0 && p0.cosA > 0) {
      nx = -nx;
      ny = -ny;
      nz = -nz;
    }

    const keyLight = Math.max(0, nx * -0.38 + ny * -0.48 + nz * 0.78);
    const fillLight = Math.max(0, nx * 0.48 + ny * -0.12 + nz * 0.5);
    const rimLight = Math.pow(1 - Math.max(0, nz), 1.7);
    const fade = v > 0.62 ? Math.max(0.04, 1 - (v - 0.62) / 0.34) : 1;
    return clamp((0.05 + keyLight * 0.72 + fillLight * 0.16 + rimLight * 0.62) * fade
      + variation * 0.07, 0.02, 1);
  }

  {
    let idx = 0;
    for (let row = 0; row < FACE_ROWS; row++) {
      const baseV = (row / (FACE_ROWS - 1)) * 2 - 1;
      for (let col = 0; col < FACE_COLS; col++) {
        const baseU = (col / (FACE_COLS - 1)) * 2 - 1;
        const u = clamp(baseU + (pRandA[idx] - 0.5) * (2 / (FACE_COLS - 1)) * 1.5, -1, 1);
        const v = clamp(baseV + (pRandB[idx] - 0.5) * (2 / (FACE_ROWS - 1)) * 1.5, -1, 1);
        faceU[idx] = u;
        faceV[idx] = v;
        faceLight[idx] = faceSurfaceLight(u, v, pRandC[idx] - 0.5);
        idx++;
      }
    }
    for (; idx < PARTICLE_COUNT; idx++) {
      const u = (pRandA[idx] * 2 - 1) * 0.96;
      const v = -0.98 + pRandB[idx] * 1.72;
      faceU[idx] = u;
      faceV[idx] = v;
      faceLight[idx] = faceSurfaceLight(u, v, pRandC[idx] - 0.5);
    }
  }

  // Depth buckets
  const DEPTH_BUCKETS = 28;
  const bucketLists = Array.from({ length: DEPTH_BUCKETS }, () => []);
  const projX = new Float32Array(PARTICLE_COUNT);
  const projY = new Float32Array(PARTICLE_COUNT);
  const projZ = new Float32Array(PARTICLE_COUNT);
  const projCrest = new Float32Array(PARTICLE_COUNT);
  const FACE_DENSE_COUNT = 2 * (FACE_ROWS - 1) * (FACE_COLS - 1);
  const denseFaceX = new Float32Array(FACE_DENSE_COUNT);
  const denseFaceY = new Float32Array(FACE_DENSE_COUNT);
  const denseFaceZ = new Float32Array(FACE_DENSE_COUNT);
  const denseFaceCrest = new Float32Array(FACE_DENSE_COUNT);
  const denseFaceU = new Float32Array(FACE_DENSE_COUNT);
  const denseFaceV = new Float32Array(FACE_DENSE_COUNT);
  const denseFaceRandA = new Float32Array(FACE_DENSE_COUNT);
  const denseFaceRandB = new Float32Array(FACE_DENSE_COUNT);

  {
    let seedA = 9371;
    let seedB = 5399;
    for (let i = 0; i < FACE_DENSE_COUNT; i++) {
      seedA = (seedA * 1664525 + 1013904223) >>> 0;
      seedB = (seedB * 1664525 + 1013904223) >>> 0;
      denseFaceRandA[i] = seedA / 4294967296;
      denseFaceRandB[i] = seedB / 4294967296;
    }
  }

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
    let faceGazeX = 0;
    let faceGazeY = 0;
    const facePose = {
      mouthOpen: 0,
      browExpr: 0,
      blink: 0,
      gazeX: 0,
      gazeY: 0,
      breath: 1,
      cosY: 1,
      sinY: 0,
      cosP: 1,
      sinP: 0,
      cosR: 1,
      sinR: 0,
      levitateY: 0,
    };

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

        x += (pRandA[i] - 0.5) * 0.0032;
        y += (pRandB[i] - 0.5) * 0.0025;
        z += (pRandC[i] - 0.5) * 0.0038;

        // Subtle animated brow expression
        if (v > -0.46 && v < -0.34 && Math.abs(u) < 0.48) {
          const bMask = 1 - Math.abs(u) / 0.48;
          y += browExpr * bMask * (isThinking ? 1 : -1);
          crest = clamp(crest + (isThinking ? 0.08 : 0.04) * bMask, 0, 1);
        }

        // Dynamic jaw & lower-lip speech articulation
        if (mouthOpen > 0.01 && v > 0.02 && v < 0.33 && Math.abs(u) < 0.34) {
          const mMask = Math.exp(-Math.pow(u / 0.22, 2)) * clamp((v - 0.02) / 0.14, 0, 1) * clamp((0.33 - v) / 0.18, 0, 1);
          y += mouthOpen * 0.068 * mMask;
          // Deepen inside mouth cavity when open
          if (v > 0.055 && v < 0.12 && Math.abs(u) < 0.15) {
            z -= mouthOpen * 0.045;
            crest *= (1 - mouthOpen * 0.55);
          }
        }

        // Gentle eye-lid blink shading on orbital patch
        if (blinkAmount > 0.05 && v > -0.36 && v < -0.27 && Math.abs(u) > 0.10 && Math.abs(u) < 0.32) {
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
        const cyEye = -0.31;
        const czEye = 0.422;

        let ex, ey, ez, eCrest;
        if (localK < 72) {
          // Almond-shaped eyelid rim
          const a = (localK / 72) * Math.PI * 2;
          const upperCurve = Math.sin(a) < 0 ? 0.022 * eyeOpen : 0.015 * eyeOpen;
          ex = cxEye + Math.cos(a) * 0.056;
          ey = cyEye + Math.sin(a) * upperCurve;
          ez = czEye + Math.cos(a) * 0.008;
          eCrest = Math.sin(a) < 0 ? 0.68 : 0.45;
        } else {
          const pIdx = localK - 72;
          const ang = pRandA[idx] * Math.PI * 2;
          const radius = Math.sqrt(pRandB[idx]);
          if (pIdx < 85) {
            const halfHeight = 0.019 * (0.62 + 0.38 * Math.abs(Math.cos(ang)));
            ex = cxEye + Math.cos(ang) * 0.047 * radius;
            ey = cyEye + Math.sin(ang) * halfHeight * radius * eyeOpen;
            ez = czEye + 0.004 + Math.sqrt(1 - radius * radius) * 0.004;
            eCrest = 0.78;
          } else if (pIdx < 120) {
            const irisRadius = radius * 0.017;
            ex = cxEye + gazeX * 0.018 + Math.cos(ang) * irisRadius;
            ey = cyEye + (gazeY * 0.014 + Math.sin(ang) * irisRadius) * eyeOpen;
            ez = czEye + 0.01 + Math.sqrt(1 - radius * radius) * 0.006;
            eCrest = 0.54;
          } else if (pIdx < 135) {
            const pupilRadius = radius * 0.006;
            ex = cxEye + gazeX * 0.018 + Math.cos(ang) * pupilRadius;
            ey = cyEye + (gazeY * 0.014 + Math.sin(ang) * pupilRadius) * eyeOpen;
            ez = czEye + 0.016;
            eCrest = 0.12;
          } else {
            ex = cxEye + gazeX * 0.018 - 0.004;
            ey = cyEye + (gazeY * 0.014 - 0.005) * eyeOpen;
            ez = czEye + 0.022;
            eCrest = 0.99;
          }
        }

        const [fx, fy, fz] = rotateHead(ex, ey, ez);
        tgtX[idx] = fx;
        tgtY[idx] = fy;
        tgtZ[idx] = fz;
        tgtCrest[idx] = eCrest;
      }

      // 3. Eyebrows frame the eyes and follow the brow ridge
      for (let k = 0; k < BROW_COUNT; k++) {
        const idx = BROW_START + k;
        const isRight = k >= BROW_COUNT / 2;
        const localK = k % (BROW_COUNT / 2);
        const t = (localK + pRandA[idx] * 0.32) / (BROW_COUNT / 2 - 1 + 0.32);
        const side = isRight ? 1 : -1;
        const azim = side * (0.16 + t * 0.31);
        const arch = Math.sin(t * Math.PI);
        const p = evalHumanHeadPoint(azim / 1.38, -0.39 - arch * 0.018);
        const [fx, fy, fz] = rotateHead(p.x, p.y, p.z + 0.012 + pRandC[idx] * 0.006);
        tgtX[idx] = fx;
        tgtY[idx] = fy;
        tgtZ[idx] = fz;
        tgtCrest[idx] = 0.38 + pRandC[idx] * 0.12;
      }

      // 4. Additional stochastic samples keep the scanned skin continuous.
      for (let idx = SURFACE_DETAIL_START; idx < PARTICLE_COUNT; idx++) {
        const u = (pRandA[idx] * 2 - 1) * 0.9;
        const v = -0.96 + pRandB[idx] * 1.52;
        faceU[idx] = u;
        faceV[idx] = v;
        const p = evalHumanHeadPoint(u, v);
        const [fx, fy, fz] = rotateHead(p.x, p.y, p.z + 0.008 + pRandC[idx] * 0.006);
        tgtX[idx] = fx;
        tgtY[idx] = fy;
        tgtZ[idx] = fz;
        tgtCrest[idx] = 0.38 + pRandC[idx] * 0.24;
      }

    }

    function computeScannedFaceTargets(t) {
      const isThinking = currentMode === 'thinking' || avatarExpression === 'thinking';
      const isSpeaking = currentMode === 'speaking' || avatarExpression === 'speaking' || smoothEnergy > 0.08;
      const isGreeting = reactionPulse > 0.1 || avatarExpression === 'greeting';
      faceGazeX = isThinking
        ? 0.28 + Math.sin(t * 0.8) * 0.06
        : pointerActive ? smoothPtrX * 0.35 : Math.sin(t * 0.5) * 0.12;
      faceGazeY = isThinking
        ? -0.2 + Math.cos(t * 0.65) * 0.05
        : pointerActive ? smoothPtrY * 0.24 : Math.sin(t * 0.4) * 0.06;

      const headYaw = (pointerActive ? smoothPtrX * 0.24 : Math.sin(t * 0.28) * 0.04) + (isThinking ? -0.08 : 0);
      const headPitch = (pointerActive ? smoothPtrY * 0.16 : Math.sin(t * 0.5) * 0.035)
        + (isSpeaking ? Math.sin(t * 4.5) * smoothEnergy * 0.07 : 0)
        + (isThinking ? -0.07 : 0)
        + (reactionPulse > 0 ? Math.sin(reactionPulse * Math.PI) * 0.1 : 0);
      const headRoll = isThinking ? 0.07 : Math.sin(t * 0.35) * 0.02;
      const cosY = Math.cos(headYaw), sinY = Math.sin(headYaw);
      const cosP = Math.cos(headPitch), sinP = Math.sin(headPitch);
      const cosR = Math.cos(headRoll), sinR = Math.sin(headRoll);
      const levitateY = Math.sin(t * 1.15) * 0.018;
      const breath = 1 + Math.sin(t * 1.05) * 0.012;
      const mouthOpen = isSpeaking
        ? clamp(smoothEnergy * 0.78 * (0.62 + 0.38 * Math.sin(t * 16)), 0.02, 0.85)
        : isGreeting ? 0.08 : 0;
      const browExpr = isThinking ? -0.018 : isGreeting ? 0.018 : 0;
      facePose.mouthOpen = mouthOpen;
      facePose.browExpr = browExpr;
      facePose.blink = blinkAmount;
      facePose.gazeX = faceGazeX;
      facePose.gazeY = faceGazeY;
      facePose.breath = breath;
      facePose.cosY = cosY;
      facePose.sinY = sinY;
      facePose.cosP = cosP;
      facePose.sinP = sinP;
      facePose.cosR = cosR;
      facePose.sinR = sinR;
      facePose.levitateY = levitateY;

      for (let i = 0; i < PARTICLE_COUNT; i++) {
        const u = faceU[i];
        const v = faceV[i];
        const point = evalScannedFacePoint(u, v, mouthOpen, browExpr, blinkAmount, faceGazeX, faceGazeY);
        let x = point.x * breath;
        let y = point.y * breath;
        let z = point.z * breath;
        z += Math.sin(t * 1.7 + pRandB[i] * 36) * 0.0022;
        const fringe = Math.max(0, (Math.abs(u) - 0.86) / 0.16, (v - 0.58) / 0.34);
        if (fringe > 0 && pRandC[i] > 0.38) {
          const drift = fringe * (0.025 + pRandA[i] * 0.055) * (0.6 + 0.4 * Math.sin(t * 0.85 + pRandA[i] * 14));
          x += (x >= 0 ? 1 : -1) * drift;
          y += (pRandB[i] - 0.35) * drift * 1.25;
        }
        const rx = x * cosR - y * sinR;
        const ry = x * sinR + y * cosR;
        const py = ry * cosP - z * sinP;
        const pz = ry * sinP + z * cosP;
        tgtX[i] = rx * cosY + pz * sinY;
        tgtY[i] = py + levitateY;
        tgtZ[i] = -rx * sinY + pz * cosY;

        let crest = faceLight[i] - point.aoShadow * 0.72;
        if (fringe > 0) crest *= 1 - fringe * 0.7;
        if (reactionPulse > 0.05) {
          const ring = Math.abs(Math.hypot(point.x, point.y + 0.15) - (1 - reactionPulse) * 1.1);
          if (ring < 0.14) crest += (0.14 - ring) * 2 * reactionPulse;
        }
        tgtCrest[i] = clamp(crest, 0, 1);
      }
    }

    function projectFacePoint(x, y, z, cx, cy, R) {
      const sx = x * facePose.breath;
      const sy = y * facePose.breath;
      const sz = z * facePose.breath;
      const rx = sx * facePose.cosR - sy * facePose.sinR;
      const ry = sx * facePose.sinR + sy * facePose.cosR;
      const py = ry * facePose.cosP - sz * facePose.sinP;
      const pz = ry * facePose.sinP + sz * facePose.cosP;
      const wx = rx * facePose.cosY + pz * facePose.sinY;
      const wy = py + facePose.levitateY;
      const wz = -rx * facePose.sinY + pz * facePose.cosY;
      const perspective = 2.65 / (2.65 - wz * 0.72);
      return [cx + wx * R * perspective, cy + wy * R * perspective, wz];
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

    function populateDenseFacePoints(cx, cy, R) {
      for (let point = 0; point < FACE_DENSE_COUNT; point++) {
        const u = denseFaceRandA[point] * 1.8 - 0.9;
        const v = -0.96 + denseFaceRandB[point] * 1.72;
        denseFaceU[point] = u;
        denseFaceV[point] = v;
        const surf = evalScannedFacePoint(
          u, v, facePose.mouthOpen, facePose.browExpr, facePose.blink, facePose.gazeX, facePose.gazeY,
        );
        const projected = projectFacePoint(surf.x, surf.y, surf.z, cx, cy, R);
        denseFaceX[point] = projected[0];
        denseFaceY[point] = projected[1];
        denseFaceZ[point] = projected[2];
        const sampleRow = clamp(Math.round((v + 1) * 0.5 * (FACE_ROWS - 1)), 0, FACE_ROWS - 1);
        const sampleCol = clamp(Math.round((u + 1) * 0.5 * (FACE_COLS - 1)), 0, FACE_COLS - 1);
        const baked = faceLight[sampleRow * FACE_COLS + sampleCol];
        denseFaceCrest[point] = clamp(baked - surf.aoShadow * 0.72, 0, 1);
      }
    }

    function drawFaceFeaturePoints(cx, cy, R, dpr) {
      function drawPoint(az, v, color, radius, alpha) {
        const point = evalScannedFacePoint(
          az / 1.2, v, facePose.mouthOpen, facePose.browExpr, facePose.blink, facePose.gazeX, facePose.gazeY,
        );
        const projected = projectFacePoint(point.x, point.y, point.z, cx, cy, R);
        if (projected[2] < -0.12) return;
        ctx.fillStyle = `rgba(${color[0]}, ${color[1]}, ${color[2]}, ${alpha})`;
        ctx.beginPath();
        ctx.arc(projected[0], projected[1], radius * dpr, 0, Math.PI * 2);
        ctx.fill();
      }

      for (const side of [-1, 1]) {
        const centerAz = side * 0.3;
        for (let i = 0; i <= 30; i++) {
          const t = i / 30;
          const az = centerAz + (t * 2 - 1) * 0.12 + Math.sin(i * 17.3 + side) * 0.002;
          const arch = Math.sin(t * Math.PI);
          const jitter = Math.sin(i * 8.7 + side) * 0.003;
          drawPoint(az, -0.275 - arch * 0.035 + jitter, [169, 205, 246], 0.55, 0.5);
          drawPoint(az, -0.275 + arch * 0.029 - jitter, [122, 155, 214], 0.48, 0.4);
        }

        const irisAz = centerAz + faceGazeX * 0.032;
        const irisV = -0.275 + faceGazeY * 0.018;
        for (let i = 0; i < 16; i++) {
          const angle = (i / 16) * Math.PI * 2;
          drawPoint(irisAz + Math.cos(angle) * 0.028, irisV + Math.sin(angle) * 0.026, [62, 177, 255], 0.55, 0.58);
        }
        for (let i = 0; i < 5; i++) {
          const angle = (i / 5) * Math.PI * 2;
          drawPoint(irisAz + Math.cos(angle) * 0.011, irisV + Math.sin(angle) * 0.012, [9, 15, 36], 0.5, 0.72);
        }
        drawPoint(irisAz - 0.009, irisV - 0.008, [235, 248, 255], 0.65, 0.78);

        for (let i = 0; i <= 24; i++) {
          const t = i / 24;
          const az = side * (0.16 + t * 0.3);
          const arch = Math.sin(t * Math.PI);
          drawPoint(az, -0.36 - arch * 0.02, [118, 135, 181], 0.48, 0.32);
        }
      }

      for (let i = 0; i <= 28; i++) {
        const t = i / 28;
        const v = -0.32 + t * 0.29;
        const spread = Math.sin(t * Math.PI) * 0.035;
        const az = Math.sin(i * 12.71) * spread;
        drawPoint(az, v, [177, 200, 247], 0.6, 0.52);
      }

      for (const side of [-1, 1]) {
        drawPoint(side * 0.055, -0.022, [35, 44, 84], 0.5, 0.62);
        drawPoint(side * 0.047, -0.018, [48, 59, 104], 0.42, 0.5);
      }

      for (let i = 0; i <= 34; i++) {
        const az = (i / 34 * 2 - 1) * 0.22 + Math.sin(i * 5.3) * 0.002;
        const cupid = Math.exp(-Math.pow(az / 0.055, 2)) * 0.008;
        const jitter = Math.sin(i * 7.61) * 0.006;
        const upper = 0.1 + Math.abs(az) * 0.038 - cupid + jitter;
        const lower = 0.158 + Math.abs(az) * 0.028 + facePose.mouthOpen * 0.055 - jitter;
        const line = 0.126 + Math.abs(az) * 0.02;
        drawPoint(az, upper, [222, 164, 220], 0.6, 0.58);
        drawPoint(az, lower, [209, 146, 211], 0.62, 0.6);
        drawPoint(az, line, [38, 22, 64], 0.48, 0.44);
      }
    }

    function renderParticleMorphFrame(w, h, dpr, dt) {
      const cx = w / 2;
      const cy = h / 2;
      const scaleFactor = visualMode === 'walker' ? 0.36 : visualMode === 'face' ? 0.48 : 0.31;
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

      if (visualMode !== 'face') {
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
      }

      if (visualMode === 'face') {
        computeScannedFaceTargets(time);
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

      const denseFaceFade = visualMode === 'face'
        ? morphAnim.active ? clamp((p - 0.72) / 0.28, 0, 1) : 1
        : 0;
      if (denseFaceFade > 0) {
        populateDenseFacePoints(cx, cy, R);
        for (let i = 0; i < FACE_DENSE_COUNT; i++) {
          const normZ = clamp((denseFaceZ[i] + 1.35) / 2.7, 0, 0.999);
          const bucket = Math.floor(normZ * DEPTH_BUCKETS);
          bucketLists[bucket].push(-i - 1);
        }
      }

      for (let b = 0; b < DEPTH_BUCKETS; b++) {
        const list = bucketLists[b];
        if (!list.length) continue;
        const depthNorm = b / (DEPTH_BUCKETS - 1);
        const baseAlpha = 0.12 + depthNorm * 0.86;

        for (let k = 0; k < list.length; k++) {
          const i = list[k];
          const isDenseFacePoint = i < 0;
          const denseIndex = isDenseFacePoint ? -i - 1 : 0;
          const crest = isDenseFacePoint ? denseFaceCrest[denseIndex] : projCrest[i];
          const pointX = isDenseFacePoint ? denseFaceX[denseIndex] : projX[i];
          const pointY = isDenseFacePoint ? denseFaceY[denseIndex] : projY[i];
          let [r, g, bl] = paletteSample(crest, coolBlend);
          let alpha = Math.min(1, baseAlpha * (0.42 + crest * 0.68));
          let dotRadius = (0.58 + depthNorm * 0.72 + crest * 0.48) * dpr;
          if (visualMode === 'face') {
            const u = isDenseFacePoint ? denseFaceU[denseIndex] : faceU[i];
            const v = isDenseFacePoint ? denseFaceV[denseIndex] : faceV[i];
            const grain = isDenseFacePoint
              ? ((denseIndex * 47 + 13) % 1000) / 1000
              : pRandA[i];
            const light = clamp(crest, 0, 1);
            const fringe = Math.max(0, (Math.abs(u) - 0.84) / 0.2, (v - 0.56) / 0.36);
            const low = coolBlend > 0.6 ? [19, 31, 62] : [30, 24, 59];
            const mid = coolBlend > 0.6 ? [80, 153, 226] : [137, 100, 205];
            const high = coolBlend > 0.6 ? [222, 243, 255] : [255, 229, 252];
            const lit = clamp((light - 0.02) / 0.62, 0, 1);
            const sparkle = clamp((light - 0.72) / 0.28, 0, 1);
            r = lerp(lerp(low[0], mid[0], lit), high[0], sparkle);
            g = lerp(lerp(low[1], mid[1], lit), high[1], sparkle);
            bl = lerp(lerp(low[2], mid[2], lit), high[2], sparkle);

            const az = u * 1.2;
            const eyeCenter = az < 0 ? -0.3 : 0.3;
            const eyeDx = az - eyeCenter - faceGazeX * 0.025;
            const eyeDy = v + 0.275 - faceGazeY * 0.018;
            const eyeMask = Math.exp(-Math.pow((az - eyeCenter) / 0.12, 4) - Math.pow((v + 0.275) / 0.046, 2));
            const irisMask = Math.exp(-Math.pow(eyeDx / 0.034, 2) - Math.pow(eyeDy / 0.03, 2));
            const pupilMask = Math.exp(-Math.pow(eyeDx / 0.014, 2) - Math.pow(eyeDy / 0.018, 2));
            const eyeLight = Math.exp(-Math.pow((eyeDx + 0.012) / 0.007, 2) - Math.pow((eyeDy + 0.01) / 0.007, 2));
            const eyeRim = Math.exp(-Math.pow((Math.abs(eyeDy) - 0.043) / 0.009, 2) - Math.pow(eyeDx / 0.135, 4));
            const noseBridge = Math.exp(-Math.pow(az / 0.055, 2) - Math.pow((v + 0.15) / 0.19, 2));
            const nostrils = Math.max(
              faceGauss(az + 0.055, v + 0.02, 0.024, 0.014),
              faceGauss(az - 0.055, v + 0.02, 0.024, 0.014),
            );
            const lipMask = faceGauss(az, v - 0.135, 0.22, 0.05);
            const mouthLine = faceGauss(az, v - 0.128, 0.19, 0.009);
            const sclera = eyeMask * (1 - irisMask * 0.8);
            r = lerp(r, 228, sclera);
            g = lerp(g, 239, sclera);
            bl = lerp(bl, 255, sclera);
            r = lerp(r, 38, irisMask * 0.9);
            g = lerp(g, 147, irisMask * 0.9);
            bl = lerp(bl, 246, irisMask * 0.9);
            r = lerp(r, 7, pupilMask * 0.96);
            g = lerp(g, 12, pupilMask * 0.96);
            bl = lerp(bl, 30, pupilMask * 0.96);
            r = lerp(r, 24, eyeRim * 0.78);
            g = lerp(g, 34, eyeRim * 0.78);
            bl = lerp(bl, 70, eyeRim * 0.78);
            r = lerp(r, 255, eyeLight * 0.95);
            g = lerp(g, 255, eyeLight * 0.95);
            bl = lerp(bl, 255, eyeLight * 0.95);
            r = lerp(r, 202, noseBridge * 0.55);
            g = lerp(g, 223, noseBridge * 0.55);
            bl = lerp(bl, 255, noseBridge * 0.55);
            r = lerp(r, 12, nostrils * 0.88);
            g = lerp(g, 13, nostrils * 0.88);
            bl = lerp(bl, 30, nostrils * 0.88);
            r = lerp(r, 225, lipMask * 0.7);
            g = lerp(g, 151, lipMask * 0.7);
            bl = lerp(bl, 220, lipMask * 0.7);
            r = lerp(r, 16, mouthLine * 0.72);
            g = lerp(g, 12, mouthLine * 0.72);
            bl = lerp(bl, 34, mouthLine * 0.72);

            r = Math.round(r);
            g = Math.round(g);
            bl = Math.round(bl);
            alpha = (0.16 + light * 0.84) * (0.3 + depthNorm * 0.7) * (1 - clamp(fringe, 0, 0.94));
            alpha = Math.max(alpha, eyeMask * 0.97, irisMask * 0.95, noseBridge * 0.9, nostrils * 0.9, lipMask * 0.92);
            if (alpha < 0.04) continue;
            dotRadius = (0.2 + grain * grain * 0.86) * (0.6 + light * 0.55) * dpr;
            dotRadius = Math.max(dotRadius, eyeMask * 1.05 * dpr, irisMask * 0.7 * dpr, lipMask * 0.72 * dpr);
            if (light > 0.84) {
              ctx.fillStyle = `rgba(${r}, ${g}, ${bl}, ${(alpha * 0.09).toFixed(3)})`;
              ctx.beginPath();
              ctx.arc(pointX, pointY, dotRadius * 2, 0, Math.PI * 2);
              ctx.fill();
            }
          }

          if (isDenseFacePoint) alpha *= denseFaceFade;
          ctx.fillStyle = `rgba(${r}, ${g}, ${bl}, ${alpha.toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(pointX, pointY, dotRadius, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      if (visualMode === 'face' && denseFaceFade > 0.98) {
        drawFaceFeaturePoints(cx, cy, R, dpr);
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
