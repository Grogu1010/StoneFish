// The translator supplies snapshot() and restore() for every engine global.
struct Lane {
    std::unique_ptr<unsigned char[]> board;
    std::thread task;
    U word=0,depth=0,prefix=0;
    int score=0;
    Q nodes=0,complete=0;
    std::unordered_set<Q> positions;
};
struct Team {
    std::atomic<bool> stop{false};
    Lane lanes[3];
    U count=0;
    bool active=false;
    void finish(){
        if(!active)return;
        stop.store(true,std::memory_order_relaxed);
        for(U i=0;i<count;i++){
            auto& l=lanes[i];
            if(l.task.joinable())l.task.join();
            if(audit){sample.merge(l.positions);prefixNodes+=l.prefix;}
        }
        active=false;
    }
    ~Team(){finish();}
};
static thread_local Team pool;
static void finishTeam(){pool.finish();}
static U laneValue(U i,U field){
    if(i>=pool.count || pool.active)return 0;
    auto& l=pool.lanes[i];
    switch(field){
        case 0:return l.word;
        case 1:return l.depth;
        case 2:return U(l.score);
        case 3:return U(l.nodes);
        case 4:return U(l.nodes>>32);
        case 5:return U(l.complete);
        default:return U(l.complete>>32);
    }
}
static U launchTeam(U helpers,U depth,U rootCount){
    pool.finish();
    pool.count=0;
    if(!helpers || rootCount<2 || rootCount>256 || g51!=0xfa0000)return 0;
    auto state=snapshot();
    pool.stop.store(false,std::memory_order_relaxed);
    pool.active=true;
    for(U i=0;i<std::min({helpers,rootCount-1,3u});i++){
        auto* lane=&pool.lanes[i];
        auto* flag=&pool.stop;
        const U index=i+1; // The main search already prioritizes the leader.
        try{
            if(!lane->board)lane->board.reset(new unsigned char[boardBytes]);
            std::memcpy(lane->board.get(),mem,boardBytes);
            lane->word=readAt<U>(mem+256+index*4);
            lane->depth=lane->score=0;
            lane->nodes=lane->complete=0;
            lane->positions.clear();
            lane->task=std::thread([lane,flag,state,index,depth,measure=audit,deadline=until]{
                mem=lane->board.get();
                restore(state);
                initSliders();
                g13=g14=0;
                audit=recording=measure;
                until=deadline;
                cancellation=flag;
                // Escalate until the main search decides or we solve the line.
                // Respect the original kernel's finite ply stack.
                for(U d=depth;d<60 && !flag->load(std::memory_order_relaxed);++d){
                    const int score=int32_t(f62(index,d,-32000,32000,0x7fffffff));
                    if(g16)break;
                    lane->depth=d+1;
                    lane->score=score;
                    lane->complete=(Q(g14)<<32)|g13;
                    if(score>31000 || score< -31000)break;
                }
                lane->nodes=(Q(g14)<<32)|g13;
                if(measure){lane->positions.swap(sample);lane->prefix=prefixNodes;}
            });
            ++pool.count;
        }catch(const std::exception&){break;} // Resource pressure: continue serially.
    }
    return pool.count;
}