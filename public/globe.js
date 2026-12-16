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

  // ---------------- Photorealistic 3D Volumetric Particle Face Sculpture ----------------
  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function clamp(v, min, max) {
    return v < min ? min : v > max ? max : v;
  }

  function easeInOutCubic(t) {
    return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  }

  // Smooth continuous anatomical head envelope (+Y down, +Z toward camera, +X viewer's right)
  function smoothAbs(x, k = 0.08) {
    return Math.sqrt(x * x + k * k) - k;
  }

  function evalBaseHeadEnvelope(u, v) {
    // Tapered sculptural portrait mask: wide temples/cheekbones narrowing smoothly toward the chin
    const az = u * 1.24;
    const sinA = Math.sin(az);
    const cosA = Math.cos(az);

    const t = clamp((v + 1.0) / 1.62, 0, 1); // 0 crown -> 1 chin tip
    let rx, rz, y;
    if (v <= 0.62) {
      const crownCap = Math.sqrt(Math.max(0.015, 1 - Math.pow(clamp((-v - 0.14) / 0.86, 0, 1), 2.1)));
      // Smooth jaw taper from mid-cheek (v = -0.10) down to defined chin (v = +0.62)
      const jawT = clamp((v + 0.10) / 0.72, 0, 1);
      const jawCurve = 1 - 0.56 * Math.pow(jawT, 1.55);
      const chinRound = Math.sqrt(Math.max(0.03, 1 - Math.pow(clamp((v - 0.42) / 0.21, 0, 1), 2.0) * 0.72));
      rx = 0.56 * crownCap * jawCurve * chinRound;
      rz = 0.51 * crownCap * (1 - 0.34 * Math.pow(jawT, 1.65)) * chinRound;
      y = -0.82 + t * 1.38;
    } else {
      // Wide dissolving particle scatter falling below the chin (no sharp pinch!)
      const nt = (v - 0.62) / 0.38;
      rx = lerp(0.24, 0.42, nt);
      rz = lerp(0.26, 0.10, nt);
      y = 0.56 + nt * 0.36;
    }

    const front = Math.max(0, cosA);
    const x = sinA * rx;
    const z = (cosA >= 0 ? Math.pow(cosA, 0.58) : -Math.pow(-cosA, 1.1)) * rz;
    return { az, sinA, cosA, front, x, y, z };
  }

  function faceGauss(dx, dy, sx, sy) {
    const ex = dx / sx;
    const ey = dy / sy;
    return Math.exp(-(ex * ex + ey * ey));
  }

  function sculptHumanEye(az, v, centerAz, gazeX, gazeY, blinkAmount) {
    const dx = az - centerAz;
    const dy = v + 0.175;
    const socket = faceGauss(dx + Math.sign(centerAz) * 0.014, dy + 0.022, 0.18, 0.11);
    const tearTrough = faceGauss(dx - Math.sign(centerAz) * 0.01, dy - 0.072, 0.135, 0.032);
    const lidOpen = Math.max(0.08, 1 - blinkAmount * 0.92);

    // Expressive rounded eyeball and crisp arched almond eyelids (wider open aperture like portrait)
    const archCurve = 0.026 * Math.exp(-Math.pow(dx / 0.095, 2));
    const eyeball = faceGauss(dx, dy, 0.115, 0.068);
    const upperLidArc = dy + 0.018 + archCurve * 0.60 - blinkAmount * 0.022;
    const upperLidDome = Math.exp(-Math.pow(dx / 0.122, 4) - Math.pow(upperLidArc / 0.020, 2));
    const creaseArc = dy + 0.042 + archCurve * 0.55;
    const upperCrease = Math.exp(-Math.pow(dx / 0.122, 4) - Math.pow(creaseArc / 0.011, 2));
    const lowerLidArc = dy - 0.032 - archCurve * 0.25;
    const lowerLidDome = Math.exp(-Math.pow(dx / 0.112, 4) - Math.pow(lowerLidArc / 0.017, 2));
    const lashLine = Math.exp(-Math.pow(dx / 0.110, 4) - Math.pow((dy + 0.008 + archCurve * 0.4 - blinkAmount * 0.015) / (0.012 * lidOpen + 0.004), 2));

    const pdx = dx - gazeX * 0.024;
    const pdy = dy - gazeY * 0.014;
    const irisRecess = faceGauss(pdx, pdy, 0.036, 0.028) * lidOpen;
    const glint = faceGauss(pdx - 0.012, pdy + 0.010, 0.012, 0.010) * lidOpen;

    return {
      z: -socket * 0.066 - tearTrough * 0.009 + eyeball * 0.052 + upperLidDome * 0.024 + lowerLidDome * 0.016 - lashLine * 0.012,
      ao: socket * 0.26 + upperCrease * 0.24 + lashLine * 0.20 + tearTrough * 0.09 + irisRecess * 0.14 - glint * 0.16,
    };
  }

  function evalSculptedHumanFace(u, v, mouthOpen = 0, browExpr = 0, blinkAmount = 0, gazeX = 0, gazeY = 0) {
    const base = evalBaseHeadEnvelope(u, v);
    const { az, cosA, front } = base;
    let { x, y, z } = base;
    let aoShadow = 0;

    // Soft side ear silhouettes & concha shadow
    const absAz = smoothAbs(az, 0.11);
    const ear = faceGauss(absAz - 1.14, v + 0.01, 0.13, 0.16);
    x += Math.sin(az) * ear * 0.058;
    z += ear * 0.012 * Math.max(front, 0.15);
    const concha = faceGauss(absAz - 1.12, v + 0.01, 0.050, 0.075);
    z -= concha * 0.028;
    aoShadow += concha * 0.32;

    if (front > 0.02 && v > -0.92 && v < 0.65) {
      // Smooth wide forehead (gentle shading curve up into crown, no horizontal bar!)
      const forehead = faceGauss(az, v + 0.44, 0.56, 0.28);
      z += forehead * 0.032 * front;
      const temporal = faceGauss(absAz - 0.64, v + 0.28, 0.20, 0.18);
      z -= temporal * 0.032 * front;
      aoShadow += temporal * 0.14;

      // Natural thick arched brows curving softly from glabella over outer socket
      const browArchCurve = -0.026 * Math.exp(-Math.pow((absAz - 0.28) / 0.18, 2));
      const browY = -0.300 + browArchCurve + browExpr * 0.45;
      const browOuterTaper = Math.exp(-Math.pow((absAz - 0.29) / 0.20, 2));
      const browRidge = Math.exp(-Math.pow((v - browY) / 0.058, 2)) * browOuterTaper;
      z += browRidge * 0.044 * front;
      const browTone = Math.exp(-Math.pow((v - browY + 0.002) / 0.032, 2)) * Math.exp(-Math.pow((absAz - 0.28) / 0.21, 2));
      aoShadow += browTone * 0.24;

      const glabella = faceGauss(az, v + 0.275, 0.10, 0.055);
      z -= glabella * 0.010 * front;

      // Left & right eye sockets + volumetric eyelids
      const eyeL = sculptHumanEye(az, v, -0.285, gazeX, gazeY, blinkAmount);
      const eyeR = sculptHumanEye(az, v, 0.285, gazeX, gazeY, blinkAmount);
      z += (eyeL.z + eyeR.z) * front;
      aoShadow += (eyeL.ao + eyeR.ao) * front;

      // Wide naturally-blended nasal dorsum, rounded bulbous tip & soft nostrils
      if (v > -0.29 && v < 0.09) {
        const nt = clamp((v + 0.29) / 0.34, 0, 1);
        const radixDip = faceGauss(az, v + 0.22, 0.12, 0.055);
        const rise = 0.018 + 0.122 * Math.sin(clamp(nt / 0.88, 0, 1) * Math.PI * 0.5);
        const bridgeW = 0.088 + nt * 0.052;
        const ridge = Math.exp(-Math.pow(az / bridgeW, 2));
        const tipFade = clamp((0.09 - v) / 0.055, 0, 1);
        const tipBulb = faceGauss(az, v - 0.020, 0.112, 0.060);
        z += ((rise * ridge - radixDip * 0.012) * tipFade + tipBulb * 0.072) * front;
      }

      const alaL = faceGauss(az + 0.102, v - 0.042, 0.058, 0.036);
      const alaR = faceGauss(az - 0.102, v - 0.042, 0.058, 0.036);
      z += (alaL + alaR) * 0.050 * front;

      const nostrilL = faceGauss(az + 0.056, v - 0.068, 0.025, 0.016);
      const nostrilR = faceGauss(az - 0.056, v - 0.068, 0.025, 0.016);
      z -= (nostrilL + nostrilR) * 0.036 * front;
      aoShadow += (nostrilL + nostrilR) * 0.68;

      const underNose = faceGauss(az, v - 0.088, 0.106, 0.026);
      z -= underNose * 0.024 * front;
      aoShadow += underNose * 0.30;

      // Wide ultra-soft philtrum transition (zero sharp crease)
      const philtrum = Math.exp(-Math.pow(az / 0.044, 2) - Math.pow((v - 0.116) / 0.036, 2));
      z -= philtrum * 0.008 * front;

      // Smooth full cheekbones & natural cheeks
      const cheek = faceGauss(absAz - 0.42, v + 0.01, 0.23, 0.16);
      z += cheek * 0.060 * front;
      const subCheek = faceGauss(absAz - 0.37, v - 0.14, 0.17, 0.11);
      z -= subCheek * 0.010 * front;

      // Plump sculptural lips matching reference portrait
      const mouthWidth = Math.exp(-Math.pow(az / 0.285, 4));
      const cupidDip = faceGauss(az, 0, 0.034, 1) * 0.010;
      const cupidPeak = (faceGauss(az - 0.054, 0, 0.042, 1) + faceGauss(az + 0.054, 0, 0.042, 1)) * 0.013;
      const upperCenter = 0.158 + absAz * 0.038 + cupidDip - cupidPeak;
      const lowerCenter = 0.244 + absAz * 0.026 + mouthOpen * 0.072;
      const seamCenter = 0.202 + absAz * 0.022 + mouthOpen * 0.034;

      const upperLip = Math.exp(-Math.pow((v - upperCenter) / 0.036, 2)) * mouthWidth;
      const upperTubercle = faceGauss(az, v - 0.178, 0.052, 0.024);
      const lowerLip = Math.exp(-Math.pow((v - lowerCenter) / 0.046, 2)) * mouthWidth;
      const lipSeam = Math.exp(-Math.pow((v - seamCenter) / (0.012 + mouthOpen * 0.022), 2)) * mouthWidth;
      const mouthCorners = faceGauss(absAz - 0.275, v - 0.208, 0.034, 0.022);

      z += (upperLip * 0.076 + upperTubercle * 0.018 + lowerLip * 0.098 - lipSeam * (0.050 + mouthOpen * 0.068)) * front;
      aoShadow += lipSeam * (0.58 + mouthOpen * 0.42) + mouthCorners * 0.26;

      // Soft mentolabial hollow & rounded chin pad
      const mentolabial = faceGauss(az, v - (0.326 + mouthOpen * 0.058), 0.16, 0.034);
      z -= mentolabial * 0.030 * front;
      aoShadow += mentolabial * 0.24;

      const chin = faceGauss(az, v - (0.438 + mouthOpen * 0.058), 0.185, 0.090);
      z += chin * 0.056 * front;

      if (mouthOpen > 0.001 && v > 0.14 && v < 0.56) {
        const jawMask = Math.exp(-Math.pow(az / 0.32, 2))
          * clamp((v - 0.14) / 0.08, 0, 1)
          * clamp((0.56 - v) / 0.12, 0, 1);
        y += mouthOpen * 0.090 * jawMask;
      }

      if (browExpr !== 0 && v > -0.44 && v < -0.24 && absAz < 0.56) {
        const browMask = 1 - absAz / 0.56;
        y += browExpr * browMask;
      }
    }

    // Soft under-chin shadow
    if (v > 0.48 && front > 0.1) {
      const underChin = faceGauss(az, v - 0.58, 0.28, 0.085);
      z -= underChin * 0.028;
      aoShadow += underChin * 0.32;
    }

    return { x, y, z, aoShadow, cosA };
  }

  function evalSculptedNormal(u, v) {
    const eps = 0.015;
    const p0 = evalSculptedHumanFace(u, v, 0, 0, 0, 0, 0);
    const pu = evalSculptedHumanFace(u + eps, v, 0, 0, 0, 0, 0);
    const pv = evalSculptedHumanFace(u, v + eps, 0, 0, 0, 0, 0);
    const ux = pu.x - p0.x, uy = pu.y - p0.y, uz = pu.z - p0.z;
    const vx = pv.x - p0.x, vy = pv.y - p0.y, vz = pv.z - p0.z;
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len;
    ny /= len;
    nz /= len;
    if (nz < 0 && p0.cosA > 0.08) {
      nx = -nx;
      ny = -ny;
      nz = -nz;
    }
    return { p0, nx, ny, nz };
  }

  // 110,000 fine sand stipple points for rich granular texture + gradual perimeter mist
  const FACE_CLOUD_COUNT = 110000;
  const fcBaseX = new Float32Array(FACE_CLOUD_COUNT);
  const fcBaseY = new Float32Array(FACE_CLOUD_COUNT);
  const fcBaseZ = new Float32Array(FACE_CLOUD_COUNT);
  const fcNormX = new Float32Array(FACE_CLOUD_COUNT);
  const fcNormY = new Float32Array(FACE_CLOUD_COUNT);
  const fcNormZ = new Float32Array(FACE_CLOUD_COUNT);
  const fcU = new Float32Array(FACE_CLOUD_COUNT);
  const fcV = new Float32Array(FACE_CLOUD_COUNT);
  const fcAO = new Float32Array(FACE_CLOUD_COUNT);
  const fcMist = new Float32Array(FACE_CLOUD_COUNT);
  const fcJitter = new Float32Array(FACE_CLOUD_COUNT);
  const fcSeed = new Float32Array(FACE_CLOUD_COUNT);
  const fcDynamicMouth = new Uint8Array(FACE_CLOUD_COUNT);
  const fcDynamicEye = new Uint8Array(FACE_CLOUD_COUNT);

  {
    let seed = 48271;
    const nextR = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    for (let i = 0; i < FACE_CLOUD_COUNT; i++) {
      let u = nextR() * 2 - 1;
      let v = nextR() * 2 - 1;
      if (i < FACE_CLOUD_COUNT * 0.65) {
        u = ((nextR() + nextR()) * 0.5 * 2 - 1) * 0.98;
        v = -0.92 + ((nextR() + nextR()) * 0.5) * 1.72;
      }

      const { p0, nx, ny, nz } = evalSculptedNormal(u, v);
      // Smooth continuous oval mist around the head perimeter (upper crown, outer sides, sparse falling dust under chin)
      const domeRadial = Math.hypot(p0.x / 0.53, (p0.y + 0.12) / 0.72);
      const topMist = v < -0.58 ? clamp((-0.58 - v) / 0.36, 0, 1) : 0;
      const sideMist = Math.abs(u) > 0.76 ? clamp((Math.abs(u) - 0.76) / 0.24, 0, 1) : 0;
      const bottomMist = v > 0.58 ? clamp((v - 0.58) / 0.26, 0, 1) : 0;
      const mist = clamp(Math.max(topMist, sideMist * 0.92, bottomMist, Math.max(0, domeRadial - 0.90) * 1.25), 0, 1);

      const jA = nextR();
      const jB = nextR();
      const jC = nextR();
      const mistBias = Math.pow(jA, 1.35);
      const dirAngle = jB * Math.PI * 2;
      const radialOut = mist * mistBias * 0.15;
      const spreadX = Math.sin(u * 1.3) * radialOut + Math.cos(dirAngle) * radialOut * 0.55 + (jB - 0.5) * 0.006;
      const spreadY = (bottomMist * 0.16 - topMist * 0.11) * mistBias + Math.sin(dirAngle) * radialOut * 0.5 + (jC - 0.5) * 0.006;
      const spreadZ = (jA - 0.5) * (0.005 + mist * 0.06);

      fcU[i] = u;
      fcV[i] = v;
      fcBaseX[i] = p0.x + spreadX;
      fcBaseY[i] = p0.y + spreadY;
      fcBaseZ[i] = p0.z + spreadZ;
      fcNormX[i] = nx;
      fcNormY[i] = ny;
      fcNormZ[i] = nz;
      // Smoothly attenuate forehead light near upper crown so hairline dissolves gradually like the reference
      const crownFadeAO = v < -0.56 ? clamp((-0.56 - v) / 0.36, 0, 1) * 0.28 : 0;
      fcAO[i] = clamp(p0.aoShadow + crownFadeAO, 0, 0.92);
      fcMist[i] = mist;
      fcJitter[i] = jB;
      fcSeed[i] = jC;

      fcDynamicMouth[i] = (v > 0.14 && v < 0.56 && Math.abs(u) < 0.36) ? 1 : 0;
      fcDynamicEye[i] = (v > -0.30 && v < -0.08 && Math.abs(u) > 0.09 && Math.abs(u) < 0.36) ? 1 : 0;
    }
  }

  // Bind 6,144 morph base points evenly across face cloud indices for seamless abstract <-> face transitions
  const faceU = new Float32Array(PARTICLE_COUNT);
  const faceV = new Float32Array(PARTICLE_COUNT);
  const faceMorphIdx = new Uint32Array(PARTICLE_COUNT);
  for (let i = 0; i < PARTICLE_COUNT; i++) {
    const mapped = Math.min(FACE_CLOUD_COUNT - 1, Math.floor((i / PARTICLE_COUNT) * FACE_CLOUD_COUNT));
    faceMorphIdx[i] = mapped;
    faceU[i] = fcU[mapped];
    faceV[i] = fcV[mapped];
  }

  // Depth buckets for abstract, walker & morph passes
  const DEPTH_BUCKETS = 28;
  const bucketLists = Array.from({ length: DEPTH_BUCKETS }, () => []);
  const projX = new Float32Array(PARTICLE_COUNT);
  const projY = new Float32Array(PARTICLE_COUNT);
  const projZ = new Float32Array(PARTICLE_COUNT);
  const projCrest = new Float32Array(PARTICLE_COUNT);

  const IS_LITTLE_ENDIAN = (() => {
    const buf = new ArrayBuffer(4);
    new Uint32Array(buf)[0] = 0x0a0b0c0d;
    return new Uint8Array(buf)[0] === 0x0d;
  })();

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

    // Normalized studio key light from upper-right-front + left fill + half-vector for micro sheen
    const KEY_LEN = Math.hypot(0.56, -0.44, 0.70);
    const KEY_X = 0.56 / KEY_LEN, KEY_Y = -0.44 / KEY_LEN, KEY_Z = 0.70 / KEY_LEN;
    const FILL_LEN = Math.hypot(-0.58, 0.14, 0.44);
    const FILL_X = -0.58 / FILL_LEN, FILL_Y = 0.14 / FILL_LEN, FILL_Z = 0.44 / FILL_LEN;
    const HALF_LEN = Math.hypot(KEY_X, KEY_Y, KEY_Z + 1);
    const HALF_X = KEY_X / HALF_LEN, HALF_Y = KEY_Y / HALF_LEN, HALF_Z = (KEY_Z + 1) / HALF_LEN;

    // Offscreen Z-buffered volumetric stipple framebuffer for 34,000 crisp grains
    const faceOffscreen = document.createElement('canvas');
    const faceOffCtx = faceOffscreen.getContext('2d');
    let faceBufW = 0;
    let faceBufH = 0;
    let faceImgData = null;
    let facePixels32 = null;
    let faceZBuf = null;

    function ensureFaceBuffer(sizePx) {
      if (faceBufW === sizePx && faceImgData) return;
      faceBufW = sizePx;
      faceBufH = sizePx;
      faceOffscreen.width = sizePx;
      faceOffscreen.height = sizePx;
      faceImgData = faceOffCtx.createImageData(sizePx, sizePx);
      facePixels32 = new Uint32Array(faceImgData.data.buffer);
      faceZBuf = new Float32Array(sizePx * sizePx);
    }

    function computeScannedFaceTargets(t) {
      const isThinking = currentMode === 'thinking' || avatarExpression === 'thinking';
      const isSpeaking = currentMode === 'speaking' || avatarExpression === 'speaking' || smoothEnergy > 0.08;
      const isGreeting = reactionPulse > 0.1 || avatarExpression === 'greeting';
      faceGazeX = isThinking
        ? 0.24 + Math.sin(t * 0.7) * 0.05
        : pointerActive ? smoothPtrX * 0.28 : Math.sin(t * 0.45) * 0.08;
      faceGazeY = isThinking
        ? -0.18 + Math.cos(t * 0.6) * 0.04
        : pointerActive ? smoothPtrY * 0.20 : Math.sin(t * 0.35) * 0.05;

      const headYaw = (pointerActive ? smoothPtrX * 0.20 : Math.sin(t * 0.32) * 0.045) + (isThinking ? -0.07 : 0);
      const headPitch = (pointerActive ? smoothPtrY * 0.13 : Math.sin(t * 0.48) * 0.025)
        + (isSpeaking ? Math.sin(t * 4.2) * smoothEnergy * 0.05 : 0)
        + (isThinking ? -0.05 : 0)
        + (reactionPulse > 0 ? Math.sin(reactionPulse * Math.PI) * 0.08 : 0);
      const headRoll = isThinking ? 0.05 : Math.sin(t * 0.32) * 0.015;
      const cosY = Math.cos(headYaw), sinY = Math.sin(headYaw);
      const cosP = Math.cos(headPitch), sinP = Math.sin(headPitch);
      const cosR = Math.cos(headRoll), sinR = Math.sin(headRoll);
      const levitateY = Math.sin(t * 1.1) * 0.014;
      const breath = 1 + Math.sin(t * 1.0) * 0.009;
      const mouthOpen = isSpeaking
        ? clamp(smoothEnergy * 0.75 * (0.62 + 0.38 * Math.sin(t * 15.5)), 0.02, 0.82)
        : isGreeting ? 0.06 : 0;
      const browExpr = isThinking ? -0.014 : isGreeting ? 0.014 : 0;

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

      // Update base 6,144 morph scaffold so abstract <-> face transitions trace the real sculpture
      for (let i = 0; i < PARTICLE_COUNT; i++) {
        const idx = faceMorphIdx[i];
        const x = fcBaseX[idx] * breath;
        const y = fcBaseY[idx] * breath;
        const z = fcBaseZ[idx] * breath;
        const rx = x * cosR - y * sinR;
        const ry = x * sinR + y * cosR;
        const py = ry * cosP - z * sinP;
        const pz = ry * sinP + z * cosP;
        tgtX[i] = rx * cosY + pz * sinY;
        tgtY[i] = py + levitateY;
        tgtZ[i] = -rx * sinY + pz * cosY;

        const rnx = fcNormX[idx] * cosR - fcNormY[idx] * sinR;
        const rny = fcNormX[idx] * sinR + fcNormY[idx] * cosR;
        const pny = rny * cosP - fcNormZ[idx] * sinP;
        const pnz = rny * sinP + fcNormZ[idx] * cosP;
        const wnx = rnx * cosY + pnz * sinY;
        const wnz = -rnx * sinY + pnz * cosY;
        const dotKey = wnx * KEY_X + pny * KEY_Y + wnz * KEY_Z;
        const wrappedKey = Math.pow(clamp((dotKey + 0.14) / 1.14, 0, 1), 1.3);
        const shade = (0.08 + wrappedKey * 0.85) * (1 - fcAO[idx] * 0.84) * (1 - fcMist[idx] * 0.6);
        tgtCrest[i] = clamp(shade, 0.04, 1);
      }
    }

    function renderVolumetricFaceToStage(cx, cy, R, dpr, t, fadeAlpha) {
      if (fadeAlpha <= 0.01) return;
      const bufSize = clamp(Math.round(R * 2.2), 380, 560);
      ensureFaceBuffer(bufSize);

      facePixels32.fill(0);
      faceZBuf.fill(-99);

      const { cosY, sinY, cosP, sinP, cosR, sinR, breath, levitateY, mouthOpen, blink, gazeX, gazeY } = facePose;
      const half = bufSize * 0.5;
      const localR = (R / (R * 2.2)) * bufSize;
      const animateEyes = blink > 0.03;
      const animateMouth = mouthOpen > 0.01;
      const speakGlow = currentMode === 'speaking' ? smoothEnergy * 0.09 : 0;

      // Upper-right directional light + amethyst/magenta sculptural gradient matching reference portrait
      for (let i = 0; i < FACE_CLOUD_COUNT; i++) {
        let lx = fcBaseX[i];
        let ly = fcBaseY[i];
        let lz = fcBaseZ[i];
        let ao = fcAO[i];
        const mist = fcMist[i];

        if (animateMouth && fcDynamicMouth[i]) {
          const az = fcU[i] * 1.24;
          const v = fcV[i];
          const jawMask = Math.exp(-Math.pow(az / 0.28, 2)) * clamp((v - 0.16) / 0.09, 0, 1) * clamp((0.56 - v) / 0.14, 0, 1);
          ly += mouthOpen * 0.09 * jawMask;
          const cavity = Math.exp(-Math.pow(az / 0.12, 2) - Math.pow((v - 0.22) / 0.036, 2));
          lz -= mouthOpen * 0.08 * cavity;
          ao = clamp(ao + mouthOpen * cavity * 0.85, 0, 0.96);
        }

        if (animateEyes && fcDynamicEye[i]) {
          const v = fcV[i];
          const lidShadow = Math.exp(-Math.pow((v + 0.205) / 0.035, 2));
          ao = clamp(ao + blink * lidShadow * 0.35, 0, 0.96);
        }

        if (mist > 0.02) {
          const drift = Math.sin(t * 0.9 + fcSeed[i] * 25.0) * 0.014 * mist;
          lx += (lx >= 0 ? 1 : -1) * drift;
          ly += Math.cos(t * 0.75 + fcJitter[i] * 19.0) * 0.010 * mist;
        }

        lx *= breath;
        ly *= breath;
        lz *= breath;

        // Rotate position
        const rx = lx * cosR - ly * sinR;
        const ry = lx * sinR + ly * cosR;
        const py = ry * cosP - lz * sinP;
        const pz = ry * sinP + lz * cosP;
        const wx = rx * cosY + pz * sinY;
        const wy = py + levitateY;
        const wz = -rx * sinY + pz * cosY;

        if (wz < -0.45) continue;

        const persp = 2.65 / (2.65 - wz * 0.72);
        const fx = half + wx * localR * persp;
        const fy = half + wy * localR * persp;
        const ix = fx | 0;
        const iy = fy | 0;
        if (ix < 2 || ix >= bufSize - 3 || iy < 2 || iy >= bufSize - 3) continue;

        // Rotate precomputed normal
        const nx = fcNormX[i];
        const ny = fcNormY[i];
        const nz = fcNormZ[i];
        const rnx = nx * cosR - ny * sinR;
        const rny = nx * sinR + ny * cosR;
        const pny = rny * cosP - nz * sinP;
        const pnz = rny * sinP + nz * cosP;
        const wnx = rnx * cosY + pnz * sinY;
        const wnz = -rnx * sinY + pnz * cosY;

        // Tone-mapped studio light (upper-right key + soft left fill + satin specular + AO + crisp sand stipple)
        const dotKey = wnx * KEY_X + pny * KEY_Y + wnz * KEY_Z;
        const keyLight = Math.pow(clamp((dotKey + 0.16) / 1.16, 0, 1), 1.35);
        const dotFill = Math.max(0, wnx * FILL_X + pny * FILL_Y + wnz * FILL_Z);
        const rim = Math.pow(1 - Math.max(0, wnz), 2.4) * 0.12;
        const spec = Math.pow(Math.max(0, wnx * HALF_X + pny * HALF_Y + wnz * HALF_Z), 22) * 0.20;

        const rawLum = (0.04 + keyLight * 0.72 + dotFill * 0.14 + rim + spec + speakGlow) * (1 - ao * 0.86);
        // Reinhard compression prevents blown-out flat white temples/forehead while keeping tactile grain
        let lum = (rawLum / (rawLum + 0.42)) * 1.28;
        lum += (fcJitter[i] - 0.5) * 0.32;

        // Subtle gaze shimmer inside open eyelid slit
        if (fcDynamicEye[i] && (Math.abs(gazeX) > 0.05 || Math.abs(gazeY) > 0.05)) {
          const az = fcU[i] * 1.26;
          const cAz = az < 0 ? -0.285 : 0.285;
          const specShift = faceGauss(az - cAz - gazeX * 0.024, fcV[i] + 0.195 - gazeY * 0.014, 0.018, 0.014);
          lum += specShift * 0.12 * (1 - blink);
        }

        const tShade = clamp(lum, 0.0, 1.0);
        // Soft scattered dust falling below the chin (no seam bar across bottom!)
        const chinDrop = fcV[i] > 0.56 ? clamp((fcV[i] - 0.56) / 0.42, 0, 1) : 0;
        if (chinDrop > 0 && fcSeed[i] > Math.pow(1 - chinDrop, 2.2) * 0.48) continue;
        const sparseDust = mist > 0.05 && fcSeed[i] < mist * 0.92;
        const mistFade = 1 - mist * (0.42 + fcSeed[i] * 0.48);
        const depthVis = clamp((wz + 0.45) / 1.05, 0.20, 1);
        const alphaF = clamp((0.66 + tShade * 0.34) * mistFade * depthVis, 0, 1);
        if (alphaF < 0.05) continue;

        // Rich amethyst-magenta sand palette matching reference portrait
        let pr, pg, pb;
        if (tShade < 0.34) {
          const u = tShade / 0.34;
          pr = lerp(26, 98, u);
          pg = lerp(8, 22, u);
          pb = lerp(46, 110, u);
        } else if (tShade < 0.72) {
          const u = (tShade - 0.34) / 0.38;
          pr = lerp(98, 194, u);
          pg = lerp(22, 92, u);
          pb = lerp(110, 200, u);
        } else {
          const u = (tShade - 0.72) / 0.28;
          pr = lerp(194, 248, u);
          pg = lerp(92, 220, u);
          pb = lerp(200, 250, u);
        }

        if (coolBlend > 0.04) {
          const cr = tShade < 0.5 ? lerp(20, 92, tShade * 2) : lerp(92, 218, (tShade - 0.5) * 2);
          const cg = tShade < 0.5 ? lerp(18, 128, tShade * 2) : lerp(128, 236, (tShade - 0.5) * 2);
          const cb = tShade < 0.5 ? lerp(64, 228, tShade * 2) : lerp(228, 255, (tShade - 0.5) * 2);
          pr = lerp(pr, cr, coolBlend * 0.75);
          pg = lerp(pg, cg, coolBlend * 0.75);
          pb = lerp(pb, cb, coolBlend * 0.75);
        }

        const r8 = clamp(Math.round(pr), 0, 255);
        const g8 = clamp(Math.round(pg), 0, 255);
        const b8 = clamp(Math.round(pb), 0, 255);

        // Crisp 2x2 subpixel sand grain (or single sharp dust grain in perimeter mist) with Z-buffer occlusion
        const subX = fx - ix;
        const subY = fy - iy;
        const grainScale = (sparseDust ? 0.56 + fcSeed[i] * 0.32 : 0.92 + fcSeed[i] * 0.16) * alphaF;
        const maxO = sparseDust ? 0 : 1;

        for (let oy = 0; oy <= maxO; oy++) {
          const dy = maxO === 0 ? 1.0 : (oy === 0 ? (1 - subY) : subY);
          const pyIdx = (iy + oy) * bufSize;
          for (let ox = 0; ox <= maxO; ox++) {
            const dx = maxO === 0 ? 1.0 : (ox === 0 ? (1 - subX) : subX);
            const baseCov = maxO === 0 ? 0.85 : (0.48 + dx * dy * 0.78);
            const cov = clamp(baseCov * grainScale, 0, 1);
            if (cov < 0.08) continue;

            const pIdx = pyIdx + ix + ox;
            const prevZ = faceZBuf[pIdx];
            if (wz < prevZ - 0.025) continue;

            const a8 = clamp(Math.round(cov * 255), 0, 255);
            if (wz > prevZ + 0.008 || facePixels32[pIdx] === 0) {
              faceZBuf[pIdx] = wz;
              if (IS_LITTLE_ENDIAN) {
                facePixels32[pIdx] = (a8 << 24) | (b8 << 16) | (g8 << 8) | r8;
              } else {
                const off = pIdx * 4;
                faceImgData.data[off] = r8;
                faceImgData.data[off + 1] = g8;
                faceImgData.data[off + 2] = b8;
                faceImgData.data[off + 3] = a8;
              }
            } else {
              // Preserve crisp grain contrast instead of washing grains to smooth blur
              const old = facePixels32[pIdx];
              const or = IS_LITTLE_ENDIAN ? (old & 0xff) : faceImgData.data[pIdx * 4];
              const og = IS_LITTLE_ENDIAN ? ((old >> 8) & 0xff) : faceImgData.data[pIdx * 4 + 1];
              const ob = IS_LITTLE_ENDIAN ? ((old >> 16) & 0xff) : faceImgData.data[pIdx * 4 + 2];
              const oa = IS_LITTLE_ENDIAN ? ((old >>> 24) & 0xff) : faceImgData.data[pIdx * 4 + 3];
              const inv = 0.35;
              const nr = clamp(Math.round(or * inv + r8 * (1 - inv)), 0, 255);
              const ng = clamp(Math.round(og * inv + g8 * (1 - inv)), 0, 255);
              const nb = clamp(Math.round(ob * inv + b8 * (1 - inv)), 0, 255);
              const na = clamp(Math.max(oa, a8), 0, 255);
              faceZBuf[pIdx] = Math.max(prevZ, wz);
              if (IS_LITTLE_ENDIAN) {
                facePixels32[pIdx] = (na << 24) | (nb << 16) | (ng << 8) | nr;
              } else {
                const off = pIdx * 4;
                faceImgData.data[off] = nr;
                faceImgData.data[off + 1] = ng;
                faceImgData.data[off + 2] = nb;
                faceImgData.data[off + 3] = na;
              }
            }
          }
        }
      }

      faceOffCtx.putImageData(faceImgData, 0, 0);
      const drawSize = R * 2.2;
      ctx.save();
      ctx.globalAlpha = fadeAlpha;
      // Subtle luminous violet backdrop glow behind the floating head sculpture
      const aura = ctx.createRadialGradient(cx, cy, R * 0.15, cx, cy, R * 1.15);
      aura.addColorStop(0, coolBlend > 0.5 ? 'rgba(92, 126, 232, 0.14)' : 'rgba(154, 58, 168, 0.14)');
      aura.addColorStop(0.65, 'rgba(64, 24, 92, 0.05)');
      aura.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = aura;
      ctx.beginPath();
      ctx.arc(cx, cy, R * 1.15, 0, Math.PI * 2);
      ctx.fill();

      ctx.drawImage(faceOffscreen, cx - drawSize * 0.5, cy - drawSize * 0.5, drawSize, drawSize);
      ctx.restore();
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
      const scaleFactor = visualMode === 'walker' ? 0.36 : visualMode === 'face' ? 0.50 : 0.31;
      const R = Math.min(w, h) * (scaleFactor + smoothEnergy * 0.025);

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
        ? morphAnim.active ? clamp((p - 0.42) / 0.52, 0, 1) : 1
        : 0;
      const morphDotsFade = visualMode === 'face' ? 1 - denseFaceFade : 1;

      if (morphDotsFade > 0.01) {
        for (let b = 0; b < DEPTH_BUCKETS; b++) {
          const list = bucketLists[b];
          if (!list.length) continue;
          const depthNorm = b / (DEPTH_BUCKETS - 1);
          const baseAlpha = (0.12 + depthNorm * 0.86) * morphDotsFade;

          for (let k = 0; k < list.length; k++) {
            const i = list[k];
            const crest = projCrest[i];
            const pointX = projX[i];
            const pointY = projY[i];
            let [r, g, bl] = paletteSample(crest, coolBlend);
            if (visualMode === 'face' || (morphAnim.active && morphAnim.fromMode === 'face')) {
              const u = clamp(crest, 0, 1);
              r = Math.round(lerp(56, 240, u));
              g = Math.round(lerp(20, 198, u));
              bl = Math.round(lerp(96, 246, u));
            }
            const alpha = Math.min(1, baseAlpha * (0.42 + crest * 0.68));
            const dotRadius = (0.58 + depthNorm * 0.72 + crest * 0.48) * dpr;

            ctx.fillStyle = `rgba(${r}, ${g}, ${bl}, ${alpha.toFixed(3)})`;
            ctx.beginPath();
            ctx.arc(pointX, pointY, dotRadius, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }

      if (visualMode === 'face' && denseFaceFade > 0.01) {
        renderVolumetricFaceToStage(cx, cy, R, dpr, time, denseFaceFade);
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
