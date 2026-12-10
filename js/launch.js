/**
 * WAYANAD DISTRICT POLICE CO-OPERATIVE SOCIETY LTD. NO. W 208
 * Ceremonial Website Inauguration Controller
 *
 * Manual-only activation. Optional MP3 or gentle Web Audio fanfare fallback.
 * Complete sequence (~6.5s):
 *   1. Wait indefinitely on closed curtains until manual Launch Website click
 *   2. Disable repeated activation & request fullscreen where supported
 *   3. Fade out inauguration title & button (600ms)
 *   4. Open left & right velvet curtains (3000ms)
 *   5. Fade in existing WDPCS logo & tagline (~2000ms hold)
 *   6. Fade out brand reveal (600ms) & navigate to index.html
 */
(function () {
  'use strict';

  var CONFIG = Object.assign({
    destinationUrl: 'index.html',
    optionalAudioSrc: 'assets/audio/inauguration-fanfare.mp3',
    overlayFadeMs: 600,
    curtainOpenMs: 3000,
    brandHoldMs: 2100,
    brandFadeOutMs: 600,
    reducedMotionHoldMs: 1800
  }, window.WDPCS_LAUNCH_CONFIG || {});

  document.addEventListener('DOMContentLoaded', function () {
    var stage = document.getElementById('ceremonyStage');
    var launchBtn = document.getElementById('launchWebsiteBtn');
    var audioEl = document.getElementById('ceremonyAudio');
    var hasLaunched = false;

    if (!stage || !launchBtn) return;

    function requestStageFullscreen() {
      try {
        var el = document.documentElement;
        var req = el.requestFullscreen || el.webkitRequestFullscreen || el.msRequestFullscreen;
        if (typeof req === 'function' && !document.fullscreenElement) {
          var maybePromise = req.call(el);
          if (maybePromise && typeof maybePromise.catch === 'function') {
            maybePromise.catch(function () {});
          }
        }
      } catch (_) {
        // Ignore fullscreen blocks silently so ceremony proceeds smoothly
      }
    }

    // Dignified warm brass/chime chord synthesis if no external MP3 is supplied
    function playSynthFanfareFallback() {
      try {
        var AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return;
        var ctx = new AudioCtx();
        var master = ctx.createGain();
        master.gain.setValueAtTime(0.0001, ctx.currentTime);
        master.gain.exponentialRampToValueAtTime(0.14, ctx.currentTime + 0.6);
        master.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 5.8);
        master.connect(ctx.destination);

        // Warm C-major 9th ceremonial chord swell (C4, E4, G4, D5)
        var notes = [261.63, 329.63, 392.00, 587.33];
        notes.forEach(function (freq, idx) {
          var osc = ctx.createOscillator();
          var g = ctx.createGain();
          osc.type = idx % 2 === 0 ? 'triangle' : 'sine';
          osc.frequency.setValueAtTime(freq, ctx.currentTime + idx * 0.14);
          g.gain.setValueAtTime(0.0001, ctx.currentTime + idx * 0.14);
          g.gain.exponentialRampToValueAtTime(0.22 / notes.length, ctx.currentTime + idx * 0.14 + 0.45);
          osc.connect(g);
          g.connect(master);
          osc.start(ctx.currentTime + idx * 0.14);
          osc.stop(ctx.currentTime + 6.0);
        });
      } catch (_) {
        // Audio is strictly optional; ignore unsupported environments
      }
    }

    function startCeremonialAudio() {
      try {
        if (audioEl && CONFIG.optionalAudioSrc) {
          audioEl.src = CONFIG.optionalAudioSrc;
          audioEl.volume = 0.75;
          var p = audioEl.play();
          if (p && typeof p.catch === 'function') {
            p.catch(function () {
              playSynthFanfareFallback();
            });
          }
          return;
        }
      } catch (_) {}
      playSynthFanfareFallback();
    }

    function navigateHome() {
      window.location.href = CONFIG.destinationUrl;
    }

    function runCeremony() {
      if (hasLaunched) return;
      hasLaunched = true;

      launchBtn.disabled = true;
      launchBtn.setAttribute('aria-disabled', 'true');

      requestStageFullscreen();
      startCeremonialAudio();

      var prefersReducedMotion = window.matchMedia &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;

      // Step 4: Fade out inauguration title & Launch Website button
      stage.classList.add('is-launching');

      if (prefersReducedMotion) {
        setTimeout(function () {
          stage.classList.add('curtains-open', 'is-revealing');
        }, 300);
        setTimeout(function () {
          stage.classList.add('is-fading-out');
        }, 300 + CONFIG.reducedMotionHoldMs);
        setTimeout(navigateHome, 300 + CONFIG.reducedMotionHoldMs + 450);
        return;
      }

      // Step 5: Open left and right curtains over 3 seconds
      setTimeout(function () {
        stage.classList.add('curtains-open');
      }, CONFIG.overlayFadeMs);

      // Step 6: Reveal WDPCS logo and tagline smoothly as curtains part
      var revealStartMs = CONFIG.overlayFadeMs + Math.round(CONFIG.curtainOpenMs * 0.55);
      setTimeout(function () {
        stage.classList.add('is-revealing');
      }, revealStartMs);

      // Step 7 & 8: Hold brand reveal (~2s), fade out, and navigate to index.html
      var fullOpenMs = CONFIG.overlayFadeMs + CONFIG.curtainOpenMs;
      var fadeOutStartMs = fullOpenMs + CONFIG.brandHoldMs;

      setTimeout(function () {
        stage.classList.add('is-fading-out');
      }, fadeOutStartMs);

      setTimeout(navigateHome, fadeOutStartMs + CONFIG.brandFadeOutMs);
    }

    launchBtn.addEventListener('click', runCeremony);
  });
})();
