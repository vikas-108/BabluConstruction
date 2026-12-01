const canvas = document.getElementById("storyCanvas");
const ctx = canvas.getContext("2d");
const hint = document.getElementById("canvasHint");
const $ = (id) => document.getElementById(id);

const state = {
  tool: "select",
  background: "linear-gradient(145deg,#6c5ce7,#d96ba8)",
  backgroundColor: null,
  elements: [],
  strokes: [],
  selectedCharacter: "😊",
  characterSize: 76,
  brushSize: 8,
  brushColor: "#ffffff",
  textColor: "#ffffff",
  fontSize: 42,
  fontFamily: "Arial",
  image: null,
  drawing: false,
  currentStroke: null,
  undo: [],
  redo: [],
  selectedElement: null,
};

const panels = [
  "welcomePanel",
  "textPanel",
  "drawPanel",
  "characterPanel",
  "backgroundPanel",
  "imagePanel",
];

function snapshot() {
  state.undo.push(
    JSON.stringify({
      background: state.background,
      backgroundColor: state.backgroundColor,
      elements: state.elements,
      strokes: state.strokes,
    }),
  );
  if (state.undo.length > 40) state.undo.shift();
  state.redo = [];
  updateHistoryButtons();
}
function restoreSnapshot(data) {
  const s = JSON.parse(data);
  state.background = s.background;
  state.backgroundColor = s.backgroundColor;
  state.elements = s.elements;
  state.strokes = s.strokes;
  render();
  renderLayers();
}
function undo() {
  if (!state.undo.length) return;
  state.redo.push(
    JSON.stringify({
      background: state.background,
      backgroundColor: state.backgroundColor,
      elements: state.elements,
      strokes: state.strokes,
    }),
  );
  restoreSnapshot(state.undo.pop());
  updateHistoryButtons();
}
function redo() {
  if (!state.redo.length) return;
  state.undo.push(
    JSON.stringify({
      background: state.background,
      backgroundColor: state.backgroundColor,
      elements: state.elements,
      strokes: state.strokes,
    }),
  );
  restoreSnapshot(state.redo.pop());
  updateHistoryButtons();
}
function updateHistoryButtons() {
  $("undoBtn").disabled = !state.undo.length;
  $("redoBtn").disabled = !state.redo.length;
}

function setTool(tool) {
  state.tool = tool;
  document
    .querySelectorAll(".tool")
    .forEach((b) => b.classList.toggle("active", b.dataset.tool === tool));
  panels.forEach((id) => $(id).classList.add("hidden"));
  const map = {
    select: "welcomePanel",
    text: "textPanel",
    draw: "drawPanel",
    erase: "drawPanel",
    character: "characterPanel",
    image: "imagePanel",
    background: "backgroundPanel",
  };
  $(map[tool] || "welcomePanel").classList.remove("hidden");
  $("panelTitle").textContent = {
    select: "Your story",
    text: "Add text",
    draw: "Draw & paint",
    erase: "Erase strokes",
    character: "Characters",
    image: "Add image",
    background: "Background",
  }[tool];
  if (tool === "image") $("imageUpload").click();
  if (tool === "draw" || tool === "erase")
    toast(
      tool === "erase"
        ? "Draw over a stroke to erase it."
        : "Draw directly on the canvas.",
    );
}
document
  .querySelectorAll(".tool")
  .forEach((b) => b.addEventListener("click", () => setTool(b.dataset.tool)));
document
  .querySelectorAll("[data-action]")
  .forEach((b) => b.addEventListener("click", () => setTool(b.dataset.action)));

