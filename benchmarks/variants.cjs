module.exports=(source,name)=>{
 const replace=(a,b)=>{if(!source.includes(a))throw Error(a);source=source.replace(a,b)};
 if(name==='depth'){
  // Reduce late quiet moves less, especially near the front of the move list.
  replace('0.85 + (Math.log(d) * Math.log(m)) / 1.92','0.62 + (Math.log(d) * Math.log(m)) / 2.08');
  replace('rankRoot: 2, protectedRoots: 5','rankRoot: 2, protectedRoots: 8');
 }
 if(name==='position'){
  // Avoid double-counting advanced pawns, reward development and king activity.
  replace('r * r * 5 + fCenter','r * r * 2 + fCenter');
  replace('16, 34, 68, 125, 215','12, 26, 55, 102, 180');
  replace('cScore * 10','cScore * 13');
  replace('if (r === 0) nMg -= 16','if (r === 0) nMg -= 23');
  replace('if (r === 0) bMg -= 16','if (r === 0) bMg -= 22');
  replace('kingAtkScale: 100, reduceRootMoves: true','kingAtkScale: 115, reduceRootMoves: true');
  replace('kingAtkScale = 100','kingAtkScale = 115');
 }
 return source;
};
