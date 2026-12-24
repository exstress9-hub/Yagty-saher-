/* ==========================================================================
   ÝAGTY ŞÄHER — Blender-Style Real-Time Render Pipeline (Three.js r147)
   - HDR (HalfFloat + MSAA) sahne render hedefi
   - Blender "Glare / Bloom" benzeri fiziksel mip-chain bloom (Karis ortalamalı)
   - Blender "AgX - Medium High Contrast" görünümüne yakın AgX tone mapping
   - Yüksek kontrastlı 1024×512 Blender stüdyo yansıma kubbesi (krom/altın/kristal ateşi)
   - Derin obsidyen siyah stüdyo arka planı, hafif hale, vinyet ve dither
   Harici bağımlılık yoktur (file:/// ile de çalışır).
   ========================================================================== */

(function () {
  'use strict';

  const THREE = window.THREE;
  if (!THREE) return;

  const FULLSCREEN_VERT = /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = vec4(position.xy, 0.0, 1.0);
    }
  `;

  // 13-tap downsample (Call of Duty: Advanced Warfare) + soft threshold & Karis average
  const DOWNSAMPLE_FRAG = /* glsl */ `
    precision highp float;
    uniform sampler2D tSrc;
    uniform vec2 uTexel;
    uniform float uPrefilter;
    uniform vec4 uThreshold; // x: threshold, y: threshold - knee, z: 2*knee, w: 0.25/knee
    varying vec2 vUv;

    float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
    vec3 karis(vec3 c) { return c / (1.0 + luma(c)); }

    vec3 softThreshold(vec3 c) {
      float br = max(c.r, max(c.g, c.b));
      float rq = clamp(br - uThreshold.y, 0.0, uThreshold.z);
      rq = uThreshold.w * rq * rq;
      float w = max(rq, br - uThreshold.x) / max(br, 1e-4);
      return c * w;
    }

    void main() {
      vec2 t = uTexel;
      vec3 a = texture2D(tSrc, vUv + t * vec2(-2.0,  2.0)).rgb;
      vec3 b = texture2D(tSrc, vUv + t * vec2( 0.0,  2.0)).rgb;
      vec3 c = texture2D(tSrc, vUv + t * vec2( 2.0,  2.0)).rgb;
      vec3 d = texture2D(tSrc, vUv + t * vec2(-2.0,  0.0)).rgb;
      vec3 e = texture2D(tSrc, vUv).rgb;
      vec3 f = texture2D(tSrc, vUv + t * vec2( 2.0,  0.0)).rgb;
      vec3 g = texture2D(tSrc, vUv + t * vec2(-2.0, -2.0)).rgb;
      vec3 h = texture2D(tSrc, vUv + t * vec2( 0.0, -2.0)).rgb;
      vec3 i = texture2D(tSrc, vUv + t * vec2( 2.0, -2.0)).rgb;
      vec3 j = texture2D(tSrc, vUv + t * vec2(-1.0,  1.0)).rgb;
      vec3 k = texture2D(tSrc, vUv + t * vec2( 1.0,  1.0)).rgb;
      vec3 l = texture2D(tSrc, vUv + t * vec2(-1.0, -1.0)).rgb;
      vec3 m = texture2D(tSrc, vUv + t * vec2( 1.0, -1.0)).rgb;

      vec3 col;
      if (uPrefilter > 0.5) {
        // Karis average on first mip kills flickering "fireflies" from tiny crystal sparkles
        vec3 g0 = (karis(j) + karis(k) + karis(l) + karis(m)) * 0.25;
        vec3 g1 = (karis(a) + karis(b) + karis(d) + karis(e)) * 0.25;
        vec3 g2 = (karis(b) + karis(c) + karis(e) + karis(f)) * 0.25;
        vec3 g3 = (karis(d) + karis(e) + karis(g) + karis(h)) * 0.25;
        vec3 g4 = (karis(e) + karis(f) + karis(h) + karis(i)) * 0.25;
        col = g0 * 0.5 + (g1 + g2 + g3 + g4) * 0.125;
        col = col / max(1.0 - luma(col), 1e-3);
        col = softThreshold(min(col, vec3(64.0)));
      } else {
        col = e * 0.125;
        col += (a + c + g + i) * 0.03125;
        col += (b + d + f + h) * 0.0625;
        col += (j + k + l + m) * 0.125;
      }
      gl_FragColor = vec4(col, 1.0);
    }
  `;

  // 9-tap tent upsample, additively blended into the next larger mip
  const UPSAMPLE_FRAG = /* glsl */ `
    precision highp float;
    uniform sampler2D tSrc;
    uniform vec2 uTexel;
    uniform float uRadius;
    uniform float uWeight;
    varying vec2 vUv;
    void main() {
      vec2 t = uTexel * uRadius;
      vec3 s = texture2D(tSrc, vUv).rgb * 4.0;
      s += texture2D(tSrc, vUv + vec2(-t.x, 0.0)).rgb * 2.0;
      s += texture2D(tSrc, vUv + vec2( t.x, 0.0)).rgb * 2.0;
      s += texture2D(tSrc, vUv + vec2(0.0, -t.y)).rgb * 2.0;
      s += texture2D(tSrc, vUv + vec2(0.0,  t.y)).rgb * 2.0;
      s += texture2D(tSrc, vUv + vec2(-t.x, -t.y)).rgb;
      s += texture2D(tSrc, vUv + vec2( t.x, -t.y)).rgb;
      s += texture2D(tSrc, vUv + vec2(-t.x,  t.y)).rgb;
      s += texture2D(tSrc, vUv + vec2( t.x,  t.y)).rgb;
      gl_FragColor = vec4(s * (1.0 / 16.0) * uWeight, 1.0);
    }
  `;

  // Final composite: scene + bloom + deep obsidian studio backdrop -> exposure -> AgX -> display
  const COMPOSITE_FRAG = /* glsl */ `
    precision highp float;
    uniform sampler2D tScene;
    uniform sampler2D tBloom;
    uniform float uBloomStrength;
    uniform float uExposure;
    uniform vec3 uBgColor;
    uniform vec3 uGlowColor;
    uniform float uGlowStrength;
    uniform vec2 uGlowCenter;
    uniform float uAspect;
    uniform float uVignette;
    uniform float uContrastPower;
    uniform float uSaturation;
    uniform float uTime;
    varying vec2 vUv;

    // --- AgX (Troy Sobotka / Benjamin Wrensch approximation, as used by Blender 4+/5+) ---
    vec3 agxContrastApprox(vec3 x) {
      vec3 x2 = x * x;
      vec3 x4 = x2 * x2;
      return 15.5 * x4 * x2 - 40.14 * x4 * x + 31.96 * x4
           - 6.868 * x2 * x + 0.4298 * x2 + 0.1191 * x - 0.00232;
    }
    vec3 agx(vec3 val) {
      const mat3 inMat = mat3(
        0.842479062253094, 0.0423282422610123, 0.0423756549057051,
        0.0784335999999992, 0.878468636469772, 0.0784336,
        0.0792237451477643, 0.0791661274605434, 0.879142973793104);
      const mat3 outMat = mat3(
        1.19687900512017, -0.0528968517574562, -0.0529716355144438,
        -0.0980208811401368, 1.15190312990417, -0.0980434501171241,
        -0.0990297440797205, -0.0989611768448433, 1.15107367264116);
      const float minEv = -12.47393;
      const float maxEv = 4.026069;
      val = inMat * max(val, vec3(1e-10));
      val = clamp(log2(val), minEv, maxEv);
      val = (val - minEv) / (maxEv - minEv);
      val = agxContrastApprox(val);
      // "Medium High Contrast" look
      val = pow(max(val, vec3(0.0)), vec3(uContrastPower));
      float l2 = dot(val, vec3(0.2126, 0.7152, 0.0722));
      val = l2 + uSaturation * (val - l2);
      val = outMat * val;
      return clamp(val, 0.0, 1.0);
    }

    float hash12(vec2 p) {
      vec3 p3 = fract(vec3(p.xyx) * 0.1031);
      p3 += dot(p3, p3.yzx + 33.33);
      return fract((p3.x + p3.y) * p3.z);
    }

    void main() {
      vec4 sceneTex = texture2D(tScene, vUv);
      vec3 col = sceneTex.rgb;

      // Deep obsidian studio backdrop (matches Blender IsCameraRay pitch black) + tight velvet halo
      vec2 p = (vUv - uGlowCenter) * vec2(uAspect, 1.0);
      float r = length(p);
      vec3 bg = uBgColor + uGlowColor * uGlowStrength * (exp(-r * r * 6.5) * 0.65 + exp(-r * 10.0) * 0.35);
      col += bg * (1.0 - clamp(sceneTex.a, 0.0, 1.0));

      if (uBloomStrength > 0.0) {
        col += texture2D(tBloom, vUv).rgb * uBloomStrength;
      }
      col *= uExposure;

      vec3 outCol = agx(col);

      // Subtle studio vignette
      vec2 vq = (vUv - 0.5) * vec2(uAspect, 1.0);
      outCol *= mix(1.0, smoothstep(1.35, 0.30, length(vq)), uVignette);

      // Dither to keep deep obsidian blacks silky smooth
      outCol += (hash12(gl_FragCoord.xy + fract(uTime) * 61.0) - 0.5) / 255.0;

      gl_FragColor = vec4(outCol, 1.0);
    }
  `;

  function makeTarget(w, h, opts) {
    const rt = new THREE.WebGLRenderTarget(
      Math.max(1, w),
      Math.max(1, h),
      Object.assign(
        {
          type: THREE.HalfFloatType,
          format: THREE.RGBAFormat,
          minFilter: THREE.LinearFilter,
          magFilter: THREE.LinearFilter,
          depthBuffer: false,
          stencilBuffer: false,
        },
        opts || {}
      )
    );
    rt.texture.generateMipmaps = false;
    return rt;
  }

  class YagtyPostFX {
    constructor(renderer, options) {
      const opts = options || {};
      this.renderer = renderer;
      this.levels = Math.max(2, Math.min(6, opts.levels || 6));
      this.maxLevels = this.levels;
      this.maxDpr = typeof opts.maxDpr === 'number' && opts.maxDpr > 0 ? Math.min(opts.maxDpr, 1.25) : 1.25;
      this.dpr = Math.min(this.renderer.getPixelRatio() || 1, this.maxDpr);
      this.width = 1;
      this.height = 1;
      this._sized = false;
      this._mipWidth = 0;
      this._mipHeight = 0;
      this._blackTex = null;
      this._tmpClearColor = new THREE.Color();

      const isWebGL2 = renderer.capabilities.isWebGL2;
      const defaultSamples = isWebGL2 ? 4 : 0;
      this.samples = typeof opts.samples === 'number' ? (isWebGL2 ? Math.max(0, opts.samples) : 0) : defaultSamples;
      this.sceneRT = makeTarget(1, 1, {
        depthBuffer: true,
        samples: this.samples,
      });

      // Lazily allocated only when bloomStrength > 0
      this.mips = [];

      this.quadCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
      this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
      this.quad.frustumCulled = false;
      this.quadScene = new THREE.Scene();
      this.quadScene.add(this.quad);

      this.downMat = new THREE.ShaderMaterial({
        uniforms: {
          tSrc: { value: null },
          uTexel: { value: new THREE.Vector2() },
          uPrefilter: { value: 0 },
          uThreshold: { value: new THREE.Vector4() },
        },
        vertexShader: FULLSCREEN_VERT,
        fragmentShader: DOWNSAMPLE_FRAG,
        depthTest: false,
        depthWrite: false,
        toneMapped: false,
      });

      this.upMat = new THREE.ShaderMaterial({
        uniforms: {
          tSrc: { value: null },
          uTexel: { value: new THREE.Vector2() },
          uRadius: { value: 1.0 },
          uWeight: { value: 1.0 },
        },
        vertexShader: FULLSCREEN_VERT,
        fragmentShader: UPSAMPLE_FRAG,
        blending: THREE.AdditiveBlending,
        transparent: true,
        depthTest: false,
        depthWrite: false,
        toneMapped: false,
      });

      this.compositeMat = new THREE.ShaderMaterial({
        uniforms: {
          tScene: { value: null },
          tBloom: { value: null },
          uBloomStrength: { value: 0.045 },
          uExposure: { value: 1.0 },
          uBgColor: { value: new THREE.Vector3(0.0005, 0.0005, 0.0008) },
          uGlowColor: { value: new THREE.Vector3(1.0, 0.85, 0.6) },
          uGlowStrength: { value: 0.006 },
          uGlowCenter: { value: new THREE.Vector2(0.5, 0.5) },
          uAspect: { value: 1.0 },
          uVignette: { value: 0.42 },
          uContrastPower: { value: 1.24 },
          uSaturation: { value: 1.18 },
          uTime: { value: 0 },
        },
        vertexShader: FULLSCREEN_VERT,
        fragmentShader: COMPOSITE_FRAG,
        depthTest: false,
        depthWrite: false,
        toneMapped: false,
      });

      this.params = {
        bloomStrength: typeof opts.bloomStrength === 'number' ? Math.max(0, opts.bloomStrength) : 0.045,
        bloomThreshold: typeof opts.bloomThreshold === 'number' ? opts.bloomThreshold : 2.8,
        bloomKnee: typeof opts.bloomKnee === 'number' ? opts.bloomKnee : 0.5,
        bloomRadius: typeof opts.bloomRadius === 'number' ? opts.bloomRadius : 0.78,
        exposure: typeof opts.exposure === 'number' ? opts.exposure : 1.0,
      };
    }

    _getBlackTexture() {
      if (!this._blackTex) {
        const tex = new THREE.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1, THREE.RGBAFormat);
        tex.minFilter = THREE.LinearFilter;
        tex.magFilter = THREE.LinearFilter;
        tex.generateMipmaps = false;
        tex.needsUpdate = true;
        this._blackTex = tex;
      }
      return this._blackTex;
    }

    _ensureAndSizeMips(w, h) {
      let mw = w;
      let mh = h;
      for (let i = 0; i < this.maxLevels; i++) {
        mw = Math.max(1, Math.floor(mw / 2));
        mh = Math.max(1, Math.floor(mh / 2));
        if (!this.mips[i]) {
          this.mips[i] = makeTarget(mw, mh);
        } else if (this.mips[i].width !== mw || this.mips[i].height !== mh) {
          this.mips[i].setSize(mw, mh);
        }
      }
      this._mipWidth = w;
      this._mipHeight = h;
    }

    setSize(width, height) {
      const pr = Math.min(this.renderer.getPixelRatio() || 1, this.maxDpr);
      const w = Math.max(1, Math.floor((Number(width) || 1) * pr));
      const h = Math.max(1, Math.floor((Number(height) || 1) * pr));
      const needMips = this.params.bloomStrength > 0;
      const mipsReady = !needMips || (
        this.mips.length >= this.maxLevels &&
        this._mipWidth === w &&
        this._mipHeight === h
      );
      if (
        this._sized &&
        this.width === w &&
        this.height === h &&
        this.dpr === pr &&
        this.sceneRT &&
        this.sceneRT.width === w &&
        this.sceneRT.height === h &&
        this.sceneRT.samples === this.samples &&
        mipsReady
      ) {
        return;
      }

      const sizeChanged = !this._sized || this.width !== w || this.height !== h;
      this.width = w;
      this.height = h;
      this.dpr = pr;
      this._sized = true;

      if (this.sceneRT && (this.sceneRT.width !== w || this.sceneRT.height !== h)) {
        this.sceneRT.setSize(w, h);
      }
      if (this.mips.length > 0 || needMips) {
        this._ensureAndSizeMips(w, h);
      }
      if (sizeChanged) {
        this.compositeMat.uniforms.uAspect.value = w / h;
      }
    }

    setBloom(strength, opts) {
      if (strength && typeof strength === 'object') {
        opts = strength;
        strength = opts.strength !== undefined ? opts.strength : opts.bloomStrength;
      }
      if (typeof strength === 'number' && Number.isFinite(strength)) {
        this.params.bloomStrength = Math.max(0, strength);
      }
      if (opts && typeof opts === 'object') {
        if (typeof opts.bloomThreshold === 'number') this.params.bloomThreshold = opts.bloomThreshold;
        else if (typeof opts.threshold === 'number') this.params.bloomThreshold = opts.threshold;
        if (typeof opts.bloomKnee === 'number') this.params.bloomKnee = opts.bloomKnee;
        else if (typeof opts.knee === 'number') this.params.bloomKnee = opts.knee;
        if (typeof opts.bloomRadius === 'number') this.params.bloomRadius = opts.bloomRadius;
        else if (typeof opts.radius === 'number') this.params.bloomRadius = opts.radius;
      }
    }

    setExposure(exposure) {
      if (typeof exposure === 'number' && Number.isFinite(exposure)) {
        this.params.exposure = exposure;
      }
    }

    setSamples(samples) {
      if (typeof samples === 'number' && this.renderer.capabilities.isWebGL2) {
        const nextSamples = Math.max(0, Math.round(samples));
        if (nextSamples !== this.samples || (this.sceneRT && this.sceneRT.samples !== nextSamples)) {
          this.samples = nextSamples;
          const prevW = this.width;
          const prevH = this.height;
          if (this.sceneRT) this.sceneRT.dispose();
          this.sceneRT = makeTarget(prevW, prevH, {
            depthBuffer: true,
            samples: nextSamples,
          });
        }
      }
    }

    setQuality(opts) {
      if (!opts) return;
      if (typeof opts.levels === 'number') {
        this.levels = Math.max(2, Math.min(this.maxLevels, Math.round(opts.levels)));
      }
      if (typeof opts.bloomRadius === 'number') {
        this.params.bloomRadius = opts.bloomRadius;
      }
      if (typeof opts.bloomStrength === 'number') {
        this.params.bloomStrength = Math.max(0, opts.bloomStrength);
      }
      if (typeof opts.samples === 'number') {
        this.setSamples(opts.samples);
      }
    }

    _blit(material, target, clear) {
      const r = this.renderer;
      this.quad.material = material;
      r.setRenderTarget(target);
      if (clear) r.clear(true, false, false);
      r.render(this.quadScene, this.quadCamera);
    }

    render(scene, camera, look) {
      const r = this.renderer;
      const p = this.params;
      const prevAutoClear = r.autoClear;
      const prevClearAlpha = r.getClearAlpha();
      const prevClearColor = r.getClearColor(this._tmpClearColor);

      // 1) HDR scene (transparent black clear so composite paints the studio backdrop)
      r.autoClear = true;
      r.setClearColor(0x000000, 0);
      r.setRenderTarget(this.sceneRT);
      r.clear(true, true, true);
      r.render(scene, camera);

      r.autoClear = false;

      const bloomActive = p.bloomStrength > 0;
      if (bloomActive) {
        if (this.mips.length < this.maxLevels || this._mipWidth !== this.width || this._mipHeight !== this.height) {
          this._ensureAndSizeMips(this.width, this.height);
        }

        // 2) Bloom downsample chain
        const knee = Math.max(1e-4, p.bloomThreshold * p.bloomKnee);
        this.downMat.uniforms.uThreshold.value.set(
          p.bloomThreshold,
          p.bloomThreshold - knee,
          knee * 2.0,
          0.25 / knee
        );
        let src = this.sceneRT.texture;
        let srcW = this.width;
        let srcH = this.height;
        for (let i = 0; i < this.levels; i++) {
          this.downMat.uniforms.tSrc.value = src;
          this.downMat.uniforms.uTexel.value.set(1 / srcW, 1 / srcH);
          this.downMat.uniforms.uPrefilter.value = i === 0 ? 1 : 0;
          this._blit(this.downMat, this.mips[i], true);
          src = this.mips[i].texture;
          srcW = this.mips[i].width;
          srcH = this.mips[i].height;
        }

        // 3) Bloom upsample chain (additive)
        for (let i = this.levels - 1; i > 0; i--) {
          const s = this.mips[i];
          this.upMat.uniforms.tSrc.value = s.texture;
          this.upMat.uniforms.uTexel.value.set(1 / s.width, 1 / s.height);
          this.upMat.uniforms.uRadius.value = p.bloomRadius;
          this.upMat.uniforms.uWeight.value = 1.0;
          this._blit(this.upMat, this.mips[i - 1], false);
        }
      }

      // 4) Composite to screen
      const u = this.compositeMat.uniforms;
      u.tScene.value = this.sceneRT.texture;
      u.tBloom.value = bloomActive ? this.mips[0].texture : this._getBlackTexture();
      u.uBloomStrength.value = bloomActive ? p.bloomStrength : 0.0;
      u.uExposure.value = p.exposure;
      if (look) {
        if (look.glowColor) u.uGlowColor.value.set(look.glowColor.r, look.glowColor.g, look.glowColor.b);
        if (typeof look.glowStrength === 'number') u.uGlowStrength.value = look.glowStrength;
        if (look.glowCenter) u.uGlowCenter.value.copy(look.glowCenter);
        if (typeof look.time === 'number') u.uTime.value = look.time;
      }
      this._blit(this.compositeMat, null, true);

      r.autoClear = prevAutoClear;
      r.setClearColor(prevClearColor, prevClearAlpha);
    }

    dispose() {
      if (this.sceneRT) {
        this.sceneRT.dispose();
        this.sceneRT = null;
      }
      if (Array.isArray(this.mips) && this.mips.length > 0) {
        for (let i = 0; i < this.mips.length; i++) {
          if (this.mips[i]) this.mips[i].dispose();
        }
      }
      this.mips = [];
      this._mipWidth = 0;
      this._mipHeight = 0;
      if (this._blackTex) {
        this._blackTex.dispose();
        this._blackTex = null;
      }
      this.downMat.dispose();
      this.upMat.dispose();
      this.compositeMat.dispose();
      this.quad.geometry.dispose();
    }
  }

  /* ------------------------------------------------------------------------
     GPU-Rendered High-Contrast Studio Reflection Dome (512×256 HalfFloat -> PMREM)
     Reproduces Blender's ShowroomStudioWorld + Key/Rim/Top Area Softboxes in ~1 ms
     ------------------------------------------------------------------------ */
  const ENV_DOME_FRAG = /* glsl */ `
    precision highp float;
    uniform vec3 uKeyColor;
    uniform vec3 uRimColor;
    uniform vec3 uTopColor;
    uniform float uKeyI;
    uniform float uRimI;
    uniform float uTopI;
    varying vec2 vUv;

    const float PI = 3.14159265359;
    const float TWO_PI = 6.28318530718;

    vec3 softboxContrib(vec3 dir, vec3 boxDir, float boxSize, vec3 boxCol) {
      float ang = acos(clamp(dot(dir, boxDir), -1.0, 1.0));
      if (ang >= boxSize * 1.55) return vec3(0.0);
      float f = 1.0 - smoothstep(boxSize * 0.65, boxSize * 1.15, ang);
      return boxCol * f;
    }

    void main() {
      float theta = (vUv.y - 0.5) * PI;
      float cosT = cos(theta);
      float sinT = sin(theta);
      float phi = (vUv.x - 0.5) * TWO_PI;
      vec3 dir = vec3(cosT * cos(phi), sinT, cosT * sin(phi));

      float waveArg = phi * 6.0 + sinT * 4.2 + 0.55 * sin(phi * 2.0 - sinT * 3.1);
      float rib = smoothstep(0.45, 0.88, 0.5 + 0.5 * sin(waveArg));
      float fine = smoothstep(0.78, 0.97, 0.5 + 0.5 * sin(phi * 14.0 - sinT * 7.5));
      float elev = 0.20 + 0.80 * smoothstep(-0.75, 0.55, sinT);

      float baseLum = (0.004 + rib * 1.45 + fine * 1.35) * elev;
      vec3 col = baseLum * (0.65 + 0.35 * uKeyColor);

      col += softboxContrib(dir, normalize(vec3(2.4, 1.5, 2.5)), 0.22, uKeyColor * uKeyI);
      col += softboxContrib(dir, normalize(vec3(-2.5, 1.3, -1.8)), 0.20, uRimColor * uRimI);
      col += softboxContrib(dir, normalize(vec3(0.2, 2.8, 1.1)), 0.17, uTopColor * uTopI);
      col += softboxContrib(dir, normalize(vec3(-2.3, 0.55, 2.1)), 0.19, uRimColor * (uRimI * 0.65));
      col += softboxContrib(dir, normalize(vec3(1.8, -0.35, 2.6)), 0.14, uKeyColor * (uKeyI * 0.45));
      col += softboxContrib(dir, normalize(vec3(-1.6, -0.4, -2.5)), 0.16, uKeyColor * (uKeyI * 0.40));

      gl_FragColor = vec4(min(col, vec3(60000.0)), 1.0);
    }
  `;

  let sharedEnvRT = null;
  let sharedEnvMat = null;
  let sharedEnvQuad = null;
  let sharedEnvScene = null;
  let sharedEnvCam = null;
  let sharedPmrem = null;
  let sharedPmremRenderer = null;

  function disposeEnvironmentResources() {
    if (sharedEnvRT) {
      sharedEnvRT.dispose();
      sharedEnvRT = null;
    }
    if (sharedEnvMat) {
      sharedEnvMat.dispose();
      sharedEnvMat = null;
    }
    if (sharedEnvQuad && sharedEnvQuad.geometry) {
      sharedEnvQuad.geometry.dispose();
      sharedEnvQuad = null;
    }
    sharedEnvScene = null;
    sharedEnvCam = null;
    if (sharedPmrem) {
      sharedPmrem.dispose();
      sharedPmrem = null;
    }
    sharedPmremRenderer = null;
  }

  function createStudioEnvironment(renderer, tint) {
    const t = tint || {};
    const key = t.key || [1.0, 0.94, 0.84];
    const rim = t.rim || [0.88, 0.94, 1.0];
    const top = t.top || [1.0, 0.96, 0.9];
    const keyI = t.keyI !== undefined ? t.keyI : 9.5;
    const rimI = t.rimI !== undefined ? t.rimI : 7.5;
    const topI = t.topI !== undefined ? t.topI : 5.5;

    try {
      if (sharedPmremRenderer !== renderer) {
        disposeEnvironmentResources();
        sharedPmremRenderer = renderer;
      }

      if (!sharedEnvRT) {
        sharedEnvRT = new THREE.WebGLRenderTarget(512, 256, {
          type: THREE.HalfFloatType,
          format: THREE.RGBAFormat,
          minFilter: THREE.LinearFilter,
          magFilter: THREE.LinearFilter,
          depthBuffer: false,
          stencilBuffer: false,
        });
        sharedEnvRT.texture.mapping = THREE.EquirectangularReflectionMapping;
        sharedEnvRT.texture.generateMipmaps = false;

        sharedEnvMat = new THREE.ShaderMaterial({
          uniforms: {
            uKeyColor: { value: new THREE.Vector3() },
            uRimColor: { value: new THREE.Vector3() },
            uTopColor: { value: new THREE.Vector3() },
            uKeyI: { value: keyI },
            uRimI: { value: rimI },
            uTopI: { value: topI },
          },
          vertexShader: FULLSCREEN_VERT,
          fragmentShader: ENV_DOME_FRAG,
          depthTest: false,
          depthWrite: false,
          toneMapped: false,
        });

        sharedEnvCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
        sharedEnvQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), sharedEnvMat);
        sharedEnvQuad.frustumCulled = false;
        sharedEnvScene = new THREE.Scene();
        sharedEnvScene.add(sharedEnvQuad);
      }

      if (!sharedPmrem) {
        sharedPmrem = new THREE.PMREMGenerator(renderer);
        sharedPmrem.compileEquirectangularShader();
      }

      const u = sharedEnvMat.uniforms;
      u.uKeyColor.value.set(key[0], key[1], key[2]);
      u.uRimColor.value.set(rim[0], rim[1], rim[2]);
      u.uTopColor.value.set(top[0], top[1], top[2]);
      u.uKeyI.value = keyI;
      u.uRimI.value = rimI;
      u.uTopI.value = topI;

      const prevTarget = renderer.getRenderTarget();
      const prevAutoClear = renderer.autoClear;
      renderer.autoClear = true;
      renderer.setRenderTarget(sharedEnvRT);
      renderer.clear(true, false, false);
      renderer.render(sharedEnvScene, sharedEnvCam);
      renderer.setRenderTarget(prevTarget);
      renderer.autoClear = prevAutoClear;

      const envRT = sharedPmrem.fromEquirectangular(sharedEnvRT.texture);
      return { rt: envRT, texture: envRT.texture };
    } catch (err) {
      if (THREE.PMREMGenerator && THREE.RoomEnvironment) {
        const pmrem = new THREE.PMREMGenerator(renderer);
        const room = new THREE.RoomEnvironment();
        const envRT = pmrem.fromScene(room, 0.04);
        room.dispose();
        pmrem.dispose();
        return { rt: envRT, texture: envRT.texture };
      }
      return null;
    }
  }

  window.YagtyPostFX = YagtyPostFX;
  window.YagtyCreateStudioEnvironment = createStudioEnvironment;
  window.YagtyDisposeEnvironmentResources = disposeEnvironmentResources;
})();
