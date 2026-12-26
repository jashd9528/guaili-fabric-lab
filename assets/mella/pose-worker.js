'use strict';
/* Body-local CPU skinning. All native CSR influences survive clothing transfer. */
(function (scope) {
  if(typeof importScripts==='function')importScripts('./shape-field.js?v=20261204-anatomical-shape');
  const shapeField=typeof module!=='undefined'&&module.exports?require('./shape-field.js'):scope.MellaShape;
  if(typeof importScripts==='function')importScripts('./shoe-fit.js?v=20261204-shoe-fit');
  const shoeFit=typeof module!=='undefined'&&module.exports?require('./shoe-fit.js'):scope.MellaShoes;
  const RAD = Math.PI / 180, clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const now = () => performance.now();
  const drain = steps => { let result; do { result = steps.next(); } while (!result.done); return result.value; };
  const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  const bell = (x, c, w) => Math.exp(-(((x - c) / w) ** 2));
  const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const unit = a => { const n = Math.hypot(...a); return n > 1e-12 ? mul(a, 1 / n) : [0, 1, 0]; };
  const point = (a, i) => [a[i * 3], a[i * 3 + 1], a[i * 3 + 2]];
  const rotate = (m, p) => [m[0]*p[0]+m[1]*p[1]+m[2]*p[2],m[3]*p[0]+m[4]*p[1]+m[5]*p[2],m[6]*p[0]+m[7]*p[1]+m[8]*p[2]];
  const qm = (a, b) => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
    a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - dot(a, b)];
  const qi = q => [-q[0], -q[1], -q[2], q[3]];
  function euler(v) { // Matches THREE.Euler(x,y,z,'XYZ').
    const [x, y, z] = v.map(a => a * RAD / 2), c = [Math.cos(x), Math.cos(y), Math.cos(z)], s = [Math.sin(x), Math.sin(y), Math.sin(z)];
    return [s[0] * c[1] * c[2] + c[0] * s[1] * s[2], c[0] * s[1] * c[2] - s[0] * c[1] * s[2],
      c[0] * c[1] * s[2] + s[0] * s[1] * c[2], c[0] * c[1] * c[2] - s[0] * s[1] * s[2]];
  }
  function matrix(q) {
    const [x, y, z, w] = q;
    return [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w),
      2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w),
      2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)];
  }
  function sourceAngles(q, order) {
    const m = matrix(q), [m11, m12, m13, m21, m22, m23, m31, m32, m33] = m;
    let x = 0, y = 0, z = 0;
    if (order === 'YZX') { z = Math.asin(clamp(m21, -1, 1)); if (Math.abs(m21) < .9999999) { x = Math.atan2(-m23, m22); y = Math.atan2(-m31, m11); } else y = Math.atan2(m13, m33); }
    else if (order === 'ZXY') { x = Math.asin(clamp(m32, -1, 1)); if (Math.abs(m32) < .9999999) { y = Math.atan2(-m31, m33); z = Math.atan2(-m12, m22); } else z = Math.atan2(m21, m11); }
    else if (order === 'ZYX') { y = Math.asin(-clamp(m31, -1, 1)); if (Math.abs(m31) < .9999999) { x = Math.atan2(m32, m33); z = Math.atan2(m21, m11); } else z = Math.atan2(-m12, m22); }
    else if (order === 'YXZ') { x = Math.asin(-clamp(m23, -1, 1)); if (Math.abs(m23) < .9999999) { y = Math.atan2(m13, m33); z = Math.atan2(m21, m22); } else y = Math.atan2(-m31, m11); }
    else if (order === 'XZY') { z = Math.asin(-clamp(m12, -1, 1)); if (Math.abs(m12) < .9999999) { x = Math.atan2(m32, m22); y = Math.atan2(m13, m11); } else x = Math.atan2(-m23, m33); }
    else { y = Math.asin(clamp(m13, -1, 1)); if (Math.abs(m13) < .9999999) { x = Math.atan2(-m23, m33); z = Math.atan2(-m12, m11); } else x = Math.atan2(m32, m22); }
    return [x / RAD, y / RAD, z / RAD];
  }
  function bounds() { return { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] }; }
  function expand(b, p) { for (let a = 0; a < 3; a++) { b.min[a] = Math.min(b.min[a], p[a]); b.max[a] = Math.max(b.max[a], p[a]); } }
  const sideMask = x => x < 0 ? 1 : x > 0 ? 2 : 3;
  const matchesArm = (arm, target) => Math.abs(arm[0] - target[0]) + Math.abs(arm[1] - target[1]) < .25;
  const skirtSupport = triangle => !triangle.armWeights || triangle.armWeights[0] + triangle.armWeights[1] < .25;
  function closestTriangle(p, a, b, c) {
    const ab = sub(b, a), ac = sub(c, a), ap = sub(p, a), d1 = dot(ab, ap), d2 = dot(ac, ap);
    if (d1 <= 0 && d2 <= 0) return [1, 0, 0];
    const bp = sub(p, b), d3 = dot(ab, bp), d4 = dot(ac, bp);
    if (d3 >= 0 && d4 <= d3) return [0, 1, 0];
    const vc = d1 * d4 - d3 * d2;
    if (vc <= 0 && d1 >= 0 && d3 <= 0) { const v = d1 / (d1 - d3); return [1 - v, v, 0]; }
    const cp = sub(p, c), d5 = dot(ab, cp), d6 = dot(ac, cp);
    if (d6 >= 0 && d5 <= d6) return [0, 0, 1];
    const vb = d5 * d2 - d1 * d6;
    if (vb <= 0 && d2 >= 0 && d6 <= 0) { const w = d2 / (d2 - d6); return [1 - w, 0, w]; }
    const va = d3 * d6 - d5 * d4;
    if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) { const w = (d4 - d3) / (d4 - d3 + d5 - d6); return [0, 1 - w, w]; }
    const denominator = va + vb + vc;
    if (Math.abs(denominator) < 1e-20) return [1, 0, 0];
    return [va / denominator, vb / denominator, vc / denominator];
  }
  class Surface {
    constructor(meshes, posed = null) {
      // The skirt and hand shells only cast rays in this pose. Build them once
      // in posed space rather than building a bind tree and immediately refitting it.
      const length = meshes.reduce((sum, mesh) => sum + mesh.index.length * 3, 0);
      const coordinates = this.coordinates = new Float64Array(length);
      if (!posed) this.normals = new Float64Array(length);
      this.triangles = [];
      for (const mesh of meshes) {
        const positions = posed ? posed.get(mesh.id).positions : mesh.positions;
        for (let i = 0; i < mesh.index.length; i += 3) {
          const ids = [mesh.index[i], mesh.index[i+1], mesh.index[i+2]], offset = this.triangles.length * 9, center = [0,0,0];
          for (let corner = 0; corner < 3; corner++) for (let a = 0; a < 3; a++) {
            const source = ids[corner]*3+a, target = offset+corner*3+a;
            coordinates[target] = positions[source];
            if (!posed) this.normals[target] = mesh.normals[source];
            center[a] += positions[source]/3;
          }
          this.triangles.push({ mesh, ids, offset, center });
        }
      }
      if (!posed) this.restCoordinates = coordinates.slice();
      const build = (items, sortedAxis) => {
        const node = { box: bounds() };
        if (items.length <= 12) node.items = items;
        else {
          const centers = bounds();
          for (const t of items) expand(centers, t.center);
          const spans = sub(centers.max, centers.min);
          const axis = node.axis = spans[0] >= spans[1] && spans[0] >= spans[2] ? 0 : spans[1] >= spans[2] ? 1 : 2;
          let mid = items.length >> 1;
          // Nearest-point ties depend on stable ordering; ray-only shells need just a spatial split.
          if (posed) {
            const pivot = (centers.min[axis]+centers.max[axis])*.5;
            let split = 0;
            for (let i = 0; i < items.length; i++) if (items[i].center[axis] < pivot) {
              const t = items[i]; items[i] = items[split]; items[split++] = t;
            }
            if (split && split < items.length) mid = split;
          } else if (axis !== sortedAxis) items.sort((a, b) => a.center[axis] - b.center[axis]);
          node.left = build(items.slice(0, mid), axis); node.right = build(items.slice(mid), axis);
        }
        this.updateBounds(node);
        if (!posed) node.restBox = { min:node.box.min.slice(), max:node.box.max.slice() };
        return node;
      };
      this.root = build(this.triangles.slice());
    }
    updateBounds(node) {
      const {min,max} = node.box;
      if (node.items) {
        min.fill(Infinity); max.fill(-Infinity);
        for (const {offset} of node.items) for (let i = offset; i < offset+9; i+=3) for (let a = 0; a < 3; a++) {
          const value = this.coordinates[i+a]; min[a] = Math.min(min[a], value); max[a] = Math.max(max[a], value);
        }
      } else for (let a = 0; a < 3; a++) {
        min[a] = Math.min(node.left.box.min[a], node.right.box.min[a]);
        max[a] = Math.max(node.left.box.max[a], node.right.box.max[a]);
      }
    }
    *refit(outputs) {
      this.outputs = outputs;
      for (let i = 0; i < this.triangles.length; i++) {
        if (i % 1024 === 0) yield;
        const t = this.triangles[i];
        const output = outputs.get(t.mesh.id);
        for (let corner = 0; corner < 3; corner++) for(let axis=0;axis<3;axis++) {
          const target = t.offset+corner*3+axis, source = t.ids[corner]*3+axis;
          this.coordinates[target] = output.positions[source]; this.normals[target] = output.normals[source];
        }
      }
      let visited = 0;
      const surface = this;
      const walk = function* (node) {
        if (++visited % 128 === 0) yield;
        if (!node.items) { yield* walk(node.left); yield* walk(node.right); }
        surface.updateBounds(node);
      };
      yield* walk(this.root);
    }
    nearest(p, hint = null, maximumDistance = Infinity, accepts = null, bind = false, torsoSides = 0) {
      const coords = bind ? this.restCoordinates : this.coordinates;
      let best = null, distance = maximumDistance ** 2, bestU = 0, bestV = 0, bestX = 0, bestY = 0, bestZ = 0;
      if (hint && (!accepts || accepts(hint))) {
        const c = coords.subarray(hint.offset, hint.offset+9), bary = closestTriangle(p, point(c, 0), point(c, 1), point(c, 2));
        const q = [c[0] * bary[0] + c[3] * bary[1] + c[6] * bary[2], c[1] * bary[0] + c[4] * bary[1] + c[7] * bary[2], c[2] * bary[0] + c[5] * bary[1] + c[8] * bary[2]], d = dot(sub(p, q), sub(p, q));
        if (d < distance) { best = hint; distance = d; bestU = bary[1]; bestV = bary[2]; bestX = q[0]; bestY = q[1]; bestZ = q[2]; }
      }
      const px=p[0], py=p[1], pz=p[2];
      const boxDistance = ({min,max}) => {
        const x=Math.max(min[0]-px,0,px-max[0]), y=Math.max(min[1]-py,0,py-max[1]), z=Math.max(min[2]-pz,0,pz-max[2]);
        return x*x + y*y + z*z;
      };
      const visit = node => {
        if (torsoSides && !(node.torsoSides & torsoSides)) return;
        if (node.items) {
          for (const t of node.items) {
            if (accepts && !accepts(t)) continue;
            const k=t.offset, ax=coords[k], ay=coords[k+1], az=coords[k+2], abx=coords[k+3]-ax, aby=coords[k+4]-ay, abz=coords[k+5]-az, acx=coords[k+6]-ax, acy=coords[k+7]-ay, acz=coords[k+8]-az, apx=px-ax, apy=py-ay, apz=pz-az;
            const d1 = abx * apx + aby * apy + abz * apz, d2 = acx * apx + acy * apy + acz * apz;
            let u = 0, v = 0;
            if (!(d1 <= 0 && d2 <= 0)) {
              const bpx = px - coords[k+3], bpy = py - coords[k+4], bpz = pz - coords[k+5], d3 = abx * bpx + aby * bpy + abz * bpz, d4 = acx * bpx + acy * bpy + acz * bpz;
              if (d3 >= 0 && d4 <= d3) u = 1;
              else {
                const vc = d1 * d4 - d3 * d2;
                if (vc <= 0 && d1 >= 0 && d3 <= 0) u = d1 / (d1 - d3);
                else {
                  const cpx = px - coords[k+6], cpy = py - coords[k+7], cpz = pz - coords[k+8], d5 = abx * cpx + aby * cpy + abz * cpz, d6 = acx * cpx + acy * cpy + acz * cpz;
                  if (d6 >= 0 && d5 <= d6) v = 1;
                  else {
                    const vb = d5 * d2 - d1 * d6;
                    if (vb <= 0 && d2 >= 0 && d6 <= 0) v = d2 / (d2 - d6);
                    else {
                      const va = d3 * d6 - d5 * d4;
                      if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) { v = (d4 - d3) / (d4 - d3 + d5 - d6); u = 1 - v; }
                      else { const denominator = va + vb + vc; if (Math.abs(denominator) > 1e-20) { u = vb / denominator; v = vc / denominator; } }
                    }
                  }
                }
              }
            }
            const x = ax + abx * u + acx * v, y = ay + aby * u + acy * v, z = az + abz * u + acz * v, d = (px - x) ** 2 + (py - y) ** 2 + (pz - z) ** 2;
            if (d < distance) { distance = d; best = t; bestU = u; bestV = v; bestX = x; bestY = y; bestZ = z; }
          }
        } else {
          const a = boxDistance(bind?node.left.restBox:node.left.box), b = boxDistance(bind?node.right.restBox:node.right.box);
          if (a < b) { if (a <= distance) visit(node.left); if (b <= distance) visit(node.right); }
          else { if (b <= distance) visit(node.right); if (a <= distance) visit(node.left); }
        }
      };
      if (boxDistance(bind?this.root.restBox:this.root.box) <= distance) visit(this.root);
      if (!best) return null;
      const bary = [1 - bestU - bestV, bestU, bestV], n = this.normals.subarray(best.offset, best.offset+9);
      return { triangle: best, bary, point: [bestX, bestY, bestZ], normal: unit([n[0] * bary[0] + n[3] * bary[1] + n[6] * bary[2], n[1] * bary[0] + n[4] * bary[1] + n[7] * bary[2], n[2] * bary[0] + n[5] * bary[1] + n[8] * bary[2]]), distance: Math.sqrt(distance) };
    }
    crossings(origin,direction,accepts=null) {
      const hits=[],c=this.coordinates;
      const visit=node=>{
        let lo=0,hi=Infinity;
        for(let a=0;a<3;a++){
          if(Math.abs(direction[a])<1e-12){if(origin[a]<node.box.min[a]||origin[a]>node.box.max[a])return;continue;}
          let p=(node.box.min[a]-origin[a])/direction[a],q=(node.box.max[a]-origin[a])/direction[a];
          if(p>q)[p,q]=[q,p];lo=Math.max(lo,p);hi=Math.min(hi,q);if(lo>hi)return;
        }
        if(!node.items){visit(node.left);visit(node.right);return;}
        for(const triangle of node.items){
          if(accepts&&!accepts(triangle))continue;
          const i=triangle.offset/3,a=point(c,i),e1=sub(point(c,i+1),a),e2=sub(point(c,i+2),a),h=cross(direction,e2),det=dot(e1,h);
          if(Math.abs(det)<1e-12)continue;
          const s=sub(origin,a),u=dot(s,h)/det;if(u<0||u>1)continue;
          const q=cross(s,e1),v=dot(direction,q)/det;if(v<0||u+v>1)continue;
          const distance=dot(e2,q)/det;if(distance>1e-7)hits.push({distance,sign:det<0?1:-1,triangle,bary:[1-u-v,u,v]});
        }
      };
      visit(this.root);return hits.sort((a,b)=>a.distance-b.distance);
    }
    raycast(origin,direction,limit,accepts=null) {
      let distance=limit;
      const c=this.coordinates,dx=direction[0],dy=direction[1],dz=direction[2];
      const ox=origin[0],oy=origin[1],oz=origin[2];
      const flatX=Math.abs(dx)<1e-12,flatY=Math.abs(dy)<1e-12,flatZ=Math.abs(dz)<1e-12;
      const visit=node=>{
        const {min,max}=node.box;
        let lo=0,hi=distance;
        if(flatX){if(ox<min[0]||ox>max[0])return;}
        else {lo=Math.max(lo,((dx<0?max:min)[0]-ox)/dx);hi=Math.min(hi,((dx<0?min:max)[0]-ox)/dx);if(lo>hi)return;}
        if(flatY){if(oy<min[1]||oy>max[1])return;}
        else {lo=Math.max(lo,((dy<0?max:min)[1]-oy)/dy);hi=Math.min(hi,((dy<0?min:max)[1]-oy)/dy);if(lo>hi)return;}
        if(flatZ){if(oz<min[2]||oz>max[2])return;}
        else {lo=Math.max(lo,((dz<0?max:min)[2]-oz)/dz);hi=Math.min(hi,((dz<0?min:max)[2]-oz)/dz);if(lo>hi)return;}
        if(!node.items){
          if(direction[node.axis]<0){visit(node.right);visit(node.left);}
          else{visit(node.left);visit(node.right);}
          return;
        }
        for(const triangle of node.items){
          if(accepts&&!accepts(triangle))continue;
          // Keep the intersection arithmetic in scalar form; only the closest hit needs a point.
          const k=triangle.offset,ax=c[k],ay=c[k+1],az=c[k+2],abx=c[k+3]-ax,aby=c[k+4]-ay,abz=c[k+5]-az,acx=c[k+6]-ax,acy=c[k+7]-ay,acz=c[k+8]-az;
          const hx=dy*acz-dz*acy,hy=dz*acx-dx*acz,hz=dx*acy-dy*acx,det=abx*hx+aby*hy+abz*hz;
          if(Math.abs(det)<1e-12)continue;
          const sx=ox-ax,sy=oy-ay,sz=oz-az,u=(sx*hx+sy*hy+sz*hz)/det;
          if(u<0||u>1)continue;
          const qx=sy*abz-sz*aby,qy=sz*abx-sx*abz,qz=sx*aby-sy*abx,v=(dx*qx+dy*qy+dz*qz)/det;
          if(v<0||u+v>1)continue;
          const t=(acx*qx+acy*qy+acz*qz)/det;if(t>=0&&t<distance)distance=t;
        }
      };
      visit(this.root);return distance<limit?add(origin,mul(direction,distance)):null;
    }
  }
  function weldVertices(mesh) {
    const weld = new Map(), ids = new Uint32Array(mesh.positions.length / 3), vertices = [];
    const p = mesh.positions;
    for (const i of mesh.activeVertices) {
      const k=i*3, key=Math.round(p[k]*1e5)+','+Math.round(p[k+1]*1e5)+','+Math.round(p[k+2]*1e5);
      let id = weld.get(key);
      if (id === undefined) { id = vertices.length; weld.set(key, id); vertices.push([]); }
      ids[i] = id; vertices[id].push(i);
    }
    return { vertices, ids };
  }
  function clothTopology(mesh) {
    const { vertices, ids } = weldVertices(mesh), edges = new Map();
    for (let i = 0; i < mesh.index.length; i += 3) for (let j = 0; j < 3; j++) {
      const a = ids[mesh.index[i + j]], b = ids[mesh.index[i + (j + 1) % 3]];
      if (a !== b) edges.set(Math.min(a,b)*vertices.length + Math.max(a,b), [a, b]);
    }
    return { vertices, edges: [...edges.values()], ids };
  }
  function clothClusters(graph, rest, pins, size = .055) {
    const clusters = [], byCell = new Map(), members = new Uint32Array(graph.vertices.length);
    for (let i = 0; i < members.length; i++) {
      const p = point(rest, i), key = p.map(v => Math.floor(v / size)).join(',') + ':' + Math.round(pins[i] * 4);
      let id = byCell.get(key);
      if (id === undefined) { id = clusters.length; byCell.set(key, id); clusters.push({ ids: [], center: [0, 0, 0], pin: 0 }); }
      const cluster = clusters[id]; cluster.ids.push(i); for (let a = 0; a < 3; a++) cluster.center[a] += p[a]; cluster.pin = Math.max(cluster.pin, pins[i]); members[i] = id;
    }
    for (const cluster of clusters) for (let a = 0; a < 3; a++) cluster.center[a] /= cluster.ids.length;
    const edges = new Map();
    for (const [a, b] of graph.edges) { const ia = members[a], ib = members[b]; if (ia !== ib) edges.set(Math.min(ia, ib) + ':' + Math.max(ia, ib), [ia, ib]); }
    return { clusters, edges: [...edges.values()] };
  }
  function* correctedNormals(mesh, rest, corrected, sourceNormals, matrices) {
    const accumulated = new Float32Array(rest.length), original = new Float32Array(rest.length), normals = sourceNormals.slice();
    for (let i = 0; i < mesh.index.length; i += 3) {
      if (i % 3072 === 0) yield;
      const a = mesh.index[i]*3, b = mesh.index[i+1]*3, c = mesh.index[i+2]*3;
      const rx=rest[b]-rest[a],ry=rest[b+1]-rest[a+1],rz=rest[b+2]-rest[a+2],sx=rest[c]-rest[a],sy=rest[c+1]-rest[a+1],sz=rest[c+2]-rest[a+2];
      const x=corrected[b]-corrected[a],y=corrected[b+1]-corrected[a+1],z=corrected[b+2]-corrected[a+2],u=corrected[c]-corrected[a],v=corrected[c+1]-corrected[a+1],w=corrected[c+2]-corrected[a+2];
      const before=[ry*sz-rz*sy,rz*sx-rx*sz,rx*sy-ry*sx],after=[y*w-z*v,z*u-x*w,x*v-y*u];
      for(let corner=0;corner<3;corner++)for(let axis=0;axis<3;axis++){const id=mesh.index[i+corner]*3+axis;original[id]+=before[axis];accumulated[id]+=after[axis];}
    }
    // Export vertices split at UV seams. Keep their shading continuous without
    // welding the actual geometry, UVs, morphs, or skin weights.
    if (!mesh.normalGroups) mesh.normalGroups = weldVertices(mesh).vertices;
    for (let group = 0; group < mesh.normalGroups.length; group++) {
      if (group % 512 === 0) yield;
      const ids = mesh.normalGroups[group];
      let a = [0, 0, 0], b = [0, 0, 0];
      for (const i of ids) for(let axis=0;axis<3;axis++){a[axis]+=original[i*3+axis];b[axis]+=accumulated[i*3+axis];}
      if (Math.hypot(...a) < 1e-10 || Math.hypot(...b) < 1e-10) continue;
      a = unit(a); b = unit(b);
      for (const i of ids) {
        const before = matrices ? rotate(matrices.subarray(i * 9, i * 9 + 9), a) : a;
        normals.set(unit(add(point(sourceNormals, i), sub(b, before))), i * 3);
      }
    }
    return normals;
  }
  class PoseEngine {
    init(message) {
      this.prepare(message);
      return this.register(message);
    }
    prepare(message) {
      const started = now(), timings = {};
      this.rig = message.rig; this.binary = message.binary; this.lut = message.lut;
      this.headFrame=message.headFrame;this.faceLandmarks=message.faceLandmarks;
      if (!this.rig?.bones?.length || !(this.binary instanceof ArrayBuffer)) throw new Error('Rig JSON and binary ArrayBuffer are required');
      if (!this.lut?.centerX?.length || this.lut.centerX.length !== this.lut.centerZ.length) throw new Error('Shape center LUT is required');
      this.boneIds = new Map(this.rig.bones.map((b, i) => [b.id, i]));
      this.boneRegions = shapeField.boneRegions(this.rig.bones);
      const names = new Map(this.rig.bones.map(b => [b.name, b.id])), opposite = name => name?.[0] === 'l' ? 'r' + name.slice(1) : name?.[0] === 'r' ? 'l' + name.slice(1) : name;
      this.mirrorIds = this.rig.bones.map(b => names.get(opposite(b.name)) || (this.boneIds.has(opposite(b.id)) ? opposite(b.id) : b.id));
      this.parts = new Map(Object.entries(this.rig.parts).map(([name, p]) => [name, { ...p, offsets: this.read(p.offsets, Uint32Array), joints: this.read(p.joints, Uint16Array), weights: this.read(p.weights, Float32Array), anatomy: this.read(p.anatomy, Uint8Array) }]));
      this.correctives = this.rig.correctives.map(c => ({ ...c, parts: Object.fromEntries(Object.entries(c.parts).map(([name, p]) => [name, { vertices: this.read(p.vertices, Uint32Array), position: this.read(p.position, Float32Array) }])) }));
      this.registry = new Map(); this.meshes = []; this.skinSources = []; this.surface = null; this.lutKey = JSON.stringify(this.lut);
      timings.read = now() - started;
      return { type: 'prepared', requestId: message.requestId, boneCount: this.rig.bones.length, timings };
    }
    unregister(ids) {
      for (const id of ids) this.registry.delete(id);
      this.meshes = this.meshes.filter(mesh => this.registry.has(mesh.id));
    }
    register(message, progress) {
      const started = now(), timings = { meshes: [] }, changed = new Set();
      progress?.('model');
      if (message.lut) { const key=JSON.stringify(message.lut);if(key!==this.lutKey){for(const mesh of this.registry.values())mesh.shapeCache=null;this.lutKey=key;this.lut=message.lut;} }
      this.unregister(message.remove || []);
      for (const m of message.meshes || []) {
        if (!m.id || m.positions.length % 3 || m.positions.length !== m.normals.length || !m.index) throw new Error('Mesh positions, normals and triangle index are required');
        const mesh = { ...m, positions: message.owned ? m.positions : new Float32Array(m.positions), normals: message.owned ? m.normals : new Float32Array(m.normals), index: message.owned ? m.index : new Uint32Array(m.index) };
        // Preserve first-seen order without hashing every triangle corner.
        const seen = new Uint8Array(mesh.positions.length / 3), active = new Uint32Array(seen.length);
        let count = 0;
        for (const id of mesh.index) if (!seen[id]) { seen[id] = 1; active[count++] = id; }
        mesh.activeVertices = active.subarray(0, count);
        const native = this.parts.get(m.partName);
        if (native?.vertexCount === m.positions.length / 3 && !m.transferSkin) mesh.skin = native;
        this.registry.set(mesh.id, mesh); changed.add(mesh.id);
      }
      this.meshes = (message.active || [...this.registry.keys()]).map(id => {
        const mesh = this.registry.get(id); if (!mesh) throw new Error('Active mesh is not registered: ' + id); return mesh;
      });
      const skin = this.meshes.filter(m => m.kind === 'skin' && m.skin), skinChanged = skin.length !== this.skinSources.length || skin.some((mesh, i) => mesh !== this.skinSources[i]);
      if (!skin.length) throw new Error('At least one native skin mesh is required');
      this.skinSources = skin;
      for (const mesh of skin) {
        if (mesh.jointTopology) continue;
        progress?.(mesh.partName === 'source-head' ? 'head' : 'body');
        // Joint relaxation needs first-seen neighbours, not the cloth solver's edge list.
        const { vertices, ids } = weldVertices(mesh), adjacent = vertices.map(() => []);
        for (let i = 0; i < mesh.index.length; i += 3) for (let j = 0; j < 3; j++) {
          const a = ids[mesh.index[i + j]], b = ids[mesh.index[i + (j + 1) % 3]];
          if (a === b || adjacent[a].includes(b)) continue;
          adjacent[a].push(b); adjacent[b].push(a);
        }
        mesh.normalGroups = vertices;
        mesh.jointTopology = { vertices, adjacent };
      }
      timings.read = now() - started;
      const surfaceStarted = now();
      if (skinChanged) {
        progress?.('surface');
        this.surface = new Surface(skin);
      }
      timings.surface = now() - surfaceStarted;
      const shared = new Map(), total = skinChanged ? this.registry.size : changed.size;
      let lastProgress = now();
      for (const mesh of this.registry.values()) {
        const meshStarted = now();
        const needsBinding = skinChanged || changed.has(mesh.id), done = timings.meshes.length;
        if (needsBinding && progress && (!done || meshStarted - lastProgress >= 250)) {
          progress('bind', done, total);
          lastProgress = meshStarted;
        }
        const key = mesh.sourceKey && mesh.sourceKey + '/' + (mesh.revision || '') + '|' + (mesh.drapeSource || mesh.surfaceSource || ''), original = key && shared.get(key);
        mesh.sharedWith = null;
        if (original && needsBinding) {
          for (const name of ['skin', 'attachment', 'cloth', 'normalGroups', 'jointTopology']) mesh[name] = original[name];
          timings.meshes.push({ id: mesh.id, sharedWith: original.id, vertices: mesh.skin.vertexCount, ms: now() - meshStarted }); continue;
        }
        if (key) shared.set(key, mesh);
        if (!needsBinding) continue;
        if (mesh.headAttachment || (!mesh.skin && mesh.kind === 'hair')) {
          const n = mesh.positions.length / 3;
          mesh.skin = { singleJoint: true, vertexCount: n, offsets: Uint32Array.from({ length: n + 1 }, (_, i) => i), joints: new Uint16Array(n).fill(this.boneIds.get('head')), weights: new Float32Array(n).fill(1), anatomy: new Uint8Array(n) };
        } else if (!mesh.skin || (skinChanged && (!this.parts.has(mesh.partName) || mesh.transferSkin))) mesh.skin = this.transfer(mesh);
        else if (mesh.kind === 'garment' || mesh.kind === 'skirt') this.transfer(mesh, true);
        if ((mesh.kind === 'skirt' && !mesh.drapeSource) || (mesh.kind === 'hair' && !['updo', 'hairpin', 'scalp'].includes(mesh.partName))) {
          mesh.cloth = clothTopology(mesh); mesh.normalGroups = mesh.cloth.vertices;
        }
        if(mesh.panelSeams){
          const angle=i=>Math.atan2(mesh.positions[i*3+2]-.02,(mesh.panelTop??3.9)-mesh.positions[i*3+1]);
          const seams=mesh.panelSeams.map(ids=>ids.slice().sort((a,b)=>angle(a)-angle(b)));
          const seamKey=i=>point(mesh.positions,i).map(v=>Math.round(v*1e5)).join(',');
          const pins=new Map(seams.flat().map(i=>[seamKey(i),i]));
          mesh.panelBridge=[];
          for(let i=mesh.panelStart;i<(mesh.outerCount||mesh.positions.length/3);i++){
            const phi=angle(i),ends=seams.map(ids=>{
              let j=0;while(j<ids.length-2&&angle(ids[j+1])<phi)j++;
              const a=ids[j],b=ids[j+1],u=clamp((phi-angle(a))/(angle(b)-angle(a)),0,1);
              return {a,b,u,p:add(mul(point(mesh.positions,a),1-u),mul(point(mesh.positions,b),u))};
            });
            const t=clamp((mesh.positions[i*3]-ends[0].p[0])/(ends[1].p[0]-ends[0].p[0]),0,1);
            // The longest gap in the seam is the free fabric between the leg openings.
            const free=ends.every(e=>angle(e.b)-angle(e.a)>.4)?4*ends[0].u*(1-ends[0].u):0;
            mesh.panelBridge.push({i,ends,t,pin:pins.get(seamKey(i)),free});
          }
        }
        timings.meshes.push({ id: mesh.id, kind: mesh.kind, vertices: mesh.skin.vertexCount, ms: now() - meshStarted });
      }
      if (total) progress?.('bind', total, total);
      for (const mesh of this.registry.values()) if (mesh.drapeSource || mesh.surfaceSource) {
        const source = this.registry.get(mesh.drapeSource || mesh.surfaceSource);
        if (!source || (mesh.drapeSource && source.kind !== 'skirt')) throw new Error('Garment detail requires its primary surface mesh');
        if (mesh.lining?.source === source && !changed.has(mesh.id)) continue;
        progress?.(mesh.drapeSource ? 'lining' : 'detail');
        // createLowerStocking copies this contiguous panel, including UV duplicates.
        // At folded seams the nearest triangle may belong to the opposite side.
        if (mesh.name.startsWith('stocking-gusset-')) {
          mesh.lining = { source, start: source.panelStart };
          continue;
        }
        const surface = new Surface([source]), vertices = new Uint32Array(mesh.skin.vertexCount * 3), bary = new Float32Array(vertices.length);
        for (let i = 0; i < mesh.skin.vertexCount; i++) { const hit = surface.nearest(point(mesh.positions, i)); vertices.set(hit.triangle.ids, i * 3); bary.set(hit.bary, i * 3); }
        mesh.lining = { source, vertices, bary }; mesh.cloth = null;
      }
      shared.clear();
      for (const mesh of this.meshes) if (mesh.sourceKey) { const key = mesh.sourceKey + '/' + (mesh.revision || '') + '|' + (mesh.drapeSource || mesh.surfaceSource || ''); if (shared.has(key)) mesh.sharedWith = shared.get(key); else shared.set(key, mesh); }
      timings.total = now() - started;
      return { type: 'ready', requestId: message.requestId, boneCount: this.rig.bones.length, meshCount: this.meshes.length, vertexCount: this.meshes.reduce((n, m) => n + m.positions.length / 3, 0), correctiveCount: this.correctives.length, timings };
    }
    read(entry, Type) { return new Type(this.binary, entry.offset, entry.length); }
    transfer(mesh, attachmentOnly = false) {
      const offsets = [0], joints = [], weights = [], anatomy = new Uint8Array(mesh.positions.length / 3);
      const stride=mesh.panelStart!==undefined?6:3;
      mesh.attachment = { stride,meshes: new Uint16Array(anatomy.length), vertices: new Uint32Array(anatomy.length * stride), bary: new Float32Array(anatomy.length * stride) };
      const torso = mesh.torsoAttachment || mesh.lapSupport || mesh.kind==='skirt';
      const filterArms = torso || mesh.skin;
      const noArm = [0,0];
      if (filterArms && !this.surface.armWeights) {
        const sides = new Int8Array(this.rig.bones.length);
        this.rig.bones.forEach((bone, i) => { sides[i] = bone.id === 'lShldr' ? 1 : bone.id === 'rShldr' ? 2 : bone.parent < 0 ? 0 : sides[bone.parent]; });
        const armWeights = this.surface.armWeights = (skin, i) => {
          const result = [0, 0];
          for (let k = skin.offsets[i]; k < skin.offsets[i + 1]; k++) if (sides[skin.joints[k]]) result[sides[skin.joints[k]] - 1] += skin.weights[k];
          return result;
        };
        // Torso bindings reject arm triangles and, below the hips, the opposite leg.
        // Mark whole subtrees without changing the order of equally close hits.
        const bySkin = new Map(this.skinSources.map(m => [m.skin, new Array(m.skin.vertexCount)]));
        const mark = node => {
          if (!node.items) return node.torsoSides = mark(node.left) | mark(node.right);
          let mask = 0;
          for (const triangle of node.items) {
            const arm = triangle.armWeights = [0, 0], skin = triangle.mesh.skin, weights = bySkin.get(skin);
            for (const id of triangle.ids) {
              const values = weights[id] ??= armWeights(skin, id);
              for (let side = 0; side < 2; side++) arm[side] += values[side] / 3;
            }
            if (matchesArm(arm, noArm)) mask |= sideMask(triangle.center[0]);
          }
          return node.torsoSides = mask;
        };
        mark(this.surface.root);
      }
      const armWeights = filterArms && this.surface.armWeights;
      const panelRows = mesh.panelStart !== undefined ? new Map() : null;
      for (let i = 0; i < anatomy.length; i++) {
        const p=point(mesh.positions,i),binding=mesh.surfaceBinding,bound=mesh.outerCount?i%mesh.outerCount:i;
        let hits;
        if(panelRows&&bound>=mesh.panelStart){
          const width=mesh.panelWidth??(.14*smooth(3.08,3.24,p[1])*(1-smooth(3.56,3.74,p[1]))+.004),t=clamp((p[0]/width+1)*.5,0,1);
          // Seam endpoints depend on Y/Z only; X still controls each vertex's blend.
          const key=p[1]+','+p[2];
          let row=panelRows.get(key);
          if(!row){
            row=[-1,1].map(side=>this.surface.nearest([side*width,p[1],p[2]],null,Infinity,triangle=>triangle.center[0]*side>=0,true));
            panelRows.set(key,row);
          }
          hits=[{hit:row[0],weight:1-t},{hit:row[1],weight:t}];
        } else {
          const targetArm = torso ? noArm : armWeights && armWeights(mesh.skin, i);
          const legSide=p[1]<3.65&&Math.abs(p[0])>.09?Math.sign(p[0]):0;
          const accepts = triangle => (!targetArm || matchesArm(triangle.armWeights, targetArm)) && (!legSide || triangle.center[0]*legSide>=0);
          const boundIds=binding?.vertices.slice(bound*3,bound*3+3);
          let hit;
          if(boundIds?.length===3&&boundIds[0]>=0){
            const source=this.skinSources[0],center=[0,0,0],arm=[0,0];
            for(const id of boundIds){for(let a=0;a<3;a++)center[a]+=source.positions[id*3+a]/3;if(armWeights){const w=armWeights(source.skin,id);for(let a=0;a<2;a++)arm[a]+=w[a]/3;}}
            const triangle={mesh:source,ids:boundIds,center,armWeights:arm};
            if(accepts(triangle))hit={triangle,bary:binding.bary.slice(bound*3,bound*3+3)};
          }
          if(!hit)hit=this.surface.nearest(p,null,Infinity,accepts,true,torso?sideMask(legSide):0);
          hits=[{hit,weight:1}];
        }
        mesh.attachment.meshes[i] = this.skinSources.indexOf(hits[0].hit.triangle.mesh);
        hits.forEach(({hit,weight},j)=>{mesh.attachment.vertices.set(hit.triangle.ids,i*stride+j*3);mesh.attachment.bary.set(hit.bary.map(v=>v*weight),i*stride+j*3);});
        if (attachmentOnly) continue;
        const accumulated = new Map(), source = hits[0].hit.triangle.mesh.skin, labels = [0, 0, 0, 0];
        for (let a = 0; a < stride; a++) {
          const id = mesh.attachment.vertices[i*stride+a], w = mesh.attachment.bary[i*stride+a]; labels[source.anatomy[id]] += w;
          for (let k = source.offsets[id]; k < source.offsets[id + 1]; k++) accumulated.set(source.joints[k], (accumulated.get(source.joints[k]) || 0) + source.weights[k] * w);
        }
        for (const [joint, weight] of accumulated) if (weight > 0) { joints.push(joint); weights.push(weight); }
        offsets.push(joints.length); anatomy[i] = labels.indexOf(Math.max(...labels));
      }
      return { vertexCount: anatomy.length, offsets: new Uint32Array(offsets), joints: new Uint16Array(joints), weights: new Float32Array(weights), anatomy };
    }
    shapePoint(p, s, mesh, index) {
      const region=mesh.shapeRegions?Array.from(mesh.shapeRegions.subarray(index*4,index*4+4),v=>v/255):mesh.boneRegion;
      const height=Math.max(.35,s.height),q=shapeField.point(p,s,this.lut,['skin','garment','skirt'].includes(mesh.kind),mesh.kind==='skirt'?[0,1,0,0]:region);
      if (mesh.kind === 'skirt') { const flare = 1 + (s.skirtFlare - 1) * (1 - smooth(2.5, 3.92, p[1])); q[1] = 3.92 * height + (q[1] - 3.92 * height) * s.skirtLength; q[0] *= flare; q[2] *= flare;return shapeField.skirtClearance(q,this.shapeHull,this.lut,height); }
      return q;
    }
    *shaped(mesh, s) {
      const positions = new Float32Array(mesh.positions.length), normals = new Float32Array(positions.length), epsilon = .0032;
      const neutral = mesh.kind !== 'skirt' && s.waist === 1 && s.hip === 1 && s.thigh === 1 && s.calf === 1 &&
        s.belly === 0 && s.height === 1 && s.bust === 1 && s.sag === .35 && s.shoulder === 1;
      for (let i = 0; i < positions.length; i += 3) {
        if (i % 1536 === 0) yield;
        const p = point(mesh.positions, i/3), n = point(mesh.normals, i/3), columns=[];
        // Preserve the field's signed zeros and the original finite differences for normals.
        const direct = neutral && p[0] !== 0 && p[1] !== 0 && p[2] !== 0;
        const q = direct ? p : this.shapePoint(p, s, mesh, i/3);
        positions.set(q, i);
        if (direct) {
          columns.push([((p[0]+epsilon)-p[0])*(1/epsilon),0,0],
            [0,((p[1]+epsilon)-p[1])*(1/epsilon),0], [0,0,((p[2]+epsilon)-p[2])*(1/epsilon)]);
        } else for (let a = 0; a < 3; a++) {
          const offset = p.slice(); offset[a] += epsilon;
          columns.push(mul(sub(this.shapePoint(offset, s, mesh, i/3), q), 1/epsilon));
        }
        normals.set(unit(add(add(mul(cross(columns[1],columns[2]),n[0]),mul(cross(columns[2],columns[0]),n[1])),mul(cross(columns[0],columns[1]),n[2]))),i);
      }
      return { positions, normals };
    }
    skeleton(pose, mirrored, s) {
      const bones = this.rig.bones, centers = bones.map((b,i) => this.shapePoint(b.center, s, { kind: 'skin',boneRegion:this.boneRegions[i] })), rotations = pose.rotations || {};
      const rootRotation = (pose.root?.rotation || [0, 0, 0]).slice(), translation = (pose.root?.translation || [0, 0, 0]).slice();
      if (mirrored) { rootRotation[1] *= -1; rootRotation[2] *= -1; translation[0] *= -1; }
      const root = matrix(euler(rootRotation)), hip = this.boneIds.get('hip') ?? 0, pivot = pose.root?.pivot ? this.shapePoint(pose.root.pivot, s, { kind: 'skin' }) : centers[hip];
      const cumulative = [], moved = [], transforms = [], source = [], joints = {};
      for (let i = 0; i < bones.length; i++) {
        const b = bones[i], swapped = this.mirrorIds[i];
        const value = (rotations[mirrored ? swapped : b.id] || [0, 0, 0]).slice();
        if (mirrored) { value[1] *= -1; value[2] *= -1; }
        let delta = euler(value);
        if (pose.frame === 'sourceLocal') delta = qm(qm(b.orientation, delta), qi(b.orientation));
        const parentQ = b.parent >= 0 ? cumulative[b.parent] : [0, 0, 0, 1], parentM = matrix(parentQ);
        cumulative[i] = qm(parentQ, delta);
        moved[i] = b.parent >= 0 ? add(moved[b.parent], rotate(parentM, sub(centers[i], centers[b.parent]))) : centers[i].slice();
        const quaternion = qm(euler(rootRotation), cumulative[i]), length = Math.hypot(...quaternion);
        for (let a = 0; a < 4; a++) quaternion[a] /= length;
        const rotation = matrix(quaternion), center = add(add(pivot, rotate(root, sub(moved[i], pivot))), translation), offset = sub(center, rotate(rotation, centers[i]));
        transforms.push({ rotation, offset, quaternion, dual: qm([...offset, 0], quaternion).map(v => v * .5) });
        const sourceDelta = qm(qm(qi(b.orientation), delta), b.orientation);
        source.push(sourceAngles(sourceDelta, b.rotationOrder));
        const end = this.shapePoint(b.end, s, { kind: 'skin',boneRegion:this.boneRegions[i] });
        joints[b.id] = { center, end: add(rotate(rotation, end), offset) };
      }
      const squat=pose.targets?.find(t=>t.label.startsWith('squat'))?.label;
      const up=rotate(transforms[this.boneIds.get('chest_2')].rotation,[0,1,0]), armLift={};
      for(const side of ['l','r']){
        const arm=sub(joints[side+'ForeArm'].center,joints[side+'Shldr'].center);
        armLift[side]=smooth(.24,.76,dot(up,unit(arm)));
      }
      const kick=pose.targets?.some(t=>t.label.startsWith('kick-'));
      return { transforms, source, joints, armLift, height:s.height, squat:!!squat, toeSquat:squat==='squat-toe', kick };
    }
    coefficient(driver, angles) {
      const angle = driver.bindAngle + angles['xyz'.indexOf(driver.axis)];
      let value;
      if (driver.knots) {
        const k = driver.knots;
        if (angle <= k[0][0]) value = k[0][1];
        else if (angle >= k[k.length - 1][0]) value = k[k.length - 1][1];
        else {
          let i = 0; while (angle > k[i + 1][0]) i++;
          const h = k[i + 1][0] - k[i][0], t = (angle - k[i][0]) / h;
          const slope = j => (k[j + 1][1] - k[j][1]) / (k[j + 1][0] - k[j][0]);
          const tangent = (j, outgoing) => { const [,, tension = 0, continuity = 0, bias = 0] = k[j], before = slope(Math.max(0, j - 1)), after = slope(Math.min(k.length - 2, j)), sign = outgoing ? 1 : -1; return (1 - tension) * ((1 + sign * continuity) * (1 + bias) * before + (1 - sign * continuity) * (1 - bias) * after) / 2; };
          value = (2 * t ** 3 - 3 * t ** 2 + 1) * k[i][1] + (t ** 3 - 2 * t ** 2 + t) * h * tangent(i, true) + (-2 * t ** 3 + 3 * t ** 2) * k[i + 1][1] + (t ** 3 - t ** 2) * h * tangent(i + 1, false);
        }
      }
      else value = angle * driver.scale;
      return clamp(value, ...driver.clamp) - driver.referenceValue;
    }
    pose(message) { return drain(this.poseSteps(message)); }
    *poseSteps(message) {
      const started = now(), timings = {};
      if (!this.rig) throw new Error('Worker requires init before pose');
      for (const update of message.meshes || []) { const mesh = this.meshes.find(m => m.id === update.id); if (!mesh || update.positions.length !== mesh.positions.length || update.normals.length !== mesh.normals.length) throw new Error('Mesh update changes its registered vertex count'); mesh.positions.set(update.positions); mesh.normals.set(update.normals); mesh.shapeCache = null; }
      const s = { waist: 1, hip: 1, thigh: .88, calf: .92, belly: 0, height: 1, bust: 1, sag: .35, shoulder: 1, skirtLength: 1, skirtFlare: 1, ...message.shape };
      this.shapeHull=shapeField.skirtHull(this.lut,s);
      const pose = message.pose || {}, skeleton = this.skeleton(pose, !!message.mirrored, s), coefficients = this.correctives.map(c => this.coefficient(c.driver, skeleton.source[c.driver.bone]));
      const shapeKey = JSON.stringify(s);
      timings.skeleton = now() - started; const shapeStarted = now();
      const outputs = new Map(), rest = new Map(), anatomyBounds = { full: bounds(), head: bounds(), upper: bounds(), lower: bounds(), feet: bounds() };
      for (const mesh of this.meshes) {
        if (mesh.sharedWith) { rest.set(mesh.id, rest.get(mesh.sharedWith.id)); continue; }
        if (mesh.shapeCache?.key !== shapeKey) mesh.shapeCache = { key: shapeKey, shaped: yield* this.shaped(mesh, s) };
        const shaped = mesh.shapeCache.shaped, corrected = shaped.positions.slice(), skin = mesh.skin;
        for (let c = 0; c < this.correctives.length; c++) {
          const delta = this.correctives[c].parts[mesh.partName], weight = coefficients[c]; if (!delta || !weight) continue;
          for (let i = 0; i < delta.vertices.length; i++) { if (i % 1024 === 0) yield; const id = delta.vertices[i] * 3; for (let a = 0; a < 3; a++) corrected[id + a] += delta.position[i * 3 + a] * weight * (a === 1 ? s.height : 1); }
        }
        rest.set(mesh.id, { shaped, corrected, skin });
      }
      timings.shape = now() - shapeStarted; const skinStarted = now();
      yield {stage:'skin'};
      for (const mesh of this.meshes) {
        if (mesh.sharedWith) continue;
        const { shaped, corrected, skin } = rest.get(mesh.id), attachment = mesh.attachment;
        const positions = new Float32Array(corrected.length), normals = new Float32Array(corrected.length), matrices = new Float32Array(corrected.length * 3);
        const output = { id: mesh.id, positions, normals, matrices, shapedRest: shaped.positions.slice(), shapedRestNormals: shaped.normals.slice() };
        outputs.set(mesh.id, output);
        // The primary garment supplies every transform for these details after draping.
        // A lap support still needs its initial positions for skirt collision.
        if ((mesh.waistbandOf || mesh.lining) && !mesh.lapSupport) continue;
        if (attachment && mesh.kind !== 'hair' && mesh.kind !== 'skirt') for (let i = 0; i < skin.vertexCount; i++) {
          if (i % 512 === 0) yield;
          const source = rest.get(this.skinSources[attachment.meshes[i]].id);
          for (let corner = 0; corner < attachment.stride; corner++) { const sourceId = attachment.vertices[i * attachment.stride + corner] * 3, w = attachment.bary[i * attachment.stride + corner]; for (let a = 0; a < 3; a++) corrected[i * 3 + a] += (source.corrected[sourceId + a] - source.shaped.positions[sourceId + a]) * w; }
        }
        let changed = false;
        for (let i = 0; i < corrected.length; i++) if (Math.abs(corrected[i] - shaped.positions[i]) > 1e-7) { changed = true; break; }
        const sourceNormals = changed ? yield* correctedNormals(mesh, shaped.positions, corrected, shaped.normals) : shaped.normals;
        let m, t;
        for (let i = 0; i < skin.vertexCount; i++) {
          if (i % 512 === 0) yield;
          if (!skin.singleJoint || i === 0) {
            let largest = skin.offsets[i];
            for (let k = largest + 1; k < skin.offsets[i + 1]; k++) if (skin.weights[k] > skin.weights[largest]) largest = k;
            const reference = skeleton.transforms[skin.joints[largest]].quaternion, real = [0, 0, 0, 0], dual = [0, 0, 0, 0];
            for (let k = skin.offsets[i]; k < skin.offsets[i + 1]; k++) {
              const bone = skeleton.transforms[skin.joints[k]], q = bone.quaternion, sign = reference[0] * q[0] + reference[1] * q[1] + reference[2] * q[2] + reference[3] * q[3] < 0 ? -1 : 1, weight = skin.weights[k] * sign;
              for (let a = 0; a < 4; a++) { real[a] += q[a] * weight; dual[a] += bone.dual[a] * weight; }
            }
            const length = Math.hypot(...real);
            for (let a = 0; a < 4; a++) { real[a] /= length; dual[a] /= length; }
            const parallel = real[0] * dual[0] + real[1] * dual[1] + real[2] * dual[2] + real[3] * dual[3];
            for (let a = 0; a < 4; a++) dual[a] -= real[a] * parallel;
            m = matrix(real); t = qm(dual, qi(real)).slice(0, 3).map(v => v * 2);
          }
          positions.set(add(rotate(m, point(corrected, i)), t), i * 3); normals.set(unit(rotate(m, point(sourceNormals, i))), i * 3); matrices.set(m, i * 9);
          // Lift the heel behind the ball of the foot. Keep the toe pad and the
          // floor used by both hand constraints fixed, tapering into the calf.
          if (skeleton.toeSquat && corrected[i*3+1] < .55*s.height) {
            const heel=1-smooth(-.12,.24,corrected[i*3+2]);
            const ankleFade=1-smooth(.06*s.height,.48*s.height,corrected[i*3+1]);
            positions[i*3+1]+=.062*s.height*heel*ankleFade;
          }
        }
        // A blended bone rotation alone omits the skin-weight gradient at a
        // bent joint. Reconcile normals with the final deformed surface.
        if (mesh.kind === 'skin') {
          yield* this.relaxJoints(mesh, corrected, positions, matrices, skeleton);
          output.normals = yield* correctedNormals(mesh, corrected, positions, normals, matrices);
        }
      }
      yield {stage:'fit'};
      // Fit against the supported arms, rather than moving the elbows into a settled skirt.
      const handContacts={},floorHands={},cheekHands={};
      for(const {bone,label} of pose.targets||[])if(bone.endsWith('Hand')){
        const side=message.mirrored?(bone[0]==='r'?'l':'r'):bone[0];
        if(label.startsWith('floor-'))floorHands[side]=label;
        if(label==='poke'||label==='cross-waist')cheekHands[side]=label;
      }
      if(floorHands.l||floorHands.r){
        let soleY=Infinity;
        for(const mesh of this.skinSources){
          const positions=outputs.get(mesh.id).positions;
          for(const i of mesh.activeVertices)if(mesh.skin.anatomy[i]===3)soleY=Math.min(soleY,positions[3*i+1]);
        }
        Object.assign(handContacts,yield* this.fitHands(null,outputs,skeleton,null,floorHands,soleY));
      }
      const cheek=cheekHands.l||cheekHands.r,braced=cheek||floorHands.l==='floor-front'||floorHands.r==='floor-front';
      if(cheek){
        yield* this.surface.refit(outputs);
        Object.assign(handContacts,yield* this.fitHands(null,outputs,skeleton,null,cheekHands));
      }
      if(braced&&this.meshes.some(m=>m.torsoAttachment))yield* this.fitArmContact(outputs,skeleton);
      const refitStarted=now();yield* this.surface.refit(outputs);timings.refit=now()-refitStarted;
      const supported=braced||pose.targets?.some(t=>t.label==='side-lying');
      for (const mesh of this.meshes) if (mesh.fittedSurface && !mesh.sharedWith && !mesh.surfaceSource && !mesh.waistbandOf) {
        const output = outputs.get(mesh.id), attachment = mesh.attachment;
        for (let i = 0; i < mesh.skin.vertexCount; i++) {
          if (i % 512 === 0) yield;
          const source = outputs.get(this.skinSources[attachment.meshes[i]].id), restPoint = [0, 0, 0], posedPoint = [0, 0, 0], restNormal = [0, 0, 0], posedNormal = [0, 0, 0];
          for (let corner = 0; corner < attachment.stride; corner++) { const id = attachment.vertices[i * attachment.stride + corner] * 3, weight = attachment.bary[i * attachment.stride + corner]; for (let a = 0; a < 3; a++) { restPoint[a] += source.shapedRest[id + a] * weight; posedPoint[a] += source.positions[id + a] * weight; restNormal[a] += source.shapedRestNormals[id + a] * weight; posedNormal[a] += source.normals[id + a] * weight; } }
          const n0 = unit(restNormal), n1 = unit(posedNormal), offset = sub(point(output.shapedRest, i), restPoint), gap = dot(offset, n0), tangent = rotate(output.matrices.subarray(i * 9, i * 9 + 9), sub(offset, mul(n0, gap)));
          const surfaceTangent = sub(tangent, mul(n1, dot(tangent, n1)));
          const sign=dot(point(mesh.normals,i),n0)<0?-1:1;
          const sewnPanel=mesh.panelWidth!==undefined&&(mesh.outerCount?i%mesh.outerCount:i)>=mesh.panelStart;
          const weight=mesh.torsoAttachment||sewnPanel?1:1-smooth(.04,.08,Math.hypot(...offset));
          // A uniform garment gap would inflate the fitted toes again after posing.
          let clearance=mesh.toeFit ? .006*(1-smooth(mesh.toeFit.start,mesh.toeFit.end,mesh.positions[i*3+2])) : mesh.partName==='bodice'?.018:.006;
          clearance=Math.max(clearance,gap);
          // Share tight folds with the opposite surface, including pinned arms.
          if(mesh.partName==='bodice'&&restPoint[2]>-.15&&restPoint[1]>4.5*s.height&&restPoint[1]<5.6*s.height){
            const origin=add(posedPoint,mul(n1,.0001));
            const hit=this.surface.raycast(origin,n1,2*clearance,supported?null:skirtSupport);
            if(hit)clearance=Math.min(clearance,.5*Math.hypot(...sub(hit,posedPoint)));
          }
          if(skeleton.squat&&mesh.surfaceBinding&&mesh.lapSupport){
            const y=mesh.positions[i*3+1];
            // Reduce the double layer at the folded knee, not at the ankle or hip.
            const knee=smooth(1.05,1.54,y)*(1-smooth(2.02,2.56,y));
            clearance+=(.009-(skeleton.toeSquat?.0075:.0055)*knee-clearance)*smooth(.32,.64,y)*(1-smooth(2.65,2.85,y));
          }
          const target=add(add(posedPoint,surfaceTangent),mul(n1,clearance)),current=point(output.positions,i);
          output.positions.set(add(current,mul(sub(target,current),weight)),i*3);
          output.normals.set(unit(add(mul(point(output.normals,i),1-weight),mul(n1,sign*weight))),i*3);
        }
        // In a squat the fold can be deeper than the normal ray reach. Use the
        // same outer pelvis surface on both sides of the sewn edge.
        const squatPanel=skeleton.squat&&mesh.panelBridge;
        const pelvis=triangle=>triangle.center[1]>3.05&&Math.abs(triangle.center[0])<.55;
        const fitPanel=(p,i,weight)=>{
          const transform=skeleton.transforms[this.boneIds.get('hip')],source=point(output.shapedRest,i);
          const radial=unit(rotate(transform.rotation,[0,source[1]-(mesh.panelTop??3.9)*s.height,source[2]-.02]));
          const reach=squatPanel?.42:.08,clearance=squatPanel?.022:.018;
          const envelope=this.surface.raycast(add(p,mul(radial,reach)),mul(radial,-1),reach+.08,pelvis);
          if(!envelope)return p;
          const gap=dot(sub(p,envelope),radial);
          return gap<clearance?add(p,mul(radial,(clearance-gap)*weight)):p;
        };
        if(mesh.surfaceBinding)for(let i=0;i<(mesh.panelStart??mesh.outerCount??mesh.skin.vertexCount);i++){
          if (i % 256 === 0) yield;
          const original=point(mesh.positions,i);if(original[1]<3.05||original[1]>3.85||Math.abs(original[0])>.35)continue;
          let p=point(output.positions,i);
          for(let pass=0;pass<3;pass++){
            const hit=this.surface.nearest(p,null,.4);if(!hit)break;
            const gap=dot(sub(p,hit.point),hit.normal);if(gap>=.012)break;
            p=add(p,mul(hit.normal,Math.min(.12,.012-gap)));
          }
          if(squatPanel)p=fitPanel(p,i,1-smooth(.22,.35,Math.abs(original[0])));
          output.positions.set(p,i*3);
        }
        // The sewn center follows the two actual seams, including their curved
        // offsets. Independent nearest-leg projections can tear this bridge apart.
        if(mesh.panelBridge)for(const {i,ends,t,pin,free} of mesh.panelBridge){
          if(pin!==undefined){output.positions.set(point(output.positions,pin),i*3);continue;}
          const interpolate=(array,end)=>add(mul(point(array,end.a),1-end.u),mul(point(array,end.b),end.u));
          const rest=add(mul(interpolate(output.shapedRest,ends[0]),1-t),mul(interpolate(output.shapedRest,ends[1]),t));
          const posed=add(mul(interpolate(output.positions,ends[0]),1-t),mul(interpolate(output.positions,ends[1]),t));
          const original=point(output.shapedRest,i);
          let p=add(posed,rotate(output.matrices.subarray(i*9,i*9+9),sub(original,rest)));
          if(squatPanel&&free){
            // Across the leg openings, follow the pelvis rather than stretching
            // a straight bridge from thigh to thigh. Fade to the two sewn ends.
            const hip=skeleton.transforms[this.boneIds.get('hip')];
            const anchor=add(rotate(hip.rotation,original),hip.offset);
            p=add(p,mul(sub(anchor,p),free));
          }
          const edge=squatPanel?1:Math.sqrt(Math.max(0,1-Math.abs(output.shapedRest[i*3]/(mesh.panelWidth*Math.max(s.waist,s.hip)))));
          output.positions.set(fitPanel(p,i,edge),i*3);
        }
        // A raised arm compresses the shoulder. Restore width towards the neck
        // and smooth along each edge, leaving both sewn ends pinned.
        if(mesh.shoulderRibbon){
          const half=(mesh.outerCount||mesh.skin.vertexCount)/2, p=output.positions;
          for(const start of [0,half]){
            const left=mesh.positions[3*start]>0,lift=skeleton.armLift[left?'l':'r'];
            if(!lift)continue;
            const end=start+half-2;
            for(let i=start+2;i<end;i+=2){
              const inner=left?i:i+1,outer=left?i+1:i;
              const across=sub(point(p,inner),point(p,outer));
              const width=.78*(output.shapedRest[3*i+3]-output.shapedRest[3*i]);
              const gain=width-Math.hypot(...across);
              if(gain>0)p.set(add(point(p,inner),mul(unit(across),gain*lift)),inner*3);
            }
            const row=p.subarray(3*start,3*(end+2)),prev=new Float32Array(row.length);
            for(let pass=0;pass<2;pass++){
              prev.set(row);
              for(let k=6;k<row.length-6;k++)row[k]+=.24*lift*(prev[k-6]+prev[k+6]-2*prev[k]);
            }
          }
        }
        if(mesh.thickness)for(let i=0;i<mesh.outerCount;i++){
          const p=point(output.positions,i),n=point(output.normals,i),inner=i+mesh.outerCount;
          output.positions.set(sub(p,mul(n,mesh.thickness)),inner*3);output.normals.set(mul(n,-1),inner*3);
        }
        if(mesh.panelStart!==undefined)output.normals=yield* correctedNormals(mesh,output.shapedRest,output.positions,output.normals,output.matrices);
      }
      const shoes=this.meshes.find(m=>m.partName==='boot-shoes');
      if(shoes){
        const skin=this.skinSources.find(m=>m.partName==='upper'),source=outputs.get(skin.id),shoe=outputs.get(shoes.id);
        let start=0;
        for(const side of [-1,1]){
          const transform=skeleton.transforms[this.boneIds.get(side<0?'rFoot':'lFoot')],m=transform.rotation;
          const inverse=[m[0],m[3],m[6],m[1],m[4],m[7],m[2],m[5],m[8]],local=new Float32Array(source.positions.length);
          for(const i of skin.activeVertices){
            if(i%1024===0)yield;
            local.set(rotate(inverse,sub(point(source.positions,i),transform.offset)),i*3);
          }
          const fitted=shoeFit.build(local,skin.index,skin.positions,side);
          for(let i=0;i<fitted.positions.length/3;i++){
            shoe.positions.set(add(rotate(m,point(fitted.positions,i)),transform.offset),(start+i)*3);
            shoe.matrices.set(m,(start+i)*9);
          }
          start+=fitted.positions.length/3;
        }
        shoe.normals=yield* correctedNormals(shoes,shoe.shapedRest,shoe.positions,shoe.shapedRestNormals);
      }
      timings.skin = now() - skinStarted;
      yield {stage:'cloth'};
      const cloth = {}, bandContacts = new Map();
      for (const mesh of this.meshes) if (mesh.cloth && !mesh.sharedWith) {
        const { projectBand, ...diagnostics } = yield* this.drape(mesh, outputs.get(mesh.id), skeleton, s);
        if (projectBand) bandContacts.set(mesh.id, projectBand);
        cloth[mesh.id] = diagnostics;
      }
      for(const mesh of this.meshes)if(mesh.partName==='source-hair'){
        yield {stage:'hair'};
        const output=outputs.get(mesh.id),cells=new Map(),chest=skeleton.transforms[this.boneIds.get('chest')];
        const front=rotate(chest.rotation,[0,0,1]);
        let contacts=0;
        for(const i of mesh.activeVertices){
          if(mesh.positions[i*3+1]>6.25)continue;
          // Keep the ends of rear locks behind the chest before nearest-surface
          // contact can mistake a deep penetration for a lock on the front.
          const rest=point(mesh.positions,i),p=point(output.positions,i);
          const anchor=add(rotate(chest.rotation,point(output.shapedRest,i)),chest.offset);
          const drift=(dot(sub(p,anchor),front)-.05)*(1-smooth(-.1,.12,rest[2]))*(1-smooth(5.25,6.25,rest[1]));
          if(drift>0){output.positions.set(sub(p,mul(front,drift)),i*3);contacts++;}
          const key=rest.map(v=>Math.floor(v/.035)).join(',');
          if(!cells.has(key))cells.set(key,[]);cells.get(key).push(i);
        }
        const accepts=t=>t.mesh.partName==='upper'&&t.center[1]>4&&t.center[1]<6.30&&(!t.armWeights||t.armWeights[0]+t.armWeights[1]<.15);
        // Cells have disjoint vertices and the body is fixed during these passes.
        for(let pass=0;pass<4;pass++)for(const [key,ids] of cells){
          yield;
          const p=[0,0,0];for(const i of ids)for(let k=0;k<3;k++)p[k]+=output.positions[i*3+k]/ids.length;
          const hit=this.surface.nearest(p,null,.3,accepts);
          const gap=hit ? dot(sub(p,hit.point),hit.normal) : Infinity;
          if(gap>=.035){cells.delete(key);continue;}
          const delta=mul(hit.normal,Math.min(.035,.035-gap));contacts++;
          for(const i of ids)for(let k=0;k<3;k++)output.positions[i*3+k]+=delta[k]*(1-smooth(6.05,6.25,mesh.positions[i*3+1]));
        }
        if(contacts)output.normals=yield* correctedNormals(mesh,output.shapedRest,output.positions,output.normals,output.matrices);
        cloth[mesh.id]={solver:'head-attached-lock-contact',contactProjections:contacts};
      }
      for (const mesh of this.meshes) if (mesh.waistbandOf) {
        // The band starts at the last course of the skirt. Carry each rolled
        // cross-section with that course, including cut-length and flare changes.
        const panel = outputs.get(mesh.waistbandOf), band = outputs.get(mesh.id);
        const lastRow = panel.positions.length / 3 - mesh.rowWidth;
        const project = bandContacts.get(mesh.waistbandOf);
        const hip = skeleton.transforms[this.boneIds.get('hip')];
        for (let i = 0; i < mesh.skin.vertexCount; i++) {
          if (i % 512 === 0) yield;
          const column = i % mesh.rowWidth, seam = point(panel.positions, lastRow + column);
          // Follow the last collision-free course so the band cannot jump through a resting palm.
          const rotation = project ? hip.rotation : panel.matrices.subarray((lastRow + column) * 9, (lastRow + column) * 9 + 9);
          const previous = project && i >= mesh.rowWidth ? i - mesh.rowWidth : column;
          const offset = sub(point(band.shapedRest, i), point(band.shapedRest, previous));
          band.positions.set(add(previous === column ? seam : point(band.positions, previous), rotate(rotation, offset)), i * 3);
          if (project && i >= mesh.rowWidth) project(band.positions, i, .042);
          band.normals.set(rotate(rotation, point(band.shapedRestNormals, i)), i * 3);
          band.matrices.set(rotation, i * 9);
        }
        if (skeleton.squat) {
          // Round contact ridges along each ring without moving the sewn edge.
          const width = mesh.rowWidth, columns = width - 1, p = band.positions, next = p.slice();
          for (let pass = 0; pass < 8; pass++) {
            yield;
            for (let start = width; start < mesh.skin.vertexCount; start += width) {
              const weight = .25 * Math.min(start / (7 * width), 1);
              for (let c = 0; c < columns; c++) {
                const i = (start + c) * 3, left = c ? i - 3 : i + (columns - 1) * 3;
                for (let k = 0; k < 3; k++) next[i+k] = p[i+k] + weight * (p[left+k] + p[i+3+k] - 2*p[i+k]);
                if (project && pass === 7) project(next, start + c, .042);
              }
              next.set(next.subarray(start * 3, start * 3 + 3), (start + columns) * 3);
            }
            p.set(next);
          }
        }
        band.normals = yield* correctedNormals(mesh, band.shapedRest, band.positions, band.normals, band.matrices);
        cloth[mesh.id] = { solver: 'skirt-waist-seam', source: mesh.waistbandOf };
      }
      for (const mesh of this.meshes) if (mesh.lining) {
        const { source, vertices, bary, start } = mesh.lining, primary = outputs.get(source.id), output = outputs.get(mesh.id);
        for (let i = 0; i < mesh.skin.vertexCount; i++) {
          if (i % 512 === 0) yield;
          if (start !== undefined) {
            const id = start + i, n = point(primary.normals, id);
            const thickness = Math.hypot(...sub(point(mesh.positions, i), point(source.positions, id)));
            output.positions.set(add(point(primary.positions, id), mul(n, thickness)), i * 3);
            output.normals.set(n, i * 3);
            output.matrices.set(primary.matrices.subarray(id * 9, id * 9 + 9), i * 9);
            continue;
          }
          const offset = point(output.shapedRest, i), p = [0, 0, 0], normal = [0, 0, 0], anchor = [0, 0, 0];
          for (let corner = 0; corner < 3; corner++) { const id = vertices[i * 3 + corner], weight = bary[i * 3 + corner]; for (let a = 0; a < 3; a++) { p[a] += primary.positions[id * 3 + a] * weight; anchor[a] += primary.shapedRest[id * 3 + a] * weight; normal[a] += primary.normals[id * 3 + a] * weight; } }
          const rotation=primary.matrices.subarray(vertices[i*3]*9,vertices[i*3]*9+9);
          output.positions.set(add(p, rotate(rotation, sub(offset, anchor))), i * 3);
          output.normals.set(mesh.surfaceSource?unit(rotate(rotation,point(mesh.normals,i))):unit(mul(normal,-1)),i*3);output.matrices.set(rotation,i*9);
        }
        cloth[mesh.id] = { solver: start!==undefined?'sewn-panel-offset':mesh.surfaceSource?'primary-garment-barycentric-with-rest-thickness':'primary-skirt-barycentric-with-rest-thickness', source: source.id };
      }
      yield {stage:'contact'};
      const lapHands={},halfKneel=pose.targets?.some(t=>t.label.startsWith('half-')&&t.bone.endsWith('Foot'));let waistSide;
      for(const {bone,label} of pose.targets||[])if(bone.endsWith('Hand')){
        const side=message.mirrored?(bone[0]==='r'?'l':'r'):bone[0];
        if(label==='hip-front')waistSide=side;
        if(halfKneel&&label==='thigh')lapHands[side]='kneeling-thigh';
        else if(label.startsWith('hug-')||label==='rear'||bandContacts.size&&skeleton.transforms[this.boneIds.get('hip')].rotation[4]>.65&&['thigh','hip','ankle'].includes(label))lapHands[side]=label;
      }
      const lap=lapHands.l||lapHands.r;
      const upperContact=cheek||lap?.startsWith('hug-');
      const skirt=!upperContact&&this.meshes.find(mesh=>mesh.skirtColumns&&(waistSide||cloth[mesh.id]?.solver==='upright-skirt-contact'||lap));
      if(!cheek&&(skirt||waistSide||upperContact))Object.assign(handContacts,yield* this.fitHands(skirt,outputs,skeleton,waistSide,lap?lapHands:null));
      if(skirt)cloth[skirt.id].hands=handContacts;
      // Round the transition from thigh to calf only for shading. The contact solver and
      // the fitted layers must use the true surface normal or the outer layer can cut in.
      if(skeleton.squat)for(const side of ['l','r']){
        const knee=skeleton.joints[side+'Shin'].center,calf=sub(skeleton.joints[side+'Foot'].center,knee);
        const thigh=unit(sub(skeleton.joints[side+'Thigh'].center,knee)),shin=unit(calf),scale=Math.hypot(...calf);
        const axis=unit(sub(thigh,shin)),along=unit(add(thigh,shin)),across=unit(cross(axis,shin));
        for(const mesh of this.meshes){
          if(mesh.sharedWith||!(mesh.partName==='upper'||mesh.lapSupport&&mesh.surfaceBinding))continue;
          const {positions,normals}=outputs.get(mesh.id);
          for(let i=0;i<mesh.skin.vertexCount;i++){
            if(i%1024===0)yield;
            if(mesh.skin.anatomy[i]!==2||(mesh.positions[i*3]>0)!==(side==='l'))continue;
            const local=mul(sub(point(positions,i),knee),1/scale),x=dot(local,across),y=dot(local,axis),z=dot(local,along);
            const weight=skeleton.toeSquat
              ? .96*smooth(.025,.075,Math.abs(x))*(1-smooth(.046,.16,Math.abs(y+.017)))*smooth(-.055,.055,z)*(1-smooth(.24,.41,z))
              : .91*smooth(.04,.085,Math.abs(x))*(1-smooth(.032,.13,Math.abs(y+.017)))*smooth(.02,.10,z)*(1-smooth(.22,.38,z));
            if(!weight)continue;
            const n=point(normals,i),radial=add(mul(across,x),mul(axis,y+.017));
            const outward=unit(skeleton.toeSquat?add(radial,mul(along,Math.min(0,z-.075))):radial);
            normals.set(unit(add(mul(n,1-weight),mul(outward,weight))),i*3);
          }
        }
      }
      for (const mesh of this.meshes) if (mesh.sharedWith) { const original = outputs.get(mesh.sharedWith.id); outputs.set(mesh.id, Object.fromEntries(Object.entries(original).map(([name, value]) => [name, name === 'id' ? mesh.id : value.slice()]))); if (mesh.cloth) cloth[mesh.id] = { sharedWith: mesh.sharedWith.id }; }
      for (const mesh of this.meshes) {
        const output = outputs.get(mesh.id);
        let visited=0;
        for (const i of mesh.activeVertices) { if (visited++ % 1024 === 0) yield; const p = point(output.positions, i); expand(anatomyBounds.full, p); if (mesh.kind === 'hair') expand(anatomyBounds.head, p); else expand(anatomyBounds[this.rig.anatomyLabels[mesh.skin.anatomy[i]]], p); }
      }
      for (const [name, b] of Object.entries(anatomyBounds)) if (!Number.isFinite(b.min[0])) delete anatomyBounds[name];
      timings.total = now() - started;
      return { type: 'posed', requestId: message.requestId, meshes: [...outputs.values()], anatomyBounds, joints: skeleton.joints, diagnostics: { skinning: 'DualQuat-all-CSR-influences', meshCount: this.meshes.length, vertexCount: this.meshes.reduce((n, m) => n + m.skin.vertexCount, 0), activeVertexCount: this.meshes.reduce((n,m)=>n+m.activeVertices.length,0), activeCorrectives: coefficients.filter(c => Math.abs(c) > 1e-6).length, hands:handContacts, cloth, timings } };
    }
    *fitArmContact(outputs,skeleton) {
      // The planted hands fix the arm axes. Compress the torso side of the fold
      // against a rounded envelope rather than translating the shoulder or elbow.
      const mesh=this.skinSources.find(m=>m.partName==='upper'),output=outputs.get(mesh.id);
      const before=output.positions.slice();
      for(const side of ['l','r']){
        const sign=side==='l'?1:-1,start=skeleton.joints[side+'Shldr'].center;
        const arm=sub(skeleton.joints[side+'ForeArm'].center,start),length=Math.hypot(...arm),axis=unit(arm);
        const out=sub(start,skeleton.joints[side==='l'?'rShldr':'lShldr'].center),across=unit(cross(axis,out)),lateral=cross(across,axis);
        for(const i of mesh.activeVertices){
          if(i%512===0)yield;
          const y=mesh.positions[3*i+1],x=sign*mesh.positions[3*i];
          if(y<=4||y>=5.88||x<=0)continue;
          const p=point(before,i),v=mul(sub(p,start),1/length),t=dot(v,axis),z=dot(v,across);
          if(t<=.10||t>=1.55||Math.abs(z)>=.65)continue;
          const w=this.surface.armWeights(mesh.skin,i)[sign>0?0:1];
          const weight=(1-smooth(0,.44,w))*smooth(.10,skeleton.squat?.345:.395,t)*(1-smooth(.89,1.55,t))
            *smooth(0,.38,x)*smooth(4,4.47,y)*(1-smooth(5.31,5.88,y))*(1-smooth(.24,.65,Math.abs(z)))
            *smooth(-.37,.18,mesh.positions[3*i+2]);
          if(!weight)continue;
          const d=dot(v,lateral)+.223+.035*smooth(.31,.52,t)-.86*z*z;
          const shift=weight*length*.4*(Math.hypot(d,.12)+d);
          output.positions.set(sub(p,mul(lateral,shift)),3*i);
        }
      }
      output.normals=yield* correctedNormals(mesh,before,output.positions,output.normals);
    }
    *relaxJoints(mesh, rest, positions, matrices, skeleton) {
      const { vertices, adjacent } = mesh.jointTopology, skin = mesh.skin;
      const blend = new Float32Array(skin.vertexCount);
      const raised = skeleton.armLift.l || skeleton.armLift.r ? new Float32Array(skin.vertexCount) : null;
      const joints = ['lShin', 'rShin', 'lShldr', 'rShldr'];
      if (skeleton.squat) joints.push('lFoot', 'rFoot');
      for (const name of joints) {
        const joint = this.boneIds.get(name), parent = this.rig.bones[joint].parent;
        const a = skeleton.transforms[joint].quaternion, b = skeleton.transforms[parent].quaternion;
        const bend = 1 - Math.abs(a.reduce((sum, v, i) => sum + v * b[i], 0));
        if (bend < .02) continue;
        const folded = skeleton.squat && name.endsWith('Shin'), ankle = name.endsWith('Foot');
        const lift = name.endsWith('Shldr') && skeleton.armLift[name[0]];
        const branch = new Set([joint]);
        for (let i = joint + 1; i < this.rig.bones.length; i++) if (branch.has(this.rig.bones[i].parent)) branch.add(i);
        for (let i = 0; i < skin.vertexCount; i++) {
          if (i % 1024 === 0) yield;
          let weight = 0;
          for (let k = skin.offsets[i]; k < skin.offsets[i + 1]; k++) if (branch.has(skin.joints[k])) weight += skin.weights[k];
          const transition = Math.max(0, 4 * weight * (1 - weight));
          if (lift && transition>0) raised[i]=lift*Math.pow(transition,.34);
          blend[i] = Math.max(blend[i], Math.min(1, bend * (ankle ? 8 : 2)) * (folded || ankle ? .92 * Math.pow(transition, ankle ? .28 : .36) : .7 * transition));
        }
      }
      const active = [], knees = {};
      if (skeleton.squat) for (const side of ['l','r']) {
        const knee=skeleton.joints[side+'Shin'].center, shin=skeleton.transforms[this.boneIds.get(side+'Shin')];
        const delta=sub(knee,shin.offset), r=shin.rotation;
        const foot=skeleton.joints[side+'Foot'].center,ankle=sub(foot,shin.offset);
        const up=[r[1],r[4],r[7]],forward=[r[2],r[5],r[8]];
        knees[side]={height:dot(delta,up),depth:dot(delta,forward),ankle:dot(ankle,up),ankleDepth:dot(ankle,forward),scale:Math.hypot(...sub(foot,knee))};
      }
      for (let group = 0; group < vertices.length; group++) {
        if (group % 512 === 0) yield;
        const i = vertices[group][0], neighbors = adjacent[group];
        // Include the inner knee and instep where weights switch to a single bone.
        let crease=0;
        const folded = skeleton.squat && (skin.anatomy[i] === 2 || skin.anatomy[i] === 3);
        if (folded) {
          const {height,depth,ankle,ankleDepth,scale}=knees[rest[i*3]>0?'l':'r'];
          const y=rest[i*3+1],z=(rest[i*3+2]-depth)/scale;
          const knee=(1-smooth(.12,.32,Math.abs(y-height)/scale))*(1-smooth(.005,.135,z));
          const instep=(1-smooth(.04,.18,Math.abs(y-ankle)/scale))*(1-smooth(.02,.14,Math.abs(rest[i*3+2]-ankleDepth)/scale));
          crease=Math.max(knee,.8*instep);
        }
        const lift=raised?.[i]||0, weight=Math.max(blend[i],.95*crease,.96*lift);
        if (weight < .01 || !neighbors.length) continue;
        let mean = [0, 0, 0];
        for (const other of neighbors) mean = add(mean, point(rest, vertices[other][0]));
        const detail = rotate(matrices.subarray(i * 9, i * 9 + 9), sub(point(rest, i), mul(mean, 1 / neighbors.length)));
        // High abduction otherwise folds the upper arm back through the collar.
        active.push({ group, i, weight, detail: lift ? mul(detail,1-.9*lift) : folded ? mul(detail, .27*(1-crease)) : detail, passes:folded?50:lift?72:8, limit: folded ? .14+.12*crease : .08+.10*lift });
      }
      const original = positions.slice(), next = new Float32Array(active.length * 3);
      for (let iteration = 0; iteration < (raised ? 72 : skeleton.squat ? 50 : 8); iteration++) {
        for (let j = 0; j < active.length; j++) {
          if (j % 512 === 0) yield;
          const { group, i, weight, detail, passes, limit } = active[j], neighbors = adjacent[group];
          if (iteration >= passes) continue;
          let x=0,y=0,z=0;
          for(const other of neighbors){
            const k=vertices[other][0]*3;
            x+=positions[k];y+=positions[k+1];z+=positions[k+2];
          }
          const inv=1/neighbors.length,k=i*3;
          const dx=positions[k]+(detail[0]+x*inv-positions[k])*weight-original[k];
          const dy=positions[k+1]+(detail[1]+y*inv-positions[k+1])*weight-original[k+1];
          const dz=positions[k+2]+(detail[2]+z*inv-positions[k+2])*weight-original[k+2];
          const factor=Math.min(1,limit/Math.max(1e-12,Math.hypot(dx,dy,dz)));
          next[j*3]=original[k]+factor*dx;next[j*3+1]=original[k+1]+factor*dy;next[j*3+2]=original[k+2]+factor*dz;
        }
        for (let j = 0; j < active.length; j++) for (const i of vertices[active[j].group]) positions.set(next.subarray(j * 3, j * 3 + 3), i * 3);
      }
      if (!skeleton.squat) return;
      // Compress the facing halves of the thigh and calf against their shared contact plane.
      for (const side of ['l','r']) {
        const knee = skeleton.joints[side+'Shin'].center;
        const thigh = sub(skeleton.joints[side+'Thigh'].center, knee), calf = sub(skeleton.joints[side+'Foot'].center, knee);
        const axis = unit(sub(unit(thigh), unit(calf))), {height,scale,ankle,ankleDepth}=knees[side];
        const foot=skeleton.joints[side+'Foot'].center,shin=unit(calf);
        const lateral=unit(cross(shin,sub(skeleton.joints[side+'Toe'].center,foot)));
        const contact = new Float32Array(vertices.length), groups = [];
        for (let group=0; group<vertices.length; group++) {
          if (group % 1024 === 0) yield;
          const i=vertices[group][0];
          if ((rest[i*3] > 0) !== (side === 'l')) continue;
          // Keep the malleoli broad through the sharp calf-to-instep bend, leaving the sole fixed.
          const above=(rest[i*3+1]-ankle)/scale;
          if(above>-.05&&above<.25&&(skin.anatomy[i]===2||skin.anatomy[i]===3)){
            const w=smooth(-.05,.035,above)*(1-smooth(.035,.25,above))*(1-smooth(.10,.23,Math.abs(rest[i*3+2]-ankleDepth)/scale));
            const offset=mul(lateral,.17*w*dot(sub(point(positions,i),foot),lateral));
            for(const j of vertices[group])positions.set(add(point(positions,j),offset),j*3);
          }
          if (skin.anatomy[i] !== 2) continue;
          const t = (rest[i*3+1] - height) / scale, s = Math.sign(t);
          const weight = smooth(.07,.24,Math.abs(t)) * (1-smooth(.49,.79,Math.abs(t)));
          if (!weight) continue;
          const p = point(positions,i), d = s*dot(sub(p,knee),axis)+.003*scale;
          contact[group] = s*weight*.5*(Math.hypot(d,.042*scale)-d);
          groups.push(group);
        }
        // Smooth the contact displacement, not the shape of the kneecap.
        for (const group of groups) {
          let shift=contact[group];
          for(const other of adjacent[group])shift+=contact[other];
          const delta=mul(axis,shift/(adjacent[group].length+1));
          for(const i of vertices[group])positions.set(add(point(positions,i),delta),i*3);
        }
      }
    }
    *drapeSkirt(mesh, output, skeleton, s) {
      const layers=this.meshes.filter(m=>m.lapSupport&&!m.sharedWith);
      this.skirtLayers=layers.length?new Surface(layers,this.surface.outputs):null;
      if(this.skirtLayers)yield;
      const hip=skeleton.transforms[this.boneIds.get('hip')],down=rotate(hip.rotation,[0,-1,0]),legAlignment=Math.min(...['l','r'].map(side=>-unit(sub(skeleton.joints[side+'Shin'].center,skeleton.joints[side+'Thigh'].center))[1])),bend=Math.max(...['l','r'].map(side=>Math.acos(clamp(dot(unit(sub(skeleton.joints[side+'Shin'].center,skeleton.joints[side+'Thigh'].center)),down),-1,1))));
      const initial=output.positions.slice();let result;
      // The grounded P015 stance is slightly splayed, so its bend value crosses
      // the old cutoff despite both legs remaining almost vertical.
      if(hip.rotation[4]>.65&&(bend<.6||legAlignment>.8)){
        result=yield* this.uprightSkirt(mesh,output,skeleton,s);
      }
      if(!result||result.maximumEdgeStretch>1.3){
        let best=null,pass=0;const fields={gridKey:null,base:null,variants:new Map()};
        // A hand touching the garment can split the nearest contact field.
        // Resolve the continuous sheet from both contact sides before accepting it.
        // In a squat a radial cast can hit the shins and pull the entire waist over the knees.
        // Close shins can trap one side of an unbridged sheet above the knee.
        // A high kick needs a sliding waist and an outward cast over the raised thigh.
        let contacts=skeleton.kick?[3,0,1,2,4]:[0,1,2,3,4],waistFloor;
        if(skeleton.squat){
          const {lShin,rShin,lThigh,rThigh}=skeleton.joints;
          waistFloor=Math.min(lThigh.center[1],rThigh.center[1]);
          const narrow=Math.hypot(...sub(lShin.center,rShin.center))<2*Math.hypot(...sub(lThigh.center,rThigh.center));
          contacts=narrow?[0,2,4]:[2,0,4];
        }
        for(const contact of contacts){
          yield {stage:'skirt',pass:++pass};
          output.positions.set(initial);
          const attempt=yield* this.volumeSkirt(mesh,output,skeleton,s,contact,skeleton.squat,fields);
          // A folded front can meet the stretch limit with the sewn waist pulled below a hip joint.
          let slip=0;
          if(skeleton.squat)for(let i=output.positions.length-mesh.skirtColumns*3+1;i<output.positions.length;i+=3){
            slip=Math.max(slip,waistFloor-output.positions[i]);
          }
          if(!best||slip<best.slip||(slip===best.slip&&attempt.maximumEdgeStretch<best.result.maximumEdgeStretch)){
            best={slip,result:attempt,positions:output.positions.slice(),normals:output.normals};
          }
          if(!slip&&attempt.maximumEdgeStretch<=(skeleton.squat?1.34:1.3))break;
        }
        if(!skeleton.squat&&best.result.maximumEdgeStretch>1.35)for(const contact of [best.result.contact,6,8]){
          yield {stage:'skirt',pass:++pass};
          output.positions.set(initial);
          const attempt=yield* this.volumeSkirt(mesh,output,skeleton,s,contact,true,fields);
          if(attempt.maximumEdgeStretch<best.result.maximumEdgeStretch)best={result:attempt,positions:output.positions.slice(),normals:output.normals};
          if(attempt.maximumEdgeStretch<=1.34)break;
        }
        output.positions.set(best.positions);output.normals=best.normals;result=best.result;
      }
      const width=mesh.skirtColumns,rows=output.positions.length/3/width;
      const frame=(p,r,c)=>{
        const horizontal=unit(sub(point(p,r*width+(c+4)%(width-1)),point(p,r*width+(c+width-5)%(width-1))));
        const vertical=sub(point(p,Math.min(rows-1,r+1)*width+c),point(p,Math.max(0,r-1)*width+c)),normal=unit(cross(horizontal,vertical));return [horizontal,unit(cross(normal,horizontal)),normal];
      };
      for(let r=0;r<rows;r++){
        yield;
        for(let c=0;c<width;c++){
          const before=frame(output.shapedRest,r,c%(width-1)),after=frame(output.positions,r,c%(width-1));
          for(let a=0;a<3;a++)for(let b=0;b<3;b++)output.matrices[(r*width+c)*9+a*3+b]=after.reduce((sum,axis,k)=>sum+axis[a]*before[k][b],0);
        }
      }
      return result;
    }
    *fitHands(skirt,outputs,skeleton,waistSide,lapGestures,soleY) {
      const grounding=soleY!==undefined;
      const shell=skirt?new Surface([skirt,...this.meshes.filter(m=>m.waistbandOf===skirt.id)],outputs):null;
      if(shell)yield;
      const hugging=lapGestures&&(lapGestures.l||lapGestures.r).startsWith('hug-');
      const bodice=(waistSide||hugging)&&this.meshes.find(mesh=>mesh.partName==='bodice');
      const waistShell=bodice?new Surface([bodice],outputs):this.surface;
      if(bodice)yield;
      const result={},hip=skeleton.transforms[this.boneIds.get('hip')];
      // Resolve the pointing arm first, so the other hand follows its final elbow.
      for(const side of lapGestures?.r==='poke'?['r','l']:['l','r']){
        const gesture=lapGestures?.[side],cheek=gesture==='poke'||gesture==='cross-waist';
        const onWaist=side===waistSide||hugging,surface=cheek?this.surface:onWaist?waistShell:shell;
        if(!surface&&!grounding||lapGestures&&!gesture)continue;
        const torso=onWaist&&!bodice?skirtSupport:null;
        const hand=this.boneIds.get(side+'Hand'),forearm=this.boneIds.get(side+'ForeArm'),shoulder=this.boneIds.get(side+'Shldr'),handBones=new Set(),armBones=new Set(),lowerBones=new Set();
        this.rig.bones.forEach((b,i)=>{if(i===hand||handBones.has(b.parent))handBones.add(i);if(i===shoulder||armBones.has(b.parent))armBones.add(i);if(i===forearm||lowerBones.has(b.parent))lowerBones.add(i);});
        // A palm placed across the waist stays at its authored X/Y. Resolve
        // only its depth against the torso instead of pushing it off the hip.
        const local=gesture==='rear'?[0,0,-1]:gesture==='kneeling-thigh'?[0,0,1]:gesture&&gesture!=='ankle'?[0,1,0]:[side==='l'?1:-1,0,0];
        const direction=grounding?[0,1,0]:onWaist||cheek?[0,0,1]:rotate(hip.rotation,local),inward=mul(direction,-1);
        const start=skeleton.joints[side+'Shldr'].center,elbow=skeleton.joints[side+'ForeArm'].center,wrist=skeleton.joints[side+'Hand'].center;
        const upperLength=Math.hypot(...sub(elbow,start)),lowerLength=Math.hypot(...sub(wrist,elbow));
        const target=wrist.slice();
        let shift=0,contacts=0;
        if(gesture==='cross-waist'){
          const bend=skeleton.joints[side==='l'?'rForeArm':'lForeArm'].center,tip=skeleton.joints[side+'Index3'].end;
          target[0]+=bend[0]+(side==='l'?-.05:.05)*lowerLength-tip[0];target[1]+=bend[1]-.04*lowerLength-tip[1];shift=bend[2]+.155*lowerLength-tip[2];contacts++;
        }else if(gesture==='poke'){
          // The native face replaces the template skull. Locate its cheek in head space,
          // then move the intact pointing hand by the fingertip-to-skin displacement.
          const head=skeleton.transforms[this.boneIds.get('head')],frame=this.headFrame;
          const anchor=this.rig.bones[this.boneIds.get(side+'CheekUpperInner')].end.slice();
          if(frame){
            const {pivot,offset,scale,rotationZ}=frame,c=Math.cos(rotationZ),s=Math.sin(rotationZ);
            const x=(anchor[0]*.76-pivot[0])*scale,y=this.faceLandmarks.nose-pivot[1]-offset[1];
            anchor[0]=pivot[0]+x*c-y*s+offset[0];anchor[1]=pivot[1]+x*s+y*c+offset[1];
          }
          anchor[1]*=skeleton.height;
          const cheek=add(rotate(head.rotation,anchor),head.offset),tip=skeleton.joints[side+'Index3'].end;
          const hit=surface.raycast(add(cheek,direction),inward,2,t=>frame?t.mesh.partName==='source-head':t.center[1]>6.1);
          if(hit){target[0]+=hit[0]-tip[0];target[1]+=hit[1]-tip[1];shift=hit[2]+.004-tip[2];contacts++;}
        }else if(hugging){
          // Stagger the forearms and clear the entire span, not just the palm.
          const center=skeleton.joints.chest.center[0];
          target[0]=center+(wrist[0]-center)*.5;
          target[1]+=(gesture==='hug-high'?.08:-.1)*upperLength;
          for(let k=-4;k<=4;k++){
            const hit=surface.raycast([center+k*.14*upperLength,target[1],wrist[2]+1.2],inward,2,torso);
            if(hit){shift=Math.max(shift,hit[2]+.23*lowerLength-wrist[2]);contacts++;}
          }
        }else for(const mesh of this.skinSources){
          const skin=mesh.skin,positions=outputs.get(mesh.id).positions;
          for(const i of mesh.activeVertices){
            if(i%1024===0)yield;
            let weight=0;for(let k=skin.offsets[i];k<skin.offsets[i+1];k++)if(handBones.has(skin.joints[k]))weight+=skin.weights[k];
            if(weight<.5)continue;
            if(grounding){shift=Math.max(contacts?shift:-Infinity,soleY-positions[i*3+1]);contacts++;continue;}
            const p=point(positions,i),hit=surface.raycast(add(p,mul(direction,.7)),inward,1.4,torso);
            if(!hit)continue;
            const gap=dot(sub(hit,p),direction)+.018;
            if(gap>0){shift=Math.max(shift,gap);contacts++;}
          }
        }
        if(grounding){
          // A W-sit supports the palms between the knees. A squat keeps them outside.
          if(gesture==='floor-front'&&!skeleton.squat){
            const knee=skeleton.joints[side+'Shin'].center,center=skeleton.joints.hip.center[0];
            target[0]=center+.24*(knee[0]-center);
          }
          const reach=Math.sqrt(Math.max(0,(upperLength+lowerLength)**2-(target[0]-start[0])**2-(target[2]-start[2])**2));
          shift=Math.max(shift,start[1]-wrist[1]-reach);
        }
        result[side]={shift,contacts};if(!shift&&target[0]===wrist[0]&&target[1]===wrist[1])continue;
        for(let a=0;a<3;a++)target[a]+=direction[a]*shift;
        if(gesture==='kneeling-thigh'){
          const reach=Math.sqrt(Math.max(0,(upperLength+lowerLength)**2-(target[0]-start[0])**2-(target[2]-start[2])**2));
          target[1]=Math.max(target[1],start[1]-reach);
        }
        const delta=sub(target,wrist),distance=Math.hypot(...sub(target,start)),axis=unit(sub(target,start));
        const along=(upperLength*upperLength-lowerLength*lowerLength+distance*distance)/(2*distance),height=Math.sqrt(Math.max(0,upperLength*upperLength-along*along));
        const bend=hugging?[side==='l'?1:-1,gesture==='hug-high'?-.32:-1,.7]:sub(elbow,start);
        const pole=unit(sub(bend,mul(axis,dot(bend,axis)))),joint=add(start,add(mul(axis,along),mul(pole,height)));
        const turn=(a,b,origin,destination)=>{const u=unit(a),v=unit(b),q=[...cross(u,v),1+dot(u,v)],length=Math.hypot(...q);for(let k=0;k<4;k++)q[k]/=length;const rotation=matrix(q),offset=sub(destination,rotate(rotation,origin));return {q,rotation,offset,dual:qm([...offset,0],q).map(x=>x*.5)};};
        const upper=turn(sub(elbow,start),sub(joint,start),start,start),lower=turn(sub(wrist,elbow),sub(target,joint),elbow,joint),palm={q:[0,0,0,1],rotation:matrix([0,0,0,1]),offset:delta,dual:[...mul(delta,.5),0]};
        // Resolve the two-bone arm before blending its rigid transforms. A
        // vertex translation field would bend the forearm like rubber.
        for(const mesh of this.meshes){
          if(mesh.sharedWith||mesh.waistbandOf)continue;
          const output=outputs.get(mesh.id),skin=mesh.skin,moved=[];
          for(let i=0;i<skin.vertexCount;i++){
            if(i%1024===0)yield;
            const real=[0,0,0,0],dual=[0,0,0,0];let weight=0;
            for(let k=skin.offsets[i];k<skin.offsets[i+1];k++){
              const bone=skin.joints[k],w=skin.weights[k];if(!armBones.has(bone)){real[3]+=w;continue;}
              weight+=w;const t=handBones.has(bone)?palm:lowerBones.has(bone)?lower:upper,sign=t.q[3]<0?-1:1;
              for(let a=0;a<4;a++){real[a]+=t.q[a]*w*sign;dual[a]+=t.dual[a]*w*sign;}
            }
            if(weight<1e-5)continue;
            const norm=Math.hypot(...real);for(let a=0;a<4;a++){real[a]/=norm;dual[a]/=norm;}
            const parallel=real.reduce((sum,v,a)=>sum+v*dual[a],0);for(let a=0;a<4;a++)dual[a]-=real[a]*parallel;
            const rotation=matrix(real),translation=mul(qm(dual,qi(real)),2);
            output.positions.set(add(rotate(rotation,point(output.positions,i)),translation),i*3);output.normals.set(rotate(rotation,point(output.normals,i)),i*3);
            const before=output.matrices.slice(i*9,i*9+9);for(let a=0;a<3;a++)for(let b=0;b<3;b++)output.matrices[i*9+a*3+b]=rotation[a*3]*before[b]+rotation[a*3+1]*before[b+3]+rotation[a*3+2]*before[b+6];moved.push(i);
          }
          if(moved.length){
            // Arm IK must not apply the skin normal correction to the knees a second time.
            const normals=yield* correctedNormals(mesh,output.shapedRest,output.positions,output.normals,output.matrices);
            for(const i of moved)output.normals.set(normals.subarray(i*3,i*3+3),i*3);
          }
        }
        for(const id of armBones){const joint=skeleton.joints[this.rig.bones[id].id],t=handBones.has(id)?palm:lowerBones.has(id)?lower:upper;for(const key of ['center','end'])joint[key]=add(rotate(t.rotation,joint[key]),t.offset);}
      }
      if(!grounding&&Object.values(result).some(hand=>hand.shift))yield* this.surface.refit(outputs);
      return result;
    }
    *uprightSkirt(mesh,output,skeleton,s) {
      const started=now(),width=mesh.skirtColumns,rows=output.positions.length/3/width,hip=skeleton.transforms[this.boneIds.get('hip')],fine=output.positions,rest=output.shapedRest,n=fine.length/3,directions=new Float64Array(fine.length),limits=new Float64Array(n);
      for(let i=0;i<n;i++){const p=point(rest,i);fine.set(add(rotate(hip.rotation,p),hip.offset),i*3);directions.set(unit(rotate(hip.rotation,[p[0],0,p[2]-.035])),i*3);output.matrices.set(hip.rotation,i*9);}
      const constraints=mesh.cloth.edges.map(([a,b])=>{a=mesh.cloth.vertices[a][0];b=mesh.cloth.vertices[b][0];const ia=a*3,ib=b*3;return [a,b,Math.hypot(rest[ia]-rest[ib],rest[ia+1]-rest[ib+1],rest[ia+2]-rest[ib+2])];});
      for(let r=0;r<rows;r++)for(let c=0;c<width-1;c++)for(const [dr,dc] of [[0,4],[0,16],[0,32],[2,0],[8,0],[16,0]]){if(r+dr>=rows)continue;const a=r*width+c,b=(r+dr)*width+(c+dc)%(width-1),ia=a*3,ib=b*3;constraints.push([a,b,Math.hypot(rest[ia]-rest[ib],rest[ia+1]-rest[ib+1],rest[ia+2]-rest[ib+2])]);}
      const constraintData=new Float64Array(constraints.length*6);
      for(let edge=0;edge<constraints.length;edge++){
        const [a,b,l0]=constraints[edge],offset=edge*6,wa=a>=(rows-1)*width?.1:1,wb=b>=(rows-1)*width?.1:1;
        constraintData[offset]=a*3;constraintData[offset+1]=b*3;constraintData[offset+2]=l0*1.12;constraintData[offset+3]=wa;constraintData[offset+4]=wb;constraintData[offset+5]=wa+wb;
      }
      const origin=[0,0,0],inward=[0,0,0],d=[0,0,0];
      // The two support surfaces and radial directions are fixed for this solve.
      const lastProbe = new Float32Array(fine.length);
      let maximum=1,iteration=0;
      for(;iteration<160;iteration++){
        yield;
        // Long spans establish the silhouette, then release them so local folds can settle against the body.
        if(iteration===24)constraints.length=mesh.cloth.edges.length;
        if(iteration%8===0)for(let i=0;i<n;i++){
          if(i%256===0)yield;
          const k=i*3;
          if(iteration && fine[k]===lastProbe[k] && fine[k+1]===lastProbe[k+1] && fine[k+2]===lastProbe[k+2])continue;
          for(let a=0;a<3;a++){
            lastProbe[k+a]=fine[k+a];
            d[a]=directions[k+a]; origin[a]=fine[k+a]+d[a]*.6; inward[a]=-d[a];
          }
          const hit=this.surface.raycast(origin,inward,1.2,skirtSupport),layer=this.skirtLayers?.raycast(origin,inward,1.2);
          limits[i]=Math.max(hit?dot(hit,d):-Infinity,layer?dot(layer,d):-Infinity)+.022;
        }
        for(let edge=0;edge<constraints.length;edge++){
          const offset=edge*6,ia=constraintData[offset],ib=constraintData[offset+1],limit=constraintData[offset+2],wa=constraintData[offset+3],wb=constraintData[offset+4],weightSum=constraintData[offset+5],dx=fine[ib]-fine[ia],dy=fine[ib+1]-fine[ia+1],dz=fine[ib+2]-fine[ia+2],l=Math.sqrt(dx*dx+dy*dy+dz*dz);if(l<limit||l<1e-9)continue;const k=(l-limit)/(l*weightSum);
          fine[ia]+=dx*k*wa;fine[ia+1]+=dy*k*wa;fine[ia+2]+=dz*k*wa;fine[ib]-=dx*k*wb;fine[ib+1]-=dy*k*wb;fine[ib+2]-=dz*k*wb;
        }
        for(let i=0;i<n;i++){const k=i*3,gap=limits[i]-(fine[k]*directions[k]+fine[k+1]*directions[k+1]+fine[k+2]*directions[k+2]);if(gap>0)for(let a=0;a<3;a++)fine[k+a]+=directions[k+a]*gap;}
        for(let r=0;r<rows;r++)fine.set(fine.subarray(r*width*3,r*width*3+3),(r*width+width-1)*3);
        if(iteration%8===7){maximum=1;for(const [a,b,l] of constraints)if(l>1e-5){const ia=a*3,ib=b*3;maximum=Math.max(maximum,Math.hypot(fine[ia]-fine[ib],fine[ia+1]-fine[ib+1],fine[ia+2]-fine[ib+2])/l);}if(maximum<1.3)break;}
      }
      output.normals=yield* correctedNormals(mesh,rest,fine,output.shapedRestNormals);
      return {solver:'upright-skirt-contact',iterations:iteration,maximumEdgeStretch:maximum,ms:now()-started};
    }
    *volumeSkirt(mesh, output, skeleton, s, contact, redistribute=false, fields={gridKey:null,base:null,variants:new Map()}) {
      const started=now(),surface=this.surface,spacing=.02,box=bounds();
      const hip=skeleton.transforms[this.boneIds.get('hip')],down=rotate(hip.rotation,[0,-1,0]),forward=rotate(hip.rotation,[0,0,1]);
      const seated=hip.rotation[4]>.65&&['l','r'].every(side=>{
        const thigh=sub(skeleton.joints[side+'Shin'].center,skeleton.joints[side+'Thigh'].center);
        return Math.atan2(dot(thigh,forward),dot(thigh,down))>.78;
      });
      // The lap supports the cloth; a hand resting on top must not become part of that solid.
      const support=seated?skirtSupport:null;
      const floor=surface.root.box.min[1]-.04;
      for(const source of this.skinSources){const target=surface.outputs.get(source.id);for(const i of source.activeVertices)if(source.positions[i*3+1]>2.3&&source.positions[i*3+1]<4.6&&source.skin.anatomy[i]===2)expand(box,point(target.positions,i));}
      for(let i=0;i<output.positions.length/3;i++)expand(box,point(output.positions,i));
      const origin=box.min.map(v=>Math.floor((v-.55)/spacing)*spacing),size=box.max.map((v,a)=>Math.ceil((v-origin[a]+.55)/spacing)+1);
      // Scan across the torso, not along it: open ends otherwise leave holes in a side-lying waist.
      const scan=Math.abs(down[0])>.75?1:0,rayStart=surface.root.box.min[scan]-.16;
      const [nx,ny,nz]=size,stride=nx*ny,count=nx*ny*nz,bridge=contact===2?0:contact===4?.08:.02,gridKey=[spacing,...origin,nx,ny,nz,scan,rayStart].join(',');
      if(fields.gridKey!==gridKey){fields.gridKey=gridKey;fields.base=null;fields.variants.clear();}
      let distance=fields.variants.get(bridge);
      if(!distance){
      const solid=new Uint8Array(count);distance=fields.base?fields.base.slice():new Float32Array(count);
      const redistance=function*(){
        distance.fill(100);
        for(let z=1;z<nz-1;z++)for(let y=1;y<ny-1;y++){
          const row=z*stride+y*nx;
          for(let i=row+1;i<row+nx-1;i++){
            const v=solid[i];
            if(v!==solid[i-1]||v!==solid[i+1]||v!==solid[i-nx]||v!==solid[i+nx]||v!==solid[i-stride]||v!==solid[i+stride])distance[i]=.5;
          }
        }
        for(let pass=0;pass<6;pass++){
          const k=pass%2?-1:1,dy=k*nx,dz=k*stride;
          yield;
          for(let z=k===1?1:nz-2;k===1?z<nz-1:z>0;z+=k){
            for(let y=k===1?1:ny-2;k===1?y<ny-1:y>0;y+=k){
              const row=z*stride+y*nx;
              let i=row+(k===1?1:nx-2);
              for(let x=k===1?1:nx-2;k===1?x<nx-1:x>0;x+=k,i+=k){
                distance[i]=Math.min(distance[i],distance[i-k]+1,distance[i-dy]+1,distance[i-dz]+1,distance[i-k-dy]+Math.SQRT2,distance[i-k-dz]+Math.SQRT2,distance[i-dy-dz]+Math.SQRT2,distance[i-k-dy-dz]+Math.sqrt(3));
              }
            }
          }
        }
        for(let i=0;i<count;i++)distance[i]*=spacing*(solid[i]?-1:1);
      };
      if(!fields.base){distance.fill(100);
      // Both ray ends must enclose the point. An unmatched crossing at an open
      // seam must not extend a solid slab across the rest of the grid.
      const ray=[0,0,0],direction=[0,0,0],step=scan?nx:1;
      ray[scan]=rayStart;direction[scan]=1;
      for(let z=0;z<nz;z++){
        yield;
        ray[2]=origin[2]+(z+.00017)*spacing;
        for(let line=0;line<size[1-scan];line++){
          ray[1-scan]=origin[1-scan]+(line+.00013)*spacing;
          const hits=surface.crossings(ray,direction,support),start=z*stride+line*(scan?1:nx);
          const total=hits.reduce((sum,hit)=>sum+hit.sign,0);let winding=0,h=0;
          for(let k=0;k<size[scan];k++){
            while(h<hits.length&&hits[h].distance<origin[scan]+k*spacing-rayStart){winding-=hits[h].sign;h++;}
            solid[start+k*step]=winding*(winding+total)>0?1:0;
          }
        }
      }
      // Inner garments are open sheets. Rasterize their thickness into the skin
      // union instead of treating them as closed winding volumes or independent
      // opposing planes at bent joints.
      if(this.skirtLayers)for(const triangle of this.skirtLayers.triangles){
        if(triangle.ids[0]%512===0)yield;
        const coords=this.skirtLayers.coordinates,i=triangle.offset/3,a=point(coords,i),b=point(coords,i+1),c=point(coords,i+2);
        const steps=Math.max(1,Math.ceil(Math.max(Math.hypot(...sub(a,b)),Math.hypot(...sub(a,c)),Math.hypot(...sub(b,c)))/(spacing*.5)));
        for(let u=0;u<=steps;u++)for(let v=0;v<=steps-u;v++){
          const p=a.map((x,k)=>Math.round((x+(b[k]-x)*u/steps+(c[k]-x)*v/steps-origin[k])/spacing));
          if(p[0]>0&&p[0]<nx-1&&p[1]>0&&p[1]<ny-1&&p[2]>0&&p[2]<nz-1)solid[p[2]*stride+p[1]*nx+p[0]]=1;
        }
      }
      yield* redistance();
      fields.base=distance.slice();
      }
      // A fabric sheet bridges gaps narrower than its contact envelope.
      if(bridge){
        for(let i=0;i<count;i++)solid[i]=distance[i]<bridge?1:0;
        yield* redistance();
        for(let i=0;i<count;i++)distance[i]+=bridge;
      }
      const filtered=distance.slice();
      for(let pass=0;pass<2;pass++){
        yield;
        for(let z=1;z<nz-1;z++)for(let y=1;y<ny-1;y++)for(let x=1;x<nx-1;x++){
          const i=z*stride+y*nx+x;filtered[i]=(distance[i]*6+distance[i-1]+distance[i+1]+distance[i-nx]+distance[i+nx]+distance[i-stride]+distance[i+stride])/12;
        }
        distance.set(filtered);
      }
      fields.variants.set(bridge,distance);
      }
      const field=new Float64Array(4);
      const sample=(px,py,pz,gradientBelow=Infinity)=>{
        const fx=(px-origin[0])/spacing,fy=(py-origin[1])/spacing,fz=(pz-origin[2])/spacing,x=clamp(Math.floor(fx),0,nx-2),y=clamp(Math.floor(fy),0,ny-2),z=clamp(Math.floor(fz),0,nz-2),u=clamp(fx-x,0,1),v=clamp(fy-y,0,1),w=clamp(fz-z,0,1),i=z*stride+y*nx+x;
        const a=distance[i],b=distance[i+1],c=distance[i+nx],d=distance[i+nx+1],e=distance[i+stride],f=distance[i+stride+1],g=distance[i+stride+nx],h=distance[i+stride+nx+1];
        const ab=a+(b-a)*u,cd=c+(d-c)*u,ef=e+(f-e)*u,gh=g+(h-g)*u,lo=ab+(cd-ab)*v,hi=ef+(gh-ef)*v;
        field[0]=lo+(hi-lo)*w;
        if(field[0]>=gradientBelow)return field[0];
        field[1]=((b-a)*(1-v)*(1-w)+(d-c)*v*(1-w)+(f-e)*(1-v)*w+(h-g)*v*w)/spacing;
        field[2]=((cd-ab)*(1-w)+(gh-ef)*w)/spacing;field[3]=(hi-lo)/spacing;return field[0];
      };
      const project=(array,i,clearance)=>{
        const k=i*3,gap=sample(array[k],array[k+1],array[k+2],clearance);if(gap>=clearance)return;
        const x=field[1],y=field[2],z=field[3],length=Math.hypot(x,y,z);if(length<1e-8)return;
        const scale=Math.min(.08,(clearance-gap)/Math.max(.5,length))/length;
        array[k]+=x*scale;array[k+1]+=y*scale;array[k+2]+=z*scale;
      };
      let patchStencil;
      const projectPatch=(array,columns,rows,clearance)=>{
        const contacts=[],fine=columns>200,rowRadius=fine?6:contact===2||contact===4?6:3,colRadius=fine?32:contact===2||contact===4?18:8;
        if(!patchStencil){
          const stencil=[];
          for(let dr=-rowRadius;dr<=rowRadius;dr++)for(let dc=-colRadius;dc<=colRadius;dc++){
            const q=dr*dr/((rowRadius+1)**2)+dc*dc/((colRadius+1)**2);if(q<1)stencil.push(dr,dc,(1-q)**2);
          }
          patchStencil=Float64Array.from(stencil);
        }
        for(let r=0;r<rows;r+=fine?2:1)for(let c=0;c<columns;c+=fine?4:1){const k=(r*columns+c)*3,gap=sample(array[k],array[k+1],array[k+2],-Infinity);if(gap<clearance)contacts.push({r,c,gap});}
        contacts.sort((a,b)=>a.gap-b.gap);
        for(const {r,c} of contacts){
          const k=(r*columns+c)*3,gap=sample(array[k],array[k+1],array[k+2],clearance);if(gap>=clearance)continue;
          const length=Math.hypot(field[1],field[2],field[3]);if(length<1e-8)continue;
          const step=Math.min(.06,(clearance-gap)/Math.max(.5,length))/length,dx=field[1]*step,dy=field[2]*step,dz=field[3]*step;
          for(let offset=0;offset<patchStencil.length;offset+=3){
            const rr=r+patchStencil[offset];if(rr<0||rr>=rows)continue;const j=(rr*columns+(c+patchStencil[offset+1]+columns)%columns)*3,w=patchStencil[offset+2];
            array[j]+=dx*w;array[j+1]+=dy*w;array[j+2]+=dz*w;
          }
        }
      };
      const width=mesh.skirtColumns,fullRows=output.positions.length/3/width,colStride=4,rowStride=2,columns=(width-1)/colStride,rows=(fullRows-1)/rowStride+1,n=columns*rows,rest=new Float64Array(n*3),vertices=new Float64Array(n*3),edges=[];
      const leg=unit(add(unit(sub(skeleton.joints.lShin.center,skeleton.joints.lThigh.center)),unit(sub(skeleton.joints.rShin.center,skeleton.joints.rThigh.center))));
      const bend=Math.acos(clamp(dot(down,leg),-1,1)),axis=unit(cross(down,leg)),pivot=add(rotate(hip.rotation,[0,3.92*s.height,.035]),hip.offset),id=(r,c)=>r*columns+(c+columns)%columns;
      const around=(p,angle)=>add(add(mul(p,Math.cos(angle)),mul(cross(axis,p),Math.sin(angle))),mul(axis,dot(axis,p)*(1-Math.cos(angle))));
      const kneeRise=Math.max(0,-dot(down,leg)),frontWeight=new Float64Array(columns);
      // Unsupported fabric between raised knees unfolds forward and down, not uphill along the thighs.
      const hang=(x,w)=>w*(1-smooth(skeleton.squat?.17:0,skeleton.squat?.74:.64,Math.abs(x)));
      const course=(x,w)=>{
        if(!skeleton.squat)return leg;
        // Carry the outer panels down around the hips instead of folding them between the thighs.
        const side=smooth(.50,.74,Math.abs(x))*(1-smooth(.68,1,w));
        const outward=rotate(hip.rotation,[Math.sign(x),0,0]);
        return unit(add(add(leg,mul(down,(kneeRise+2.4)*hang(x,w))),mul(add(outward,[0,-1.5,0]),side*1.6)));
      };
      for(let r=0;r<rows;r++)for(let c=0;c<columns;c++){
        const i=id(r,c),p=point(output.shapedRest,r*rowStride*width+c*colStride),angle=contact===8||bend<.6?0:bend*.65;
        rest.set(p,i*3);
        if(!seated)vertices.set(add(pivot,around(rotate(hip.rotation,[p[0],p[1]-3.92*s.height,p[2]-.035]),angle)),i*3);
      }
      const waist=new Float64Array(width*3),up=rotate(hip.rotation,[0,1,0]),fixedWaist=!seated&&hip.rotation[4]>.65;let rise=0;
      const directions=[];
      if(seated){
        // Bend each course over the lap instead of lifting the whole waist above the highest knee.
        for(let c=0;c<columns;c++){
          const seam=point(rest,id(rows-1,c)),front=frontWeight[c]=smooth(-.32,.32,seam[2]-.035);
          const lift=front*(.22+.34*kneeRise)*s.height;
          const drape=hang(seam[0],front),reach=front-(skeleton.squat?.32*drape:0);
          directions[c]=course(seam[0],front);
          for(let r=0;r<rows;r++){
            const i=id(r,c),p=point(rest,i),drop=seam[1]-p[1];
          const local=[p[0]*1.10,p[1]-3.92*s.height+lift+drop*(front-((skeleton.squat?1.42:.67)+kneeRise)*drape),p[2]*1.08-.035+.1*kneeRise*front];
            if(skeleton.squat)local[0]+=Math.sign(seam[0])*.45*drop*smooth(.50,.74,Math.abs(seam[0]));
            vertices.set(add(add(pivot,rotate(hip.rotation,local)),mul(leg,reach*drop)),i*3);
          }
        }
      }else if(fixedWaist){
        const abdomen=skeleton.transforms[this.boneIds.get('abdomenLower')],waistCenter=[0,3.92*s.height,.035];let best=null;
        for(const tilt of [0,.5,1]){
          const sign=dot(hip.quaternion,abdomen.quaternion)+hip.quaternion[3]*abdomen.quaternion[3]<0?-1:1,q=hip.quaternion.map((v,a)=>v*(1-tilt)+abdomen.quaternion[a]*tilt*sign),length=Math.hypot(...q),rotation=matrix(q.map(v=>v/length));
          const center=add(mul(add(rotate(hip.rotation,waistCenter),hip.offset),1-tilt),mul(add(rotate(abdomen.rotation,waistCenter),abdomen.offset),tilt));
          for(let shift=0;shift<=(contact===8?.075:contact===3?.2:.5);shift+=.025)for(const scale of [1,1.04,1.08,1.12]){
            let minimum=Infinity;const candidate=new Float64Array(width*3);
            for(let c=0;c<width;c++){
              const p=point(output.shapedRest,(fullRows-1)*width+c),local=[p[0]*scale,p[1]-waistCenter[1],(p[2]-.035)*scale],target=add(add(center,rotate(rotation,local)),mul(up,shift));candidate.set(target,c*3);
              if(c%4===0)minimum=Math.min(minimum,sample(...target,-Infinity));
            }
            const cost=shift+(scale-1)*2+tilt*.04+Math.max(0,.03-minimum)*50;
            if(!best||cost<best.cost)best={candidate,cost,shift};
          }
        }
        waist.set(best.candidate);rise=best.shift;
        for(let c=0;c<width;c++)for(let k=0;k<4;k++)project(waist,c,.025);
      }
      if(contact===4)for(let i=0;i<n;i++){const d=sub(point(vertices,i),pivot),y=dot(d,up);vertices.set(add(pivot,add(mul(sub(d,mul(up,y)),1.15),mul(up,y))),i*3);}
      const anchors=seated?vertices.slice():null;
      if(fixedWaist)for(let c=0;c<columns;c++)vertices.set(point(waist,c*colStride),id(rows-1,c)*3);
      const waistCenter=[0,0,0];if(fixedWaist)for(let c=0;c<width-1;c++)for(let a=0;a<3;a++)waistCenter[a]+=waist[c*3+a]/(width-1);
      const initial=vertices.slice();
      if(contact===6)for(let r=0;r<rows;r++){
        const center=[0,0,0];for(let c=0;c<columns;c++)for(let a=0;a<3;a++)center[a]+=initial[id(r,c)*3+a]/columns;
        for(let c=0;c<columns;c++){
          const i=id(r,c),p=point(initial,i),direction=unit(sub(p,center)),far=add(p,mul(direction,2)),inward=mul(direction,-1),skin=surface.raycast(far,inward,2,support),layer=this.skirtLayers?.raycast(far,inward,2);
          let distance=0;for(const hit of [skin,layer])if(hit)distance=Math.max(distance,dot(sub(hit,p),direction)+.055);
          vertices.set(add(p,mul(direction,distance)),i*3);
        }
      }
      if(contact===1||contact===3)for(let r=0;r<rows-1;r++)for(let c=0;c<columns;c++){
        const i=id(r,c),p=point(initial,i);if(sample(...p,-Infinity)>.045)continue;
        const horizontal=sub(point(initial,id(r,c+2)),point(initial,id(r,c-2))),vertical=sub(point(initial,id(Math.min(rows-1,r+2),c)),point(initial,id(Math.max(0,r-2),c))),direction=unit(cross(horizontal,vertical));
        const hit=surface.raycast(add(p,mul(direction,.45)),mul(direction,-1),.55,support);
        if(hit)vertices.set(add(hit,mul(direction,.055)),i*3);
      }
      for(let r=0;r<rows;r++)for(let c=0;c<columns;c++)for(const [dr,dc] of [[0,1],[1,0],[1,1],[1,-1],[0,4],[4,0]]){
        if(r+dr>=rows)continue;const a=id(r,c),b=id(r+dr,c+dc),ia=a*3,ib=b*3;edges.push(ia,ib,Math.hypot(rest[ia]-rest[ib],rest[ia+1]-rest[ib+1],rest[ia+2]-rest[ib+2]),Math.abs(dr)+Math.abs(dc)>2?.05:1);
      }
      const edgeData=Float64Array.from(edges),beforeContact=seated?new Float64Array(vertices.length):null;
      for(let iteration=0;iteration<(seated?360:800);iteration++){
        if(iteration%8===0)yield;
        for(let edge=0;edge<edgeData.length;edge+=4){
          const ia=edgeData[edge],ib=edgeData[edge+1],l0=edgeData[edge+2],stiffness=edgeData[edge+3],dx=vertices[ib]-vertices[ia],dy=vertices[ib+1]-vertices[ia+1],dz=vertices[ib+2]-vertices[ia+2],l=Math.sqrt(dx*dx+dy*dy+dz*dz);if(l<1e-9)continue;
          const wa=1,wb=1;const k=(l-l0)/(l*(wa+wb))*.8*stiffness;
          vertices[ia]+=dx*k*wa;vertices[ia+1]+=dy*k*wa;vertices[ia+2]+=dz*k*wa;vertices[ib]-=dx*k*wb;vertices[ib+1]-=dy*k*wb;vertices[ib+2]-=dz*k*wb;
        }
        for(let i=0;i<n;i++){
          if(i<columns*(rows-1))vertices[i*3+1]-=.0002;
        }
        if(seated)for(let c=0;c<columns;c++){
          const seam=id(rows-1,c)*3,hem=id(0,c)*3,dir=directions[c];
          // Compression alone looks like a valid short edge. Keep the front courses
          // ordered along the thigh while still allowing the sides to fold down.
          const span=(rest[seam+1]-rest[hem+1])*.82*frontWeight[c];
          const actual=(vertices[hem]-vertices[seam])*dir[0]+(vertices[hem+1]-vertices[seam+1])*dir[1]+(vertices[hem+2]-vertices[seam+2])*dir[2];
          const unfold=Math.max(0,span-actual)*frontWeight[c];
          for(let a=0;a<3;a++){
            vertices[seam+a]+=(anchors[seam+a]-vertices[seam+a])*.10;
            vertices[hem+a]+=(anchors[hem+a]-vertices[hem+a])*.05;
            for(let r=0;r<rows;r++)vertices[id(r,c)*3+a]+=dir[a]*unfold*.16*(.8-r/(rows-1));
          }
        }
        if(seated)beforeContact.set(vertices);
        projectPatch(vertices,columns,rows,seated?.043:.025);
        // Limit the sum of overlapping contact patches. A first pass through a
        // bent hip must not throw the waist across the thigh or up the torso.
        if(seated)for(let k=0;k<vertices.length;k+=3){
          const x=vertices[k]-beforeContact[k],y=vertices[k+1]-beforeContact[k+1],z=vertices[k+2]-beforeContact[k+2];
          const length=Math.sqrt(x*x+y*y+z*z);
          if(length>.025)for(let a=0;a<3;a++)vertices[k+a]=beforeContact[k+a]+(vertices[k+a]-beforeContact[k+a])*.025/length;
          vertices[k+1]=Math.max(vertices[k+1],floor);
        }
        if(fixedWaist&&contact!==3&&contact!==8&&contact!==6){const center=[0,0,0];for(let c=0;c<columns;c++)for(let a=0;a<3;a++)center[a]+=vertices[id(rows-1,c)*3+a]/columns;for(let c=0;c<columns;c++)for(let a=0;a<3;a++)vertices[id(rows-1,c)*3+a]+=(waistCenter[a]-center[a])*.1;}
      }
      const frame=(array,r,c)=>{const h=unit(sub(point(array,id(r,c+1)),point(array,id(r,c-1)))),v=sub(point(array,id(Math.min(rows-1,r+1),c)),point(array,id(Math.max(0,r-1),c))),normal=unit(cross(h,v));return [h,unit(cross(normal,h)),normal];};
      const restFrames=Array.from({length:n},(_,i)=>frame(rest,Math.floor(i/columns),i%columns)),posedFrames=Array.from({length:n},(_,i)=>frame(vertices,Math.floor(i/columns),i%columns));
      for(let r=0;r<fullRows;r++)for(let c=0;c<width;c++){
        const lo=Math.floor(c/colStride)%columns,hi=(lo+1)%columns,start=lo*colStride;let arc=0,partial=0;
        for(let k=0;k<colStride;k++){const length=Math.hypot(...sub(point(output.shapedRest,r*width+start+k+1),point(output.shapedRest,r*width+start+k)));arc+=length;if(k<c%colStride)partial+=length;}
        const u=partial/Math.max(arc,1e-12),r0=Math.min(rows-2,Math.floor(r/rowStride)),v=r/rowStride-r0,ids=[id(r0,lo),id(r0,hi),id(r0+1,lo),id(r0+1,hi)],w=[(1-u)*(1-v),u*(1-v),(1-u)*v,u*v],base=[0,0,0],target=[0,0,0];
        for(let k=0;k<4;k++)for(let a=0;a<3;a++){base[a]+=rest[ids[k]*3+a]*w[k];target[a]+=vertices[ids[k]*3+a]*w[k];}
        const delta=sub(point(output.shapedRest,r*width+c),base),offset=[0,0,0];
        for(let k=0;k<4;k++){const f0=restFrames[ids[k]],f1=posedFrames[ids[k]];for(let a=0;a<3;a++)for(let j=0;j<3;j++)offset[j]+=dot(delta,f0[a])*f1[a][j]*w[k];}
        output.positions.set(add(target,mul(offset,.5)),(r*width+c)*3);output.matrices.set(hip.rotation,(r*width+c)*9);
      }
      const fine=output.positions,shapedRest=output.shapedRest;
      // Rest lengths and indices are shared by every contact trial for this skirt.
      const baseEnd=mesh.cloth.edges.length*3;
      if(!fields.edges){
        const data=new Float64Array(baseEnd+4*fullRows*(width-1)*3);
        let end=0;
        const append=(a,b)=>{
          const ia=a*3,ib=b*3;
          data[end++]=ia;data[end++]=ib;
          data[end++]=Math.hypot(shapedRest[ia]-shapedRest[ib],shapedRest[ia+1]-shapedRest[ib+1],shapedRest[ia+2]-shapedRest[ib+2]);
        };
        for(const [a,b] of mesh.cloth.edges)append(mesh.cloth.vertices[a][0],mesh.cloth.vertices[b][0]);
        for(let r=0;r<fullRows;r++)for(let c=0;c<width-1;c++)for(const [dr,dc] of [[0,4],[0,16],[2,0],[8,0]]){
          if(r+dr<fullRows)append(r*width+c,(r+dr)*width+(c+dc)%(width-1));
        }
        fields.edges=data.subarray(0,end);
      }
      let constraints=fields.edges;
      // Preserve the length of the lap through refinement. Edge limits alone also
      // accept a sheet folded back into the waistband. Move entire courses, not pins.
      const last=(fullRows-1)*width,lapWeight=new Float64Array(width);
      if(seated)for(let c=0;c<width-1;c++){
        const lo=Math.floor(c/colStride),u=c%colStride/colStride;
        lapWeight[c]=frontWeight[lo]*(1-u)+frontWeight[(lo+1)%columns]*u;
        directions[c]=course(shapedRest[(last+c)*3],lapWeight[c]);
      }
      const iterations=contact===6?8000:skeleton.squat?3600:redistribute?2800:1400;
      const settled=new Float32Array(fine.length).fill(NaN);
      const settleEnd=416;
      let maximum=1,iteration=0;
      for(;iteration<iterations;iteration++){
        yield;
        if(iteration===256)constraints=constraints.subarray(0,baseEnd);
        if(redistribute&&iteration===256){
          const start=(fullRows-1)*width,arc=new Float64Array(width),reference=new Float64Array(width),copy=fine.slice();
          for(let c=1;c<width;c++){
            arc[c]=arc[c-1]+Math.hypot(...sub(point(copy,start+c),point(copy,start+c-1)));
            reference[c]=reference[c-1]+Math.hypot(...sub(point(output.shapedRest,start+c),point(output.shapedRest,start+c-1)));
          }
          let edge=0;
          for(let c=0;c<width;c++){
            const distance=reference[c]/reference[width-1]*arc[width-1];while(edge<width-2&&arc[edge+1]<distance)edge++;
            const u=(distance-arc[edge])/Math.max(1e-12,arc[edge+1]-arc[edge]);
            for(let r=0;r<fullRows;r++)for(let a=0;a<3;a++)fine[(r*width+c)*3+a]=copy[(r*width+edge)*3+a]*(1-u)+copy[(r*width+edge+1)*3+a]*u;
          }
        }
        if(contact===6&&iteration===2800){
          constraints=new Float64Array(baseEnd+3*fullRows*(width-1));
          constraints.set(fields.edges.subarray(0,baseEnd));
          let end=baseEnd;
          for(let r=0;r<fullRows;r++)for(let c=0;c<width-1;c++){
            let length=0;for(let k=0;k<4;k++)length+=Math.hypot(...sub(point(output.shapedRest,r*width+(c+k+1)%(width-1)),point(output.shapedRest,r*width+(c+k)%(width-1))));
            constraints[end++]=(r*width+c)*3;constraints[end++]=(r*width+(c+4)%(width-1))*3;constraints[end++]=length;
          }
        }
        const stretchLimit=iteration<256?(seated?1.10:1.06):contact===6&&iteration>=2800?1.33:redistribute?1.3:1.2;
        // Over-relax only after gravity stops moving the lap. Contact and the
        // convergence test still run against the original limits.
        const step=iteration%2?-3:3,relax=skeleton.squat&&iteration>=settleEnd?1.8:1;
        for(let e=step>0?0:constraints.length-3;e>=0&&e<constraints.length;e+=step){
          const ia=constraints[e],ib=constraints[e+1],limit=constraints[e+2]*stretchLimit;
          const dx=fine[ib]-fine[ia],dy=fine[ib+1]-fine[ia+1],dz=fine[ib+2]-fine[ia+2],d2=dx*dx+dy*dy+dz*dz;
          if(d2<=limit*limit||d2<1e-18)continue;
          const length=Math.sqrt(d2),k=relax*(length-limit)/(2*length);
          fine[ia]+=dx*k;fine[ia+1]+=dy*k;fine[ia+2]+=dz*k;fine[ib]-=dx*k;fine[ib+1]-=dy*k;fine[ib+2]-=dz*k;
        }
        // Once gravity settles, let a deep squat relax against the knees without
        // continually pulling the centre against the edge-length constraints.
        if(seated&&(!skeleton.squat||iteration<settleEnd))for(let c=0;c<width-1;c++){
          const w=lapWeight[c],k=(last+c)*3;if(!w)continue;
          // The centre hangs between the thighs. Apply gravity only during settling,
          // leaving the final passes to enforce edge lengths and surface contact.
          const drape=hang(shapedRest[k],w);
          const side=skeleton.squat?smooth(.46,.68,Math.abs(shapedRest[k]))*(1-smooth(.7,1,w)):0;
          const dir=directions[c],base=fine[k]*dir[0]+fine[k+1]*dir[1]+fine[k+2]*dir[2];
          for(let i=c*3;i<k;i+=width*3){
            const drop=shapedRest[k+1]-shapedRest[i+1];
            if(skeleton.squat&&iteration>=260){
              fine[i+1]-=(skeleton.toeSquat?.0015+.0005*smooth(.45,.9,drop):.00125)*drape*drop;
              continue;
            }
            const span=drop*(.82+(skeleton.squat?.03:-.18)*drape)*w;
            const gravity=(fine[i+1]-fine[k+1]+drop*(skeleton.squat?1.04:.68))*drape+.08*(fine[i+1]-fine[k+1]+drop*.48)*side;
            if(iteration<320&&gravity>0)fine[i+1]-=Math.min(.002,.035*gravity);
            const gap=base+span-(fine[i]*dir[0]+fine[i+1]*dir[1]+fine[i+2]*dir[2]);
            if(gap>0)for(let a=0;a<3;a++)fine[i+a]+=dir[a]*gap*.12*w;
          }
        }
        // The field is fixed for this trial. Only identical, already clear points can skip projection.
        for(let k=0;k<fine.length;k+=3){
          const x=fine[k],y=fine[k+1],z=fine[k+2];
          if(settled[k]===x&&settled[k+1]===y&&settled[k+2]===z)continue;
          project(fine,k/3,seated?.039:.016);
          if(seated)fine[k+1]=Math.max(fine[k+1],floor);
          if(fine[k]===x&&fine[k+1]===y&&fine[k+2]===z){settled[k]=x;settled[k+1]=y;settled[k+2]=z;}
        }
        if(fixedWaist&&contact!==3&&contact!==8&&contact!==6){const center=[0,0,0];for(let c=0;c<width-1;c++)for(let a=0;a<3;a++)center[a]+=fine[((fullRows-1)*width+c)*3+a]/(width-1);for(let c=0;c<width;c++)for(let a=0;a<3;a++)fine[((fullRows-1)*width+c)*3+a]+=(waistCenter[a]-center[a])*.1;}
        for(let r=0;r<fullRows;r++)fine.set(fine.subarray(r*width*3,r*width*3+3),(r*width+width-1)*3);
        if(iteration%8===7){
          const target=redistribute?1.34:1.3;
          maximum=1;
          for(let e=0;e<constraints.length;e+=3){
            const ia=constraints[e],ib=constraints[e+1],l=constraints[e+2];if(l<=1e-5)continue;
            const x=fine[ia]-fine[ib],y=fine[ia+1]-fine[ib+1],z=fine[ia+2]-fine[ib+2];
            if(x*x+y*y+z*z<=(maximum*l)**2)continue;
            maximum=Math.hypot(x,y,z)/l;
            if(maximum>=target&&iteration+1<iterations)break;
          }
          if(maximum<target)break;
        }
      }
      output.normals=yield* correctedNormals(mesh,output.shapedRest,fine,output.shapedRestNormals);
      // On a tilted pelvis the hem can twist away from the torso. Fit the band to the volume instead.
      return {solver:'volume-skirt-contact',contact,projectBand:fixedWaist?null:project,maximumEdgeStretch:maximum,iterations:iteration,grid:size,waistRise:rise,ms:now()-started};
    }
    *drape(mesh, output, skeleton, s) {
      if(mesh.skirtColumns)return yield* this.drapeSkirt(mesh,output,skeleton,s);
      const started = now();
      const graph = mesh.cloth, hair = mesh.kind === 'hair', bone = this.boneIds.get(hair ? 'head' : 'hip'), transform = skeleton.transforms[bone], anchorY = (hair ? 6.46 : 3.83) * s.height;
      if (hair) yield {stage:'hair'};
      const n = graph.vertices.length, rest = new Float64Array(n * 3), vertices = new Float64Array(n * 3), pins = new Float64Array(n), lengths = new Float64Array(graph.edges.length);
      const rotation = transform.rotation, down = [-rotation[1], 1 - rotation[4], -rotation[7]];
      for (let i = 0; i < n; i++) {
        if (i % 512 === 0) yield;
        const target = i * 3, p = point(output.shapedRest, graph.vertices[i][0]); rest.set(p, target);
        pins[i] = hair ? smooth(anchorY - .10, anchorY + .06, p[1]) : smooth(anchorY - .06, anchorY + .07, p[1]);
        const gravity = Math.min(0, p[1] - anchorY) * (1 - pins[i]) * (hair ? .72 : .9), rigid = add(rotate(rotation, p), transform.offset);
        for (let a = 0; a < 3; a++) vertices[target + a] = rigid[a] + down[a] * gravity;
      }
      const anchors = vertices.slice();
      for (let e = 0; e < graph.edges.length; e++) { const [a, b] = graph.edges[e]; lengths[e] = Math.hypot(rest[b * 3] - rest[a * 3], rest[b * 3 + 1] - rest[a * 3 + 1], rest[b * 3 + 2] - rest[a * 3 + 2]); }
      const coarse = hair ? null : clothClusters(graph, rest, pins);
      const coarseLengths = coarse?.edges.map(([a, b]) => Math.hypot(...sub(coarse.clusters[a].center, coarse.clusters[b].center)));
      const projectCoarse = function* () {
        const centers = coarse.clusters.map(cluster => { const p = [0, 0, 0]; for (const id of cluster.ids) for (let a = 0; a < 3; a++) p[a] += vertices[id * 3 + a] / cluster.ids.length; return p; });
        const original = centers.map(p => p.slice());
        for (let iteration = 0; iteration < 3; iteration++) for (let e = 0; e < coarse.edges.length; e++) {
          if (e % 1024 === 0) yield;
          const [a, b] = coarse.edges[e], d = sub(centers[b], centers[a]), length = Math.hypot(...d), wa = 1 - coarse.clusters[a].pin, wb = 1 - coarse.clusters[b].pin;
          if (length < 1e-8 || wa + wb < 1e-6 || length <= coarseLengths[e] * 1.04) continue;
          const scale = (length - coarseLengths[e] * 1.04) / (length * (wa + wb));
          for (let axis = 0; axis < 3; axis++) { centers[a][axis] += d[axis] * scale * wa; centers[b][axis] -= d[axis] * scale * wb; }
        }
        for (let i = 0; i < coarse.clusters.length; i++) for (const id of coarse.clusters[i].ids) for (let a = 0; a < 3; a++) vertices[id * 3 + a] += centers[i][a] - original[i][a];
      };
      let contacts = 0, contactQueries = 0, constraintMs = 0, collisionMs = 0;
      const hints = new Array(n);
      for (let iteration = 0; iteration < 48; iteration++) {
        const constraintStarted = now();
        if (!hair && iteration % 3 === 0) yield* projectCoarse();
        for (let e = 0; e < graph.edges.length; e++) {
          if (e % 2048 === 0) yield;
          const edge = graph.edges[e], a = edge[0], b = edge[1], wa = 1 - pins[a], wb = 1 - pins[b];
          if (wa + wb < 1e-6) continue;
          const ia = a * 3, ib = b * 3, dx = vertices[ib] - vertices[ia], dy = vertices[ib + 1] - vertices[ia + 1], dz = vertices[ib + 2] - vertices[ia + 2], length = Math.hypot(dx, dy, dz);
          if (length < 1e-8) continue;
          const delta = (length - lengths[e]) / (length * (wa + wb)) * .85;
          vertices[ia] += dx * delta * wa; vertices[ia + 1] += dy * delta * wa; vertices[ia + 2] += dz * delta * wa;
          vertices[ib] -= dx * delta * wb; vertices[ib + 1] -= dy * delta * wb; vertices[ib + 2] -= dz * delta * wb;
        }
        for (let i = 0; i < n; i++) if (pins[i] > 0) for (let a = 0; a < 3; a++) vertices[i * 3 + a] = vertices[i * 3 + a] * (1 - pins[i]) + anchors[i * 3 + a] * pins[i];
        constraintMs += now() - constraintStarted;
        if (iteration % 12 === 5) {
          const collisionStarted = now();
          const cells = new Map(), cellSize = .025;
          for (let i = 0; i < n; i++) {
            if (pins[i] > .99) continue;
            const x = vertices[i * 3], y = vertices[i * 3 + 1], z = vertices[i * 3 + 2], key = Math.floor(x / cellSize) + ':' + Math.floor(y / cellSize) + ':' + Math.floor(z / cellSize);
            let cell = cells.get(key); if (!cell) { cell = { ids: [], x: 0, y: 0, z: 0 }; cells.set(key, cell); }
            cell.ids.push(i); cell.x += x; cell.y += y; cell.z += z;
          }
          for (const cell of cells.values()) {
            yield;
            const p = [cell.x / cell.ids.length, cell.y / cell.ids.length, cell.z / cell.ids.length], first = cell.ids[0], hit = this.surface.nearest(p, hints[first] || hints[first - 1], (hair ? .55 : .8) + cellSize), clearance = hair ? .024 : .016;
            contactQueries++;
            if (hit) {
              for (const i of cell.ids) {
                hints[i] = hit.triangle;
                const signed = (vertices[i * 3] - hit.point[0]) * hit.normal[0] + (vertices[i * 3 + 1] - hit.point[1]) * hit.normal[1] + (vertices[i * 3 + 2] - hit.point[2]) * hit.normal[2];
                if (signed < clearance) { const amount = (clearance - signed) * .6; for (let a = 0; a < 3; a++) vertices[i * 3 + a] += hit.normal[a] * amount; contacts++; }
              }
            }
          }
          for (let i = 0; i < n; i++) if (pins[i] < .99 && vertices[i * 3 + 1] < .012) vertices[i * 3 + 1] = .012;
          collisionMs += now() - collisionStarted;
        }
      }
      let finalIterations = 0;
      for (; finalIterations < 240; finalIterations++) {
        if (!hair && finalIterations % 3 === 0) yield* projectCoarse();
        let maximumRatio = 1;
        for (let e = 0; e < graph.edges.length; e++) {
          if (e % 2048 === 0) yield;
          const edge = graph.edges[e], a = edge[0], b = edge[1], restLength = lengths[e], wa = 1 - pins[a], wb = 1 - pins[b];
          if (restLength < 1e-5 || wa + wb < 1e-6) continue;
          const ia = a * 3, ib = b * 3, dx = vertices[ib] - vertices[ia], dy = vertices[ib + 1] - vertices[ia + 1], dz = vertices[ib + 2] - vertices[ia + 2], length = Math.hypot(dx, dy, dz);
          maximumRatio = Math.max(maximumRatio, length / restLength);
          if (length <= restLength * 1.2) continue;
          const delta = (length - restLength * 1.2) / (length * (wa + wb));
          vertices[ia] += dx * delta * wa; vertices[ia + 1] += dy * delta * wa; vertices[ia + 2] += dz * delta * wa;
          vertices[ib] -= dx * delta * wb; vertices[ib + 1] -= dy * delta * wb; vertices[ib + 2] -= dz * delta * wb;
        }
        for (let i = 0; i < n; i++) if (pins[i] > 0) for (let a = 0; a < 3; a++) vertices[i * 3 + a] = vertices[i * 3 + a] * (1 - pins[i]) + anchors[i * 3 + a] * pins[i];
        if (maximumRatio < 1.35) break;
      }
      let stretch = 1, worstEdge = null;
      for (let e = 0; e < graph.edges.length; e++) { const [a, b] = graph.edges[e], ratio = lengths[e] > 1e-5 ? Math.hypot(vertices[b * 3] - vertices[a * 3], vertices[b * 3 + 1] - vertices[a * 3 + 1], vertices[b * 3 + 2] - vertices[a * 3 + 2]) / lengths[e] : 1; if (ratio > stretch) { stretch = ratio; worstEdge = { rest: [point(rest, a), point(rest, b)], posed: [point(vertices, a), point(vertices, b)], pins: [pins[a], pins[b]] }; } }
      for (let i = 0; i < n; i++) for (const id of graph.vertices[i]) {
        output.positions.set(vertices.subarray(i * 3, i * 3 + 3), id * 3);
        for (let a = 0; a < 9; a++) output.matrices[id * 9 + a] = transform.rotation[a];
      }
      const normals = new Float32Array(n * 3), vertexIds = graph.ids;
      for (let i = 0; i < mesh.index.length; i += 3) {
        if (i % 3072 === 0) yield;
        const a = vertexIds[mesh.index[i]], b = vertexIds[mesh.index[i + 1]], c = vertexIds[mesh.index[i + 2]], normal = cross(sub(point(vertices, b), point(vertices, a)), sub(point(vertices, c), point(vertices, a)));
        for (const id of [a, b, c]) for (let j = 0; j < 3; j++) normals[id * 3 + j] += normal[j];
      }
      for (let i = 0; i < n; i++) { const normal = unit(point(normals, i)); for (const id of graph.vertices[i]) output.normals.set(normal, id * 3); }
      return { solver: 'welded-edge-length-with-posed-skin-contact', vertices: n, edges: graph.edges.length, contactProjections: contacts, contactQueries, contactCellSize: .025, finalIterations, maximumEdgeStretch: stretch, worstEdge, constraintMs, collisionMs, ms: now() - started };
    }
  }
  function installWorker(target) {
    const engine = new PoseEngine(), controls = [];
    let running = false, active = null, pending = null, generation = 0;
    const cancelled = message => target.postMessage({ type: 'cancelled', requestId: message.requestId });
    const run = async () => {
      if (running) return;
      running = true;
      try {
        while (controls.length || pending) {
          const message = controls.length ? controls.shift() : pending;
          if (message === pending) pending = null;
          active = message;
          const token = generation;
          try {
            let result;
            if (message.type === 'pose') {
              const steps = engine.poseSteps(message); let next, batch = now(), yields = 0, maximumBatch = 0;
              do {
                if (token !== generation) break;
                next = steps.next();
                if (!next.done && next.value && message.progress) target.postMessage({type:'progress',requestId:message.requestId,...next.value});
                if (!next.done && now() - batch >= 24) {
                  maximumBatch = Math.max(maximumBatch, now() - batch); yields++;
                  // A task yield, rather than a microtask, lets newer Worker messages cancel CPU work.
                  if(globalThis.scheduler?.yield)await globalThis.scheduler.yield();
                  else await new Promise(resolve => setTimeout(resolve, 0));
                  batch = now();
                }
              } while (!next.done);
              if (token !== generation) { steps.return(); cancelled(message); continue; }
              result = next.value;
              result.diagnostics.batches = { yields, maximumMs: Math.max(maximumBatch, now() - batch) };
              // Rest normals are solver-only; never transfer persistent shape-cache buffers.
              result.meshes = result.meshes.map(({ shapedRestNormals, ...output }) => output);
            } else if (message.type === 'init') result = engine.init(message);
            else if (message.type === 'prepare') result = engine.prepare(message);
            else if (message.type === 'register') {
              const report = (stage, done, total) => target.postMessage({ type:'progress', requestId:message.requestId, stage, done, total });
              result = engine.register(message, message.progress ? report : undefined);
            }
            else if (message.type === 'unregister') { engine.unregister(message.ids); result = { type: 'unregistered', requestId: message.requestId }; }
            else throw new Error('Unknown worker request');
            const transfers = result.meshes ? [...new Set(result.meshes.flatMap(m => [m.positions.buffer, m.normals.buffer, m.matrices.buffer, m.shapedRest.buffer]))] : [];
            target.postMessage(result, transfers);
          } catch (error) { target.postMessage({ type: 'error', requestId: message.requestId, message: error.message }); }
          finally { active = null; }
        }
      } finally { running = false; }
    };
    target.onmessage = event => {
      const message = event.data;
      if (message.type === 'cancel') {
        if (active?.type === 'pose') generation++;
        if (pending) { cancelled(pending); pending = null; }
        return;
      }
      if (message.type === 'pose') {
        if (pending) cancelled(pending);
        pending = message;
      } else {
        controls.push(message);
        if (pending) { cancelled(pending); pending = null; }
      }
      if (active?.type === 'pose') generation++;
      run();
    };
    return engine;
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = { PoseEngine, matrix, euler, closestTriangle, installWorker };
  if (scope && typeof scope.postMessage === 'function') installWorker(scope);
})(typeof self !== 'undefined' ? self : null);
