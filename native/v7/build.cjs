// Ahead-of-time C++ backend for the instruction subset emitted by Stonefish.
// Translate only the trusted, pinned engine. No interpreter or Wasm runtime.
'use strict';
const fs=require('node:fs'), assert=require('node:assert/strict');
process.chdir(__dirname);
const browser=process.argv.includes('--browser');
const fast=!browser&&!process.env.V7_PORTABLE;
let bytes=Buffer.from(require('../../scripts/build_v6_7.cjs').buildV67WasmBytes({
  kingNet:fs.readFileSync('king-net.bin')
}));
assert(WebAssembly.validate(bytes));
fs.writeFileSync('king.wasm',bytes);
if(fast)bytes=Buffer.from(require('../../scripts/build_v6_7.cjs').buildV67WasmBytes({
  kingNet:fs.readFileSync('king-net.bin'),nativeSliders:true
}));
let p=8;
const byte=()=>bytes[p++];
function leb(signed=false){
  let v=0n,n=0n,x;
  do { x=byte(); v|=BigInt(x&127)<<n; n+=7n; } while(x&128);
  return signed && (x&64) ? v-(1n<<n) : v;
}
const u=()=>Number(leb()), expect=x=>assert.equal(byte(),x);
const list=f=>Array.from({length:u()},()=>f());
const type=()=>({127:'U',126:'Q',124:'double',123:'V',64:'void'})[byte()]||assert.fail('type at '+p);
function constant(op){
  if(op===68){p+=8;return String(bytes.readDoubleLE(p-8));}
  assert(op===65||op===66);
  return BigInt.asUintN(op===65?32:64,leb(true))+(op===65?'u':'ull');
}
const out=[],emit=x=>out.push(x), data=[],bindings=[];
let types,funcs,globals,start,pages;
const signature=i=> 'static '+funcs[i].ret+' f'+i+'('+funcs[i].args.map((t,j)=>t+' l'+j).join(',')+')';
while(p<bytes.length){
  const id=byte(),size=u(),end=p+size;
  switch(id){
    case 1:types=list(()=>{expect(96);return {args:list(type),ret:list(type)[0]||'void'};});break;
    case 3:funcs=list(()=>types[u()]);break;
    case 5:expect(1);{const flags=u();pages=u();if(flags)u();}break;
    case 6:globals=list(()=>{const t=type();byte();const val=constant(byte());expect(11);return {t,val};});break;
    case 7:list(()=>{
      const n=u(),key=bytes.subarray(p,p+n).toString();p+=n;
      const kind=byte(),idx=u();
      if(!kind)bindings.push([key,idx]);
    });break;
    case 8:start=u();break;
    case 10:
      emit(browser?'#include "browser.hpp"':'#include "runtime.hpp"');
      emit(browser?'alignas(64) static unsigned char mem['+pages*65536+'];':'static thread_local unsigned char *mem;');
      globals.forEach(({t,val},i)=>emit((browser?'static ':'static thread_local ')+t+' g'+i+'='+val+';'));
      funcs.forEach((_,i)=>emit(signature(i)+';'));
      assert.equal(u(),funcs.length);
      funcs.forEach((_,i)=>compile(i));break;
    case 11:list(()=>{
      expect(0);expect(65);const addr=Number(leb(true));expect(11);
      const len=u();assert(addr>=0&&addr+len<=pages*65536);
      data.push('static const unsigned char d'+addr+'[]={'+bytes.subarray(p,p+len).join(',')+'}; memcpy(mem+'+addr+',d'+addr+','+len+');');
      p+=len;
    });break;
    default:assert.fail('section '+id);
  }
  assert.equal(p,end);
}
emit(browser?'extern "C" __attribute__((export_name("v7Init"))) U init(){':
  'NAPI_MODULE_INIT(){ initMemory(env,exports,mem,'+pages*65536+');');
