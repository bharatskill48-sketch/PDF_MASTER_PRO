
import { CadViewer } from "@cadview/core";
import { dwgConverter } from "@cadview/dwg";

let viewer = null;

export function initializeCAD(canvas) {
  if (!canvas) {
    throw new Error("CAD canvas not found.");
  }

  if (viewer) {
    viewer.destroy();
  }

  viewer = new CadViewer(canvas, {
    theme: "dark",
    initialTool: "pan",
    formatConverters: [dwgConverter]
  });

  return viewer;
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

  await viewer.loadFile(file);
  viewer.fitToView();

  return {
    name: file.name,
    layers: viewer.getLayers()
  };
}

export function fitCADDrawing() {
  if (viewer) viewer.fitToView();
}

export function setCADTool(tool) {
  if (viewer) viewer.setTool(tool);
}

export function getCADLayers() {
  return viewer ? viewer.getLayers() : [];
}

export function setCADLayerVisibility(name, visible) {
  if (viewer) {
    viewer.setLayerVisible(name, visible);
  }
}

export function closeCADViewer() {
  if (viewer) {
    viewer.destroy();
    viewer = null;
  }
}
