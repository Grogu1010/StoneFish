#pragma once
#include <wasm_simd128.h>

using U = uint32_t;
using Q = uint64_t;
using V = v128_t;
#define memcpy __builtin_memcpy
#define memset __builtin_memset
template<class T> static T readAt(const unsigned char* p){
    T value;
    memcpy(&value,p,sizeof value);
    return value;
}
template<class T> static void put(unsigned char* p,T value){
    memcpy(p,&value,sizeof value);
}
namespace bitops {
inline U countl_zero(U n){ return n ? __builtin_clz(n) : 32; }
inline U countr_zero(U n){ return n ? __builtin_ctz(n) : 32; }
inline U popcount(U n){ return __builtin_popcount(n); }
inline Q countl_zero(Q n){ return n ? __builtin_clzll(n) : 64; }
inline Q countr_zero(Q n){ return n ? __builtin_ctzll(n) : 64; }
inline Q popcount(Q n){ return __builtin_popcountll(n); }
}
#define _mm_set1_epi8 wasm_i8x16_splat
#define _mm_set1_epi32 wasm_i32x4_splat
#define _mm_cmpeq_epi8 wasm_i8x16_eq
#define _mm_cmpeq_epi32 wasm_i32x4_eq
#define _mm_movemask_epi8 wasm_i8x16_bitmask
#define _mm_movemask_ps wasm_i32x4_bitmask
#define _mm_castsi128_ps(v) (v)
#define _mm_extract_epi32 wasm_i32x4_extract_lane
#define _mm_add_epi16 wasm_i16x8_add
#define _mm_sub_epi16 wasm_i16x8_sub
#define _mm_mullo_epi16 wasm_i16x8_mul
#define _mm_min_epi16 wasm_i16x8_min
#define _mm_max_epi16 wasm_i16x8_max
#define _mm_add_epi32 wasm_i32x4_add
#define _mm_max_epi32 wasm_i32x4_max
#define _mm_madd_epi16 wasm_i32x4_dot_i16x8
