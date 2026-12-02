
import DxfParser from "https://cdn.jsdelivr.net/npm/dxf-parser@1.1.2/dist/dxf-parser.js";

let scene, camera, renderer, group;
let initialized = false;

export function initCadViewer() {
  const canvas = document.getElementById("cad-canvas");
  const pdfCanvas = document.getElementById("pdf-canvas");

  if (!canvas) throw new Error("CAD canvas not found");

  if (pdfCanvas) pdfCanvas.style.display = "none";
  canvas.style.display = "block";

  if (initialized) return;
  initialized = true;

  scene = new THREE.Scene();
  scene.background = new THREE.Color(0x10291d);

  camera = new THREE.OrthographicCamera(-100,100,100,-100,0.1,10000);
  camera.position.set(0,0,1000);

  renderer = new THREE.WebGLRenderer({
    canvas,
    antialias:true,
    alpha:false
  });

  renderer.setPixelRatio(Math.min(devicePixelRatio,2));

  group = new THREE.Group();
  scene.add(group);

  function resize(){
    const w=canvas.clientWidth || innerWidth;
    const h=canvas.clientHeight || innerHeight;

    renderer.setSize(w,h,false);

    const aspect=w/h;
    const size=100/camera.zoom;

    camera.left=-size*aspect;
    camera.right=size*aspect;
    camera.top=size;
    camera.bottom=-size;

    camera.updateProjectionMatrix();
    renderer.render(scene,camera);
  }

  window.addEventListener("resize",resize);
  resize();

  function animate(){
    requestAnimationFrame(animate);
    renderer.render(scene,camera);
  }
  animate();

  canvas.addEventListener("wheel",e=>{
    e.preventDefault();
    camera.zoom *= e.deltaY < 0 ? 1.12 : 0.89;
    camera.zoom=Math.max(0.02,Math.min(100,camera.zoom));
    camera.updateProjectionMatrix();
  },{passive:false});

  let lastX=0,lastY=0,drag=false;

  canvas.addEventListener("pointerdown",e=>{
    drag=true;
    lastX=e.clientX;
    lastY=e.clientY;
    canvas.setPointerCapture(e.pointerId);
  });

  canvas.addEventListener("pointermove",e=>{
    if(!drag)return;
    camera.position.x -= (e.clientX-lastX)/camera.zoom;
    camera.position.y += (e.clientY-lastY)/camera.zoom;
    lastX=e.clientX;
    lastY=e.clientY;
  });

  canvas.addEventListener("pointerup",()=>drag=false);
  canvas.addEventListener("pointercancel",()=>drag=false);

  window.loadDXF = loadDXF;
}

export async function loadDXF(file){
  if(!group) initCadViewer();

  try{
    const text=await file.text();
    const parser=new DxfParser();
    const data=parser.parseSync(text);

    group.clear();

    const material=new THREE.LineBasicMaterial({
      color:0x65efa0
    });

    for(const entity of data.entities || []){
      let points=[];

      if(entity.type==="LINE"){
        points=[
          new THREE.Vector3(entity.vertices[0].x,entity.vertices[0].y,0),
          new THREE.Vector3(entity.vertices[1].x,entity.vertices[1].y,0)
        ];
      }

      if(entity.type==="LWPOLYLINE" || entity.type==="POLYLINE"){
        points=(entity.vertices || []).map(v=>
          new THREE.Vector3(v.x,v.y,0)
        );

        if(entity.shape && points.length>2){
          points.push(points[0].clone());
        }
      }

      if(entity.type==="CIRCLE" || entity.type==="ARC"){
        const center=entity.center;
        const start=entity.type==="ARC" ? entity.startAngle : 0;
        const end=entity.type==="ARC" ? entity.endAngle : Math.PI*2;

        const segments=entity.type==="ARC" ? 48 : 96;

        for(let i=0;i<=segments;i++){
          const a=start+(end-start)*i/segments;
          points.push(new THREE.Vector3(
            center.x+entity.radius*Math.cos(a),
            center.y+entity.radius*Math.sin(a),0
          ));
        }
      }

      if(points.length>=2){
        const geometry=new THREE.BufferGeometry().setFromPoints(points);
        group.add(new THREE.Line(geometry,material));
      }
    }

    const bounds=new THREE.Box3().setFromObject(group);

    if(!bounds.isEmpty()){
      const center=bounds.getCenter(new THREE.Vector3());
      const size=bounds.getSize(new THREE.Vector3());

      group.position.set(-center.x,-center.y,0);

      const maxSize=Math.max(size.x,size.y,1);
      camera.zoom=150/maxSize;
      camera.position.set(0,0,1000);
      camera.updateProjectionMatrix();
    }

    renderer.render(scene,camera);
    return true;

  }catch(error){
    console.error(error);
    alert("DXF opening failed: "+error.message);
    return false;
  }
}
