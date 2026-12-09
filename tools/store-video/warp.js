(() => {
  if (!globalThis.__warp) {
    const realPerf = performance.now.bind(performance),
      realDate = Date.now.bind(Date);
    const w = (globalThis.__warp = {
      k: 1,
      paused: false,
      baseReal: realPerf(),
      baseVirt: realPerf(),
      offset: realDate() - realPerf(),
      realPerf,
      realDate,
    });
    w.virt = () =>
      w.paused ? w.baseVirt : w.baseVirt + (realPerf() - w.baseReal) / w.k;
    w.set = (k, paused = false) => {
      const v = w.virt();
      w.baseVirt = v;
      w.baseReal = realPerf();
      w.k = k;
      w.paused = paused;
      return v;
    };
    performance.now = () => w.virt();
    Date.now = () => Math.round(w.offset + w.virt());
  }
  return JSON.stringify({
    k: globalThis.__warp.k,
    own: Object.getOwnPropertyNames(performance).includes("now"),
  });
})();
