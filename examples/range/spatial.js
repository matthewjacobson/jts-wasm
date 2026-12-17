// Spherical Lambert azimuthal equal-area. Coordinates and areas in km and km².
// Keep the map fixed while moving the site. Generate the range in geographic
// coordinates so its radius does not depend on local map distortion.
const rad=Math.PI/180, R=6371.0088
const {sin,cos,sqrt,atan2,asin}=Math
export const mile=1.609344
export function projection([lon,lat]){
  const s=sin(lat*rad),c=cos(lat*rad)
  return {
    forward([x,y]){
      const l=(x-lon)*rad,p=y*rad
      const k=R*sqrt(2/(1+s*sin(p)+c*cos(p)*cos(l)))
      return [k*cos(p)*sin(l),k*(c*sin(p)-s*cos(p)*cos(l))]
    },
    inverse([x,y]){
      const r=Math.hypot(x,y)
      if(!r)return [lon,lat]
      const t=2*asin(r/(2*R))
      const degrees=lon+atan2(x*sin(t),r*c*cos(t)-y*s*sin(t))/rad
      return [(degrees+540)%360-180,asin(cos(t)*s+y*sin(t)*c/r)/rad]
    }
  }
}
export function circle([lon,lat],km,forward){
  const p=lat*rad,t=km/R,ring=[]
  for(let i=0;i<256;i++){
    const a=i*Math.PI/128
    const q=asin(sin(p)*cos(t)+cos(p)*sin(t)*cos(a))
    const l=atan2(sin(a)*sin(t)*cos(p),cos(t)-sin(p)*sin(q))
    ring.push(forward([lon+l/rad,q/rad]))
  }
  return [...ring,ring[0]]
}
export function transform(g,fn){
  const poly=rings=>rings.map(r=>r.map(fn))
  return {type:g.type,coordinates:g.type==='Polygon'?poly(g.coordinates):g.coordinates.map(poly)}
}
export const polys=g=>g.type==='Polygon'?[g.coordinates]:g.coordinates
export function extent(features){
  let x=Infinity,y=x,X=-x,Y=-y
  for(const g of features)for(const p of polys(g))for(const ring of p)for(const [a,b] of ring){
    x=Math.min(x,a);y=Math.min(y,b);X=Math.max(X,a);Y=Math.max(Y,b)
  }
  return [x,y,X,Y]
}
export const midpoint=([x,y,X,Y])=>[(x+X)/2,(y+Y)/2]
