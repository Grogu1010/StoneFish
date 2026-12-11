'use strict';
// Build experimental v6.5 WASM without ever rewriting the released model.
const fs=require('node:fs');
const path=require('node:path');
const combined={STONEFISH_V65_DIRECT_ROOT:'1',STONEFISH_V65_PV_IIR:'1'};
const age={...combined,STONEFISH_V64_TT_POLICY:'depth-age'};
const qhist={STONEFISH_V65_Q_FAILSOFT:'1',STONEFISH_V65_HISTORY:'1'};
const variants={
  control:{},
  direct:{STONEFISH_V65_DIRECT_ROOT:'1'},
  'pv-iir':{STONEFISH_V65_PV_IIR:'1'},
  combined,
  'combined-retain':{...combined,STONEFISH_V65_RETAIN_TT:'1'},
  'combined-packed':{...combined,STONEFISH_V64_PACKED_PST:'1',STONEFISH_V64_PACKED_PAWN:'1'},
  'combined-age':age,
  'age-context':{...age,STONEFISH_V65_TT_DRAW_GUARD:'1'},
  'age-fusion':{...age,STONEFISH_V65_AGE_ADMISSION:'1',STONEFISH_V65_PASSER_EXT:'1',STONEFISH_V65_PICK_ONEPASS:'1'},
  'age-qdraw':{...age,STONEFISH_V65_QDRAW:'1'},
  'age-onepass':{...age,STONEFISH_V65_PICK_ONEPASS:'1'},
  'age-tt4':{...age,STONEFISH_V64_TT_MIB:'4'},
  'age-tt8':{...age,STONEFISH_V64_TT_MIB:'8'},
  'age-tt4-eval2':{...age,STONEFISH_V64_TT_MIB:'4',STONEFISH_V64_EVAL_MIB:'2'},
  'age-tt4-eval2-2way':{...age,STONEFISH_V64_TT_MIB:'4',STONEFISH_V64_EVAL_MIB:'2',STONEFISH_V65_EVAL_2WAY:'1'},
  'age-2way-rule50':{...age,STONEFISH_V64_TT_MIB:'4',STONEFISH_V64_EVAL_MIB:'2',STONEFISH_V65_EVAL_2WAY:'1',STONEFISH_V65_RULE50:'1'},
  'age-2way-proof':{...age,STONEFISH_V64_TT_MIB:'4',STONEFISH_V64_EVAL_MIB:'2',STONEFISH_V65_EVAL_2WAY:'1'},
  'age-2way-close-proof':{...age,STONEFISH_V64_TT_MIB:'4',STONEFISH_V64_EVAL_MIB:'2',STONEFISH_V65_EVAL_2WAY:'1'},
  'age-2way-close-pv-reuse':{...age,STONEFISH_V64_TT_MIB:'4',STONEFISH_V64_EVAL_MIB:'2',STONEFISH_V65_EVAL_2WAY:'1',STONEFISH_V64_PV_TT:'1'},
  'age-2way-close-qfailsoft':{...age,STONEFISH_V64_TT_MIB:'4',STONEFISH_V64_EVAL_MIB:'2',STONEFISH_V65_EVAL_2WAY:'1',STONEFISH_V65_Q_FAILSOFT:'1'},
  'age-2way-close-qdraw':{...age,STONEFISH_V64_TT_MIB:'4',STONEFISH_V64_EVAL_MIB:'2',STONEFISH_V65_EVAL_2WAY:'1',STONEFISH_V65_QDRAW:'1'},
  'age-eval2':{...age,STONEFISH_V64_EVAL_MIB:'2'},
  'age-eval4':{...age,STONEFISH_V64_EVAL_MIB:'4'},
  'age-tt4-eval2-admission':{...age,STONEFISH_V64_TT_MIB:'4',STONEFISH_V64_EVAL_MIB:'2',STONEFISH_V65_AGE_ADMISSION:'1'},
  'age-passer':{...age,STONEFISH_V65_PASSER_EXT:'1'},
  'age-lmr':{...age,STONEFISH_V65_LMR_GUARD:'1'},
  'age-search':{...age,STONEFISH_V65_PASSER_EXT:'1',STONEFISH_V65_LMR_GUARD:'1'},
  'age-admission':{...age,STONEFISH_V65_AGE_ADMISSION:'1'},
  'age-slow-decay':{...age,STONEFISH_V65_AGE_SHIFT:'1'},
  'age-fast-decay':{...age,STONEFISH_V65_AGE_SHIFT:'3'},
  'age-exact':{...age,STONEFISH_V65_EXACT_BONUS:'6'},
  'age-retain':{...age,STONEFISH_V65_RETAIN_TT:'1'},
  'age-qhist':{...age,...qhist},
  'age-all':{...age,...qhist,STONEFISH_V65_RETAIN_TT:'1'},
  'combined-pvtt':{...combined,STONEFISH_V64_PV_TT:'1'},
  'combined-qsoft':{...combined,STONEFISH_V65_Q_FAILSOFT:'1'},
  'combined-history':{...combined,STONEFISH_V65_HISTORY:'1'},
  'combined-qhist':{...combined,STONEFISH_V65_Q_FAILSOFT:'1',STONEFISH_V65_HISTORY:'1'}
};
const variant=process.argv[2];
if(!Object.hasOwn(variants,variant))throw Error('Unknown v6.5 native candidate '+variant);
Object.assign(process.env,{
  STONEFISH_V64_CHECK_CACHE:'1',STONEFISH_V64_TYPED_PINS:'1',
  STONEFISH_WASM_OPT_LEVEL:'-O4',STONEFISH_V65_DIRECT_ROOT:'0',STONEFISH_V65_PV_IIR:'0',
  STONEFISH_V65_RETAIN_TT:'0',STONEFISH_V64_PACKED_PST:'0',STONEFISH_V64_PACKED_PAWN:'0',
  STONEFISH_V64_TT_POLICY:'legacy',STONEFISH_V64_PV_TT:'0',
  STONEFISH_V65_Q_FAILSOFT:'0',STONEFISH_V65_HISTORY:'0',
  STONEFISH_V65_AGE_SHIFT:'2',STONEFISH_V65_EXACT_BONUS:'2',
  STONEFISH_V65_AGE_ADMISSION:'0',
  STONEFISH_V65_PASSER_EXT:'0',STONEFISH_V65_LMR_GUARD:'0',
  STONEFISH_V64_TT_MIB:'2',STONEFISH_V64_EVAL_MIB:'1',
  STONEFISH_V65_PICK_ONEPASS:'0',
  STONEFISH_V65_QDRAW:'0',
  STONEFISH_V65_TT_DRAW_GUARD:'0',
  STONEFISH_V65_EVAL_2WAY:'0',
  STONEFISH_V65_RULE50:'0',
  ...variants[variant]
});
// Layout reads the capacity knobs at module import, not build time.
const {buildV64WasmBytes}=require('./build_v6_4.cjs');
const bytes=buildV64WasmBytes(true);
if(!WebAssembly.validate(bytes))throw Error('Invalid candidate WASM');
const model=path.join(__dirname,'..','models','v6_5.js');
const original=fs.readFileSync(model,'utf8');
const marker=/(\/\* __WASM_B64_START__ \*\/\s*')[^']*('\s*\/\* __WASM_B64_END__ \*\/)/;
if(!marker.test(original))throw Error('Missing v6.5 kernel marker');
const encoded=Buffer.from(bytes).toString('base64');
fs.writeFileSync(model,original.replace(marker,(_,a,b)=>a+encoded+b));
const policyVariant={'age-2way-proof':'early-proof','age-2way-close-proof':'close-proof','age-2way-close-qdraw':'close-proof','age-2way-close-pv-reuse':'close-proof','age-2way-close-qfailsoft':'close-proof'}[variant];
if(policyVariant)require('node:child_process').execFileSync(process.execPath,[path.join(__dirname,'build_v6_5_policy.cjs'),policyVariant],{stdio:'inherit'});
const crypto=require('node:crypto');
const effectiveFlags=Object.fromEntries(Object.entries(process.env).filter(([k])=>/^STONEFISH_V6[45]_/.test(k)).sort(([a],[b])=>a.localeCompare(b)));
console.log(JSON.stringify({variant,bytes:bytes.length,kernelSha256:crypto.createHash('sha256').update(bytes).digest('hex'),modelSha256:crypto.createHash('sha256').update(fs.readFileSync(model)).digest('hex'),effectiveFlags}));
