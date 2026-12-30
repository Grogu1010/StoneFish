'use strict';
const fs=require('node:fs'),vm=require('node:vm'),kernel=require('./engine.node');
const src=fs.readFileSync(require.resolve('../../models/dev/v7.js'),'utf8');
const native=src.replace(/const wasmModule = customWasmB64[^]*?const W = wasmInst.exports;/,'const W = kernel;');
if(native===src)throw Error('Unrecognized host');
const teamSize=kernel.launchTeam?Math.min(4,require('node:os').availableParallelism(),
  Math.max(1,Number(process.env.V7_THREADS||4)|0)):1;
function create(config,reviewGravity=require("./rule-policy.cjs").policy({
  "mode": "hard",
  "maxLossCp": 235,
  "rules": [
    [
      [
        "score",
        "<=",
        -443
      ]
    ],
    [
      [
        "score",
        "<=",
        -332
      ]
    ],
    [
      [
        "plan40",
        "<=",
        -1
      ],
      [
        "score",
        "<=",
        102
      ]
    ],
    [
      [
        "score",
        "<=",
        -177
      ]
    ],
    [
      [
        "score",
        "<=",
        44
      ],
      [
        "passers",
        ">=",
        2
      ]
    ],
    [
      [
        "plan86",
        "<=",
        -1
      ],
      [
        "score",
        "<=",
        76
      ]
    ],
    [
      [
        "plan87",
        ">=",
        2
      ],
      [
        "plan31",
        "<=",
        -1
      ]
    ],
    [
      [
        "clock",
        ">=",
        91
      ],
      [
        "score",
        "<=",
        -58
      ]
    ],
    [
      [
        "pressure",
        ">=",
        5
      ],
      [
        "score",
        "<=",
        133
      ]
    ],
    [
      [
        "pressure",
        "<=",
        -7
      ],
      [
        "run",
        ">=",
        37
      ]
    ],
    [
      [
        "plan67",
        ">=",
        2
      ],
      [
        "balance",
        "<=",
        -1
      ]
    ],
    [
      [
        "plan73",
        ">=",
        4
      ],
      [
        "run",
        ">=",
        30
      ]
    ]
  ],
  "wide": [
    true,
    true,
    true,
    false,
    true,
    false,
    true,
    true,
    true,
    true,
    true,
    true
  ]
})){
  const traceDepth=(...args)=>{
    const nodes=()=> (kernel.getNodeCount()>>>0)+(kernel.getNodeHigh?.()>>>0)*4294967296;
    console.log('DEPTH_START',__dirname,args[0],'nodes',nodes());
    const result=kernel.searchDepth(...args);
    console.log('DEPTH_END',__dirname,args[0],'nodes',nodes(),'status',result);
    return result;
  };
  const ctx={reviewGravity,kernel,teamSize,atob,performance,StonefishV7Kernel:'native',traceDepth};
  const host=require("./parallel.cjs")(native);
  const source=process.env.PLAN_TRACE==='1'?host.replaceAll('W.searchDepth(','traceDepth('):host;
  vm.runInNewContext(config?source.replace(/const cfg=.*?;/,'const cfg='+JSON.stringify(config)+';'):source,ctx);
  const engine=ctx.createStonefishV7Engine();
  return {reset:engine.stonefishV7ResetSearch,evaluate:engine.stonefishV7EvaluateRaw,
    get last(){return engine.SF7_LAST_SEARCH;},move(...args){try{return engine.getStonefishV7Move(...args);}finally{kernel.finishTeam?.();}}};
}
module.exports=create();module.exports.create=create;
