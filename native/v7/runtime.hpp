#pragma once
#include <node_api.h>
#ifdef __linux__
#include <sys/mman.h>
#include <cstdlib>
#endif
#if defined(__aarch64__)
// Map the generated SSE operations and Ember board comparisons to ARM NEON.
#define SIMDE_ENABLE_NATIVE_ALIASES
#include <simde/x86/sse4.1.h>
#else
#include <immintrin.h>
#endif
#include <bit>
#include <cstdint>
#include <cstring>
#include <array>
#include <utility>
#include <type_traits>

using U = uint32_t;
using Q = uint64_t;
using V = __m128i;
template<class T> static T readAt(const unsigned char* p) {
    T v;
    memcpy(&v,p,sizeof v);
    return v;
}
template<class T> static void put(unsigned char* p,T v) {
    memcpy(p,&v,sizeof v);
}

// A single private engine per Node worker. Retain the backing store for
// the lifetime of the environment, including between successive games.
static void initMemory(napi_env env,napi_value exports,unsigned char*& ptr,size_t size) {
    void* raw;
    napi_value buffer, memory;
    napi_ref ref;
    #if defined(__linux__) && defined(MADV_HUGEPAGE) && defined(SF_FAST)
    constexpr size_t page=2u<<20;
    raw=std::aligned_alloc(page,(size+page-1)&~(page-1));
    if(raw)madvise(raw,size,MADV_HUGEPAGE);
    if(!raw || napi_create_external_arraybuffer(env,raw,size,[](napi_env,void* p,void*){std::free(p);},nullptr,&buffer)!=napi_ok){
        std::free(raw);
        if(napi_create_arraybuffer(env,size,&raw,&buffer)!=napi_ok) abort();
    }
    #else
    if(napi_create_arraybuffer(env,size,&raw,&buffer)!=napi_ok) abort();
    #endif
    ptr=static_cast<unsigned char*>(raw);
    memset(ptr,0,size);
    napi_create_reference(env,buffer,1,&ref);
    napi_create_object(env,&memory);
    napi_set_named_property(env,memory,"buffer",buffer);
    napi_set_named_property(env,exports,"memory",memory);
}
template<class R,class... A> constexpr size_t arity(R(*)(A...)){ return sizeof...(A); }
template<auto fn,size_t... I>
static napi_value invoke(napi_env env,napi_callback_info info,std::index_sequence<I...>) {
    constexpr size_t N=sizeof...(I);
    std::array<napi_value,N> args{};
    std::array<U,N> input{};
    size_t count=N;
    napi_get_cb_info(env,info,&count,args.data(),nullptr,nullptr);
    if(count!=N) return napi_throw_type_error(env,nullptr,"Missing argument"),nullptr;
    for(size_t i=0;i<N;i++){
        if(napi_get_value_uint32(env,args[i],&input[i])!=napi_ok)
            return napi_throw_type_error(env,nullptr,"Expected numeric input"),nullptr;
    }
    napi_value result;
    if constexpr(std::is_void_v<decltype(fn(input[I]...))>){
        fn(input[I]...);
        napi_get_undefined(env,&result);
    } else napi_create_int32(env,int32_t(fn(input[I]...)),&result);
    return result;
}
template<auto fn> static void bindFunction(napi_env env,napi_value exports,const char* name){
    napi_value value;
    napi_create_function(env,name,NAPI_AUTO_LENGTH,[](napi_env e,napi_callback_info i){
        return invoke<fn>(e,i,std::make_index_sequence<arity(fn)>{});
    },nullptr,&value);
    napi_set_named_property(env,exports,name,value);
}
