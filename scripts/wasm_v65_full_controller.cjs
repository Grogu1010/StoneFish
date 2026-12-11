'use strict';
// Experimental, fail-closed lowering of the existing root controller. No search
// heuristic is changed. All numeric JS values use f64 until an i32 kernel ABI call.
const acorn=require('acorn');
const d=require('./wasm_dsl.cjs');
const {T_I32:I,T_F64:F}=d;
const {M}=require('./wasm_v64_layout.cjs');
const params=['startingDepth','targetDepth','fixedWork','requireFullDepth','adaptive','rootGuard','rootInCheck','sharp','fullMaxTimeMs','maxTimeMs','softNodeLimit','hardNodeLimit','rootLen','estNodesPerMs','salvagePartial','retryBudget','aspMin','aspMax','aspPad'];
const results=['bestMove','prevScore','completedDepth','lastFullDepth','convergenceExit','reducedRootDepth','verifiedLeaderDepth','verifiedRivals','recoveredDepth','budgetRetries','aspirationResearches','leaderProbes','rivalProbes','allRivalAttempts','allRivalConfirmed','allRivalNodes','boundedRegretExits','verifiedRootDepth'];
const OUTPUT=0xB00;
const constants={INF:32000,MATE_BOUND:29000,rootMoveBase:M.rootMoveBuf/4,paramsBase:M.params/4,outBase:M.out/4};
const start='      const startTime = performance.now();';
const end='      const hitsAfter = W.getEvalHits();';
const prefix='      const salvagePartial = options.salvagePartial !== false;';
const loop='      for (let depth = startingDepth;';
function split(source){
 const a=source.indexOf(start),b=source.indexOf(end,a),p=source.indexOf(prefix,a),l=source.indexOf(loop,p);
 if([a,b,p,l].some(n=>n<0)||!(a<p&&p<l&&l<b))throw Error('Controller source layout changed');
 return {a,b,setup:source.slice(p,l),body:source.slice(a,p)+source.slice(l,b)};
}
const f=d.f64, toI=d.i32_from_f64, toF=d.f64_from_i32;
const cmp=(op,a,b)=>({op:'binop',kind:'f64.'+op,opcode:{eq:0x61,ne:0x62,lt:0x63,gt:0x64,le:0x65,ge:0x66}[op],argType:F,retType:I,a,b});
const truth=a=>cmp('ne',a,f(0));
function addFullController(builder,source){
 const ast=acorn.parse(split(source).body,{ecmaVersion:'latest'});
 const locals=new Set();let label=0;
 function bad(n){throw Error('Unsupported controller AST: '+n.type+' '+(n.operator||n.name||''));}
 function address(n){if(n.type!=='MemberExpression'||!n.computed||n.object.name!=='memI32')bad(n);return d.shl(toI(expr(n.property)),d.i32(2));}
 function expr(n){
  switch(n.type){
   case 'Literal':if(typeof n.value==='number'||typeof n.value==='boolean')return f(Number(n.value));return bad(n);
   case 'Identifier':if(Object.hasOwn(constants,n.name))return f(constants[n.name]);if(params.includes(n.name)||locals.has(n.name))return d.get(n.name);return bad(n);
   case 'MemberExpression':return toF(d.ld32(address(n)));
   case 'UnaryExpression':if(n.operator==='!')return toF(d.eqz(truth(expr(n.argument))));if(n.operator==='-')return d.f64_neg(expr(n.argument));return bad(n);
   case 'BinaryExpression':{
    const a=expr(n.left),b=expr(n.right);
    const op={'+':'f64_add','-':'f64_sub','*':'f64_mul','/':'f64_div'}[n.operator];if(op)return d[op](a,b);
    const c={'===':'eq','!==':'ne','<':'lt','>':'gt','<=':'le','>=':'ge'}[n.operator];if(c)return toF(cmp(c,a,b));
    if(n.operator==='>>>')return toF(d.shru(toI(a),toI(b)));
    return bad(n);
   }
   case 'LogicalExpression':{
    // Every logical expression in the controller is used as a predicate.
    const a=truth(expr(n.left)),b=expr(n.right);
    if(n.operator==='&&')return d.ifVal(a,F,b,f(0));
    if(n.operator==='||')return d.ifVal(a,F,f(1),b);
    return bad(n);
   }
   case 'ConditionalExpression':return d.ifVal(truth(expr(n.test)),F,expr(n.consequent),expr(n.alternate));
   case 'CallExpression':{
    const args=n.arguments.map(expr),c=n.callee;
    if(c.type==='Identifier'&&c.name==='Number'&&args.length===1)return args[0];
    if(c.type!=='MemberExpression'||c.computed)return bad(n);
    const name=c.property.name;
    if(c.object.name==='performance'&&name==='now'&&!args.length)return d.call('hostNow');
    if(c.object.name==='Math'){
     if(name==='min'||name==='max')return args.reduce((a,b)=>d['f64_'+name](a,b));
     if((name==='abs'||name==='floor')&&args.length===1)return d['f64_'+name](args[0]);
    }
    if(c.object.name==='W'&&['getNodeCount','searchDepth','evalCandidate'].includes(name))return toF(d.call(name,...args.map(toI)));
    return bad(n);
   }
   default:return bad(n);
  }
 }
 function assign(n){
  if(n.type==='UpdateExpression'){
   if(n.argument.type!=='Identifier'||n.operator!=='++')return bad(n);
   return d.set(n.argument.name,d.f64_add(expr(n.argument),f(1)));
  }
  if(n.type!=='AssignmentExpression')return bad(n);
  const value=expr(n.right),old=n.operator==='='?null:expr(n.left);
  const v=n.operator==='='?value:n.operator==='+='?d.f64_add(old,value):n.operator==='*='?d.f64_mul(old,value):bad(n);
  if(n.left.type==='Identifier')return d.set(n.left.name,v);
  return d.st32(address(n.left),toI(v));
 }
 function stmt(n,ctx={}){
  switch(n.type){
   case 'Program':case 'BlockStatement':return d.seq(...n.body.map(x=>stmt(x,ctx)));
   case 'VariableDeclaration':return d.seq(...n.declarations.map(x=>{if(x.id.type!=='Identifier'||locals.has(x.id.name)||params.includes(x.id.name))return bad(x);locals.add(x.id.name);return d.set(x.id.name,expr(x.init));}));
   case 'ExpressionStatement':return assign(n.expression);
   case 'IfStatement':return d.if_(truth(expr(n.test)),stmt(n.consequent,ctx),n.alternate?stmt(n.alternate,ctx):null);
   case 'BreakStatement':if(!ctx.br||n.label)return bad(n);return d.brL(ctx.br);
   case 'ContinueStatement':if(!ctx.cont||n.label)return bad(n);return d.brL(ctx.cont);
   case 'ForStatement':case 'WhileStatement':{
    const id=label++,br='exit'+id,head='loop'+id,cont='next'+id;
    const init=n.type==='ForStatement'?stmt(n.init,ctx):d.seq();
    const test=truth(expr(n.test));
    const body=stmt(n.body,{br,cont});
    const step=n.type==='ForStatement'?assign(n.update):d.seq();
    return d.seq(init,d.blockL(br,[d.loopL(head,[d.brIfL(br,d.eqz(test)),d.blockL(cont,[body]),step,d.brL(head)])]));
   }
   default:return bad(n);
  }
 }
 // JavaScript uses lexical locals: loop index i appears in multiple disjoint
 // loops. Alpha-rename all declarations and identifier uses by lexical scope.
 function renameTree(n,scope=new Map()){
  if(!n||typeof n!=='object')return;
  if(n.type==='Program'||n.type==='BlockStatement'){
   const inner=new Map(scope);
   for(const item of n.body)renameTree(item,inner);
   return;
  }
  if(n.type==='ForStatement'){
   const inner=new Map(scope);renameTree(n.init,inner);renameTree(n.test,inner);renameTree(n.update,inner);renameTree(n.body,inner);return;
  }
  if(n.type==='VariableDeclaration'){
   for(const x of n.declarations){renameTree(x.init,scope);const old=x.id.name;const name=results.includes(old)?old:old+'_'+label++;scope.set(old,name);x.id.name=name;}
   return;
  }
  if(n.type==='Identifier'){n.name=scope.get(n.name)||n.name;return;}
  if(n.type==='MemberExpression'){renameTree(n.object,scope);if(n.computed)renameTree(n.property,scope);return;}
  for(const [key,v] of Object.entries(n)){if(key==='type')continue;if(Array.isArray(v))v.forEach(x=>renameTree(x,scope));else if(v&&typeof v==='object')renameTree(v,scope);}
 }
 renameTree(ast);
 const code=stmt(ast);
 builder.addFunc('fullController',params.map(n=>[n,F]),F,[...locals].map(n=>[n,F]),()=>d.seq(code,
  ...results.map((n,i)=>d.st32(d.i32(OUTPUT+4*i),toI(d.get(n)))),
  d.get('estNodesPerMs')),true);
}
function wrapModel(source,bytes,enabled){
 const marker=/(\/\* __WASM_B64_START__ \*\/\s*')[^']*('\s*\/\* __WASM_B64_END__ \*\/)/;
 if(!marker.test(source))throw Error('Missing WASM marker');
 source=source.replace(marker,(_,a,b)=>a+Buffer.from(bytes).toString('base64')+b);
 if(!enabled)return source;
 const x=split(source);
 source=source.slice(0,x.a)+x.setup+'      estNodesPerMs = W.fullController('+params.map(n=>['fixedWork','requireFullDepth','adaptive','rootGuard','rootInCheck','sharp','salvagePartial','retryBudget'].includes(n)?'Number('+n+')':n).join(', ')+');\n'+results.map((n,i)=>'      const '+n+' = '+(n==='convergenceExit'?'!!':'')+'memI32['+(OUTPUT/4+i)+'];').join('\n')+'\n'+source.slice(x.b);
 if(!source.includes('new WebAssembly.Instance(wasmModule, {})'))throw Error('Missing instance anchor');
 return source.replace('new WebAssembly.Instance(wasmModule, {})','new WebAssembly.Instance(wasmModule, {env:{now:()=>performance.now()}})');
}
module.exports={addFullController,wrapModel};
