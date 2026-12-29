import { eligible } from "./clinical-engine.js";
import { append, button, element } from "./ui.js";

const panInstructions = "Zoom in, then drag or use the arrow keys to pan.";

export function specimenImage(specimen) {
  const image = element("img", "diagnostic-image");
  image.src = new URL("../" + specimen.assetPath, import.meta.url).href;
  image.alt = specimen.alt;
  image.width = specimen.width;
  image.height = specimen.height;
  image.loading = "lazy";
  image.draggable = false;
  return image;
}

function position(mark, { x, y }) {
  mark.style.left = x * 100 + "%";
  mark.style.top = y * 100 + "%";
  return mark;
}

function createViewport(specimen, progress, hotspots, assessment, highlight) {
  const viewport = element("div", "workstation-viewport");
  viewport.tabIndex = 0;
  viewport.setAttribute("role", "region");
  viewport.setAttribute("aria-label", "Specimen image. Use the arrow keys to pan when zoomed.");
  const layer = element("div", "workstation-layer");
  layer.style.aspectRatio = specimen.width + " / " + specimen.height;
  viewport.style.setProperty("--specimen-ratio", String(specimen.width / specimen.height));
  const image = specimenImage(specimen);
  const failure = element("p", "image-error", "The specimen image could not load. Description: " + specimen.alt);
  failure.hidden = true;
  image.addEventListener("error", () => {
    failure.hidden = false;
    image.style.visibility = "hidden";
  }, { once: true });
  const hotspotLayer = element("div", "diagnostic-hotspots");
  const marks = element("div", "diagnostic-annotations");
  const status = element("p", "image-zoom", "100%");
  status.setAttribute("role", "status");
  let zoom = 1;
  let x = 0;
  let y = 0;
  let drag;

  const update = () => {
    const clamp = (value, bound) => Math.max(-bound, Math.min(value, bound));
    x = clamp(x, Math.max(0, (layer.offsetWidth * zoom - viewport.clientWidth) / 2));
    y = clamp(y, Math.max(0, (layer.offsetHeight * zoom - viewport.clientHeight) / 2));
    layer.style.transform = "translate(" + x + "px," + y + "px) scale(" + zoom + ")";
    layer.style.setProperty("--inverse-zoom", String(1 / zoom));
    viewport.classList.toggle("is-zoomed", zoom > 1);
    status.textContent = Math.round(zoom * 100) + "%";
    zoomOut.disabled = zoom === 1;
    zoomIn.disabled = zoom === 4;
  };
  const nudge = (change) => {
    zoom = Math.max(1, Math.min(4, zoom + change));
    update();
  };
  const reset = () => { zoom = 1; x = 0; y = 0; update(); };
  const zoomOut = button("Zoom out", () => nudge(-0.25), { className: "game-button image-control", disabled: true });
  const zoomIn = button("Zoom in", () => nudge(0.25), { className: "game-button image-control" });
  const controls = append(element("div", "workstation-controls"), zoomOut, status, zoomIn,
    button("Reset view", reset, { className: "game-button image-control" }));

  let unsubscribe;
  if (hotspots.length) {
    for (const marker of hotspots) {
      const number = specimen.hotspots.indexOf(marker) + 1;
      const target = button(String(number), () => assessment.choose(marker.id), { className: "image-hotspot" });
      target.dataset.optionId = marker.id;
      target.dataset.shortcut = String(number);
      target.dataset.side = marker.x < 0.4 ? "left" : "right";
      target.setAttribute("aria-label", marker.label);
      target.setAttribute("aria-keyshortcuts", String(number));
      hotspotLayer.append(position(target, marker));
    }
    unsubscribe = assessment.observeSelection((selected) => {
      for (const target of hotspotLayer.children) {
        target.setAttribute("aria-pressed", String(target.dataset.optionId === selected));
      }
    });
    const toggle = element("input");
    toggle.type = "checkbox";
    toggle.checked = true;
    toggle.addEventListener("change", () => { hotspotLayer.hidden = !toggle.checked; });
    controls.append(append(element("label", "annotation-control"), toggle, document.createTextNode("Show site markers")));
    controls.append(append(element("details", "hint"), element("summary", "", "Read the field description"),
      element("p", "", specimen.alt)));
  }
  const annotations = (specimen.annotations ?? []).filter((mark) => eligible(mark, progress));
  for (const mark of annotations) {
    marks.append(position(element("span", "image-annotation", mark.label), mark));
  }
  if (highlight) {
    const ring = position(element("span", "image-teaching-ring"), highlight);
    ring.setAttribute("aria-hidden", "true");
    marks.append(append(ring, element("span", "image-annotation", highlight.label)));
  }
  if (annotations.length || highlight) {
    const toggle = element("input");
    toggle.type = "checkbox";
    toggle.checked = true;
    toggle.addEventListener("change", () => { marks.hidden = !toggle.checked; });
    controls.append(append(element("label", "annotation-control"), toggle, document.createTextNode("Show released annotations")));
  }

  viewport.addEventListener("pointerdown", (event) => {
    if (zoom === 1 || event.button !== 0 || event.target.closest("button")) return;
    drag = { pointer: event.pointerId, startX: event.clientX - x, startY: event.clientY - y };
    viewport.setPointerCapture(event.pointerId);
    event.preventDefault();
  });
  viewport.addEventListener("pointermove", (event) => {
    if (drag?.pointer !== event.pointerId) return;
    x = event.clientX - drag.startX;
    y = event.clientY - drag.startY;
    update();
  });
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) {
    viewport.addEventListener(type, () => { drag = null; });
  }
  viewport.addEventListener("keydown", (event) => {
    if (event.target !== viewport) return;
    if (event.key === "+" || event.key === "=") nudge(0.25);
    else if (event.key === "-") nudge(-0.25);
    else if (zoom > 1 && event.key.startsWith("Arrow")) {
      if (event.key === "ArrowLeft") x += 35;
      if (event.key === "ArrowRight") x -= 35;
      if (event.key === "ArrowUp") y += 35;
      if (event.key === "ArrowDown") y -= 35;
      update();
    } else return;
    event.preventDefault();
  });
  return { viewport: append(viewport, append(layer, image, hotspotLayer, marks), failure), controls, unsubscribe };
}

export function imageWorkstation(specimen, progress, hotspots = [], assessment, highlight) {
  const root = element("section", "image-workstation");
  const heading = element("h3", "panel-title", specimen.title);
  const { viewport, controls } = createViewport(specimen, progress, hotspots, assessment, highlight);
  const full = button("Full screen", () => {
    const dialog = element("dialog", "workstation-fullscreen");
    dialog.setAttribute("aria-label", specimen.title + ", full screen specimen");
    const large = createViewport(specimen, progress, hotspots, assessment, highlight);
    const close = button("Close full screen", () => dialog.close(), { className: "game-button" });
    close.autofocus = true;
    append(dialog, append(element("header", "fullscreen-heading"), element("h2", "panel-title", specimen.title), close),
      large.viewport, large.controls, element("p", "workstation-instructions", panInstructions));
    dialog.addEventListener("close", () => {
      if (document.fullscreenElement === dialog) void document.exitFullscreen().catch(() => {});
      large.unsubscribe?.();
      dialog.remove();
      full.focus();
    }, { once: true });
    root.append(dialog);
    dialog.showModal();
    if (dialog.requestFullscreen) void dialog.requestFullscreen().catch(() => {});
  }, { className: "game-button image-control" });
  controls.append(full);
  return append(root, heading, viewport, controls,
    element("p", "workstation-instructions", panInstructions));
}