data.forEach(emit);
if(start!==undefined)emit('f'+start+'();');
if(browser)emit('return U(mem);}');
for(const [key,i] of bindings){
  if(browser){
    assert(/^[a-zA-Z0-9_]+$/.test(key));
    const {args,ret}=funcs[i];
    emit('extern "C" __attribute__((export_name("'+key+'"))) '+ret+' wrap'+i+'('+
      args.map((t,j)=>t+' a'+j).join(',')+'){return f'+i+'('+args.map((_,j)=>'a'+j).join(',')+');}');
    continue;
  }
  if(!/^([A-Za-z0-9_]+)$/.test(key))throw Error(key);
  if(!funcs[i].args.every(t=>t==='U')||!['U','void'].includes(funcs[i].ret))continue;
  emit('bindFunction<f'+i+'>(env,exports,"'+key+'");');
}
if(!browser)emit('return exports;}');
let cpp=out.join('\n');
if(!browser && !process.env.V7_PORTABLE){
  const start=cpp.indexOf(signature(1)+'{'),end=cpp.indexOf(signature(3)+'{');
  assert(start>0 && end>start && bindings.some(([n,i])=>n==='pulseDelta'&&i===2));
  assert(cpp.includes('U g51=16384000u;') && cpp.includes('U g0=1u;') && cpp.includes('U g5=60u;'));
  cpp=cpp.slice(0,start)+'#ifdef __AVX2__\n#include "lazy.hpp"\n#else\n'+cpp.slice(start,end)+'#endif\n'+cpp.slice(end);
}
if(fast){
  assert(start===3);
  cpp="#define SF_FAST 1\n"+cpp;
  const a=cpp.indexOf(signature(4)+'{'), b=cpp.indexOf(signature(6)+'{');
  assert(a>0 && b>a && cpp.includes('f3();\n'));
  cpp=cpp.slice(0,a)+cpp.slice(a,b).replace(' f4(',' magicB(').replace(' f5(',' magicR(')+
    '#include "sliders.hpp"\n'+cpp.slice(b).replace('f3();','f3(); initSliders();');
  const make=cpp.indexOf(signature(18)+'{'),end=cpp.indexOf(signature(19)+'{');
  const body=cpp.slice(make,end);
  assert.equal(body.match(/g37=/g)?.length,1);
  cpp=cpp.slice(0,make)+body.replace(/g37=t\d+;/,'$&\n__builtin_prefetch(mem+0x600000+(((g37^(g37>>32))&262143)<<5));')+cpp.slice(end);
}
if(fast)cpp=require('./team-build.cjs')(cpp,globals,pages,bindings);
const goblin=process.argv.includes('--goblin');
if(goblin||process.argv.includes('--ember')){
  assert(fast && bindings.some(([n,i])=>n==='evaluate'&&i===36));
  if(goblin){
    require('./goblin-net.cjs').pack();
    cpp='#define SF_GOBLIN 1\n'+cpp;
    cpp=cpp.replace('NAPI_MODULE_INIT(){', 'static void setConversion(U mode){mem[0xfc4000]=mode!=0;}\nNAPI_MODULE_INIT(){')
      .replace('return exports;}', 'bindFunction<setConversion>(env,exports,"setConversion");return exports;}');
  }
  assert.equal(require('node:crypto').createHash('sha256').update(fs.readFileSync('ember.bin')).digest('hex'),
    '7e82d78ef76a87089babca49b123e40730663028326519048a1f9ef7a7826093');
  assert(cpp.includes('static U f35(U l0){')&&cpp.includes('static U f37(){'));
  // Retain StoneFish pawn-only and bare king endgame logic.
  const neural='g8 && (g31&(g31-1)) && (g32&(g32-1))';
  cpp=cpp.replace('static U f35(U l0){','#include "ember.hpp"\nstatic U f35(U l0){\nif('+neural+')return ember::evaluate(l0);')
    .replace('static U f37(){','static U f37(){\nif('+neural+')return 32767;');
}
fs.writeFileSync('engine.cpp',cpp);
if(browser){
  require('node:child_process').execFileSync(process.env.WASM_CXX||'clang++',[
    '--target=wasm32','-std=c++20','-O3','-msimd128','-mbulk-memory','-ffreestanding','-nostdlib',
    '-Wl,--no-entry','-Wl,--export-memory','-Wl,-z,stack-size=2097152','-Wl,--strip-all',
    'engine.cpp','-o','engine.wasm'],{stdio:'inherit'});
  const binary=fs.readFileSync('engine.wasm');
  const module=new WebAssembly.Module(binary);
  assert.deepEqual(WebAssembly.Module.imports(module),[]);
  assert(WebAssembly.Module.exports(module).some(x=>x.name==='v7Init'));
  fs.writeFileSync('../../models/dev/v7-kernel.js',
    '// Generated from the C++ search with node native/v7/build.cjs --browser\n'+
    "globalThis.StonefishV7Kernel = '"+binary.toString('base64')+"';\n");
 }else {
 const run=require('node:child_process').execFileSync;
 const compile=(...extra)=>run(process.env.CXX||'g++',[
 ...extra,
 '-pthread','-std=c++20','-O3','-march=native','-fPIC','-shared','-fno-semantic-interposition',
 '-I'+(process.env.NODE_INCLUDE||require('node:path').resolve(process.execPath,'../../include/node')),
 'engine.cpp','-o','engine.node'],{stdio:'inherit'});
 if(process.argv.includes('--profile')){
   const dir=fs.mkdtempSync(require('node:path').join(require('node:os').tmpdir(),'v7-profile-'));
   try{
     compile('-fprofile-generate='+dir,'-fprofile-update=single');
     run(process.execPath,['native/v7/profile.cjs'],{cwd:'../..',stdio:'inherit'});
     compile('-fprofile-use='+dir,'-Werror=missing-profile');
   }finally{fs.rmSync(dir,{recursive:true,force:true});}
 }else compile();
}

