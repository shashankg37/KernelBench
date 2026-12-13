import { useEffect, useRef } from 'react';
import { mountAnimation } from './vendor/modal-workload-animation';

// The trainer flow is the three-panel animation shown in the reference.
const animation = {
  variant: 5,
  settings: {
    modalityShape: 'hexagon', codeReveal: 'chunks', chunkFadeEase: 'smooth',
    lineSpeed: '440', clickSpeed: '1.75', flowColorStart: '20',
    flowTravel: '1100', flowSpeed: '500', trainerActivity: '1.5',
    flowSpacing: '400', flowRays: '3', flowFade: '1700',
    spreadEase: 'linear', activeCells: '374', spreadDuration: '1500',
    cellFade: '600', idlePace: '1', postExecutionPause: '0',
    rotationTurns: '2', rotationDuration: '2.15', deployDuration: '2.45',
    rotationEase: 'smooth', typeSpeed: '42', enterDur: '1.4',
    executionPause: '450', holdDur: '200', floatAmount: '3',
    magnetStrength: '2', bounceIntensity: '1', highlightSpeed: '0.5',
    reflowDur: '6000', spinDur: '5.3', spinDir: '1',
  },
};

export default function OptimizationAnimation() {
  const stage = useRef(null);
  useEffect(() => {
    const element = stage.current;
    const motion = matchMedia('(prefers-reduced-motion: reduce)');
    let player;
    let visible = false;
    let disposed = false;
    function syncPlayback() {
      const active = visible && !document.hidden;
      if (!player) {
        if (!active) return;
        player = mountAnimation(element, animation, motion.matches);
        player.start().catch(error => {
          if (!disposed) console.error('Unable to start optimization animation', error);
        });
      }
      player.setActive(active);
    }
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      syncPlayback();
    });
    function restart() {
      player?.destroy();
      player = undefined;
      syncPlayback();
    }
    observer.observe(element);
    document.addEventListener('visibilitychange', syncPlayback);
    motion.addEventListener('change', restart);
    return () => {
      disposed = true;
      observer.disconnect();
      document.removeEventListener('visibilitychange', syncPlayback);
      motion.removeEventListener('change', restart);
      player?.destroy();
    };
  }, []);

  return <figure className="signin-compute" aria-label="Triton candidates flow through GPU verification and kernel review">
    <div ref={stage} className="signin-compute-flow" aria-hidden="true">
      <div className="stage-inner" data-part="stageInner">
        <canvas data-part="flowCanvas" width="1398" height="1080" hidden />
        <div className="flow-text" data-part="flowText" hidden />
        <canvas data-part="sandboxGrid" width="1398" height="1080" hidden />
        <canvas data-part="trainingGrid" width="1398" height="1080" hidden />
        <div data-part="trainingCode" hidden>
          <pre data-part="trainingText" /><span data-part="trainingHighlight" />
        </div>
        <div data-part="terminal" hidden>
          <span className="cmd-modal" /><span data-part="commandSpace" />
          <span data-part="commandContent"><span data-part="cmdAction" /></span>
          <div data-part="highlight" />
        </div>
        <div data-part="ring" hidden />
      </div>
    </div>
    <figcaption>Generate. Verify. Benchmark. Review.</figcaption>
  </figure>;
}