function drawBackground(targetCtx, targetCanvas) {
  if (state.backgroundColor) {
    targetCtx.fillStyle = state.backgroundColor;
    targetCtx.fillRect(0, 0, targetCanvas.width, targetCanvas.height);
    return;
  }
  const g = state.background;
  const colors = [...g.matchAll(/#[0-9a-fA-F]{6}/g)].map((m) => m[0]);
  const grad = targetCtx.createLinearGradient(
    0,
    0,
    targetCanvas.width,
    targetCanvas.height,
  );
  if (colors.length >= 2) {
    grad.addColorStop(0, colors[0]);
    grad.addColorStop(1, colors[1]);
  } else {
    grad.addColorStop(0, "#6c5ce7");
    grad.addColorStop(1, "#d96ba8");
  }
  targetCtx.fillStyle = grad;
  targetCtx.fillRect(0, 0, targetCanvas.width, targetCanvas.height);
}
function drawElement(targetCtx, el) {
  targetCtx.save();
  targetCtx.translate(el.x, el.y);
  targetCtx.rotate(el.rotation || 0);
  if (el.type === "text") {
    targetCtx.fillStyle = el.color;
    targetCtx.font = `${el.weight || "600"} ${el.size}px "${el.font}"`;
    targetCtx.textAlign = "center";
    targetCtx.textBaseline = "middle";
    const lines = el.text.split("\n");
    const lineHeight = el.size * 1.2;
    lines.forEach((line, i) =>
      targetCtx.fillText(
        line,
        0,
        (i - (lines.length - 1) / 2) * lineHeight,
        460,
      ),
    );
  } else if (el.type === "character") {
    targetCtx.textAlign = "center";
    targetCtx.textBaseline = "middle";
    targetCtx.font = `${el.size}px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif`;
    targetCtx.fillText(el.character, 0, 0);
  } else if (el.type === "image" && el.imageObj) {
    targetCtx.drawImage(
      el.imageObj,
      -el.width / 2,
      -el.height / 2,
      el.width,
      el.height,
    );
  }
  targetCtx.restore();
}
function renderTo(targetCtx, targetCanvas) {
  drawBackground(targetCtx, targetCanvas);
  if (state.image) {
    const im = state.image,
      scale = Math.min(
        targetCanvas.width / im.width,
        targetCanvas.height / im.height,
      );
    const w = im.width * scale,
      h = im.height * scale;
    targetCtx.drawImage(
      im,
      (targetCanvas.width - w) / 2,
      (targetCanvas.height - h) / 2,
      w,
      h,
    );
  }
  state.strokes.forEach((stroke) => drawStroke(targetCtx, stroke));
  state.elements.forEach((el) => drawElement(targetCtx, el));
}
function drawStroke(targetCtx, stroke) {
  if (!stroke.points.length) return;
  targetCtx.save();
  targetCtx.lineCap = "round";
  targetCtx.lineJoin = "round";
  targetCtx.strokeStyle = stroke.color;
  targetCtx.lineWidth = stroke.size;
  if (stroke.erase) targetCtx.globalCompositeOperation = "destination-out";
  targetCtx.beginPath();
  targetCtx.moveTo(stroke.points[0].x, stroke.points[0].y);
  stroke.points.slice(1).forEach((p) => targetCtx.lineTo(p.x, p.y));
  if (stroke.points.length === 1) {
    targetCtx.lineTo(stroke.points[0].x + 0.1, stroke.points[0].y + 0.1);
  }
  targetCtx.stroke();
  targetCtx.restore();
}
function render() {
  renderTo(ctx, canvas);
  hint.classList.toggle(
    "hidden",
    !!(state.image || state.elements.length || state.strokes.length),
  );
}
function renderLayers() {
  const list = $("layerList");
  list.replaceChildren();
  $("layerCount").textContent = state.elements.length;
  if (!state.elements.length) {
    const p = document.createElement("p");
    p.className = "empty-layers";
    p.textContent = "Your added text and characters will appear here.";
    list.append(p);
    return;
  }
  [...state.elements].reverse().forEach((el) => {
    const row = document.createElement("div");
    row.className = "layer-item";
    const thumb = document.createElement("span");
    thumb.className = "layer-thumb";
    thumb.textContent =
      el.type === "text" ? "T" : el.type === "character" ? el.character : "▧";
    const name = document.createElement("span");
    name.textContent =
      el.type === "text"
        ? el.text.slice(0, 18) || "Text"
        : el.type === "character"
          ? "Character"
          : "Image";
    const del = document.createElement("button");
    del.textContent = "×";
    del.title = "Delete element";
    del.addEventListener("click", () => {
      snapshot();
      state.elements = state.elements.filter((x) => x.id !== el.id);
      render();
      renderLayers();
    });
    row.append(thumb, name, del);
    list.append(row);
  });
}
function toast(message) {
  const t = $("toast");
  t.textContent = message;
  t.classList.add("show");
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => t.classList.remove("show"), 2500);
}

$("addTextBtn").addEventListener("click", () => {
  const text = $("storyCopy").value.trim();
  if (!text) {
    toast("Write some text first.");
    return;
  }
  snapshot();
  state.elements.push({
    id: crypto.randomUUID(),
    type: "text",
    text,
    x: 270,
    y: 480,
    size: state.fontSize,
    color: state.textColor,
    font: state.fontFamily,
    weight: "600",
    rotation: 0,
  });
  render();
  renderLayers();
  $("storyCopy").value = "";
  toast("Text added. Drag it on the canvas to reposition.");
});
$("fontFamily").addEventListener(
  "change",
  (e) => (state.fontFamily = e.target.value),
);
$("fontSize").addEventListener("input", (e) => {
  state.fontSize = +e.target.value;
  $("fontSizeOut").value = e.target.value;
});
$("brushSize").addEventListener("input", (e) => {
  state.brushSize = +e.target.value;
  $("brushSizeOut").value = e.target.value;
});
$("characterSize").addEventListener("input", (e) => {
  state.characterSize = +e.target.value;
  $("characterSizeOut").value = e.target.value;
});
function colorButtons(container, callback) {
  $(container)
    .querySelectorAll(".swatch")
    .forEach((btn) =>
      btn.addEventListener("click", () => {
        $(container)
          .querySelectorAll(".swatch")
          .forEach((x) => x.classList.remove("selected"));
        btn.classList.add("selected");
        callback(btn.dataset.color);
      }),
    );
}
colorButtons("textColors", (c) => (state.textColor = c));
colorButtons("brushColors", (c) => (state.brushColor = c));
$("customTextColor").addEventListener(
  "input",
  (e) => (state.textColor = e.target.value),
);
$("customBrushColor").addEventListener(
  "input",
  (e) => (state.brushColor = e.target.value),
);
document.querySelectorAll(".character").forEach((btn) =>
  btn.addEventListener("click", () => {
    document
      .querySelectorAll(".character")
      .forEach((x) => x.classList.remove("selected"));
    btn.classList.add("selected");
    state.selectedCharacter = btn.dataset.character;
  }),
);
document.querySelectorAll(".background-choice").forEach((btn) =>
  btn.addEventListener("click", () => {
    snapshot();
    state.background = btn.dataset.bg;
    state.backgroundColor = null;
    document
      .querySelectorAll(".background-choice")
      .forEach((x) => x.classList.remove("selected"));
    btn.classList.add("selected");
    render();
  }),
);
$("solidBackground").addEventListener("input", (e) => {
  snapshot();
  state.backgroundColor = e.target.value;
  render();
});

function loadImage(file) {
  if (!file || !file.type.startsWith("image/")) {
    toast("Choose a valid image file.");
    return;
  }
  const reader = new FileReader();
  reader.onload = () => {
    const img = new Image();
    img.onload = () => {
      snapshot();
      state.image = img;
      render();
      toast("Image added to your story.");
    };
    img.src = reader.result;
  };
  reader.readAsDataURL(file);
}
$("imageUpload").addEventListener("change", (e) => {
  loadImage(e.target.files[0]);
  e.target.value = "";
});
$("uploadDrop").addEventListener("click", () => $("imageUpload").click());

function pointerPosition(event) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: ((event.clientX - rect.left) * canvas.width) / rect.width,
    y: ((event.clientY - rect.top) * canvas.height) / rect.height,
  };
}
function hitElement(p) {
  for (let i = state.elements.length - 1; i >= 0; i--) {
    const el = state.elements[i];
    const radius =
      el.type === "text"
        ? Math.max(80, el.text.length * el.size * 0.28)
        : el.type === "image"
          ? Math.max(el.width, el.height) / 2
          : el.size;
    if (Math.hypot(p.x - el.x, p.y - el.y) < radius + 20) return el;
  }
  return null;
}
let dragElement = null,
  dragOffset = null;
