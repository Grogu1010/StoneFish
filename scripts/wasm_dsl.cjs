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
    this.funcs = []; // { name, params: [[name, type]], locals: [[name, type]], retType, bodyFn, exported }
    this.funcMap = new Map();
  }

  addGlobal(name, type, mutable, init = 0) {
    if (this.globalMap.has(name)) throw new Error(`Duplicate global ${name}`);
    const idx = this.globals.length;
    this.globals.push({ name, type, mutable, init });
    this.globalMap.set(name, { idx, type, mutable });
  }

  addFunc(name, params, retType, locals, bodyFn, exported = false) {
    if (this.funcMap.has(name)) throw new Error(`Duplicate func ${name}`);
    const idx = this.funcs.length;
    const f = { name, idx, params, locals, retType, bodyFn, exported };
    this.funcs.push(f);
    this.funcMap.set(name, f);
  }

  build() {
    // Build type signatures (deduplicated)
    const types = [];
    const typeKeyMap = new Map();
    for (const f of this.funcs) {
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

    const codePayload = [...lebU(this.funcs.length)];
    for (const f of this.funcs) {
      const bodyBytes = this._compileFunc(f);
      codePayload.push(...lebU(bodyBytes.length), ...bodyBytes);
    }

    const bytes = new Uint8Array([
      0x00, 0x61, 0x73, 0x6d,
      0x01, 0x00, 0x00, 0x00,
      ...section(1, typePayload),
      ...section(3, funcPayload),
      ...section(5, memPayload),
      ...section(6, globalPayload),
      ...section(7, exportPayload),
      ...section(10, codePayload)
    ]);

    if (!WebAssembly.validate(bytes)) { new WebAssembly.Module(bytes);
      throw new Error('Generated WASM failed WebAssembly.validate');
    }
    return bytes;
  }

  _compileFunc(f) {
    const localMap = new Map();
    let idx = 0;
    for (const [name, type] of f.params) {
      if (localMap.has(name)) throw new Error(`${f.name}: dup param ${name}`);
      localMap.set(name, { idx: idx++, type });
    }
    const localGroups = [];
    for (const [name, type] of f.locals) {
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

    const bodyNode = f.bodyFn();
    const outType = emitNode(bodyNode);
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
