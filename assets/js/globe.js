/**
 * 3D ASCII Globe for Terminal Widget
 * Reference: https://github.com/adamsky/globe
 * Color palette: High-contrast Cyber Red (#ff003c) and Crisp White (#ffffff)
 * Full definition, non-directional illumination, mathematically oriented
 */

(function() {
  'use strict';

  function initGlobe() {
    const canvas = document.getElementById('globe-canvas');
    const wrapper = document.getElementById('globe-wrapper');
    const coordsEl = document.getElementById('globe-coords');
    const spinToggleBtn = document.getElementById('globe-spin-toggle');
    const targetBtn = document.getElementById('globe-target-btn');
    const resetBtn = document.getElementById('globe-reset-btn');

    if (!canvas || !wrapper) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Load textures from earth-texture.js
    const dayMap = (window.EARTH_DAY_MAP && window.EARTH_DAY_MAP.length) 
      ? window.EARTH_DAY_MAP 
      : null;

    const texH = dayMap ? dayMap.length : 76;
    const texW = dayMap ? dayMap[0].length : 300;

    // State variables
    // Default tilt = -0.28 rad corresponds to ~16° North axial tilt facing viewer
    const DEFAULT_TILT = -0.28;
    const DEFAULT_ANGLE = 0.0; // Europe/Africa prime meridian
    let angle = DEFAULT_ANGLE;
    let tilt = DEFAULT_TILT;
    let autoSpin = true;
    let isDragging = false;
    let lastMouseX = 0;
    let lastMouseY = 0;
    let velAngle = 0;
    let velTilt = 0;

    // Target navigation presets (user visited cities + international hubs)
    const targets = [
      { name: 'KOCHI', lat: 9.9312, lon: 76.2673 },
      { name: 'BANGALORE', lat: 12.9716, lon: 77.5946 },
      { name: 'CHENNAI', lat: 13.0827, lon: 80.2707 },
      { name: 'MUMBAI', lat: 19.0760, lon: 72.8777 },
      { name: 'DELHI', lat: 28.6139, lon: 77.2090 },
      { name: 'DOHA', lat: 25.2854, lon: 51.5310 },
      { name: 'DUBAI', lat: 25.2048, lon: 55.2708 },
      { name: 'ISTANBUL', lat: 41.0082, lon: 28.9784 },
      { name: 'LONDON', lat: 51.5074, lon: -0.1278 },
      { name: 'NEW YORK', lat: 40.7128, lon: -74.0060 },
      { name: 'SAN FRANCISCO', lat: 37.7749, lon: -122.4194 },
      { name: 'TOKYO', lat: 35.6762, lon: 139.6503 },
      { name: 'BANGKOK', lat: 13.7563, lon: 100.5018 },
      { name: 'KUALA LUMPUR', lat: 3.1390, lon: 101.6869 },
      { name: 'SINGAPORE', lat: 1.3521, lon: 103.8198 },
      { name: 'SYDNEY', lat: -33.8688, lon: 151.2093 }
    ];
    let currentTargetIdx = -1;
    let targetAnimation = null;

    // Responsive sizing
    let width = 310;
    let height = 200;

    function resize() {
      // Use clientWidth and clientHeight for exact layout dimensions unaffected by CSS scale transforms
      width = Math.max(240, Math.floor(wrapper.clientWidth || 300));
      height = Math.max(160, Math.floor(wrapper.clientHeight || 190));

      const dpr = Math.min(2.5, window.devicePixelRatio || 1);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = width + 'px';
      canvas.style.height = height + 'px';
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    window.addEventListener('resize', resize);
    resize();

    // Compute center latitude & longitude facing the viewer
    function computeCenterCoords() {
      const latDeg = -tilt * 180 / Math.PI;
      let lonDeg = (angle * 180 / Math.PI) % 360;
      if (lonDeg > 180) lonDeg -= 360;
      if (lonDeg < -180) lonDeg += 360;

      return { lat: latDeg, lon: lonDeg };
    }

    function updateHud() {
      if (!coordsEl) return;
      const { lat, lon } = computeCenterCoords();
      const latStr = Math.abs(lat).toFixed(1) + '°' + (lat >= 0 ? 'N' : 'S');
      const lonStr = Math.abs(lon).toFixed(1) + '°' + (lon >= 0 ? 'E' : 'W');
      
      if (currentTargetIdx >= 0) {
        coordsEl.textContent = `TARGET: [${targets[currentTargetIdx].name}] ${latStr} ${lonStr}`;
      } else {
        coordsEl.textContent = `LAT: ${latStr}  LON: ${lonStr}`;
      }
    }

    // High definition rendering loop (no shadow, fully illuminated and defined)
    function render() {
      ctx.clearRect(0, 0, width, height);

      const fontSize = 10;
      ctx.font = `bold ${fontSize}px "Courier New", Consolas, "Fira Code", monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      // Character cell dimensions
      const charW = 6.0;
      const charH = 10.2;
      const cols = Math.floor(width / charW);
      const rows = Math.floor(height / charH);

      const centerX = width / 2;
      const centerY = height / 2;
      const sphereRadiusPx = Math.min(width, height) * 0.45;

      const cosTilt = Math.cos(tilt);
      const sinTilt = Math.sin(tilt);
      const cosAngle = Math.cos(angle);
      const sinAngle = Math.sin(angle);

      // Ray-cast through each grid cell
      for (let y = 0; y < rows; y++) {
        const pyCenter = (y + 0.5) * charH;
        const dy = pyCenter - centerY;
        // North is UP (-dy gives positive ny for Northern hemisphere)
        const ny = -dy / sphereRadiusPx;

        for (let x = 0; x < cols; x++) {
          const pxCenter = (x + 0.5) * charW;
          const dx = pxCenter - centerX;
          // East is RIGHT (+dx gives positive nx)
          const nx = dx / sphereRadiusPx;

          const d2 = nx * nx + ny * ny;

          // Outside sphere
          if (d2 > 1.0) {
            // Subtle atmosphere glow on rim
            if (d2 <= 1.06) {
              ctx.fillStyle = 'rgba(255, 0, 60, 0.22)';
              ctx.fillText('·', pxCenter, pyCenter);
            }
            continue;
          }

          // Depth on front hemisphere
          const nz = Math.sqrt(1.0 - d2);

          // 3D rotation: tilt (pitch around X) followed by spin (yaw around Y)
          const py = ny * cosTilt - nz * sinTilt;
          const pz = ny * sinTilt + nz * cosTilt;
          const px = nx;

          const rx = px * cosAngle + pz * sinAngle;
          const rz = -px * sinAngle + pz * cosAngle;
          const ry = py;

          // Spherical coordinates: latitude phi in [-PI/2, PI/2], longitude lam in [-PI, PI]
          const phi = Math.asin(Math.max(-1.0, Math.min(1.0, ry)));
          const lam = Math.atan2(rx, rz);

          // Texture UV coordinates
          let u = (lam / (2 * Math.PI) + 0.5) % 1.0;
          if (u < 0) u += 1.0;
          const v = Math.max(0.0, Math.min(1.0, 0.5 - phi / Math.PI));

          // Sample texture
          let ch = '.';
          if (dayMap) {
            const tx = Math.floor(u * texW) % texW;
            const ty = Math.min(texH - 1, Math.max(0, Math.floor(v * texH)));
            ch = dayMap[ty] ? (dayMap[ty][tx] || '.') : '.';
          }

          // High definition Red and White styling without shadow
          const isLand = (ch === '@' || ch === 'g' || ch === 'H' || ch === '#');

          let charColor;
          let renderChar;

          if (isLand) {
            if (ch === 'H') {
              // High elevation / mountain ridges in bold crisp white
              charColor = '#ffffff';
              renderChar = '#';
            } else if (ch === '@') {
              // Dense mainland in vibrant cyber neon red
              charColor = '#ff003c';
              renderChar = '#';
            } else {
              // Coastline / plains in bright contrast red
              charColor = '#ff2b55';
              renderChar = '%';
            }
          } else {
            // Oceans in clean, readable soft white dots
            charColor = 'rgba(255, 255, 255, 0.30)';
            renderChar = '.';
          }

          ctx.fillStyle = charColor;
          ctx.fillText(renderChar, pxCenter, pyCenter);
        }
      }

      // Draw target city beacon marker if a target is active
      if (currentTargetIdx >= 0) {
        const target = targets[currentTargetIdx];
        const phi = target.lat * Math.PI / 180;
        const lam = target.lon * Math.PI / 180;

        const ry = Math.sin(phi);
        const rx = Math.cos(phi) * Math.sin(lam);
        const rz = Math.cos(phi) * Math.cos(lam);

        const px = rx * cosAngle - rz * sinAngle;
        const pz = rx * sinAngle + rz * cosAngle;
        const py = ry;

        const ny = py * cosTilt + pz * sinTilt;
        const nz = -py * sinTilt + pz * cosTilt;
        const nx = px;

        // Front hemisphere visibility check
        if (nz > 0) {
          const posX = centerX + nx * sphereRadiusPx;
          const posY = centerY - ny * sphereRadiusPx;

          const blink = (Date.now() % 600 < 300);
          ctx.save();
          ctx.font = 'bold 11px monospace';
          ctx.fillStyle = blink ? '#ffffff' : '#ff003c';
          ctx.fillText('⊕', posX, posY);

          ctx.font = 'bold 9px monospace';
          ctx.fillStyle = '#ffffff';
          ctx.fillText(`[ ${target.name} ]`, posX, posY - 10);
          ctx.restore();
        }
      }
    }

    // Animation & physics loop
    function animate() {
      if (targetAnimation) {
        // Interpolate toward target coordinates
        const now = performance.now();
        const progress = Math.min(1.0, (now - targetAnimation.startTime) / targetAnimation.duration);
        const ease = 1 - Math.pow(1 - progress, 3);
        
        angle = targetAnimation.startAngle + (targetAnimation.destAngle - targetAnimation.startAngle) * ease;
        tilt = targetAnimation.startTilt + (targetAnimation.destTilt - targetAnimation.startTilt) * ease;

        if (progress >= 1.0) {
          targetAnimation = null;
        }
      } else if (isDragging) {
        // Managed by pointer move
      } else {
        // Apply momentum friction
        angle += velAngle;
        tilt += velTilt;
        velAngle *= 0.92;
        velTilt *= 0.92;

        // Clamp tilt to avoid polar flipping
        tilt = Math.max(-1.1, Math.min(1.1, tilt));

        // Auto spin when not dragging or decelerating
        if (autoSpin && Math.abs(velAngle) < 0.002 && Math.abs(velTilt) < 0.002) {
          angle += 0.010;
        }
      }

      render();
      updateHud();
      requestAnimationFrame(animate);
    }

    requestAnimationFrame(animate);

    // Mouse and Touch Interaction
    function handlePointerDown(clientX, clientY) {
      targetAnimation = null;
      currentTargetIdx = -1;
      if (targetBtn) targetBtn.textContent = '[TARGET: CITIES]';
      isDragging = true;
      lastMouseX = clientX;
      lastMouseY = clientY;
      velAngle = 0;
      velTilt = 0;
      wrapper.style.cursor = 'grabbing';
    }

    function handlePointerMove(clientX, clientY) {
      if (!isDragging) return;
      const dx = clientX - lastMouseX;
      const dy = clientY - lastMouseY;
      lastMouseX = clientX;
      lastMouseY = clientY;

      // Sensitivity factor
      const speed = 0.0065;
      angle += dx * speed;
      // Dragging down tilts view north
      tilt -= dy * speed;

      // Clamp tilt
      tilt = Math.max(-1.1, Math.min(1.1, tilt));

      // Record velocity for inertia release
      velAngle = dx * speed * 0.5;
      velTilt = -dy * speed * 0.5;
    }

    function handlePointerUp() {
      if (!isDragging) return;
      isDragging = false;
      wrapper.style.cursor = 'grab';
    }

    wrapper.addEventListener('mousedown', (e) => {
      handlePointerDown(e.clientX, e.clientY);
    });
    window.addEventListener('mousemove', (e) => {
      handlePointerMove(e.clientX, e.clientY);
    });
    window.addEventListener('mouseup', handlePointerUp);

    // Touch events for mobile
    wrapper.addEventListener('touchstart', (e) => {
      if (e.touches.length === 1) {
        handlePointerDown(e.touches[0].clientX, e.touches[0].clientY);
      }
    }, { passive: true });

    window.addEventListener('touchmove', (e) => {
      if (isDragging && e.touches.length === 1) {
        if (e.cancelable) e.preventDefault();
        handlePointerMove(e.touches[0].clientX, e.touches[0].clientY);
      }
    }, { passive: false });

    window.addEventListener('touchend', handlePointerUp);
    window.addEventListener('touchcancel', handlePointerUp);

    // Control buttons
    if (spinToggleBtn) {
      spinToggleBtn.addEventListener('click', () => {
        autoSpin = !autoSpin;
        spinToggleBtn.textContent = autoSpin ? '[SPIN: ON]' : '[SPIN: OFF]';
        spinToggleBtn.classList.toggle('active', autoSpin);
      });
    }

    if (targetBtn) {
      targetBtn.addEventListener('click', () => {
        currentTargetIdx = (currentTargetIdx + 1) % targets.length;
        const target = targets[currentTargetIdx];

        // Destination angles
        const destTilt = -target.lat * Math.PI / 180;
        let destAngle = target.lon * Math.PI / 180;

        // Take shortest rotational path
        let angleDelta = (destAngle - (angle % (2 * Math.PI)));
        while (angleDelta > Math.PI) angleDelta -= 2 * Math.PI;
        while (angleDelta < -Math.PI) angleDelta += 2 * Math.PI;

        targetAnimation = {
          startTime: performance.now(),
          duration: 900,
          startAngle: angle,
          destAngle: angle + angleDelta,
          startTilt: tilt,
          destTilt: destTilt
        };

        targetBtn.textContent = `[${target.name.length > 7 ? target.name.slice(0, 6) + '..' : target.name}]`;
      });
    }

    if (resetBtn) {
      resetBtn.addEventListener('click', () => {
        currentTargetIdx = -1;
        if (targetBtn) targetBtn.textContent = '[TARGET: CITIES]';
        autoSpin = true;
        if (spinToggleBtn) {
          spinToggleBtn.textContent = '[SPIN: ON]';
          spinToggleBtn.classList.add('active');
        }

        targetAnimation = {
          startTime: performance.now(),
          duration: 600,
          startAngle: angle,
          destAngle: angle,
          startTilt: tilt,
          destTilt: DEFAULT_TILT
        };
      });
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initGlobe);
  } else {
    initGlobe();
  }
})();
