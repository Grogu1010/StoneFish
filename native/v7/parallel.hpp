// One coordinator per Node worker. Helpers never call Node or write to the
// coordinator's board, history, neural accumulator or transposition table.
#include <atomic>
#include <chrono>
#include <thread>
#include <memory>
#include <algorithm>
#include <unordered_set>
static thread_local std::atomic<bool>* cancellation=nullptr;
static thread_local std::unordered_set<Q> sample;
static thread_local bool audit=false;
// Measurement only. Taking the snapshot never stops or steers the engine.
using Clock=std::chrono::steady_clock;
static thread_local Clock::time_point until;
static thread_local U prefixNodes=0;
static thread_local bool recording=false;
static inline void visit(){
    if(recording){
        if(!(g13&1023)){
            if(Clock::now()>=until)recording=false;
            else prefixNodes=g13;
        }
        if(recording && (g37&1023)==0)sample.insert(g37);
    }
    if(!(g13&255) && cancellation && cancellation->load(std::memory_order_relaxed))g15=0;
}
static void beginAudit(U enabled){audit=recording=enabled;sample.clear();prefixNodes=0;until=Clock::now()+std::chrono::milliseconds(enabled);}
static U distinctSample(){return U(sample.size());}

static U timedNodes(){return prefixNodes;}
