'use strict';
// Specialise the ARMX 1.6 decision at the root. Search retains final say.
module.exports=function specialise(src,mode){
 const target={
  Panorama:'3*reach+2*central',
  Hunter:'reach+5*targets+3*fixed',
  Spear:'reach+ring*(queen?6:3)',
  Anchor:'reach+5*escorts',
  Crosswind:'reach+5*heavy+6*Number(left&&right)'
 }[mode];
 if(!target)throw Error(mode);
 const anchor='const delta=burden(0)-burden(1);';
 if(!src.includes(anchor))throw Error('Planner changed');
 return src.replace(anchor,`
    const quality=[0,0],king=game.kingSq[-side];
    const queen=b.includes(side*5);
    for(const s of bishops){
     let reach=0,central=0,targets=0,fixed=0,ring=0,escorts=0,heavy=0,left=false,right=false;
     for(const [df,dr] of dirs){
      for(let f=(s&7)+df,r=(s>>3)+dr;f>=0&&f<8&&r>=0&&r<8;f+=df,r+=dr){
       const t=8*r+f,v=b[t]*side;
       if(v>0)break;
       const unsafe=(f>0&&b[t+side*8-1]===-side)||(f<7&&b[t+side*8+1]===-side);
       if(!unsafe){reach++;if(f<=2)left=true;if(f>=5)right=true}
       if(f>=2&&f<=5&&r>=2&&r<=5)central++;
       if(v===-1){targets++;if(b[t-side*8])fixed++}
       if(Math.max(Math.abs(f-(king&7)),Math.abs(r-(king>>3)))<=1)ring++;
       if(b[t-side*8]===side)escorts++;
       if(v===-4||v===-5)heavy++;
       if(v)break;
      }
     }
     quality[colour(s)]=${target};
    }
    const delta=burden(0)-burden(1)+quality[1]-quality[0];`)
 .replace('if(p===3&&from===plan.keep){',`if(p===3&&from===plan.trade){
   // Offer a defended exchange or attack a minor on a clear diagonal.
   const defended=supports(b,side,to,from)>0;
   for(const [df,dr] of dirs){
    for(let x=(to&7)+df,y=(to>>3)+dr;x>=0&&x<8&&y>=0&&y<8;x+=df,y+=dr){
     const t=y*8+x;
     if(t===from||!b[t])continue;
     if(b[t]*side===-2||b[t]*side===-3)return defended?8:3;
     break;
    }
   }
  }
  if(p===3&&from===plan.keep){`);
};