canvas.addEventListener("pointerdown", (e) => {
  const p = pointerPosition(e);
  if (state.tool === "draw" || state.tool === "erase") {
    snapshot();
    state.drawing = true;
    state.currentStroke = {
      color: state.brushColor,
      size: state.brushSize,
      erase: state.tool === "erase",
      points: [p],
    };
    state.strokes.push(state.currentStroke);
    canvas.setPointerCapture(e.pointerId);
    render();
    return;
  }
  if (state.tool === "character") {
    snapshot();
    state.elements.push({
      id: crypto.randomUUID(),
      type: "character",
      character: state.selectedCharacter,
      x: p.x,
      y: p.y,
      size: state.characterSize,
      rotation: 0,
    });
    render();
    renderLayers();
    return;
  }
  if (state.tool === "select") {
    const hit = hitElement(p);
    if (hit) {
      snapshot();
      dragElement = hit;
      dragOffset = { x: p.x - hit.x, y: p.y - hit.y };
      canvas.setPointerCapture(e.pointerId);
    }
  }
});
canvas.addEventListener("pointermove", (e) => {
  const p = pointerPosition(e);
  if (state.drawing && state.currentStroke) {
    state.currentStroke.points.push(p);
    render();
  } else if (dragElement) {
    dragElement.x = p.x - dragOffset.x;
    dragElement.y = p.y - dragOffset.y;
    render();
  }
});
function endPointer() {
  state.drawing = false;
  state.currentStroke = null;
  dragElement = null;
  renderLayers();
}
canvas.addEventListener("pointerup", endPointer);
canvas.addEventListener("pointercancel", endPointer);
$("clearDrawingBtn").addEventListener("click", () => {
  if (!state.strokes.length) return;
  snapshot();
  state.strokes = [];
  render();
  toast("Drawing layer cleared.");
});
$("clearAllBtn").addEventListener("click", () => {
  if (
    !confirm(
      "Clear the entire story? This cannot be undone after you close the editor.",
    )
  )
    return;
  snapshot();
  state.elements = [];
  state.strokes = [];
  state.image = null;
  render();
  renderLayers();
  toast("Story canvas cleared.");
});
$("undoBtn").addEventListener("click", undo);
$("redoBtn").addEventListener("click", redo);

$("previewBtn").addEventListener("click", () => {
  renderTo($("previewCanvas").getContext("2d"), $("previewCanvas"));
  $("previewDialog").showModal();
});
$("closePreview").addEventListener("click", () => $("previewDialog").close());

$("publishBtn").addEventListener("click", () => {
  if (!state.image && !state.elements.length && !state.strokes.length) {
    toast("Add something to your story before publishing.");
    return;
  }
  $("publishDialog").showModal();
});
$("confirmPublish").addEventListener("click", () => {
  renderTo(ctx, canvas);
  canvas.toBlob((blob) => {
    if (!blob) {
      toast("Could not export this story.");
      return;
    }
    const url = URL.createObjectURL(blob),
      a = document.createElement("a");
    a.href = url;
    a.download = `my-story-${Date.now()}.png`;
    a.click();
    URL.revokeObjectURL(url);
    $("publishDialog").close();
    toast("Story exported as an image. Connect a server to publish online.");
  }, "image/png");
});
updateHistoryButtons();
render();
renderLayers();
