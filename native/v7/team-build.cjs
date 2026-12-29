'use strict';
const assert=require('node:assert/strict');
module.exports=function team(cpp,globals,pages,bindings){
  assert(bindings.some(([key,i])=>key==='evalCandidate'&&i===62));
  const start=cpp.indexOf('static void f0();');
  const init=cpp.indexOf('NAPI_MODULE_INIT()');
  assert(start>0&&init>start&&globals.length===52);
  const body=cpp.slice(start,init);
  assert.equal(body.match(/g13=t\d+;/g)?.length,3);
  const state='using Snapshot=std::array<Q,'+globals.length+'>;\n'+
    'static Snapshot snapshot(){return {'+globals.map((_,i)=>'g'+i).join(',')+'};}\n'+
    'static void restore(const Snapshot& s){'+globals.map(({t},i)=>'g'+i+'='+t+'(s['+i+']);').join('')+'}\n';
  assert(bindings.some(([key,i])=>key==='clearSearchTables'&&i===73));
  const names=['goblinSurvey','goblinValue','timedNodes','beginAudit','distinctSample','launchTeam','finishTeam','laneValue'];
  return cpp.slice(0,start)+'#include "parallel.hpp"\n'+
    body.replace(/g13=t\d+;/g,'$& if(g13)visit();')+
    'constexpr size_t boardBytes='+pages*65536+';\n'+state+'#include "team.hpp"\n#include "goblin.hpp"\n'+
    cpp.slice(init).replace('return exports;}',names.map(n=>'bindFunction<'+n+'>(env,exports,"'+n+'");').join('\n')+'\nreturn exports;}');
};