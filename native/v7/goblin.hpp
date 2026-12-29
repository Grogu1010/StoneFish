#pragma once
// A reply survey runs in the already allocated private search lanes. It has
// no access to another engine, clocks, opening IDs or previous match records.
// Scores for both horizons are from the candidate's point of view (ply 2).
namespace goblin {
constexpr U maxChoices=3, maxReplies=5;
struct Reply {
    U word;
    int quick, deep;
};
struct Survey {
    U word=0, legal=0, count=0;
    Q nodes=0;
    Reply best[maxReplies]{};
};
static thread_local Survey reports[maxChoices];

static U suggestedReply(const unsigned char* root) {
    const U bucket=(g37^(g37>>32))&262143;
    for(U offset : {0u,16u}){
        const auto* entry=root+0x600000+(bucket<<5)+offset;
        if(readAt<U>(entry)==U(g37>>32) && entry[13])
            return readAt<U>(entry+4);
    }
    return 0;
}

static void survey(Survey& report,U idx,U depth,const unsigned char* root){
    // f73 clears history and bounds, so the short view cannot borrow a
    // tactical answer from a deeper iteration. Keep raw position evaluations.
    f73();
    std::memset(mem+0x38100,0,512);
    g13=g14=g16=0;
    g15=0x7fffffff;
    const U move=readAt<U>(mem+256+idx*4);
    if(!f18(move,0,1))return;
    report.word=move;
    put<U>(mem+0x4d0400,move);
    put<Q>(mem+0x5cf88,g37);
    const U hint=suggestedReply(root);
    const U count=f13(1,0);
    std::array<Reply,256> list;
    // No thinning of the legal reply list at the first horizon. We need to
    // see quiet defences, en passant, underpromotions and all check evasions.
    const int fast=std::clamp(int(depth)/5,3,4);
    for(U i=0;i<count;i++){
        const U m=readAt<U>(mem+0x10400+4*i);
        if(!f18(m,1,1))continue;
        put<U>(mem+0x4d0404,m);
        const int value=int32_t(f56(fast,-32000,32000,2,1,m,0,0));
        f16(m,1);
        list[report.legal++]={m,value,0};
    }
    std::sort(list.begin(),list.begin()+report.legal,[](const Reply& a,const Reply& b){
        return a.quick==b.quick ? a.word<b.word : a.quick<b.quick;
    });
    // Keep the four most plausible answers plus the principal refutation,
    // even when the first pass failed to appreciate that move.
    const int deep=std::clamp(int(depth)/2+1,8,11);
    for(U i=0;i<report.legal;i++){
        auto r=list[i];
        if(i>=maxReplies-1 && r.word!=hint)continue;
        if(!f18(r.word,1,1))continue;
        put<U>(mem+0x4d0404,r.word);
        // Search a middle horizon before the final pass to seed ordering.
        int mid=int32_t(f56((fast+deep)/2,-32000,32000,2,1,r.word,0,0));
        r.deep=int32_t(f56(deep,mid-65,mid+65,2,1,r.word,0,0));
        if(r.deep<=mid-65 || r.deep>=mid+65)
            r.deep=int32_t(f56(deep,-32000,32000,2,1,r.word,0,0));
        f16(r.word,1);
        report.best[report.count++]=r;
    }
    f16(move,0);
    report.nodes=(Q(g14)<<32)|g13;
}
}

// The coordinator is read-only until all lanes join. The individual surveys
// do not share hash writes, correction history, or neural accumulators.
static U goblinSurvey(U workers,U depth,U count,U a,U b,U c){
    if(pool.workers || g51!=0xfa0000 || !workers || !count || count>goblin::maxChoices)return 0;
    const U ids[]={a,b,c};
    for(U i=0;i<count;i++){
        if(ids[i]>=g30)return 0;
        goblin::reports[i]={};
    }
    auto* out=goblin::reports;
    const auto* root=mem;
    const auto state=snapshot();
    const U width=std::min(count,workers);
    std::thread threads[goblin::maxChoices];
    bool ok=true;
    for(U j=0;j<width;j++){
        auto* scratch=pool.lanes[j].board.get();
        if(!scratch){ok=false;break;}
        try{
            threads[j]=std::thread([=]{
                mem=scratch;
                initSliders();
                for(U i=j;i<count;i+=width){
                    // Skip the transposition table. It will be cleared anyway.
                    std::memcpy(mem,root,0x600000);
                    std::memcpy(mem+0xe00000,root+0xe00000,boardBytes-0xe00000);
                    restore(state);
                    goblin::survey(out[i],ids[i],depth,root);
                }
            });
        }catch(const std::exception&){ok=false;break;}
    }
    for(auto& thread:threads)if(thread.joinable())thread.join();
    return ok?count:0;
}
static U goblinValue(U index,U reply,U field){
    if(index>=goblin::maxChoices||reply>=goblin::maxReplies)return 0;
    const auto& r=goblin::reports[index];
    switch(field){
        case 0:return r.word;
        case 1:return r.legal;
        case 2:return r.count;
        case 3:return U(r.nodes);
        case 4:return U(r.nodes>>32);
        case 5:return r.best[reply].word;
        case 6:return U(r.best[reply].quick);
        case 7:return U(r.best[reply].deep);
        default:return 0;
    }
}
