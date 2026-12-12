// Surface points for the four KernelBench glyph models: frame, stack, cluster, and steps.
const models = [
  [[0, -.75, 0, 1.65, .24, 1.15], [0, .75, 0, 1.65, .24, 1.15],
    [-.71, 0, 0, .24, 1.32, 1.15], [.71, 0, 0, .24, 1.32, 1.15]],
  [-.58, 0, .58].map(y => [0, y, 0, 1.65, .25, 1.28]),
  [-.63, 0, .63].flatMap((y, row) => [-.48, .48].map(x =>
    [x, y, row % 2 ? .2 : -.1, .36, .35, .37])),
  [-.56, 0, .56].map((x, i) => [x, .43 - i * .27, 0, .55, .5 + i * .54, 1.15]),
];

function surfacePoints(boxes) {
  const points = [];
  for (const box of boxes) {
    const center = box.slice(0, 3);
    const size = box.slice(3);
    for (let axis = 0; axis < 3; axis++) {
      const horizontal = (axis + 1) % 3;
      const vertical = (axis + 2) % 3;
      const columns = Math.ceil(size[horizontal] * 12);
      const rows = Math.ceil(size[vertical] * 12);
      for (const direction of [-1, 1]) {
        for (let row = 0; row < rows; row++) {
          for (let column = 0; column < columns; column++) {
            const position = [...center];
            position[axis] += size[axis] * direction / 2;
            position[horizontal] += ((column + .5) / columns - .5) * size[horizontal];
            position[vertical] += ((row + .5) / rows - .5) * size[vertical];
            points.push({ position, axis, direction, glyph: '01·+'[(row * 3 + column + axis) % 4] });
          }
        }
      }
    }
  }
  return points;
}

const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const glyphColors = ['#224d26', '#3b8239', '#62bd48', '#a7e965', '#d4f493'];

function mountReviewModel(canvas) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const points = surfacePoints(models[Number(canvas.dataset.reviewModel)]);
  const card = canvas.closest('.review-motion-card');
  let angle = .52 + Number(canvas.dataset.reviewModel) * .17;
  let frame = 0;
  let lastTime = 0;
  let visible = false;

  function draw(time) {
    frame = 0;
    const focused = card.matches(':hover, :focus-visible');
    if (!reducedMotion.matches && lastTime) angle += Math.min(time - lastTime, 48) * (focused ? .002 : .00055);
    lastTime = time;
    const yaw = Math.cos(angle);
    const yawSin = Math.sin(angle);
    const pitch = .29;
    const pitchCos = Math.cos(pitch);
    const pitchSin = Math.sin(pitch);
    const facing = [-yawSin * pitchCos, pitchSin, yaw * pitchCos];
    const projected = [];
    for (const { position: [x, y, z], axis, direction, glyph } of points) {
      const light = facing[axis] * direction;
      if (light <= 0) continue;
      const flatDepth = z * yaw - x * yawSin;
      const depth = flatDepth * pitchCos + y * pitchSin;
      const scale = 80 / (1 - depth * .12);
      const screenX = canvas.width / 2 + (x * yaw + z * yawSin) * scale;
      const screenY = canvas.height / 2 + (y * pitchCos - flatDepth * pitchSin) * scale;
      projected.push({ screenX, screenY, depth, light, glyph });
    }
    projected.sort((a, b) => a.depth - b.depth);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.font = 'bold 7px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const { screenX, screenY, depth, light, glyph } of projected) {
      const sweep = reducedMotion.matches ? 0 : Math.sin(screenY * .1 - time / 230) * .65;
      const shade = Math.max(0, Math.min(4, Math.floor(1 + light * 2 + depth + sweep + Number(focused))));
      ctx.fillStyle = glyphColors[shade];
      ctx.fillText(glyph, screenX, screenY);
    }
    if (visible && !reducedMotion.matches) frame = requestAnimationFrame(draw);
  }

  function refresh() {
    cancelAnimationFrame(frame);
    lastTime = 0;
    if (visible) draw(performance.now());
  }

  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    refresh();
  }).observe(card);
  reducedMotion.addEventListener('change', refresh);
  draw(0);
}

document.querySelectorAll('[data-review-model]').forEach(mountReviewModel);
