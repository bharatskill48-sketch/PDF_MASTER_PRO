
import { CadViewer } from "@cadview/core";
import { dwgConverter, initWasm } from "@cadview/dwg";

let viewer = null;
let currentFile = null;

export function initializeCAD(canvas) {
  if (!canvas) {
    throw new Error("CAD canvas not found.");
  }

  if (viewer) {
    viewer.destroy();
    viewer = null;
  }

  viewer = new CadViewer(canvas, {
    theme: "dark",
    initialTool: "pan",
    formatConverters: [dwgConverter]
  });

  return viewer;
}

export async function preloadCADEngine() {
  await initWasm();
}

export async function openCADFile(file) {
  if (!viewer) {
    throw new Error("CAD viewer is not initialized.");
  }

  if (!file) {
    throw new Error("Please select a CAD file.");
  }

  const extension = file.name.split(".").pop().toLowerCase();

  if (!["dwg", "dxf"].includes(extension)) {
    throw new Error("Only DWG and DXF files are supported.");
  }

  currentFile = file;

  await viewer.loadFile(file);
  viewer.fitToView();

  return {
    name: file.name,
    size: file.size,
    layers: viewer.getLayers()
  };
}

export function fitCADDrawing() {
  viewer?.fitToView();
}

export function setCADTool(tool = "pan") {
  viewer?.setTool(tool);
}

export function getCADLayers() {
  return viewer ? viewer.getLayers() : [];
}

export function setCADLayerVisibility(name, visible) {
  viewer?.setLayerVisible(name, visible);
}

export function closeCADViewer() {
  if (viewer) {
    viewer.destroy();
    viewer = null;
  }

  currentFile = null;
}
