// Train from annotated Stonefish positions. g++ -O3 -march=native -ffast-math -std=c++17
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
constexpr int H=128, B=808, OUT=B+1, ROWS=OUT+12;
struct Record {int8_t board[64],side;uint8_t phase;int16_t base,target,pad;};
static_assert(sizeof(Record)==72);
struct Example {int16_t ids[64];int count,bucket;float phase,base,target;};
struct alignas(64) Row {float v[H];};
Row net[ROWS],grad[ROWS],mom[ROWS],var2[ROWS],best[ROWS];
vector<Example> train,valid;
mt19937 gen(71922);

void load(const char* file,bool validation){
  static unordered_set<uint64_t> seen;
  ifstream in(file,ios::binary);
  assert(in);
  Record r;
  while(in.read((char*)&r,sizeof r)){
    Example x={};
    x.phase=r.phase/24.f;
    x.base=r.base/256.f;
    x.target=r.target*(1.10f/256.f);
    int white=-1,black=-1;
    uint64_t key=17;
    for(int s=0;s<64;s++)if(r.board[s]){
      int type=abs(r.board[s])-1;
      assert(type>=0&&type<6&&x.count<32);
      if(type==5){
        int file=s&7;
        (r.board[s]>0?white:black)=file<3?0:file<5?1:2;
      }
      int sq=r.side==1?s:s^56;
      x.ids[x.count++]=(r.board[s]*r.side>0?0:384)+64*type+sq;
      key=key*1009+1+(r.board[s]+6)*64+s;
    }
    assert(white>=0&&black>=0);
    x.bucket=white==1||black==1?0:white==black?1:2;
    if(!seen.insert(key).second)continue;
    // Colour-relative threat features, invariant to file mirroring.
    int attack[2][64]={};
    for(int s=0;s<64;s++)if(int piece=r.board[s]){
      int t=abs(piece), side=piece<0;
      for(int dx=-2;dx<=2;dx++)for(int dy=-2;dy<=2;dy++){
        int m=max(abs(dx),abs(dy));
        if(t==2 ? abs(dx*dy)!=2 : m!=1)continue;
        if(t==1 && (!dx || dy!=(side?-1:1)))continue;
        if(t==4 && dx*dy)continue;
        if(t==3 && (!dx || !dy))continue;
        for(int f=s%8+dx,y=s/8+dy;f>=0&&f<8&&y>=0&&y<8;f+=dx,y+=dy){
          int sq=y*8+f;
          attack[side][sq]|=t==1?2:1;
          if(r.board[sq]||t<3||t==6)break;
        }
      }
    }
    for(int s=0;s<64;s++){
      int p=r.board[s],side=p<0,t=abs(p);
      if(!p||t==6||!attack[!side][s])continue;
      x.ids[x.count++]=768+(p*r.side>0?0:20)+4*(t-1)+(attack[!side][s]&2)+(attack[side][s]!=0);
    }
    (validation?valid:train).push_back(x);
  }
}
inline float clip(float a){return min(1.f,max(0.f,a));}
template<bool back> float predict(const Example& x,int flip){
  const int head=OUT+4*x.bucket;
  Row a=net[B],b=a;
  int idx[64],rev[64];
  for(int k=0;k<x.count;k++){
    int j=idx[k]=x.ids[k]^(x.ids[k]<768?flip:0);
    int z=rev[k]=j>=768?(j<788?j+20:j-20):((j<384?j+384:j-384)^56);
    for(int i=0;i<H;i++){a.v[i]+=net[j].v[i];b.v[i]+=net[z].v[i];}
  }
  const float mg=x.phase,eg=1-mg;
  Row u,v;
  float delta=0;
  for(int i=0;i<H;i++){
    u.v[i]=mg*net[head].v[i]+eg*net[head+2].v[i];
    v.v[i]=mg*net[head+1].v[i]+eg*net[head+3].v[i];
    float p=clip(a.v[i]),q=clip(b.v[i]);
    delta+=p*p*u.v[i]+q*q*v.v[i];
  }
  if(back){
    // Robust loss limits the influence of individual tactical swings.
    float err=delta+x.base-x.target;
    float d=err/sqrt(1.f+err*err*16.f);
    for(int i=0;i<H;i++){
      float p=clip(a.v[i]),q=clip(b.v[i]);
      grad[head].v[i]+=d*mg*p*p;grad[head+1].v[i]+=d*mg*q*q;
      grad[head+2].v[i]+=d*eg*p*p;grad[head+3].v[i]+=d*eg*q*q;
      a.v[i]=p<1?2*d*p*u.v[i]:0;
      b.v[i]=q<1?2*d*q*v.v[i]:0;
      grad[B].v[i]+=a.v[i]+b.v[i];
    }
    for(int k=0;k<x.count;k++)
      for(int i=0;i<H;i++){
        grad[idx[k]].v[i]+=a.v[i];
        grad[rev[k]].v[i]+=b.v[i];
      }
  }
  return delta;
}
void update(float lr,int step){
  const float mult=lr*sqrt(1-pow(.999f,step))/(1-pow(.9f,step));
  for(int k=0;k<ROWS;k++)for(int i=0;i<H;i++){
    float g=grad[k].v[i];
    float m=mom[k].v[i]=.9f*mom[k].v[i]+.1f*g;
    float v=var2[k].v[i]=.999f*var2[k].v[i]+.001f*g*g;
    float a=net[k].v[i]*(1-lr*.015f)-mult*m/(sqrt(v)+1e-6f);
    net[k].v[i]=max(-1.f,min(1.f,a));
    grad[k].v[i]=0;
  }
}
float check(){
  double before=0,after=0;
  for(auto& x:valid){
    float d=predict<false>(x,0);
    before+=abs(x.base-x.target);
    after+=abs(x.base-x.target+max(-.78125f,min(.78125f,d)));
  }
  printf("validation MAE %.3f -> %.3f cp\n",before*256/valid.size(),after*256/valid.size());
  fflush(stdout);
  return after/valid.size();
}
int main(int argc,char** argv){
  assert(argc==17);
  for(int i=1;i<argc;i++)load(argv[i],i==16);
  printf("Training %zu validation %zu\n",train.size(),valid.size());
  assert(train.size()>150000&&valid.size()>10000);
  normal_distribution<float> rnd(0,.047f);
  for(int k=0;k<ROWS;k++)for(auto& a:net[k].v)a=k==B?.18f:rnd(gen);
  int step=0;float minErr=1e9;
  for(int epoch=0;epoch<48;epoch++){
    shuffle(train.begin(),train.end(),gen);
    float lr=epoch<20?.0025:epoch<34?.0012:epoch<43?.0005:.00015;
    for(size_t j=0;j<train.size();j++){
      predict<true>(train[j],gen()%2?7:0);
      if(j%2048==2047||j+1==train.size())update(lr,++step);
    }
    printf("epoch %d ",epoch+1);
    float err=check();
    if(err<minErr){minErr=err;copy(net,net+ROWS,best);}
  }
  ofstream out("king-net.bin",ios::binary);
  for(int k=0;k<ROWS;k++)for(int i=0;i<H;i++){
    int scale=k<OUT?128:1024;
    int16_t x=lround(best[k].v[i]*scale);
    out.write((char*)&x,2);
    net[k].v[i]=float(x)/scale;
  }
  printf("quantized ");check();
}
