export const tolerancePresets = {
  fp32: { rtol: '0.00001', atol: '0.00001' },
  fp16: { rtol: '0.001', atol: '0.001' },
  bf16: { rtol: '0.01', atol: '0.01' },
};

export function parseShapeCases(text, defaultSeed) {
  let values;
  try { values = JSON.parse(text); }
  catch { throw new Error('Shapes must be valid JSON.'); }
  const seed = Number(defaultSeed);
  if (!Number.isSafeInteger(seed)) throw new Error('The default seed must be an integer.');
  if (!Array.isArray(values) || !values.length || values.length > 32) {
    throw new Error('Provide between 1 and 32 shape cases.');
  }
  const cases = values.map(value => {
    const item = Array.isArray(value) ? { shape: value, seed } : value;
    if (!item || typeof item !== 'object' || Object.keys(item).some(key => !['shape', 'seed'].includes(key)) ||
        !Array.isArray(item.shape) || !item.shape.length || item.shape.length > 8 ||
        !item.shape.every(n => Number.isSafeInteger(n) && n > 0) || !Number.isSafeInteger(item.seed ?? seed)) {
      throw new Error('Each case needs 1–8 positive integer dimensions and an integer seed.');
    }
    return { shape: item.shape, seed: item.seed ?? seed };
  });
  if (new Set(cases.map(item => JSON.stringify([item.shape, item.seed]))).size !== cases.length) {
    throw new Error('Shape and seed pairs must be unique.');
  }
  return cases;
}
