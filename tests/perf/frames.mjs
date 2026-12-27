// node tests/perf/run.cjs --frames. Requires WebGL. Use rAF presentation
// intervals, including browser work outside renderer.render(), not object counts.
export async function measureFrames(runtime, layer, out) {
  const stage = canvas.stage;
  const raf = () => new Promise(resolve => requestAnimationFrame(resolve));
  const mean = values => values.reduce((a,b) => a+b, 0) / values.length;
  const round = x => Math.round(100*x)/100;
  runtime.studio.setTool("select",{toggle:false});
  for (const app of document.querySelectorAll(".application")) app.style.display="none";
  stage.addChild(layer);
  const renderer = new PIXI.Renderer({ width:1400, height:900, view:canvas.app.view, resolution:1, antialias:false });
  let disabled = false;
  try {
    for (const active of [true,false]) {
      if (!active) {
        runtime.ui.life.toggle("alerts");
        disabled = true;
      }
      await raf(); await raf();
      for (const [mode,scale] of [["far",.21],["pan",.84],["zoom",.25]]) {
        const frames = [];
        let last;
        for (let i=-16; i<=72; i++) {
          const time = await raf();
          const a = i*Math.PI/36;
          const k = mode==="zoom" ? scale+.33*(1-Math.cos(a)) : scale;
          stage.position.set(700-k*(2750+810*Math.sin(a)),450-k*(1720+300*Math.cos(a)));
          stage.scale.set(k);
          stage.transform.updateTransform(PIXI.Transform.IDENTITY);
          Hooks.callAll("canvasPan",canvas,{scale:k});
          renderer.render(stage);
          if (i>0) frames.push(time-last);
          last=time;
        }
        frames.sort((a,b)=>a-b);
        const hasAlerts=layer.renderer.signals.entries.some(e=>e.item.flag);
        if (hasAlerts!==active) throw Error("Unexpected alert visibility in "+mode);
        out[mode+(active?"On":"Off")] = {
          fps:round(1000/mean(frames)), ms:round(mean(frames)),
          p95:round(frames[Math.ceil(frames.length*.95)-1]), over25:frames.filter(t=>t>25).length
        };
      }
    }
  } finally {
    if (disabled) runtime.ui.life.toggle("alerts");
    renderer.destroy(false);
  }
}
