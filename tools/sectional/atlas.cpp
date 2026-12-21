// Mosaic the georeferenced sheet footprints on one continuous pixel grid
// before filtering and tiling. Each XYZ cell is stored at 2x (512 pixels).
#include <algorithm>
#include <array>
#include <cmath>
#include <cstdint>
#include <filesystem>
#include <fstream>
#include <iostream>
#include <set>
#include <string>
#include <vector>
#include <webp/encode.h>
#include <webp/decode.h>
using namespace std;
namespace fs=std::filesystem;
constexpr int SIDE=512;
struct Pixel { uint8_t r=0,g=0,b=0,a=0; };
struct Vertex { double x,y; };
void check(bool ok, const string& s) { if(!ok) throw runtime_error(s); }
struct Grid {
    int left,top,w,h;
    vector<Pixel> rgb;
    Grid(int l,int t,int width,int height):left(l),top(t),w(width),h(height),rgb(w*h){}
    Pixel& at(int x,int y) { return rgb[x-left+(y-top)*w]; }
    const Pixel* row(int i) const { return rgb.data()+i*w; }
};
int nearest(double n) { return int(ceil(n-.5)); }
uint8_t clampByte(float v) { return uint8_t(clamp(v+.5f,0.f,255.f)); }
void paste(Grid& grid,const fs::path& path,istream& shape,int count){
    ifstream in(path,ios::binary);
    int32_t info[4];
    in.read((char*)info,sizeof(info));
    check(in && info[2]>0 && info[2]<6200 && info[3]>0 && info[3]<6000,"Bad intermediate: "+path.string());
    Grid layer(info[0],info[1],info[2],info[3]);
    in.read((char*)layer.rgb.data(),layer.rgb.size()*sizeof(Pixel));
    check(in.good(),"Incomplete chart "+path.string());
    vector<vector<double>> edges(layer.h);
    for(int k=0;k<count;k++){
        int n=0;shape>>n;
        check(n>3 && n<100000,"Invalid polygon");
        vector<Vertex> ring(n);
        for(auto& p:ring) shape>>p.x>>p.y;
        for(int j=1;j<n;j++){
            auto a=ring[j-1],b=ring[j];
            if(a.y>b.y)swap(a,b);
            for(int y=max(layer.top,nearest(a.y));y<min(layer.top+layer.h,nearest(b.y));y++){
                auto x=a.x+(b.x-a.x)*(y+.5-a.y)/(b.y-a.y);
                edges[y-layer.top].push_back(x);
            }
        }
    }
    int total=0,empty=0;
    for(int i=0;i<layer.h;i++){
        auto& e=edges[i];
        sort(e.begin(),e.end());
        check(e.size()%2==0,"Unpaired polygon intersections");
        const int y=i+layer.top;
        for(size_t j=0;j<e.size();j+=2){
            for(int x=nearest(e[j]);x<nearest(e[j+1]);x++){
                check(x>=grid.left && x<grid.left+grid.w && y>=grid.top && y<grid.top+grid.h,"Outside grid");
                if(x<layer.left||x>=layer.left+layer.w||!layer.at(x,y).a){empty++;continue;}
                grid.at(x,y)=layer.at(x,y);total++;
            }
        }
    }
    check(total>1000,"Unusable footprint");
    cout<<path.stem().string()<<" "<<total<<" pixels / "<<empty<<" outside sheet"<<endl;
}

