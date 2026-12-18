'use strict';
const fs=require('node:fs'),{execFileSync:run}=require('node:child_process');
run(process.execPath,['benchmarks/buildBN.cjs','select'],{stdio:'inherit'});
const base=fs.readFileSync('v6_7.js','utf8').replace('const pace=0.43*riskFactor;','const pace=0.38*riskFactor;');
const token=base.match(/__WASM_B64_START__ \*\/ '([^']+)'/)[1];
fs.writeFileSync('original.wasm',Buffer.from(token,'base64'));
run('wasm2wat',['original.wasm','-o','original.wat']);
const registry=[["Development16","Original Development evaluation plus ARMX 1.6."],["Mobilise","Develop central minor pieces and release home-rank bishops blocked by their own pawns."],["Sanctuary","Balance development against king shelter when the enemy queen remains."],["Centre","Reward supported minor pieces on safe central squares and pawn control of the core."],["Connection","Develop to clear the back rank between the rooks and challenge open files."],["Panorama","Keep the bishop with the widest safe diagonals. Reward pawn moves that open its lines."],["Hunter","Keep the bishop that can attack enemy pawns fixed on its colour."],["Spear","Keep the bishop that can reach the opposing king ring, especially with a queen."],["Anchor","Keep a bishop controlling the squares immediately ahead of linked pawns so they can advance."],["Crosswind","Keep a bishop with influence on both wings and pressure on enemy heavy pieces."]];
const vm=require('node:vm'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const registryFile=fs.readFileSync('ARMX/ARMX_1_6.js','utf8');
const models=[],hashes=new Set();
const baseline=fs.readFileSync('original.wat','utf8');
let development;
require('../field/native.cjs')((name,desc,type,make)=>{if(name==='Development')development=make(baseline)});
if(!development)throw Error('Development missing');
fs.mkdirSync('field',{recursive:true});
for(const [idx,[name,description]] of registry.entries()){
 const bishop=idx>=5;
 const armx=bishop?require('./planner.cjs')(registryFile,name):registryFile;
 const wat=idx===0?development:require('./kernel.cjs')(development,name,bishop);
fs.writeFileSync('strategy.wat',wat);
run('wat2wasm',['strategy.wat','-o','strategy.wasm'],{stdio:'inherit'});
const binary=fs.readFileSync('strategy.wasm');
if(!WebAssembly.validate(binary))throw Error('Invalid native strategy');
let code=base.replace(token,binary.toString('base64'));
function change(a,b){if(code.split(a).length!==2)throw Error(a);code=code.replace(a,b)}
change('const ultraPlan = scope.ARMX_1_5_ULTRA && typeof scope.ARMX_1_5_ULTRA',`const ultraPlan = scope.ARMX_1_6?.plan ?
        scope.ARMX_1_6.plan(game,{phase,pieces},staticScore) :
        scope.ARMX_1_5_ULTRA && typeof scope.ARMX_1_5_ULTRA`);
change('W.orderRootMoves(phase);',`W.orderRootMoves(phase);
      const strategyChanges=natural && ultraPlan?.version==='1.6' ?
        scope.ARMX_1_6.order(game,ultraPlan,memI32,rootMoveBase,M_ROOT_SCORE_BUF>>>2,rootLen) : 0;`);
change('startingDepth, recovery, refutation, runner,',`startingDepth, recovery, refutation, runner,
        armxVersion:ultraPlan?.version, tradeSquare:ultraPlan?.trade, keepSquare:ultraPlan?.keep,
        pawnColour:ultraPlan?.chain, strategyChanges,`);

 const hash=crypto.createHash('sha256').update(binary).digest('hex');
 if(hashes.has(hash))throw Error('Repeated kernel '+name);
 hashes.add(hash);
 code=armx+'\n'+code.replaceAll('ultra-v67-bn-select','armx16-v67-'+name.toLowerCase()).replace('BN Verify select',name+' ARMX 1.6');
 const id=idx+1;
 fs.writeFileSync('field/'+id+'.js',code);
 console.log('Checking',id,name);
 const checks=require('./check.cjs')(code,binary,bishop);
 console.log('Passed',id,name,JSON.stringify(checks));
 models.push({id,name,description,hash,bishop,checks});
}
fs.writeFileSync('field/models.json',JSON.stringify(models,null,2));
fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,['# ARMX 1.6 candidates','',...models.map(m=>m.id+'. **'+m.name+'** '+m.description)].join('\n'));
