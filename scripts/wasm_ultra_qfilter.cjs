'use strict';
// Every generated capture has a nonnegative victim value, and promotions
// already pass the delta filter. If deltaBase >= alpha, all moves pass
// in their original order; there is no need to load/store the buffer.
function fastCaptureFilter(search,block){
  const [a,b]=block(search,'qsearch');
  let s=search.slice(a,b);
  const init="      d.set('writeIdx', d.get('base')),\n";
  if(!s.includes(init))throw Error('Missing qsearch write index');
  s=s.replace(init,'');
  const start=s.indexOf("      d.for_('i',",s.indexOf("      d.set('deltaBase',"));
  const end=s.indexOf("      d.if_(d.eqz(d.get('filtered')),",start);
  if(start<0||end<=start)throw Error('Missing delta-filter loop');
  s=s.slice(0,start)+"      d.if_(d.lt(d.get('deltaBase'),d.get('alpha')),[\n        d.set('writeIdx', d.get('base')),\n"+s.slice(start,end)+"      ]),\n"+s.slice(end);
  return search.slice(0,a)+s+search.slice(b);
}
module.exports={fastCaptureFilter};