// Lanczos-2 in two passes. Near the outer chart boundary reduce by area
// with premultiplied alpha to keep ocean and terrain free of dark fringes.
array<float,8> kernel(){
    array<float,8> c{};
    float sum=0;
    for(int i=0;i<8;i++){
        double a=acos(-1.)*(i-3.5)/2.;
        c[i]=(sin(a)/a)*(sin(a/2)/(a/2));
        sum+=c[i];
    }
    for(auto& z:c)z/=sum;
    return c;
}
Grid reduce(const Grid& g){
    Grid r(g.left/2,g.top/2,g.w/2,g.h/2);
    const auto coeff=kernel();
    struct Colors {float red,green,blue;int solid;};
    vector<Colors> work(8*r.w);
    for(int j=0;j<r.h;j++){
        for(int row=(j?6:0);row<8;row++){
            int sy=clamp(2*j+row-3,0,g.h-1);
            auto line=g.row(sy);
            auto tmp=&work[((row+2*j)%8)*r.w];
            for(int i=0;i<r.w;i++){
                Colors s={0,0,0,1};
                for(int k=0;k<8;k++){
                    Pixel p=line[clamp(2*i+k-3,0,g.w-1)];
                    if(!p.a){s.solid=0;break;}
                    s.red+=coeff[k]*p.r;
                    s.green+=coeff[k]*p.g;
                    s.blue+=coeff[k]*p.b;
                    if(p.a!=255)s.solid=0;
                }
                tmp[i]=s;
            }
        }
        for(int i=0;i<r.w;i++){
            Colors s={0,0,0,1};
            for(int k=0;k<8;k++){
                auto t=work[((k+2*j)%8)*r.w+i];
                if(!t.solid){s.solid=0;break;}
                s.red+=coeff[k]*t.red;
                s.green+=coeff[k]*t.green;
                s.blue+=coeff[k]*t.blue;
            }
            Pixel output;
            if(s.solid){
                output={clampByte(s.red),clampByte(s.green),clampByte(s.blue),255};
            }else{
                int a=0,red=0,green=0,blue=0;
                for(int k=0;k<4;++k){
                    auto p=g.row(2*j+k/2)[2*i+k%2];
                    red+=p.r*p.a;green+=p.g*p.a;blue+=p.b*p.a;
                    a+=p.a;
                }
                if(a>0)output={uint8_t(red/a),uint8_t(green/a),uint8_t(blue/a),uint8_t((a+2)/4)};
            }
            r.rgb[j*r.w+i]=output;
        }
    }
    return r;
}
void writeLevel(const Grid& g,int z,fs::path out,ostream& catalog,bool& first) {
    long total=0,count=0;
    const int xmax=(g.left+g.w-1)/SIDE, ymax=(g.top+g.h-1)/SIDE;
    for(int y=g.top/SIDE;y<=ymax;y++)for(int x=g.left/SIDE;x<=xmax;x++){
        auto l=max(g.left,SIDE*x),r=min(g.left+g.w,SIDE*(x+1));
        auto t=max(g.top,SIDE*y),b=min(g.top+g.h,SIDE*(y+1));
        vector<Pixel> tile(SIDE*SIDE);int area=0;
        for(int v=t;v<b;v++)for(int u=l;u<r;u++){
            auto p=g.row(v-g.top)[u-g.left];
            if(p.a)area++;
            tile[(v%SIDE)*SIDE+u%SIDE]=p;
        }
        if(!area)continue;
        uint8_t* data=nullptr;
        auto bytes=WebPEncodeRGBA((uint8_t*)tile.data(),SIDE,SIDE,4*SIDE,z>=6?86.f:91.f,&data);
        auto key=to_string(z)+"-"+to_string(x)+"-"+to_string(y);
        check(bytes>0 && data,"WebP encoding failed");
        int width=0,height=0;
        auto *decoded=WebPDecodeRGBA(data,bytes,&width,&height);
        check(decoded && width==SIDE && height==SIDE,"Bad encoded cell "+key);
        for(size_t i=0;i<tile.size();++i)
            if(decoded[4*i+3]!=tile[i].a) throw runtime_error("WebP coverage mismatch: "+key);
        WebPFree(decoded);
        ofstream file(out/(key+".webp"),ios::binary);
        file.write((char*)data,bytes);
        check(file.good(),"Unable to write "+key);
        WebPFree(data);
        if(!first)catalog<<",";
        catalog<<"\""<<key<<"\"";
        first=false;
        total+=bytes;count++;
    }
    cout<<"level "<<z<<": "<<count<<" cells, "<<total<<" bytes"<<endl;
}

int main(int argc,char**argv) try {
    check(argc==4 || argc==5,"Usage: atlas projected-directory cutlines.txt output-directory [facilities.txt]");
    vector<Vertex> points;
    if(argc==5) {
        ifstream controls(argv[4]);
        Vertex p;
        while(controls>>p.x>>p.y)points.push_back(p);
        check(controls.eof() && !points.empty(),"No usable facility positions");
    }
    ifstream shape(argv[2]);
    check(shape.good(),"Missing cutlines");
    fs::path out=argv[3];
    fs::create_directories(out);
    Grid g(9728,22016,11776,6656);
    set<string> done;
    string name;
    int n;
    while(shape>>name>>n){
        check(done.insert(name).second,"Duplicate entry: "+name);
        paste(g,fs::path(argv[1])/(name+".map"),shape,n);
    }
    check(done.size()==38,"Expected 37 original charts and the Lake of the Woods inset");
    ofstream catalog(out/"tiles.json");
    catalog<<"[";
    bool first=true;
    for(int z=7;z>=3;--z){
        const int factor=1<<(7-z);
        for(const Vertex& p:points){
            int x=floor(p.x/factor),y=floor(p.y/factor);
            check(x>=g.left && x<g.left+g.w && y>=g.top && y<g.top+g.h &&
                g.at(x,y).a!=0,"Empty map pixel at a facility");
        }
        writeLevel(g,z,out,catalog,first);
        if(z>3)g=reduce(g);
    }
    catalog<<"]"<<endl;
    check(catalog.good(),"Manifest write failed");
    return 0;
} catch (const exception& e) { cerr<<e.what()<<endl;return 1; }
