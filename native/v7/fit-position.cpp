// Fit bounded corrections AFTER the frozen neural residual, in centipawns.
// Each phase has 192 mirrored piece-square cells, 128 mobility cells and
// eight passed-pawn ranks. The final shard is never used for optimisation.
#include <algorithm>
#include <array>
#include <cassert>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <fstream>
#include <random>
#include <unordered_set>
#include <vector>
using namespace std;
struct Record {int8_t board[64],side;uint8_t phase;int16_t base,target,pad;};
static_assert(sizeof(Record)==72);
constexpr int D=328;
int16_t net[773][64];
struct Example{
  int16_t ids[64];int n=0;
  float mg,error;
};
int pulse(const Record& r){
  int a[64],b[64];
  for(int i=0;i<64;i++)a[i]=b[i]=net[768][i];
  for(int s=0;s<64;s++)if(int p=r.board[s]){
    int j=(p*r.side>0?0:384)+64*(abs(p)-1)+(r.side==1?s:s^56);
    int h=(j<384?j+384:j-384)^56;
    for(int i=0;i<64;i++){a[i]+=net[j][i];b[i]+=net[h][i];}
  }
  int mg=0,eg=0;
  for(int i=0;i<64;i++){
    int u=clamp(a[i],0,128),v=clamp(b[i],0,128);
    mg+=u*u*net[769][i]+v*v*net[770][i];
    eg+=u*u*net[771][i]+v*v*net[772][i];
  }
  return clamp((r.phase*(mg>>8)+(24-r.phase)*(eg>>8))/6144,-200,200);
}
Example encode(const Record& r){
  Example x{};
  x.mg=r.phase/24.f;
  x.error=r.base+pulse(r)-1.10f*r.target;
  auto at=[&](int f,int y){return f<0||f>=8||y<0||y>=8?0:int(r.board[y*8+f]);};
  for(int s=0;s<64;s++)if(int p=r.board[s]){
    int c=p>0?1:-1,t=abs(p),f=s%8,y=s/8,rank=c==1?y:7-y;
    auto add=[&](int id){assert(x.n<64&&id<D);x.ids[x.n++]=c*r.side*(id+1);};
    add((t-1)*32+rank*4+min(f,7-f));
    if(t==1){
      bool passed=true;
      for(int j=y+c;j>=0&&j<8;j+=c)for(int i=f-1;i<=f+1;i++)if(at(i,j)==-c)passed=false;
      if(passed)add(320+rank);
    }else if(t<6){
      int mobility=0;
      for(int dx=-2;dx<=2;dx++)for(int dy=-2;dy<=2;dy++){
        if(t==2){if(abs(dx*dy)!=2)continue;}
        else if(max(abs(dx),abs(dy))!=1||(t==3&&dx*dy==0)||(t==4&&dx*dy))continue;
        for(int i=f+dx,j=y+dy;i>=0&&i<8&&j>=0&&j<8;i+=dx,j+=dy){
          if(at(i,j)*c>=1)break;
          if(at(i-1,j+c)!=-c&&at(i+1,j+c)!=-c)mobility++;
          if(t==2||at(i,j))break;
        }
      }
      add(192+(t-2)*32+mobility);
    }
  }
  return x;
}
using Weights=array<float,2*D>;
float eval(const Example& x,const Weights& w){
  float a=0,b=0;
  for(int j=0;j<x.n;j++){
    int k=x.ids[j],i=abs(k)-1;
    a+=k>0?w[i]:-w[i];b+=k>0?w[i+D]:-w[i+D];
  }
  return x.error+x.mg*a+(1-x.mg)*b;
}
int main(int argc,char** argv){
  assert(argc==17);
  ifstream nn("pulse.bin",ios::binary);
  assert(nn.read((char*)net,sizeof net));
  vector<Example> train,valid;
  unordered_set<uint64_t> seen;
  for(int i=1;i<=16;i++){
    ifstream in(argv[i],ios::binary);assert(in);
    Record r;
    while(in.read((char*)&r,sizeof r)){
      uint64_t h=17;
      for(int s=0;s<64;s++)if(r.board[s])h=h*1009+1+(r.board[s]+6)*64+s;
      if(seen.insert(h).second)(i==16?valid:train).push_back(encode(r));
    }
  }
  assert(valid.size()>10000&&train.size()>150000);
  Weights w{},acc{},grad{};
  mt19937 rng(31017);
  for(int epoch=0;epoch<16;epoch++){
    shuffle(train.begin(),train.end(),rng);
    size_t n=0;
    for(auto& x:train){
      float e=eval(x,w),g=e/sqrtf(1+e*e/4096);
      for(int j=0;j<x.n;j++){
        int k=x.ids[j],i=abs(k)-1;float d=k>0?g:-g;
        grad[i]+=d*x.mg;grad[i+D]+=d*(1-x.mg);
      }
      n++;
      if(n%2048==0||n==train.size())for(int i=0;i<2*D;i++){
        float d=grad[i]+0.7f*w[i];
        acc[i]+=d*d;
        w[i]=clamp(w[i]-(epoch<10?1.2f:0.3f)*d/sqrtf(acc[i]+1),-16.f,16.f);
        grad[i]=0;
      }
    }
  }
  for(auto& a:w)a=roundf(a);
  double before=0,after=0;
  for(auto& x:valid){before+=abs(x.error);after+=abs(eval(x,w));}
  printf("HELDOUT %zu train %zu MAE %.4f -> %.4f\n",valid.size(),train.size(),before/valid.size(),after/valid.size());
  for(int i=0;i<2*D;i+=8){
    printf("TABLE %d",i);
    for(int k=0;k<8;k++)printf(" %d",int(w[i+k]));
    puts("");
  }
}
