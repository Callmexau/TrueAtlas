/**
 * A.T.L.A.S. 3D Holographic Globe & Signal Spectrum Renderer
 * Pure 2D Canvas 3D projection inspired by tactical orbital HUDs.
 */
(function () {
  // Simplified continent outlines [lon, lat] for crisp dot-matrix landmasses
  const CONTINENTS = [
    // North America
    [[-168,65],[-140,70],[-95,70],[-80,62],[-65,45],[-75,35],[-82,25],[-95,18],[-85,10],[-78,9],[-88,16],[-105,20],[-117,32],[-125,48],[-150,60]],
    // Greenland
    [[-52,60],[-22,70],[-18,81],[-55,82],[-70,76]],
    // South America
    [[-78,10],[-62,10],[-50,2],[-35,-6],[-39,-18],[-48,-28],[-62,-40],[-68,-54],[-74,-48],[-72,-30],[-78,-12],[-80,0]],
    // Europe
    [[-9,36],[-9,43],[-2,48],[2,51],[8,56],[5,61],[18,69],[32,69],[42,66],[45,52],[38,45],[28,41],[22,38],[14,40],[8,44],[2,42]],
    // Africa
    [[-17,15],[-6,35],[10,37],[25,32],[33,30],[43,12],[51,12],[41,-2],[40,-15],[32,-28],[20,-35],[15,-25],[12,-12],[9,4],[-5,5],[-15,10]],
    // Asia
    [[28,41],[40,45],[55,55],[70,68],[105,75],[140,70],[170,66],[160,55],[142,50],[130,40],[122,30],[115,22],[105,10],[100,2],[96,16],[88,22],[78,8],[68,23],[58,25],[48,30],[36,33]],
    // Japan / Indonesia / UK hints
    [[130,31],[142,44],[145,42],[136,34]],
    [[96,5],[118,2],[135,-4],[115,-8],[105,-6]],
    // Australia
    [[114,-22],[130,-12],[142,-11],[153,-25],[149,-37],[138,-35],[122,-34],[115,-30]],
  ];

  const BEACONS = [
    { name: 'PARIS HQ', lat: 48.85, lon: 2.35, accent: '#d4b483' },
    { name: 'NEW YORK', lat: 40.71, lon: -74.0, accent: '#e8d7b0' },
    { name: 'TOKYO', lat: 35.68, lon: 139.69, accent: '#c4a46a' },
    { name: 'LONDRES', lat: 51.5, lon: -0.12, accent: '#c8cdd4' },
    { name: 'SINGAPOUR', lat: 1.35, lon: 103.82, accent: '#d4b483' },
    { name: 'LE CAIRE', lat: 30.04, lon: 31.23, accent: '#e8d7b0' },
    { name: 'SÃO PAULO', lat: -23.55, lon: -46.63, accent: '#c4a46a' },
    { name: 'SYDNEY', lat: -33.86, lon: 151.21, accent: '#c8cdd4' },
  ];

  const ARCS = [
    [0, 1],
    [0, 2],
    [0, 5],
    [1, 6],
    [2, 4],
    [4, 7],
    [3, 1],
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

  // Precompute landmass points on a spherical grid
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

    // Tilt around X axis
    const cosT = Math.cos(tiltX);
    const sinT = Math.sin(tiltX);
    const y = y0 * cosT - z0 * sinT;
    const z = y0 * sinT + z0 * cosT;
    return { x: x0, y: -y, z };
  }

  let currentMode = 'idle';
  let currentEnergy = 0;

  window.AtlasVisuals = {
    setState(mode, energy) {
      currentMode = mode;
      currentEnergy = energy;
    },
  };

  // ---------------- 3D Globe Loop ----------------
  const globeCanvas = document.getElementById('reactorCanvas');
  if (globeCanvas) {
    const ctx = globeCanvas.getContext('2d');
    let rotY = -0.35;
    let pulsePhase = 0;

    function renderGlobe() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const rect = globeCanvas.getBoundingClientRect();
      const w = Math.max(300, Math.round(rect.width * dpr));
      const h = Math.max(300, Math.round(rect.height * dpr));
      if (globeCanvas.width !== w || globeCanvas.height !== h) {
        globeCanvas.width = w;
        globeCanvas.height = h;
      }

      ctx.clearRect(0, 0, w, h);

      const cx = w / 2;
      const cy = h / 2;
      const R = Math.min(w, h) * 0.34 + currentEnergy * (8 * dpr);
      const tiltX = 0.28;

      let primary = '214, 218, 224';
      let secondary = '212, 180, 131';
      if (currentMode === 'listening') primary = '212, 180, 131';
      else if (currentMode === 'speaking') primary = '196, 122, 106';
      else if (currentMode === 'thinking') primary = '176, 182, 190';

      // Deep space atmospheric halo
      const halo = ctx.createRadialGradient(cx, cy, R * 0.55, cx, cy, R * 1.48);
      halo.addColorStop(0, `rgba(${primary}, ${0.14 + currentEnergy * 0.16})`);
      halo.addColorStop(0.68, `rgba(${primary}, 0.08)`);
      halo.addColorStop(1, 'rgba(2, 6, 15, 0)');
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(cx, cy, R * 1.48, 0, Math.PI * 2);
      ctx.fill();

      // Globe dark core sphere shading
      const sphereGrad = ctx.createRadialGradient(cx - R * 0.32, cy - R * 0.3, R * 0.12, cx, cy, R);
      sphereGrad.addColorStop(0, 'rgba(28, 30, 34, 0.92)');
      sphereGrad.addColorStop(0.65, 'rgba(10, 11, 13, 0.96)');
      sphereGrad.addColorStop(1, 'rgba(4, 5, 6, 0.98)');
      ctx.fillStyle = sphereGrad;
      ctx.beginPath();
      ctx.arc(cx, cy, R, 0, Math.PI * 2);
      ctx.fill();

      // Atmospheric rim stroke
      ctx.strokeStyle = `rgba(${primary}, ${0.55 + currentEnergy * 0.3})`;
      ctx.lineWidth = 1.6 * dpr;
      ctx.beginPath();
      ctx.arc(cx, cy, R, 0, Math.PI * 2);
      ctx.stroke();

      // Wireframe latitude/longitude grid (front hemisphere subtle, back faint)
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

      // Landmass dot matrix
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

      // Great-circle strategic arcs between beacons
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
          const lift = 1 + Math.sin(t * Math.PI) * (0.18 + currentEnergy * 0.12);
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
        ctx.strokeStyle = `rgba(${secondary}, ${0.35 + currentEnergy * 0.4})`;
        ctx.lineWidth = 1.2 * dpr;
        ctx.stroke();
      }

      // Beacon spikes & glowing nodes
      for (let i = 0; i < projectedBeacons.length; i++) {
        const b = projectedBeacons[i];
        if (b.v.z <= 0) continue;
        const sx = cx + b.v.x * R;
        const sy = cy + b.v.y * R;
        const spike = 1 + 0.08 + Math.sin(pulsePhase * 2 + i) * 0.03 + currentEnergy * 0.18;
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

      // Tilted orbital rings around the globe (like Image 1)
      const orbits = [
        { rx: R * 1.28, ry: R * 0.34, rot: -0.32, speed: 1, dash: [6 * dpr, 6 * dpr] },
        { rx: R * 1.38, ry: R * 0.28, rot: 0.42, speed: -1.3, dash: [] },
      ];
      for (const orb of orbits) {
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(orb.rot);
        ctx.setLineDash(orb.dash);
        ctx.strokeStyle = `rgba(${primary}, ${0.32 + currentEnergy * 0.35})`;
        ctx.lineWidth = 1.1 * dpr;
        ctx.beginPath();
        ctx.ellipse(0, 0, orb.rx, orb.ry, 0, 0, Math.PI * 2);
        ctx.stroke();

        // Orbiting satellite dot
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

      // Reactive audio ring around globe when listening/speaking
      if (currentMode !== 'idle') {
        ctx.strokeStyle = `rgba(${primary}, ${0.45 + currentEnergy * 0.5})`;
        ctx.lineWidth = 1.8 * dpr;
        ctx.beginPath();
        const segs = 64;
        for (let i = 0; i <= segs; i++) {
          const a = (i / segs) * Math.PI * 2;
          const wave = Math.sin(a * 8 + pulsePhase * 6) * (2 + currentEnergy * 16) * dpr;
          const rr = R * 1.12 + wave;
          const px = cx + Math.cos(a) * rr;
          const py = cy + Math.sin(a) * rr;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.stroke();
      }

      const speed = currentMode === 'thinking' ? 0.016 : currentMode === 'speaking' ? 0.01 : 0.004;
      rotY += speed;
      pulsePhase += 0.025 + currentEnergy * 0.05;
      requestAnimationFrame(renderGlobe);
    }

    requestAnimationFrame(renderGlobe);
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

      // Subtle grid lines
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

      // Two layered sinusoidal waves + dotted particles (inspired by Image 2)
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

      // Particle dots along wave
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
