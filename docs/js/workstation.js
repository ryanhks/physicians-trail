import { eligible } from "./clinical-engine.js";
import { append, button, element } from "./ui.js";

const panInstructions = "Zoom in, then drag or use the arrow keys to pan.";

let descriptionSerial = 0;

function specimenView(specimen, progress) {
  const description = append(element("details", "hint specimen-description"),
    element("summary", "", "Read the image description"), element("p", "", specimen.alt));
  // A closed details subtree can disappear from the accessibility tree.
  // Keep the referenced text available regardless of the disclosure state.
  const references = element("div");
  references.hidden = true;
  const siteIds = new Map();
  const sites = element("ul");
  for (const marker of specimen.hotspots ?? []) {
    if (marker.requires?.length && (!progress || !eligible(marker, progress))) continue;
    const detail = element("span", "", marker.description);
    detail.id = "specimen-site-" + ++descriptionSerial;
    siteIds.set(marker.id, detail.id);
    references.append(detail);
    sites.append(append(element("li"), element("strong", "", marker.label + " · "), marker.description));
  }
  if (sites.childElementCount) description.append(sites);

  const notice = element("span");
  notice.setAttribute("role", "status");
  const retry = button("Retry image", () => {
    notice.textContent = "Loading image…";
    image.loading = "eager";
    image.src = image.src;
  }, { className: "game-button image-control" });
  retry.hidden = true;
  const failure = append(element("div", "image-error"), notice, retry);
  const image = element("img", "diagnostic-image");
  image.addEventListener("error", () => {
    image.hidden = true;
    description.open = true;
    notice.textContent = "Image unavailable. Read the description below.";
    retry.hidden = false;
  });
  image.addEventListener("load", () => {
    image.hidden = false;
    if (document.activeElement === retry) description.querySelector("summary").focus();
    retry.hidden = true;
    notice.textContent = "";
  });
  image.alt = specimen.alt;
  image.width = specimen.width;
  image.height = specimen.height;
  image.loading = "lazy";
  image.draggable = false;
  image.src = new URL("../" + specimen.assetPath, import.meta.url).href;
  return { image, failure, description, siteIds, references };
}

export function codexFigure(specimen) {
  const { image, failure, description } = specimenView(specimen);
  return append(element("figure", "codex-specimen"), image, element("figcaption", "", specimen.title),
    failure, description);
}

function position(mark, { x, y }) {
  mark.style.left = x * 100 + "%";
  mark.style.top = y * 100 + "%";
  return mark;
}

function createViewport(specimen, progress, hotspots, assessment, highlight, fullscreen = false) {
  const viewport = element("div", "workstation-viewport");
  viewport.tabIndex = 0;
  viewport.setAttribute("role", "region");
  viewport.setAttribute("aria-label", "Specimen image. Use the arrow keys to pan when zoomed.");
  const layer = element("div", "workstation-layer");
  layer.style.aspectRatio = specimen.width + " / " + specimen.height;
  viewport.style.setProperty("--specimen-ratio", String(specimen.width / specimen.height));
  const { image, failure, description, siteIds, references } = specimenView(specimen, progress);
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
  const small = Math.max(specimen.width, specimen.height) <= 256;
  const sourceSize = button("Source size", () => reset(!layer.style.maxWidth), { className: "game-button image-control" });
  sourceSize.setAttribute("aria-pressed", "false");
  const reset = (original = false) => {
    layer.style.maxWidth = original ? specimen.width + "px" : "";
    sourceSize.setAttribute("aria-pressed", String(original));
    zoom = 1;
    x = y = 0;
    update();
  };
  const zoomOut = button("Zoom out", () => nudge(-0.25), { className: "game-button image-control", disabled: true });
  const zoomIn = button("Zoom in", () => nudge(0.25), { className: "game-button image-control" });
  const controls = append(element("div", "workstation-controls"), zoomOut, status, zoomIn,
    button("Reset view", () => reset(), { className: "game-button image-control" }), small && sourceSize);
  const instructions = element("p", "workstation-instructions", small
    ? "Source image · " + specimen.width + " × " + specimen.height + " pixels. Zoom enlarges existing detail. " + panInstructions
    : panInstructions);
  const footer = append(element("div", "workstation-footer"), failure, controls, instructions, description, references);
  function showImageControls(visible) {
    viewport.hidden = !visible;
    controls.hidden = !visible;
    instructions.hidden = !visible;
  }
  image.addEventListener("error", () => showImageControls(false));
  image.addEventListener("load", () => showImageControls(true));

  let unsubscribe;
  if (hotspots.length) {
    for (const marker of hotspots) {
      const number = specimen.hotspots.indexOf(marker) + 1;
      const target = button(String(number), () => assessment.choose(marker.id), { className: "image-hotspot" });
      target.dataset.optionId = marker.id;
      target.dataset.shortcut = String(number);
      target.dataset.side = marker.x < 0.4 ? "left" : "right";
      target.setAttribute("aria-label", marker.label);
      target.setAttribute("aria-describedby", siteIds.get(marker.id));
      if (!fullscreen) assessment.describeOption(marker.id, siteIds.get(marker.id));
      target.addEventListener("focus", () => {
        if (zoom === 1 || !target.matches(":focus-visible")) return;
        x = (0.5 - marker.x) * layer.offsetWidth * zoom;
        y = (0.5 - marker.y) * layer.offsetHeight * zoom;
        update();
      });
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
  }
  const annotations = (specimen.annotations ?? []).filter((mark) => eligible(mark, progress));
  function addRing(point) {
    const ring = position(element("span", "image-teaching-ring"), point);
    ring.setAttribute("aria-hidden", "true");
    marks.append(append(ring, element("span", "image-annotation", point.label)));
  }
  for (const mark of annotations) {
    if (mark.ring) addRing(mark);
    else marks.append(position(element("span", "image-annotation", mark.label), mark));
  }
  if (highlight) addRing(highlight);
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
  return { viewport: append(viewport, append(layer, image, hotspotLayer, marks)), controls, footer, unsubscribe };
}

export function imageWorkstation(specimen, progress, hotspots = [], assessment, highlight) {
  const root = element("section", "image-workstation");
  const heading = element("h3", "panel-title", specimen.title);
  const { viewport, controls, footer } = createViewport(specimen, progress, hotspots, assessment, highlight);
  const full = button("Full screen", () => {
    const dialog = element("dialog", "workstation-fullscreen");
    dialog.setAttribute("aria-label", specimen.title + ", full screen specimen");
    const large = createViewport(specimen, progress, hotspots, assessment, highlight, true);
    const close = button("Close full screen", () => dialog.close(), { className: "game-button" });
    close.autofocus = true;
    append(dialog, append(element("header", "fullscreen-heading"), element("h2", "panel-title", specimen.title), close),
      large.viewport, large.footer);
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
  return append(root, heading, viewport, footer);
}
