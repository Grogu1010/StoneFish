'use strict';
const fs=require('node:fs'),path=require('node:path');
const {proveMate}=require('./v6_5_mate_proof.cjs');
const p=path.resolve(__dirname,'../models/v6_5.js');
let s=fs.readFileSync(p,'utf8');
function patch(a,b){if(s.split(a).length!==2)throw Error('Mate proof anchor mismatch: '+a);s=s.replace(a,b);}
patch('    function search(game, options = {}) {','    '+proveMate.toString()+'\n\n    function search(game, options = {}) {');
patch('      const totalNodes = W.getNodeCount();',`      let totalNodes = W.getNodeCount();
      // General position-independent prover. Preserve fixed-work and explicit
      // depth/time contracts; default activation only with spare root budget.
      const spare = fullMaxTimeMs - (performance.now() - started);
      let mateCertificate = null;
      if(adaptive && options.depth===undefined && prevScore>=600 && prevScore<29000 && spare>=20 && options.mateProof!==false){
        const preferred=matchRawMove(game.fastMoves(),bestMove);
        const certificate=proveMate(game,{maxPlies:63,maxNodes:4096,maxMs:Math.min(40,spare),preferred});
        totalNodes+=certificate.nodes;
        if(certificate.proven)mateCertificate=certificate;
      }`);
patch('        nodes: totalNodes,\n        score: prevScore,',`        nodes: totalNodes,
        score: mateCertificate ? 30000-mateCertificate.plies : prevScore,
        ...(mateCertificate?{mateProofPlies:mateCertificate.plies,mateProofHorizon:mateCertificate.horizon,mateProofNodes:mateCertificate.nodes,mateProofExact:false}:{}),`);
patch('      return { move: decodeMoveToPublic(game, bestMove), search };',`      return { move: mateCertificate ? game._publicMove(mateCertificate.move,false) : decodeMoveToPublic(game,bestMove), search };`);
fs.writeFileSync(p,s);
console.log('Integrated opt-in candidate general mate proof extension; ordinary native search unchanged.');