function compile(i){
  const len=u(),end=p+len,{args,ret}=funcs[i],locals=args.slice();
  emit(signature(i)+'{');
  list(()=>{const count=u(),t=type();for(let j=0;j<count;j++){
    emit(t+' l'+locals.length+'{};');locals.push(t);
  }});
  const stack=[],frames=[];
  let serial=0;
  const pop=()=>stack.pop()||assert.fail('stack in '+i+' at '+p);
  function push(t,expr){
    if(t==='void')return emit(expr+';');
    const name='t'+serial++;
    emit(t+' '+name+'='+expr+';');stack.push(name);
  }
  function closeArm(f){
    if(f.t!=='void'&&stack.length>f.height)emit(f.name+'='+pop()+';');
    assert.equal(stack.length,f.height);
    emit('}');
  }
  while(p<end){
    const op=byte();
    if(op===1)continue;
    if(op===0){emit('__builtin_unreachable();');continue;}
    if([2,3,4].includes(op)){
      const t=type(),name='b'+serial++,cond=op===4?pop():null;
      frames.push({name,t,op,height:stack.length});
      if(t!=='void')emit(t+' '+name+'{};');
      if(op===3)emit(name+'_end:;');
      emit(cond?'if('+cond+'){':'{');continue;
    }
    if(op===5){closeArm(frames.at(-1));emit('else {');continue;}
    if(op===11){
      if(!frames.length){
        assert.equal(p,end);
        if(stack.length)emit('return '+pop()+';');
        else if(ret!=='void')emit('__builtin_unreachable();');
        emit('}');continue;
      }
      const f=frames.pop();closeArm(f);
      if(f.op!==3)emit(f.name+'_end:;');
      if(f.t!=='void')stack.push(f.name);
      continue;
    }
    if(op===12||op===13){
      const f=frames.at(-1-u());assert.equal(f.t,'void');
      emit((op===13?'if('+pop()+') ':'')+'goto '+f.name+'_end;');continue;
    }
    if(op===15){emit(ret==='void'?'return;':'return '+pop()+';');continue;}
    if(op===16){
      const j=u(),fn=funcs[j];
      push(fn.ret,'f'+j+'('+stack.splice(stack.length-fn.args.length).join(',')+')');continue;
    }
    if(op===26){pop();continue;}
    if(op===27){const c=pop(),b=pop(),a=pop();push('auto',c+'?'+a+':'+b);continue;}
    if(op>=32&&op<=36){
      const j=u(),v=(op>=35?'g':'l')+j;
      if(op===32||op===35)push('auto',v);
      else emit(v+'='+(op===34?stack.at(-1):pop())+';');
      continue;
    }
    if(op>=40&&op<=59){
      u();const offset=u(),t=({40:'U',41:'Q',44:'int8_t',45:'uint8_t',46:'int16_t',47:'uint16_t',54:'U',55:'Q',58:'uint8_t',59:'uint16_t'})[op];assert(t);
      if(op>=54){const v=pop();emit('put<'+t+'>(mem+'+pop()+'+'+offset+','+v+');');}
      else push(op===41?'Q':'U','readAt<'+t+'>(mem+'+pop()+'+'+offset+')');
      continue;
    }
    if(op>=65&&op<=68){push(op===65?'U':op===66?'Q':'double',constant(op));continue;}
    if(op===69||op===80){push('U','!'+pop());continue;}
    if(op>=70&&op<=90){
      const n=op-(op<80?70:81),cast=n>=2&&n%2===0?(op<80?'int32_t':'int64_t'):'';
      const b=pop(),a=pop();push('U',cast+'('+a+')'+['==','!=','<','<','>','>','<=','<=','>=','>='][n]+cast+'('+b+')');continue;
    }
    if(op>=103&&op<=138){
      const wide=op>=121,n=op-(wide?121:103),t=wide?'Q':'U',s=wide?'int64_t':'int32_t';
      if(n<3){push(t,(browser?'bitops::':'std::')+['countl_zero','countr_zero','popcount'][n]+'('+pop()+')');continue;}
      let b=pop(),a=pop();
      if([6,8,14].includes(n))a=s+'('+a+')';
      if([6,8].includes(n))b=s+'('+b+')';
      if(n>=13)b='('+b+'&'+(wide?63:31)+')';
      assert(n<16);push(t,a+['','','','+','-','*','/','/','%','%','&','|','^','<<','>>','>>'][n]+b);continue;
    }
    if([167,170,172,173,183].includes(op)){
      push(op===183?'double':op<=170?'U':'Q',([170,172,183].includes(op)?'int32_t':'')+'('+pop()+')');continue;
    }
    if(op===252){expect(11);expect(0);const n=pop(),v=pop();emit('memset(mem+'+pop()+','+v+','+n+');');continue;}
    if(op===253){
      const n=u();
      if(n===0||n===11){
        u();const off=u();
        if(n===0)push('V','readAt<V>(mem+'+pop()+'+'+off+')');
        else {const v=pop();emit('put<V>(mem+'+pop()+'+'+off+','+v+');');}
      }else if(n===27)push('U','_mm_extract_epi32('+pop()+','+byte()+')');
      else if(n===164)push('U','_mm_movemask_ps(_mm_castsi128_ps('+pop()+'))');
      else if([15,17,100].includes(n))push(n===100?'U':'V','_mm_'+({15:'set1_epi8',17:'set1_epi32',100:'movemask_epi8'})[n]+'('+pop()+')');
      else {
        const fn=({35:'cmpeq_epi8',55:'cmpeq_epi32',142:'add_epi16',145:'sub_epi16',149:'mullo_epi16',150:'min_epi16',152:'max_epi16',174:'add_epi32',184:'max_epi32',186:'madd_epi16'})[n];
        assert(fn,'simd '+n);const b=pop();push('V','_mm_'+fn+'('+pop()+','+b+')');
      }
      continue;
    }
    throw Error('unsupported '+op+' in '+i+' at '+p);
  }
}
