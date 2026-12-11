'use strict';

// Minimal type-checked WebAssembly binary AST compiler (zero external deps).
// Supports i32 (0x7f), i64 (0x7e), f64 (0x7c), void (0x40), globals, linear memory,
// structured control flow (block/loop/if/while/for), and compile-time stack type checking.

const T_I32 = 0x7f;
const T_I64 = 0x7e;
const T_F64 = 0x7c;
const T_V128 = 0x7b;
const T_VOID = 0x40;

function lebU(val) {
  const out = [];
  let v = val >>> 0;
  do {
    let b = v & 0x7f;
    v >>>= 7;
    if (v !== 0) b |= 0x80;
    out.push(b);
  } while (v !== 0);
  return out;
}

function lebS32(val) {
  const out = [];
  let v = val | 0;
  while (true) {
    const b = v & 0x7f;
    v >>= 7;
    if ((v === 0 && (b & 0x40) === 0) || (v === -1 && (b & 0x40) !== 0)) {
      out.push(b);
      break;
    }
    out.push(b | 0x80);
  }
  return out;
}

function lebS64(val) {
  let v = typeof val === 'bigint' ? val : BigInt(val);
  const out = [];
  while (true) {
    const b = Number(v & 0x7fn);
    v >>= 7n;
    if ((v === 0n && (b & 0x40) === 0) || (v === -1n && (b & 0x40) !== 0)) {
      out.push(b);
      break;
    }
    out.push(b | 0x80);
  }
  return out;
}

function f64Bytes(val) {
  const buf = new ArrayBuffer(8);
  new DataView(buf).setFloat64(0, val, true);
  return Array.from(new Uint8Array(buf));
}

function strBytes(s) {
  const arr = [];
  for (let i = 0; i < s.length; i += 1) arr.push(s.charCodeAt(i));
  return [...lebU(arr.length), ...arr];
}

function section(id, payload) {
  return [id, ...lebU(payload.length), ...payload];
}

class WasmModuleBuilder {
  constructor(memPages = 80) {
    this.memPages = memPages;
    this.globals = []; // { name, type, mutable, init }
    this.globalMap = new Map();
    this.imports = [];
    this.funcs = []; // { name, params: [[name, type]], locals: [[name, type]], retType, bodyFn, exported, inline }
    this.funcMap = new Map();
    this.startFuncName = null;
    this.dataSegments = []; // { offset, bytes }
  }

  addGlobal(name, type, mutable, init = 0) {
    if (this.globalMap.has(name)) throw new Error(`Duplicate global ${name}`);
    const idx = this.globals.length;
    this.globals.push({ name, type, mutable, init });
    this.globalMap.set(name, { idx, type, mutable });
  }

  addImport(name, module, field, params, retType) {
    if (this.funcs.length || this.funcMap.has(name)) throw Error('Imports must precede functions');
    const f = {name, module, field, params, retType, idx: this.imports.length, inline:false};
    this.imports.push(f); this.funcMap.set(name,f);
  }

  addFunc(name, params, retType, locals, bodyFn, exported = false, opts = null) {
    if (this.funcMap.has(name)) throw new Error(`Duplicate func ${name}`);
    const idx = this.imports.length + this.funcs.length;
    const inline = !!(opts && opts.inline);
    const f = { name, idx, params, locals, retType, bodyFn, exported, inline, _cachedAst: null };
    this.funcs.push(f);
    this.funcMap.set(name, f);
  }

  setStart(name) {
    this.startFuncName = name;
  }

  addDataSegment(offset, bytes) {
    this.dataSegments.push({ offset: offset | 0, bytes: Uint8Array.from(bytes) });
  }

  build() {
    // Build type signatures (deduplicated)
    const types = [];
    const typeKeyMap = new Map();
    for (const f of [...this.imports,...this.funcs]) {
      const pTypes = f.params.map(p => p[1]);
      const rTypes = f.retType === T_VOID ? [] : [f.retType];
      const key = `${pTypes.join(',')}=>${rTypes.join(',')}`;
      if (!typeKeyMap.has(key)) {
        typeKeyMap.set(key, types.length);
        types.push({ pTypes, rTypes });
      }
      f.typeIdx = typeKeyMap.get(key);
    }

    const typePayload = [...lebU(types.length)];
    for (const t of types) {
      typePayload.push(0x60, ...lebU(t.pTypes.length), ...t.pTypes, ...lebU(t.rTypes.length), ...t.rTypes);
    }

    const importPayload = [...lebU(this.imports.length), ...this.imports.flatMap(f => [...strBytes(f.module),...strBytes(f.field),0,...lebU(f.typeIdx)])];
    const funcPayload = [...lebU(this.funcs.length), ...this.funcs.flatMap(f => lebU(f.typeIdx))];
    const memPayload = [1, 0x00, ...lebU(this.memPages)];

    const globalPayload = [...lebU(this.globals.length)];
    for (const g of this.globals) {
      globalPayload.push(g.type, g.mutable ? 1 : 0);
      if (g.type === T_I32) globalPayload.push(0x41, ...lebS32(g.init), 0x0b);
      else if (g.type === T_I64) globalPayload.push(0x42, ...lebS64(g.init), 0x0b);
      else globalPayload.push(0x44, ...f64Bytes(g.init), 0x0b);
    }

    const exports = [{ name: 'memory', kind: 2, idx: 0 }];
    for (const f of this.funcs) {
      if (f.exported) exports.push({ name: f.name, kind: 0, idx: f.idx });
    }
    const exportPayload = [...lebU(exports.length)];
    for (const e of exports) {
      exportPayload.push(...strBytes(e.name), e.kind, ...lebU(e.idx));
    }

    let startSec = [];
    if (this.startFuncName) {
      const sf = this.funcMap.get(this.startFuncName);
      if (!sf) throw new Error(`Unknown start func ${this.startFuncName}`);
      if (sf.params.length !== 0 || sf.retType !== T_VOID) {
        throw new Error(`Start func ${this.startFuncName} must have signature ()=>void`);
      }
      startSec = section(8, lebU(sf.idx));
    }

    const codePayload = [...lebU(this.funcs.length)];
    for (const f of this.funcs) {
      const bodyBytes = this._compileFunc(f);
      codePayload.push(...lebU(bodyBytes.length), ...bodyBytes);
    }

    let dataSec = [];
    if (this.dataSegments.length > 0) {
      const dataPayload = [...lebU(this.dataSegments.length)];
      for (const seg of this.dataSegments) {
        dataPayload.push(0x00, 0x41, ...lebS32(seg.offset), 0x0b, ...lebU(seg.bytes.length));
        for (let i = 0; i < seg.bytes.length; i += 1) dataPayload.push(seg.bytes[i]);
      }
      dataSec = section(11, dataPayload);
    }

    const bytes = new Uint8Array([
      0x00, 0x61, 0x73, 0x6d,
      0x01, 0x00, 0x00, 0x00,
      ...section(1, typePayload),
      ...(this.imports.length ? section(2, importPayload) : []),
      ...section(3, funcPayload),
      ...section(5, memPayload),
      ...section(6, globalPayload),
      ...section(7, exportPayload),
      ...startSec,
      ...section(10, codePayload),
      ...dataSec
    ]);

    if (!WebAssembly.validate(bytes)) { new WebAssembly.Module(bytes);
      throw new Error('Generated WASM failed WebAssembly.validate');
    }
    return bytes;
  }

  _compileFunc(f) {
    const extraLocals = [];
    let inlineCounter = 0;
    let tmpCounter = 0;
    const allocTmp = (prefix, type) => {
      const name = `__opt_${prefix}_${tmpCounter++}`;
      extraLocals.push([name, type]);
      return name;
    };

    const getRawBody = (fn) => {
      if (!fn._cachedAst) fn._cachedAst = fn.bodyFn();
      return fn._cachedAst;
    };

    const cloneAndAlphaRename = (node, localRename, constRename, labelRename, retLabel, retVar, retType) => {
      if (!node || typeof node !== 'object') return node;
      switch (node.op) {
        case 'nop':
        case 'i32':
        case 'i64':
        case 'f64':
          return node;
        case 'get':
          if (constRename && constRename.has(node.name)) return constRename.get(node.name);
          return { op: 'get', name: localRename.get(node.name) || node.name };
        case 'set':
          return { op: 'set', name: localRename.get(node.name) || node.name, val: cloneAndAlphaRename(node.val, localRename, constRename, labelRename, retLabel, retVar, retType) };
        case 'tee':
          return { op: 'tee', name: localRename.get(node.name) || node.name, val: cloneAndAlphaRename(node.val, localRename, constRename, labelRename, retLabel, retVar, retType) };
        case 'gget':
          return node;
        case 'gset':
          return { op: 'gset', name: node.name, val: cloneAndAlphaRename(node.val, localRename, constRename, labelRename, retLabel, retVar, retType) };
        case 'drop':
          return { op: 'drop', val: cloneAndAlphaRename(node.val, localRename, constRename, labelRename, retLabel, retVar, retType) };
        case 'seq':
          return { op: 'seq', stmts: node.stmts.map(s => cloneAndAlphaRename(s, localRename, constRename, labelRename, retLabel, retVar, retType)) };
        case 'load':
          return { ...node, addr: cloneAndAlphaRename(node.addr, localRename, constRename, labelRename, retLabel, retVar, retType) };
        case 'store':
          return {
            ...node,
            addr: cloneAndAlphaRename(node.addr, localRename, constRename, labelRename, retLabel, retVar, retType),
            val: cloneAndAlphaRename(node.val, localRename, constRename, labelRename, retLabel, retVar, retType)
          };
        case 'memoryFill':
          return {
            op: 'memoryFill',
            addr: cloneAndAlphaRename(node.addr, localRename, constRename, labelRename, retLabel, retVar, retType),
            size: cloneAndAlphaRename(node.size, localRename, constRename, labelRename, retLabel, retVar, retType)
          };
        case 'simd':
          return {
            ...node,
            args: node.args.map(([o, t]) => [cloneAndAlphaRename(o, localRename, constRename, labelRename, retLabel, retVar, retType), t])
          };
        case 'unop':
          return { ...node, a: cloneAndAlphaRename(node.a, localRename, constRename, labelRename, retLabel, retVar, retType) };
        case 'binop':
          return {
            ...node,
            a: cloneAndAlphaRename(node.a, localRename, constRename, labelRename, retLabel, retVar, retType),
            b: cloneAndAlphaRename(node.b, localRename, constRename, labelRename, retLabel, retVar, retType)
          };
        case 'select':
          return {
            op: 'select',
            a: cloneAndAlphaRename(node.a, localRename, constRename, labelRename, retLabel, retVar, retType),
            b: cloneAndAlphaRename(node.b, localRename, constRename, labelRename, retLabel, retVar, retType),
            cond: cloneAndAlphaRename(node.cond, localRename, constRename, labelRename, retLabel, retVar, retType)
          };
        case 'if':
          return {
            op: 'if',
            label: node.label ? labelRename(node.label) : null,
            cond: cloneAndAlphaRename(node.cond, localRename, constRename, labelRename, retLabel, retVar, retType),
            then: cloneAndAlphaRename(node.then, localRename, constRename, labelRename, retLabel, retVar, retType),
            else: node.else ? cloneAndAlphaRename(node.else, localRename, constRename, labelRename, retLabel, retVar, retType) : null,
            resType: node.resType
          };
        case 'block':
          return {
            op: 'block',
            label: node.label ? labelRename(node.label) : null,
            body: cloneAndAlphaRename(node.body, localRename, constRename, labelRename, retLabel, retVar, retType),
            resType: node.resType
          };
        case 'loop':
          return {
            op: 'loop',
            label: node.label ? labelRename(node.label) : null,
            body: cloneAndAlphaRename(node.body, localRename, constRename, labelRename, retLabel, retVar, retType),
            resType: node.resType
          };
        case 'br':
          return node.label ? { op: 'br', label: labelRename(node.label) } : node;
        case 'br_if':
          return {
            op: 'br_if',
            label: node.label ? labelRename(node.label) : undefined,
            depth: node.depth,
            cond: cloneAndAlphaRename(node.cond, localRename, constRename, labelRename, retLabel, retVar, retType)
          };
        case 'return': {
          if (retType !== T_VOID) {
            return dsl.seq(
              dsl.set(retVar, cloneAndAlphaRename(node.val, localRename, constRename, labelRename, retLabel, retVar, retType)),
              dsl.brL(retLabel)
            );
          }
          if (node.val) {
            return dsl.seq(
              dsl.drop(cloneAndAlphaRename(node.val, localRename, constRename, labelRename, retLabel, retVar, retType)),
              dsl.brL(retLabel)
            );
          }
          return dsl.brL(retLabel);
        }
        case 'call':
          return {
            op: 'call',
            name: node.name,
            args: node.args.map(a => cloneAndAlphaRename(a, localRename, constRename, labelRename, retLabel, retVar, retType))
          };
        default:
          return node;
      }
    };

    const collectMutatedLocals = (node, out) => {
      if (!node || typeof node !== 'object') return;
      switch (node.op) {
        case 'set':
        case 'tee':
          out.add(node.name);
          collectMutatedLocals(node.val, out);
          break;
        case 'gset':
        case 'drop':
          collectMutatedLocals(node.val, out);
          break;
        case 'seq':
          for (const s of node.stmts) collectMutatedLocals(s, out);
          break;
        case 'load': collectMutatedLocals(node.addr, out); break;
        case 'store': collectMutatedLocals(node.addr, out); collectMutatedLocals(node.val, out); break;
        case 'memoryFill': collectMutatedLocals(node.addr, out); collectMutatedLocals(node.size, out); break;
        case 'simd': node.args.forEach(([o]) => collectMutatedLocals(o, out)); break;
        case 'unop': collectMutatedLocals(node.a, out); break;
        case 'binop': collectMutatedLocals(node.a, out); collectMutatedLocals(node.b, out); break;
        case 'select': collectMutatedLocals(node.a, out); collectMutatedLocals(node.b, out); collectMutatedLocals(node.cond, out); break;
        case 'if': collectMutatedLocals(node.cond, out); collectMutatedLocals(node.then, out); if (node.else) collectMutatedLocals(node.else, out); break;
        case 'block':
        case 'loop': collectMutatedLocals(node.body, out); break;
        case 'br_if': collectMutatedLocals(node.cond, out); break;
        case 'return': if (node.val) collectMutatedLocals(node.val, out); break;
        case 'call': node.args.forEach(a => collectMutatedLocals(a, out)); break;
      }
    };

    const hasReturnOp = (node) => {
      if (!node || typeof node !== 'object') return false;
      switch (node.op) {
        case 'return': return true;
        case 'seq': return node.stmts.some(hasReturnOp);
        case 'if': return hasReturnOp(node.cond) || hasReturnOp(node.then) || (node.else && hasReturnOp(node.else));
        case 'block':
        case 'loop': return hasReturnOp(node.body);
        case 'drop':
        case 'set':
        case 'tee':
        case 'gset': return hasReturnOp(node.val);
        case 'unop': return hasReturnOp(node.a);
        case 'binop': return hasReturnOp(node.a) || hasReturnOp(node.b);
        case 'load': return hasReturnOp(node.addr);
        case 'store': return hasReturnOp(node.addr) || hasReturnOp(node.val);
        case 'select': return hasReturnOp(node.a) || hasReturnOp(node.b) || hasReturnOp(node.cond);
        case 'br_if': return hasReturnOp(node.cond);
        case 'call': return node.args.some(hasReturnOp);
        case 'simd': return node.args.some(([o]) => hasReturnOp(o));
        default: return false;
      }
    };

    const assignTail = (node, retVar) => {
      if (node.op === 'seq') {
        if (node.stmts.length === 0) return node;
        const last = node.stmts[node.stmts.length - 1];
        return { op: 'seq', stmts: [...node.stmts.slice(0, -1), assignTail(last, retVar)] };
      }
      if (node.op === 'if' && (!node.resType || node.resType === T_VOID)) {
        return {
          ...node,
          then: assignTail(node.then, retVar),
          else: node.else ? assignTail(node.else, retVar) : null
        };
      }
      // If branch ends in a rewritten return (seq(..., brL)) or br, leave as void tail
      if (node.op === 'br') return node;
      if (node.op === 'block' && (!node.resType || node.resType === T_VOID)) return node;
      if (node.op === 'loop' && (!node.resType || node.resType === T_VOID)) return node;
      return dsl.set(retVar, node);
    };

    const inlineCalls = (node, stackSet) => {
      if (!node || typeof node !== 'object') return node;
      switch (node.op) {
        case 'seq': return { op: 'seq', stmts: node.stmts.map(s => inlineCalls(s, stackSet)) };
        case 'drop': return { op: 'drop', val: inlineCalls(node.val, stackSet) };
        case 'set': return { op: 'set', name: node.name, val: inlineCalls(node.val, stackSet) };
        case 'tee': return { op: 'tee', name: node.name, val: inlineCalls(node.val, stackSet) };
        case 'gset': return { op: 'gset', name: node.name, val: inlineCalls(node.val, stackSet) };
        case 'load': return { ...node, addr: inlineCalls(node.addr, stackSet) };
        case 'store': return { ...node, addr: inlineCalls(node.addr, stackSet), val: inlineCalls(node.val, stackSet) };
        case 'memoryFill': return { op: 'memoryFill', addr: inlineCalls(node.addr, stackSet), size: inlineCalls(node.size, stackSet) };
        case 'simd': return { ...node, args: node.args.map(([o, t]) => [inlineCalls(o, stackSet), t]) };
        case 'unop': return { ...node, a: inlineCalls(node.a, stackSet) };
        case 'binop': return { ...node, a: inlineCalls(node.a, stackSet), b: inlineCalls(node.b, stackSet) };
        case 'select': return { op: 'select', a: inlineCalls(node.a, stackSet), b: inlineCalls(node.b, stackSet), cond: inlineCalls(node.cond, stackSet) };
        case 'if': return {
          ...node,
          cond: inlineCalls(node.cond, stackSet),
          then: inlineCalls(node.then, stackSet),
          else: node.else ? inlineCalls(node.else, stackSet) : null
        };
        case 'block': return { ...node, body: inlineCalls(node.body, stackSet) };
        case 'loop': return { ...node, body: inlineCalls(node.body, stackSet) };
        case 'br_if': return { ...node, cond: inlineCalls(node.cond, stackSet) };
        case 'return': return node.val ? { op: 'return', val: inlineCalls(node.val, stackSet) } : node;
        case 'call': {
          const inlinedArgs = node.args.map(a => inlineCalls(a, stackSet));
          const callee = this.funcMap.get(node.name);
          if (!callee || !callee.inline || stackSet.has(callee.name) || stackSet.size >= 5) {
            return { op: 'call', name: node.name, args: inlinedArgs };
          }
          if (inlinedArgs.length !== callee.params.length) {
            return { op: 'call', name: node.name, args: inlinedArgs };
          }
          const id = inlineCounter++;
          const localRename = new Map();
          const constRename = new Map();
          const stmts = [];
          const rawCalleeBody = getRawBody(callee);
          if (!callee._mutatedLocals) {
            const mut = new Set();
            collectMutatedLocals(rawCalleeBody, mut);
            callee._mutatedLocals = mut;
          }
          const mutated = callee._mutatedLocals;
          for (let i = 0; i < callee.params.length; i += 1) {
            const [pName, pType] = callee.params[i];
            const arg = inlinedArgs[i];
            if (!mutated.has(pName)) {
              if (arg.op === 'get') {
                localRename.set(pName, arg.name);
                continue;
              }
              if (arg.op === 'i32' || arg.op === 'i64' || arg.op === 'f64') {
                constRename.set(pName, arg);
                continue;
              }
            }
            const mappedName = `__inl${id}_${pName}`;
            localRename.set(pName, mappedName);
            extraLocals.push([mappedName, pType]);
            stmts.push(dsl.set(mappedName, arg));
          }
          for (const [lName, lType] of callee.locals) {
            const mappedName = `__inl${id}_${lName}`;
            localRename.set(lName, mappedName);
            extraLocals.push([mappedName, lType]);
            const zero = lType === T_I32 ? dsl.i32(0) : (lType === T_I64 ? dsl.i64(0n) : (lType === dsl.T_F64 ? dsl.f64(0) : null));
            if (zero) stmts.push(dsl.set(mappedName, zero));
          }
          const calleeHasReturn = hasReturnOp(rawCalleeBody);
          const retLabel = `__inl${id}_RET`;
          const labelRename = (lbl) => `__inl${id}_L_${lbl}`;
          let retVar = null;
          if (calleeHasReturn && callee.retType !== T_VOID) {
            retVar = `__inl${id}_retVal`;
            extraLocals.push([retVar, callee.retType]);
          }
          const nextStack = new Set(stackSet);
          nextStack.add(callee.name);
          let expanded = cloneAndAlphaRename(rawCalleeBody, localRename, constRename, labelRename, retLabel, retVar, callee.retType);
          expanded = inlineCalls(expanded, nextStack);
          if (calleeHasReturn) {
            if (callee.retType !== T_VOID) {
              stmts.push(dsl.blockL(retLabel, assignTail(expanded, retVar), T_VOID));
              stmts.push(dsl.get(retVar));
            } else {
              stmts.push(dsl.blockL(retLabel, expanded, T_VOID));
            }
          } else {
            stmts.push(expanded);
          }
          return { op: 'seq', stmts };
        }
        default:
          return node;
      }
    };

    const rawAst = getRawBody(f);
    const inlinedAst = inlineCalls(rawAst, new Set([f.name]));
    const optAst = this._optimizeAst(this._optimizeAst(inlinedAst, allocTmp), allocTmp);

    const localMap = new Map();
    let idx = 0;
    for (const [name, type] of f.params) {
      if (localMap.has(name)) throw new Error(`${f.name}: dup param ${name}`);
      localMap.set(name, { idx: idx++, type });
    }
    const localGroups = [];
    for (const [name, type] of [...f.locals, ...extraLocals]) {
      if (localMap.has(name)) throw new Error(`${f.name}: dup local ${name}`);
      localMap.set(name, { idx: idx++, type });
      if (localGroups.length && localGroups[localGroups.length - 1].type === type) {
        localGroups[localGroups.length - 1].count += 1;
      } else {
        localGroups.push({ count: 1, type });
      }
    }

    const code = [];
    const controlStack = [];
    const expectType = (actual, expected, ctx) => {
      if (actual !== expected) {
        throw new Error(`${f.name} [${ctx}]: expected type 0x${expected.toString(16)}, got 0x${actual.toString(16)}`);
      }
    };
    const resolveDepth = (node) => {
      if (node.label) {
        for (let i = controlStack.length - 1; i >= 0; i -= 1) {
          if (controlStack[i].label === node.label) {
            return controlStack.length - 1 - i;
          }
        }
        throw new Error(`${f.name}: unknown branch label "${node.label}"`);
      }
      return node.depth;
    };

    const emitNode = (node) => {
      if (!node || typeof node !== 'object') {
        throw new Error(`${f.name}: invalid AST node: ${String(node)}`);
      }
      switch (node.op) {
        case 'seq': {
          let last = T_VOID;
          for (let i = 0; i < node.stmts.length; i += 1) {
            const t = emitNode(node.stmts[i]);
            if (i < node.stmts.length - 1) {
              if (t !== T_VOID) code.push(0x1a); // drop intermediate value
            } else {
              last = t;
            }
          }
          return last;
        }
        case 'nop':
          return T_VOID;
        case 'drop': {
          const t = emitNode(node.val);
          if (t !== T_VOID) code.push(0x1a);
          return T_VOID;
        }
        case 'i32':
          code.push(0x41, ...lebS32(node.val));
          return T_I32;
        case 'i64':
          code.push(0x42, ...lebS64(node.val));
          return T_I64;
        case 'f64':
          code.push(0x44, ...f64Bytes(node.val));
          return T_F64;
        case 'get': {
          const l = localMap.get(node.name);
          if (!l) throw new Error(`${f.name}: unknown local ${node.name}`);
          code.push(0x20, ...lebU(l.idx));
          return l.type;
        }
        case 'set': {
          const l = localMap.get(node.name);
          if (!l) throw new Error(`${f.name}: unknown local ${node.name}`);
          expectType(emitNode(node.val), l.type, `set ${node.name}`);
          code.push(0x21, ...lebU(l.idx));
          return T_VOID;
        }
        case 'tee': {
          const l = localMap.get(node.name);
          if (!l) throw new Error(`${f.name}: unknown local ${node.name}`);
          expectType(emitNode(node.val), l.type, `tee ${node.name}`);
          code.push(0x22, ...lebU(l.idx));
          return l.type;
        }
        case 'gget': {
          const g = this.globalMap.get(node.name);
          if (!g) throw new Error(`${f.name}: unknown global ${node.name}`);
          code.push(0x23, ...lebU(g.idx));
          return g.type;
        }
        case 'gset': {
          const g = this.globalMap.get(node.name);
          if (!g) throw new Error(`${f.name}: unknown global ${node.name}`);
          expectType(emitNode(node.val), g.type, `gset ${node.name}`);
          code.push(0x24, ...lebU(g.idx));
          return T_VOID;
        }
        case 'load': {
          expectType(emitNode(node.addr), T_I32, `load ${node.kind}`);
          code.push(node.opcode, node.align, ...lebU(node.offset || 0));
          return node.retType;
        }
        case 'store': {
          expectType(emitNode(node.addr), T_I32, `store addr ${node.kind}`);
          expectType(emitNode(node.val), node.valType, `store val ${node.kind}`);
          code.push(node.opcode, node.align, ...lebU(node.offset || 0));
          return T_VOID;
        }
        case 'memoryFill': {
          expectType(emitNode(node.addr), T_I32, 'memory.fill address');
          code.push(0x41, 0); // Zero byte.
          expectType(emitNode(node.size), T_I32, 'memory.fill size');
          code.push(0xfc, 11, 0);
          return T_VOID;
        }
        case 'simd': {
          node.args.forEach(([operand, type]) => expectType(emitNode(operand), type, node.kind));
          code.push(0xfd, ...lebU(node.opcode), ...node.immediates);
          return node.retType;
        }
        case 'unop': {
          expectType(emitNode(node.a), node.argType, node.kind);
          code.push(node.opcode);
          return node.retType;
        }
        case 'binop': {
          expectType(emitNode(node.a), node.argType, `${node.kind} a`);
          expectType(emitNode(node.b), node.argType, `${node.kind} b`);
          code.push(node.opcode);
          return node.retType;
        }
        case 'select': {
          const ta = emitNode(node.a);
          const tb = emitNode(node.b);
          expectType(tb, ta, 'select b');
          expectType(emitNode(node.cond), T_I32, 'select cond');
          code.push(0x1b);
          return ta;
        }
        case 'if': {
          expectType(emitNode(node.cond), T_I32, 'if cond');
          const resType = node.resType || T_VOID;
          code.push(0x04, resType);
          controlStack.push({ label: node.label || null });
          const tt = emitNode(node.then);
          if (resType !== T_VOID) expectType(tt, resType, 'if then');
          else if (tt !== T_VOID) code.push(0x1a);
          if (node.else) {
            code.push(0x05);
            const et = emitNode(node.else);
            if (resType !== T_VOID) expectType(et, resType, 'if else');
            else if (et !== T_VOID) code.push(0x1a);
          } else if (resType !== T_VOID) {
            throw new Error(`${f.name}: value-returning if must have else branch`);
          }
          controlStack.pop();
          code.push(0x0b);
          return resType;
        }
        case 'block': {
          const resType = node.resType || T_VOID;
          code.push(0x02, resType);
          controlStack.push({ label: node.label || null });
          const bt = emitNode(node.body);
          if (resType !== T_VOID) expectType(bt, resType, 'block');
          else if (bt !== T_VOID) code.push(0x1a);
          controlStack.pop();
          code.push(0x0b);
          return resType;
        }
        case 'loop': {
          const resType = node.resType || T_VOID;
          code.push(0x03, resType);
          controlStack.push({ label: node.label || null });
          const lt = emitNode(node.body);
          if (resType !== T_VOID) expectType(lt, resType, 'loop');
          else if (lt !== T_VOID) code.push(0x1a);
          controlStack.pop();
          code.push(0x0b);
          return resType;
        }
        case 'br':
          code.push(0x0c, ...lebU(resolveDepth(node)));
          return T_VOID;
        case 'br_if':
          expectType(emitNode(node.cond), T_I32, 'br_if');
          code.push(0x0d, ...lebU(resolveDepth(node)));
          return T_VOID;
        case 'return':
          if (f.retType !== T_VOID) {
            expectType(emitNode(node.val), f.retType, 'return');
          } else if (node.val) {
            const rt = emitNode(node.val);
            if (rt !== T_VOID) code.push(0x1a);
          }
          code.push(0x0f);
          return T_VOID;
        case 'call': {
          const callee = this.funcMap.get(node.name);
          if (!callee) throw new Error(`${f.name}: unknown call target ${node.name}`);
          if (node.args.length !== callee.params.length) {
            throw new Error(`${f.name}: call ${node.name} expected ${callee.params.length} args, got ${node.args.length}`);
          }
          for (let i = 0; i < callee.params.length; i += 1) {
            expectType(emitNode(node.args[i]), callee.params[i][1], `call ${node.name} arg ${i}`);
          }
          code.push(0x10, ...lebU(callee.idx));
          return callee.retType;
        }
        default:
          throw new Error(`${f.name}: unhandled op ${node.op}`);
      }
    };

    const outType = emitNode(optAst);
    if (f.retType !== T_VOID && outType !== f.retType && outType !== T_VOID) {
      expectType(outType, f.retType, 'func body');
    } else if (f.retType === T_VOID && outType !== T_VOID) {
      code.push(0x1a);
    }
    code.push(0x0b);

    const header = [...lebU(localGroups.length)];
    for (const g of localGroups) header.push(...lebU(g.count), g.type);
    return [...header, ...code];
  }

  _optimizeAst(root, allocTmp) {
    const isI32 = (n) => n && n.op === 'i32';
    const isI64 = (n) => n && n.op === 'i64';
    const isPure = (n) => {
      if (!n || typeof n !== 'object') return false;
      switch (n.op) {
        case 'nop':
        case 'i32':
        case 'i64':
        case 'f64':
        case 'get':
          return true;
        case 'unop':
          return n.kind !== 'i32.trunc_f64_s' && isPure(n.a);
        case 'binop':
          return n.kind !== 'i32.div_s' && n.kind !== 'i32.rem_s' && isPure(n.a) && isPure(n.b);
        case 'select':
          return isPure(n.a) && isPure(n.b) && isPure(n.cond);
        default:
          return false;
      }
    };

    const u32Bound = (n) => {
      if (!n || typeof n !== 'object') return 0xFFFFFFFF;
      switch (n.op) {
        case 'i32': return n.val >= 0 ? n.val : 0xFFFFFFFF;
        case 'unop':
          if (n.kind === 'i32.eqz' || n.kind === 'i64.eqz') return 1;
          if (n.kind === 'i32.clz' || n.kind === 'i32.ctz' || n.kind === 'i32.popcnt') return 32;
          if (n.kind === 'i32.wrap_i64' && n.a && n.a.op === 'unop') {
            if (n.a.kind === 'i64.clz' || n.a.kind === 'i64.ctz' || n.a.kind === 'i64.popcnt') return 64;
          }
          return 0xFFFFFFFF;
        case 'load':
          if (n.kind === 'i32.load8_u') return 255;
          if (n.kind === 'i32.load16_u') return 65535;
          return 0xFFFFFFFF;
        case 'binop': {
          if (n.kind === 'i32.eq' || n.kind === 'i32.ne' || n.kind === 'i32.lt_s' || n.kind === 'i32.lt_u' ||
              n.kind === 'i32.gt_s' || n.kind === 'i32.gt_u' || n.kind === 'i32.le_s' || n.kind === 'i32.le_u' ||
              n.kind === 'i32.ge_s' || n.kind === 'i32.ge_u' || n.kind === 'i64.eq' || n.kind === 'i64.ne') {
            return 1;
          }
          if (n.kind === 'i32.and') {
            const ba = u32Bound(n.a);
            const bb = u32Bound(n.b);
            return ba < bb ? ba : bb;
          }
          if (n.kind === 'i32.or' || n.kind === 'i32.xor') {
            const ba = u32Bound(n.a);
            const bb = u32Bound(n.b);
            if (ba <= 0x7FFFFFFF && bb <= 0x7FFFFFFF) {
              const m = ba | bb;
              const bits = 32 - Math.clz32(m || 1);
              return bits < 31 ? ((1 << bits) - 1) : 0x7FFFFFFF;
            }
            return 0xFFFFFFFF;
          }
          if (n.kind === 'i32.shr_u' && isI32(n.b)) {
            const s = n.b.val & 31;
            if (s >= 1) return 0xFFFFFFFF >>> s;
            return u32Bound(n.a);
          }
          if (n.kind === 'i32.shl' && isI32(n.b)) {
            const s = n.b.val & 31;
            const ba = u32Bound(n.a);
            if (ba <= (0x7FFFFFFF >>> s)) return ba << s;
            return 0xFFFFFFFF;
          }
          if (n.kind === 'i32.mul' && isI32(n.b) && n.b.val >= 0) {
            const ba = u32Bound(n.a);
            if (n.b.val === 0) return 0;
            if (ba <= Math.floor(0x7FFFFFFF / n.b.val)) return ba * n.b.val;
            return 0xFFFFFFFF;
          }
          if (n.kind === 'i32.add') {
            const ba = u32Bound(n.a);
            const bb = u32Bound(n.b);
            if (ba + bb <= 0x7FFFFFFF) return ba + bb;
            return 0xFFFFFFFF;
          }
          return 0xFFFFFFFF;
        }
        case 'if':
          if (n.resType === T_I32 && n.else) {
            const bt = u32Bound(n.then);
            const be = u32Bound(n.else);
            return bt > be ? bt : be;
          }
          return 0xFFFFFFFF;
        case 'select': {
          const ba = u32Bound(n.a);
          const bb = u32Bound(n.b);
          return ba > bb ? ba : bb;
        }
        default:
          return 0xFFFFFFFF;
      }
    };

    const bigPopcnt64 = (v) => {
      let x = BigInt.asUintN(64, v);
      let c = 0n;
      while (x !== 0n) { x &= x - 1n; c += 1n; }
      return c;
    };
    const bigCtz64 = (v) => {
      let x = BigInt.asUintN(64, v);
      if (x === 0n) return 64n;
      let c = 0n;
      while ((x & 1n) === 0n) { x >>= 1n; c += 1n; }
      return c;
    };
    const bigClz64 = (v) => {
      let x = BigInt.asUintN(64, v);
      if (x === 0n) return 64n;
      let c = 0n;
      let mask = 1n << 63n;
      while ((x & mask) === 0n) { mask >>= 1n; c += 1n; }
      return c;
    };
    const i32Popcnt = (v) => {
      let x = v >>> 0;
      x -= (x >>> 1) & 0x55555555;
      x = (x & 0x33333333) + ((x >>> 2) & 0x33333333);
      return (((x + (x >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
    };
    const i32Ctz = (v) => (v === 0 ? 32 : 31 - Math.clz32(v & -v));

    const foldUnop = (node) => {
      const a = node.a;
      if (isI32(a)) {
        const v = a.val | 0;
        switch (node.kind) {
          case 'i32.eqz': return dsl.i32(v === 0 ? 1 : 0);
          case 'i32.clz': return dsl.i32(Math.clz32(v));
          case 'i32.ctz': return dsl.i32(i32Ctz(v));
          case 'i32.popcnt': return dsl.i32(i32Popcnt(v));
          case 'i64.extend_i32_s': return dsl.i64(BigInt(v));
          case 'i64.extend_i32_u': return dsl.i64(BigInt(v >>> 0));
          default: return node;
        }
      }
      if (isI64(a)) {
        const v = BigInt.asIntN(64, BigInt(a.val));
        const u = BigInt.asUintN(64, v);
        switch (node.kind) {
          case 'i64.eqz': return dsl.i32(u === 0n ? 1 : 0);
          case 'i64.clz': return dsl.i64(bigClz64(u));
          case 'i64.ctz': return dsl.i64(bigCtz64(u));
          case 'i64.popcnt': return dsl.i64(bigPopcnt64(u));
          case 'i32.wrap_i64': return dsl.i32(Number(BigInt.asIntN(32, u)));
          default: return node;
        }
      }
      // eqz(cmp) inversion
      if (node.kind === 'i32.eqz' && a.op === 'binop') {
        const inv = {
          'i32.eq': ['i32.ne', 0x47], 'i32.ne': ['i32.eq', 0x46],
          'i32.lt_s': ['i32.ge_s', 0x4e], 'i32.ge_s': ['i32.lt_s', 0x48],
          'i32.gt_s': ['i32.le_s', 0x4c], 'i32.le_s': ['i32.gt_s', 0x4a],
          'i32.lt_u': ['i32.ge_u', 0x4f], 'i32.ge_u': ['i32.lt_u', 0x49],
          'i32.gt_u': ['i32.le_u', 0x4d], 'i32.le_u': ['i32.gt_u', 0x4b],
          'i64.eq': ['i64.ne', 0x52], 'i64.ne': ['i64.eq', 0x51]
        }[a.kind];
        if (inv) return { ...a, kind: inv[0], opcode: inv[1] };
      }
      if (node.kind === 'i32.eqz' && a.op === 'unop' && a.kind === 'i32.eqz') {
        // eqz(eqz(x)) -> ne(x, 0) when non-bool; leave eqz(eqz(x)) only if needed, or if a.a is boolean -> a.a!
        if (u32Bound(a.a) <= 1) return a.a;
      }
      return node;
    };

    const foldBinop = (node) => {
      let { a, b, kind } = node;
      // Canonicalize commutative constants on RHS
      if (isI32(a) && !isI32(b) && (
        kind === 'i32.add' || kind === 'i32.mul' || kind === 'i32.and' ||
        kind === 'i32.or' || kind === 'i32.xor' || kind === 'i32.eq' || kind === 'i32.ne'
      )) {
        const tmp = a; a = b; b = tmp;
        node = { ...node, a, b };
      }
      if (isI64(a) && !isI64(b) && (
        kind === 'i64.add' || kind === 'i64.mul' || kind === 'i64.and' ||
        kind === 'i64.or' || kind === 'i64.xor' || kind === 'i64.eq' || kind === 'i64.ne'
      )) {
        const tmp = a; a = b; b = tmp;
        node = { ...node, a, b };
      }

      if (isI32(a) && isI32(b)) {
        const x = a.val | 0;
        const y = b.val | 0;
        switch (kind) {
          case 'i32.eq': return dsl.i32(x === y ? 1 : 0);
          case 'i32.ne': return dsl.i32(x !== y ? 1 : 0);
          case 'i32.lt_s': return dsl.i32(x < y ? 1 : 0);
          case 'i32.lt_u': return dsl.i32((x >>> 0) < (y >>> 0) ? 1 : 0);
          case 'i32.gt_s': return dsl.i32(x > y ? 1 : 0);
          case 'i32.gt_u': return dsl.i32((x >>> 0) > (y >>> 0) ? 1 : 0);
          case 'i32.le_s': return dsl.i32(x <= y ? 1 : 0);
          case 'i32.le_u': return dsl.i32((x >>> 0) <= (y >>> 0) ? 1 : 0);
          case 'i32.ge_s': return dsl.i32(x >= y ? 1 : 0);
          case 'i32.ge_u': return dsl.i32((x >>> 0) >= (y >>> 0) ? 1 : 0);
          case 'i32.add': return dsl.i32((x + y) | 0);
          case 'i32.sub': return dsl.i32((x - y) | 0);
          case 'i32.mul': return dsl.i32(Math.imul(x, y));
          case 'i32.and': return dsl.i32(x & y);
          case 'i32.or': return dsl.i32(x | y);
          case 'i32.xor': return dsl.i32(x ^ y);
          case 'i32.shl': return dsl.i32(x << (y & 31));
          case 'i32.shr_s': return dsl.i32(x >> (y & 31));
          case 'i32.shr_u': return dsl.i32(x >>> (y & 31));
          case 'i32.div_s':
            if (y !== 0 && !(x === -2147483648 && y === -1)) return dsl.i32((x / y) | 0);
            break;
          case 'i32.rem_s':
            if (y !== 0 && !(x === -2147483648 && y === -1)) return dsl.i32((x % y) | 0);
            break;
        }
      }

      if (isI64(a) && isI64(b)) {
        const xs = BigInt.asIntN(64, BigInt(a.val));
        const ys = BigInt.asIntN(64, BigInt(b.val));
        const xu = BigInt.asUintN(64, xs);
        const yu = BigInt.asUintN(64, ys);
        const sh = BigInt(Number(yu & 63n));
        switch (kind) {
          case 'i64.eq': return dsl.i32(xu === yu ? 1 : 0);
          case 'i64.ne': return dsl.i32(xu !== yu ? 1 : 0);
          case 'i64.add': return dsl.i64(BigInt.asIntN(64, xs + ys));
          case 'i64.sub': return dsl.i64(BigInt.asIntN(64, xs - ys));
          case 'i64.mul': return dsl.i64(BigInt.asIntN(64, xs * ys));
          case 'i64.and': return dsl.i64(BigInt.asIntN(64, xu & yu));
          case 'i64.or': return dsl.i64(BigInt.asIntN(64, xu | yu));
          case 'i64.xor': return dsl.i64(BigInt.asIntN(64, xu ^ yu));
          case 'i64.shl': return dsl.i64(BigInt.asIntN(64, xu << sh));
          case 'i64.shr_u': return dsl.i64(BigInt.asIntN(64, xu >> sh));
          case 'i64.shr_s': return dsl.i64(BigInt.asIntN(64, xs >> sh));
        }
      }

      // i32 algebraic identities & strength reduction
      if (node.argType === T_I32 && isI32(b)) {
        const c = b.val | 0;
        switch (kind) {
          case 'i32.add':
            if (c === 0) return a;
            if (a.op === 'binop' && a.kind === 'i32.add' && isI32(a.b)) {
              const sum = (a.b.val + c) | 0;
              return sum === 0 ? a.a : dsl.add(a.a, dsl.i32(sum));
            }
            if (a.op === 'binop' && a.kind === 'i32.shl' && isI32(a.b) &&
                a.a.op === 'binop' && a.a.kind === 'i32.add' && isI32(a.a.b)) {
              const k = a.b.val & 31;
              const shifted = (a.a.b.val << k) | 0;
              const sum = (c + shifted) | 0;
              const shNode = dsl.shl(a.a.a, dsl.i32(k));
              return sum === 0 ? shNode : dsl.add(shNode, dsl.i32(sum));
            }
            break;
          case 'i32.sub':
            return dsl.add(a, dsl.i32((-c) | 0));
          case 'i32.mul':
            if (c === 0) return isPure(a) ? dsl.i32(0) : dsl.seq(dsl.drop(a), dsl.i32(0));
            if (c === 1) return a;
            if (c === -1) return dsl.sub(dsl.i32(0), a);
            if (c > 0 && (c & (c - 1)) === 0) {
              return dsl.shl(a, dsl.i32(31 - Math.clz32(c)));
            }
            break;
          case 'i32.shl':
            if ((c & 31) === 0) return a;
            if (a.op === 'binop' && a.kind === 'i32.shl' && isI32(a.b)) {
              const s1 = a.b.val & 31;
              const s2 = c & 31;
              if (s1 + s2 < 32) return dsl.shl(a.a, dsl.i32(s1 + s2));
            }
            break;
          case 'i32.shr_s':
          case 'i32.shr_u':
            if ((c & 31) === 0) return a;
            break;
          case 'i32.and':
            if (c === -1) return a;
            if (c === 0) return isPure(a) ? dsl.i32(0) : dsl.seq(dsl.drop(a), dsl.i32(0));
            if (a.op === 'binop' && a.kind === 'i32.and' && isI32(a.b)) {
              return dsl.and(a.a, dsl.i32(a.b.val & c));
            }
            if (c > 0 && (c & (c + 1)) === 0 && u32Bound(a) <= c) return a;
            break;
          case 'i32.or':
            if (c === 0) return a;
            if (a.op === 'binop' && a.kind === 'i32.or' && isI32(a.b)) {
              return dsl.or(a.a, dsl.i32(a.b.val | c));
            }
            break;
          case 'i32.xor':
            if (c === 0) return a;
            if (a.op === 'binop' && a.kind === 'i32.xor' && isI32(a.b)) {
              return dsl.xor(a.a, dsl.i32(a.b.val ^ c));
            }
            break;
          case 'i32.eq':
            if (c === 0) return dsl.eqz(a);
            if (c === 1 && u32Bound(a) <= 1) return a;
            break;
          case 'i32.ne':
            if (c === 0 && u32Bound(a) <= 1) return a;
            break;
          case 'i32.div_s': {
            if (c === 1) return a;
            if (c >= 2) {
              const reusable = (a.op === 'get');
              let vNode = a;
              let prefix = null;
              if (!reusable) {
                const tmp = allocTmp('div', T_I32);
                prefix = dsl.set(tmp, a);
                vNode = dsl.get(tmp);
              }
              let rep;
              if ((c & (c - 1)) === 0) {
                const k = 31 - Math.clz32(c);
                rep = dsl.shr(dsl.add(vNode, dsl.shru(dsl.shr(vNode, dsl.i32(31)), dsl.i32(32 - k))), dsl.i32(k));
              } else {
                const k = Math.floor(Math.log2(c));
                const s = 32 + k;
                const mulC = ((1n << BigInt(s)) + BigInt(c) - 1n) / BigInt(c);
                if (mulC < 0x100000000n) {
                  rep = dsl.add(
                    dsl.wrap(dsl.i64_shr_s(dsl.i64_mul(dsl.ext_s(vNode), dsl.i64(mulC)), dsl.i64(BigInt(s)))),
                    dsl.shru(vNode, dsl.i32(31))
                  );
                }
              }
              if (rep) return prefix ? dsl.seq(prefix, rep) : rep;
            }
            break;
          }
        }
      }

      if (node.argType === T_I64 && isI64(b)) {
        const u = BigInt.asUintN(64, BigInt(b.val));
        if (kind === 'i64.add' || kind === 'i64.or' || kind === 'i64.xor') {
          if (u === 0n) return a;
        } else if (kind === 'i64.and') {
          if (u === 0n) return isPure(a) ? dsl.i64(0n) : dsl.seq(dsl.drop(a), dsl.i64(0n));
          if (u === 0xFFFFFFFFFFFFFFFFn) return a;
        } else if ((kind === 'i64.shl' || kind === 'i64.shr_u' || kind === 'i64.shr_s') && (u & 63n) === 0n) {
          return a;
        }
      }

      return node;
    };

    const tryFoldMemOffset = (addr, offset) => {
      if (isI32(addr) && addr.val >= 0 && offset + addr.val <= 0xFFFFFFFF) {
        return { addr: dsl.i32(0), offset: offset + addr.val };
      }
      if (addr.op === 'binop' && addr.kind === 'i32.add' && isI32(addr.b)) {
        const c = addr.b.val;
        if (c >= 0 && offset + c <= 0xFFFFFFFF && (addr.noWrap || (u32Bound(addr.a) + c) <= 0xFFFFFFFF)) {
          return { addr: addr.a, offset: offset + c };
        }
      }
      return { addr, offset };
    };

    const mentionsLocal = (n, xName) => {
      if (!n || typeof n !== 'object') return false;
      switch (n.op) {
        case 'get': return n.name === xName;
        case 'set':
        case 'tee': return n.name === xName || mentionsLocal(n.val, xName);
        case 'gset':
        case 'drop': return mentionsLocal(n.val, xName);
        case 'seq': return n.stmts.some(s => mentionsLocal(s, xName));
        case 'load': return mentionsLocal(n.addr, xName);
        case 'store': return mentionsLocal(n.addr, xName) || mentionsLocal(n.val, xName);
        case 'memoryFill': return mentionsLocal(n.addr, xName) || mentionsLocal(n.size, xName);
        case 'simd': return n.args.some(([o]) => mentionsLocal(o, xName));
        case 'unop': return mentionsLocal(n.a, xName);
        case 'binop': return mentionsLocal(n.a, xName) || mentionsLocal(n.b, xName);
        case 'select': return mentionsLocal(n.a, xName) || mentionsLocal(n.b, xName) || mentionsLocal(n.cond, xName);
        case 'if': return mentionsLocal(n.cond, xName) || mentionsLocal(n.then, xName) || (n.else && mentionsLocal(n.else, xName));
        case 'block':
        case 'loop': return mentionsLocal(n.body, xName);
        case 'br_if': return mentionsLocal(n.cond, xName);
        case 'return': return n.val ? mentionsLocal(n.val, xName) : false;
        case 'call': return n.args.some(a => mentionsLocal(a, xName));
        default: return false;
      }
    };

    // Safely convert `set(x, val); stmt(leftmost get(x))` -> `stmt(leftmost tee(x, val))`
    const tryPeepholeTee = (xName, valNode, nextStmt) => {
      const patchLeftmost = (n) => {
        if (!n || typeof n !== 'object') return null;
        if (n.op === 'get') {
          return n.name === xName ? dsl.tee(xName, valNode) : null;
        }
        switch (n.op) {
          case 'unop': {
            const p = patchLeftmost(n.a);
            return p ? { ...n, a: p } : null;
          }
          case 'binop': {
            const p = patchLeftmost(n.a);
            return p ? { ...n, a: p } : null;
          }
          case 'load': {
            const p = patchLeftmost(n.addr);
            return p ? { ...n, addr: p } : null;
          }
          case 'store': {
            const p = patchLeftmost(n.addr);
            return p ? { ...n, addr: p } : null;
          }
          case 'select': {
            const p = patchLeftmost(n.a);
            return p ? { ...n, a: p } : null;
          }
          case 'set':
          case 'tee':
          case 'gset':
          case 'drop': {
            const p = patchLeftmost(n.val);
            return p ? { ...n, val: p } : null;
          }
          case 'br_if':
          case 'if': {
            const p = patchLeftmost(n.cond);
            return p ? { ...n, cond: p } : null;
          }
          case 'return': {
            if (!n.val) return null;
            const p = patchLeftmost(n.val);
            return p ? { ...n, val: p } : null;
          }
          case 'call': {
            if (!n.args.length) return null;
            const p = patchLeftmost(n.args[0]);
            return p ? { ...n, args: [p, ...n.args.slice(1)] } : null;
          }
          default:
            return null;
        }
      };
      return patchLeftmost(nextStmt);
    };

    const opt = (node) => {
      if (!node || typeof node !== 'object') return node;
      switch (node.op) {
        case 'nop':
        case 'i32':
        case 'i64':
        case 'f64':
        case 'get':
        case 'gget':
        case 'br':
          return node;
        case 'drop': {
          const v = opt(node.val);
          return isPure(v) ? dsl.nop() : { op: 'drop', val: v };
        }
        case 'set':
          return { op: 'set', name: node.name, val: opt(node.val) };
        case 'tee':
          return { op: 'tee', name: node.name, val: opt(node.val) };
        case 'gset':
          return { op: 'gset', name: node.name, val: opt(node.val) };
        case 'unop':
          return foldUnop({ ...node, a: opt(node.a) });
        case 'binop':
          return foldBinop({ ...node, a: opt(node.a), b: opt(node.b) });
        case 'load': {
          const a = opt(node.addr);
          const folded = tryFoldMemOffset(a, node.offset || 0);
          return { ...node, addr: folded.addr, offset: folded.offset };
        }
        case 'store': {
          const a = opt(node.addr);
          const v = opt(node.val);
          const folded = tryFoldMemOffset(a, node.offset || 0);
          return { ...node, addr: folded.addr, val: v, offset: folded.offset };
        }
        case 'memoryFill':
          return { op: 'memoryFill', addr: opt(node.addr), size: opt(node.size) };
        case 'simd':
          return { ...node, args: node.args.map(([o, t]) => [opt(o), t]) };
        case 'select': {
          const a = opt(node.a);
          const b = opt(node.b);
          const cond = opt(node.cond);
          if (isI32(cond) && isPure(a) && isPure(b)) {
            return cond.val !== 0 ? a : b;
          }
          return { op: 'select', a, b, cond };
        }
        case 'if': {
          const cond = opt(node.cond);
          const t = opt(node.then);
          const e = node.else ? opt(node.else) : null;
          if (isI32(cond) && !node.label) {
            if (cond.val !== 0) return t;
            return e || dsl.nop();
          }
          return { ...node, cond, then: t, else: e };
        }
        case 'block':
          return { ...node, body: opt(node.body) };
        case 'loop':
          return { ...node, body: opt(node.body) };
        case 'br_if': {
          const cond = opt(node.cond);
          if (isI32(cond) && cond.val === 0) return dsl.nop();
          return { ...node, cond };
        }
        case 'return':
          return node.val ? { op: 'return', val: opt(node.val) } : node;
        case 'call':
          return { ...node, args: node.args.map(opt) };
        case 'seq': {
          const flat = [];
          for (let i = 0; i < node.stmts.length; i += 1) {
            const s = opt(node.stmts[i]);
            if (s.op === 'seq') {
              for (const inner of s.stmts) flat.push(inner);
            } else {
              flat.push(s);
            }
          }
          // Strip non-final nops and pure non-final expressions safely
          const cleaned = [];
          for (let i = 0; i < flat.length; i += 1) {
            const cur = flat[i];
            const isLast = i === flat.length - 1;
            if (!isLast && (cur.op === 'nop' || isPure(cur))) continue;
            cleaned.push(cur);
          }
          // Dead redundant set elimination (`set(x, pure); set(x, rhs)` where `rhs` doesn't mention `x`)
          for (let i = 0; i < cleaned.length - 1; i += 1) {
            const s1 = cleaned[i];
            const s2 = cleaned[i + 1];
            if (s1 && s1.op === 'set' && isPure(s1.val) && s2 && s2.op === 'set' && s2.name === s1.name && !mentionsLocal(s2.val, s1.name)) {
              cleaned[i] = dsl.nop();
            }
          }
          const cleaned2 = cleaned.filter((s, idx2) => !(idx2 < cleaned.length - 1 && s.op === 'nop'));
          // Peephole set -> tee
          for (let i = 0; i < cleaned2.length - 1; i += 1) {
            const s1 = cleaned2[i];
            const s2 = cleaned2[i + 1];
            if (s1 && s1.op === 'set' && s2) {
              const patched = tryPeepholeTee(s1.name, s1.val, s2);
              if (patched) {
                cleaned2[i] = dsl.nop();
                cleaned2[i + 1] = patched;
              }
            }
          }
          const finalStmts = cleaned2.filter((s, idx2) => !(idx2 < cleaned2.length - 1 && s.op === 'nop'));
          if (finalStmts.length === 0) return dsl.nop();
          if (finalStmts.length === 1) return finalStmts[0];
          return { op: 'seq', stmts: finalStmts };
        }
        default:
          return node;
      }
    };

    return opt(root);
  }
}

// DSL Helpers
const dsl = {
  T_I32, T_I64, T_F64, T_V128, T_VOID, WasmModuleBuilder,
  seq: (...stmts) => ({ op: 'seq', stmts: stmts.flat().filter(Boolean) }),
  nop: () => ({ op: 'nop' }),
  drop: (val) => ({ op: 'drop', val }),
  i32: (val) => ({ op: 'i32', val: val | 0 }),
  i64: (val) => ({ op: 'i64', val }),
  f64: (val) => ({ op: 'f64', val }),
  get: (name) => ({ op: 'get', name }),
  set: (name, val) => ({ op: 'set', name, val }),
  tee: (name, val) => ({ op: 'tee', name, val }),
  gget: (name) => ({ op: 'gget', name }),
  gset: (name, val) => ({ op: 'gset', name, val }),
  memoryClear: (addr, size) => ({ op: 'memoryFill', addr: { op: 'i32', val: addr }, size: { op: 'i32', val: size } }),
  v128Load: (addr, offset) => ({
    op: 'simd', kind: 'v128.load', opcode: 0, args: [[addr, T_I32]], immediates: [2, ...lebU(offset)], retType: T_V128
  }),
  i8x16Splat: operand => ({
    op: 'simd', kind: 'i8x16.splat', opcode: 0x0f, args: [[operand, T_I32]], immediates: [], retType: T_V128
  }),
  i8x16Equal: (a, b) => ({
    op: 'simd', kind: 'i8x16.eq', opcode: 0x23, args: [[a, T_V128], [b, T_V128]], immediates: [], retType: T_V128
  }),
  i8x16Mask: operand => ({
    op: 'simd', kind: 'i8x16.bitmask', opcode: 0x64, args: [[operand, T_V128]], immediates: [], retType: T_I32
  }),
  i32x4Const: (a,b,c,e) => ({
    op: 'simd', kind: 'v128.const', opcode: 0x0c, args: [], immediates: [a,b,c,e].flatMap(n=>[n&255,(n>>>8)&255,(n>>>16)&255,(n>>>24)&255]), retType: T_V128
  }),
  i32x4Greater: (a,b) => ({
    op: 'simd', kind: 'i32x4.gt_s', opcode: 0x3b, args: [[a,T_V128],[b,T_V128]], immediates: [], retType: T_V128
  }),
  i32x4Add: (a,b) => ({
    op: 'simd', kind: 'i32x4.add', opcode: 0xae, args: [[a,T_V128],[b,T_V128]], immediates: [], retType: T_V128
  }),
  v128Select: (a,b,mask) => ({
    op: 'simd', kind: 'v128.bitselect', opcode: 0x52, args: [[a,T_V128],[b,T_V128],[mask,T_V128]], immediates: [], retType: T_V128
  }),
  i32x4Splat: operand => ({
    op: 'simd', kind: 'i32x4.splat', opcode: 0x11, args: [[operand, T_I32]], immediates: [], retType: T_V128
  }),
  i32x4Extract: (operand, lane) => ({
    op: 'simd', kind: 'i32x4.extract_lane', opcode: 0x1b, args: [[operand, T_V128]], immediates: [lane], retType: T_I32
  }),
  i32x4Equal: (a, b) => ({
    op: 'simd', kind: 'i32x4.eq', opcode: 0x37, args: [[a, T_V128], [b, T_V128]], immediates: [], retType: T_V128
  }),
  i32x4Mask: operand => ({
    op: 'simd', kind: 'i32x4.bitmask', opcode: 0xa4, args: [[operand, T_V128]], immediates: [], retType: T_I32
  }),
  i32x4Max: (a, b) => ({
    op: 'simd', kind: 'i32x4.max_s', opcode: 0xb8, args: [[a, T_V128], [b, T_V128]], immediates: [], retType: T_V128
  }),
  select: (a, b, cond) => ({ op: 'select', a, b, cond }),
  if_: (cond, thenB, elseB = null, resType = T_VOID) => ({
    op: 'if',
    cond,
    then: Array.isArray(thenB) ? dsl.seq(thenB) : thenB,
    else: elseB ? (Array.isArray(elseB) ? dsl.seq(elseB) : elseB) : null,
    resType
  }),
  ifVal: (cond, resType, thenExpr, elseExpr) => ({
    op: 'if',
    cond,
    then: thenExpr,
    else: elseExpr,
    resType
  }),
  block: (body, resType = T_VOID) => ({
    op: 'block',
    body: Array.isArray(body) ? dsl.seq(body) : body,
    resType
  }),
  blockL: (label, body, resType = T_VOID) => ({
    op: 'block',
    label,
    body: Array.isArray(body) ? dsl.seq(body) : body,
    resType
  }),
  loop: (body, resType = T_VOID) => ({
    op: 'loop',
    body: Array.isArray(body) ? dsl.seq(body) : body,
    resType
  }),
  loopL: (label, body, resType = T_VOID) => ({
    op: 'loop',
    label,
    body: Array.isArray(body) ? dsl.seq(body) : body,
    resType
  }),
  br: (depth) => ({ op: 'br', depth }),
  br_if: (depth, cond) => ({ op: 'br_if', depth, cond }),
  brL: (label) => ({ op: 'br', label }),
  brIfL: (label, cond) => ({ op: 'br_if', label, cond }),
  ret: (val = null) => ({ op: 'return', val }),
  call: (name, ...args) => ({ op: 'call', name, args }),
  while_: (cond, ...body) => dsl.block([
    dsl.loop([
      dsl.br_if(1, dsl.eqz(cond)),
      ...body,
      dsl.br(0)
    ])
  ]),
  whileL: (breakLabel, contLabel, cond, ...body) => dsl.blockL(breakLabel, [
    dsl.loopL(contLabel, [
      dsl.brIfL(breakLabel, dsl.eqz(cond)),
      ...body,
      dsl.brL(contLabel)
    ])
  ]),
  // Memory loads/stores
  ld32: (addr, offset = 0) => ({ op: 'load', kind: 'i32.load', opcode: 0x28, align: 2, addr, offset, retType: T_I32 }),
  ld64: (addr, offset = 0) => ({ op: 'load', kind: 'i64.load', opcode: 0x29, align: 3, addr, offset, retType: T_I64 }),
  ld8s: (addr, offset = 0) => ({ op: 'load', kind: 'i32.load8_s', opcode: 0x2c, align: 0, addr, offset, retType: T_I32 }),
  ld8u: (addr, offset = 0) => ({ op: 'load', kind: 'i32.load8_u', opcode: 0x2d, align: 0, addr, offset, retType: T_I32 }),
  ld16s: (addr, offset = 0) => ({ op: 'load', kind: 'i32.load16_s', opcode: 0x2e, align: 1, addr, offset, retType: T_I32 }),
  ld16u: (addr, offset = 0) => ({ op: 'load', kind: 'i32.load16_u', opcode: 0x2f, align: 1, addr, offset, retType: T_I32 }),
  st32: (addr, val, offset = 0) => ({ op: 'store', kind: 'i32.store', opcode: 0x36, align: 2, addr, val, offset, valType: T_I32 }),
  st64: (addr, val, offset = 0) => ({ op: 'store', kind: 'i64.store', opcode: 0x37, align: 3, addr, val, offset, valType: T_I64 }),
  st8: (addr, val, offset = 0) => ({ op: 'store', kind: 'i32.store8', opcode: 0x3a, align: 0, addr, val, offset, valType: T_I32 }),
  st16: (addr, val, offset = 0) => ({ op: 'store', kind: 'i32.store16', opcode: 0x3b, align: 1, addr, val, offset, valType: T_I32 }),
  // i32 ops
  eqz: (a) => ({ op: 'unop', kind: 'i32.eqz', opcode: 0x45, argType: T_I32, retType: T_I32, a }),
  eq: (a, b) => ({ op: 'binop', kind: 'i32.eq', opcode: 0x46, argType: T_I32, retType: T_I32, a, b }),
  ne: (a, b) => ({ op: 'binop', kind: 'i32.ne', opcode: 0x47, argType: T_I32, retType: T_I32, a, b }),
  lt: (a, b) => ({ op: 'binop', kind: 'i32.lt_s', opcode: 0x48, argType: T_I32, retType: T_I32, a, b }),
  ltu: (a, b) => ({ op: 'binop', kind: 'i32.lt_u', opcode: 0x49, argType: T_I32, retType: T_I32, a, b }),
  gt: (a, b) => ({ op: 'binop', kind: 'i32.gt_s', opcode: 0x4a, argType: T_I32, retType: T_I32, a, b }),
  gtu: (a, b) => ({ op: 'binop', kind: 'i32.gt_u', opcode: 0x4b, argType: T_I32, retType: T_I32, a, b }),
  le: (a, b) => ({ op: 'binop', kind: 'i32.le_s', opcode: 0x4c, argType: T_I32, retType: T_I32, a, b }),
  leu: (a, b) => ({ op: 'binop', kind: 'i32.le_u', opcode: 0x4d, argType: T_I32, retType: T_I32, a, b }),
  ge: (a, b) => ({ op: 'binop', kind: 'i32.ge_s', opcode: 0x4e, argType: T_I32, retType: T_I32, a, b }),
  geu: (a, b) => ({ op: 'binop', kind: 'i32.ge_u', opcode: 0x4f, argType: T_I32, retType: T_I32, a, b }),
  clz: (a) => ({ op: 'unop', kind: 'i32.clz', opcode: 0x67, argType: T_I32, retType: T_I32, a }),
  ctz: (a) => ({ op: 'unop', kind: 'i32.ctz', opcode: 0x68, argType: T_I32, retType: T_I32, a }),
  popcnt: (a) => ({ op: 'unop', kind: 'i32.popcnt', opcode: 0x69, argType: T_I32, retType: T_I32, a }),
  add: (a, b) => ({ op: 'binop', kind: 'i32.add', opcode: 0x6a, argType: T_I32, retType: T_I32, a, b }),
  addNoWrap: (a, b) => ({ op: 'binop', kind: 'i32.add', opcode: 0x6a, argType: T_I32, retType: T_I32, a, b, noWrap: true }),
  sub: (a, b) => ({ op: 'binop', kind: 'i32.sub', opcode: 0x6b, argType: T_I32, retType: T_I32, a, b }),
  mul: (a, b) => ({ op: 'binop', kind: 'i32.mul', opcode: 0x6c, argType: T_I32, retType: T_I32, a, b }),
  div: (a, b) => ({ op: 'binop', kind: 'i32.div_s', opcode: 0x6d, argType: T_I32, retType: T_I32, a, b }),
  rem: (a, b) => ({ op: 'binop', kind: 'i32.rem_s', opcode: 0x6f, argType: T_I32, retType: T_I32, a, b }),
  and: (a, b) => ({ op: 'binop', kind: 'i32.and', opcode: 0x71, argType: T_I32, retType: T_I32, a, b }),
  or: (a, b) => ({ op: 'binop', kind: 'i32.or', opcode: 0x72, argType: T_I32, retType: T_I32, a, b }),
  xor: (a, b) => ({ op: 'binop', kind: 'i32.xor', opcode: 0x73, argType: T_I32, retType: T_I32, a, b }),
  shl: (a, b) => ({ op: 'binop', kind: 'i32.shl', opcode: 0x74, argType: T_I32, retType: T_I32, a, b }),
  shr: (a, b) => ({ op: 'binop', kind: 'i32.shr_s', opcode: 0x75, argType: T_I32, retType: T_I32, a, b }),
  shru: (a, b) => ({ op: 'binop', kind: 'i32.shr_u', opcode: 0x76, argType: T_I32, retType: T_I32, a, b }),
  // i64 ops
  i64_eqz: (a) => ({ op: 'unop', kind: 'i64.eqz', opcode: 0x50, argType: T_I64, retType: T_I32, a }),
  i64_eq: (a, b) => ({ op: 'binop', kind: 'i64.eq', opcode: 0x51, argType: T_I64, retType: T_I32, a, b }),
  i64_ne: (a, b) => ({ op: 'binop', kind: 'i64.ne', opcode: 0x52, argType: T_I64, retType: T_I32, a, b }),
  i64_lt: (a, b) => ({ op: 'binop', kind: 'i64.lt_s', opcode: 0x53, argType: T_I64, retType: T_I32, a, b }),
  i64_ltu: (a, b) => ({ op: 'binop', kind: 'i64.lt_u', opcode: 0x54, argType: T_I64, retType: T_I32, a, b }),
  i64_gt: (a, b) => ({ op: 'binop', kind: 'i64.gt_s', opcode: 0x55, argType: T_I64, retType: T_I32, a, b }),
  i64_gtu: (a, b) => ({ op: 'binop', kind: 'i64.gt_u', opcode: 0x56, argType: T_I64, retType: T_I32, a, b }),
  i64_le: (a, b) => ({ op: 'binop', kind: 'i64.le_s', opcode: 0x57, argType: T_I64, retType: T_I32, a, b }),
  i64_leu: (a, b) => ({ op: 'binop', kind: 'i64.le_u', opcode: 0x58, argType: T_I64, retType: T_I32, a, b }),
  i64_ge: (a, b) => ({ op: 'binop', kind: 'i64.ge_s', opcode: 0x59, argType: T_I64, retType: T_I32, a, b }),
  i64_geu: (a, b) => ({ op: 'binop', kind: 'i64.ge_u', opcode: 0x5a, argType: T_I64, retType: T_I32, a, b }),
  i64_clz: (a) => ({ op: 'unop', kind: 'i64.clz', opcode: 0x79, argType: T_I64, retType: T_I64, a }),
  i64_ctz: (a) => ({ op: 'unop', kind: 'i64.ctz', opcode: 0x7a, argType: T_I64, retType: T_I64, a }),
  i64_popcnt: (a) => ({ op: 'unop', kind: 'i64.popcnt', opcode: 0x7b, argType: T_I64, retType: T_I64, a }),
  i64_add: (a, b) => ({ op: 'binop', kind: 'i64.add', opcode: 0x7c, argType: T_I64, retType: T_I64, a, b }),
  i64_sub: (a, b) => ({ op: 'binop', kind: 'i64.sub', opcode: 0x7d, argType: T_I64, retType: T_I64, a, b }),
  i64_mul: (a, b) => ({ op: 'binop', kind: 'i64.mul', opcode: 0x7e, argType: T_I64, retType: T_I64, a, b }),
  i64_and: (a, b) => ({ op: 'binop', kind: 'i64.and', opcode: 0x83, argType: T_I64, retType: T_I64, a, b }),
  i64_or: (a, b) => ({ op: 'binop', kind: 'i64.or', opcode: 0x84, argType: T_I64, retType: T_I64, a, b }),
  i64_xor: (a, b) => ({ op: 'binop', kind: 'i64.xor', opcode: 0x85, argType: T_I64, retType: T_I64, a, b }),
  i64_shl: (a, b) => ({ op: 'binop', kind: 'i64.shl', opcode: 0x86, argType: T_I64, retType: T_I64, a, b }),
  i64_shr_s: (a, b) => ({ op: 'binop', kind: 'i64.shr_s', opcode: 0x87, argType: T_I64, retType: T_I64, a, b }),
  i64_shru: (a, b) => ({ op: 'binop', kind: 'i64.shr_u', opcode: 0x88, argType: T_I64, retType: T_I64, a, b }),
  wrap: (a) => ({ op: 'unop', kind: 'i32.wrap_i64', opcode: 0xa7, argType: T_I64, retType: T_I32, a }),
  ext_s: (a) => ({ op: 'unop', kind: 'i64.extend_i32_s', opcode: 0xac, argType: T_I32, retType: T_I64, a }),
  ext_u: (a) => ({ op: 'unop', kind: 'i64.extend_i32_u', opcode: 0xad, argType: T_I32, retType: T_I64, a }),
  // f64 ops (exact parity with JS evaluate rounding)
  f64_from_i32: (a) => ({ op: 'unop', kind: 'f64.convert_i32_s', opcode: 0xb7, argType: T_I32, retType: T_F64, a }),
  i32_from_f64: (a) => ({ op: 'unop', kind: 'i32.trunc_f64_s', opcode: 0xaa, argType: T_F64, retType: T_I32, a }),
  f64_floor: (a) => ({ op: 'unop', kind: 'f64.floor', opcode: 0x9c, argType: T_F64, retType: T_F64, a }),
  f64_ceil: (a) => ({ op: 'unop', kind: 'f64.ceil', opcode: 0x9b, argType: T_F64, retType: T_F64, a }),
  f64_neg: (a) => ({ op: 'unop', kind: 'f64.neg', opcode: 0x9a, argType: T_F64, retType: T_F64, a }),
  f64_abs: (a) => ({ op: 'unop', kind: 'f64.abs', opcode: 0x99, argType: T_F64, retType: T_F64, a }),
  f64_add: (a, b) => ({ op: 'binop', kind: 'f64.add', opcode: 0xa0, argType: T_F64, retType: T_F64, a, b }),
  f64_sub: (a, b) => ({ op: 'binop', kind: 'f64.sub', opcode: 0xa1, argType: T_F64, retType: T_F64, a, b }),
  f64_mul: (a, b) => ({ op: 'binop', kind: 'f64.mul', opcode: 0xa2, argType: T_F64, retType: T_F64, a, b }),
  f64_div: (a, b) => ({ op: 'binop', kind: 'f64.div', opcode: 0xa3, argType: T_F64, retType: T_F64, a, b }),
  f64_min: (a, b) => ({ op: 'binop', kind: 'f64.min', opcode: 0xa4, argType: T_F64, retType: T_F64, a, b }),
  f64_max: (a, b) => ({ op: 'binop', kind: 'f64.max', opcode: 0xa5, argType: T_F64, retType: T_F64, a, b }),
  abs32: (expr) => dsl.ifVal(dsl.lt(expr, dsl.i32(0)), T_I32, dsl.sub(dsl.i32(0), expr), expr),
  max32: (a, b) => dsl.ifVal(dsl.ge(a, b), T_I32, a, b),
  min32: (a, b) => dsl.ifVal(dsl.le(a, b), T_I32, a, b),
  for_: (varName, startExpr, condExpr, stepExpr, ...body) => dsl.seq(
    dsl.set(varName, startExpr),
    dsl.while_(condExpr, ...body, dsl.set(varName, stepExpr))
  ),
  neg: (a) => dsl.sub(dsl.i32(0), a),
  not64: (a) => dsl.i64_xor(a, dsl.i64(-1n)),
  bit64: (sq) => dsl.i64_shl(dsl.i64(1n), dsl.ext_u(sq)),
  ctz64: (bb) => dsl.wrap(dsl.i64_ctz(bb)),
  popcnt64: (bb) => dsl.wrap(dsl.i64_popcnt(bb)),
  clz64: (bb) => dsl.wrap(dsl.i64_clz(bb))
};

module.exports = dsl;
