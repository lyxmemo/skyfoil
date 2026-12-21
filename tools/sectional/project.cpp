// Convert one original FAA sectional GeoTIFF into a 256-px XYZ zoom-8
// Web Mercator grid. The low-resolution sheets are intermediate data for
// the overview build, never a replacement for the aeronautical publications.
#include <algorithm>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <fstream>
#include <iomanip>
#include <iostream>
#include <map>
#include <stdexcept>
#include <string>
#include <vector>
#include <tiffio.h>

using namespace std;
const double pi = acos(-1.);
const double rad = pi / 180;
const int world = 256 * 256;
constexpr int block = 3, samples = 4;

void require(bool ok, const string& s) {
    if (!ok) throw runtime_error(s);
}
template <typename T> vector<T> tag(TIFF* f, uint32_t id) {
    uint32_t count = 0;
    T* vals = nullptr;
    require(TIFFGetField(f, id, &count, &vals) && count && vals, "Missing GeoTIFF tag " + to_string(id));
    return vector<T>(vals, vals + count);
}

// Lambert Conformal Conic (2SP). The original FAA rasters use the NAD83
// ellipsoid, meter units and a north-up affine tie point. Fail closed for
// other raster layouts so that a publisher change cannot shift the map.
struct Projection {
    double n, x0, y0, dx, dy, lon0, e, factor;
    double t(double p) const {
        double s = e * sin(p);
        return tan(pi/4 - p/2) / pow((1-s)/(1+s), e/2);
    }
    double m(double p) const {
        double s = e * sin(p);
        return cos(p) / sqrt(1-s*s);
    }
    double rho(double p) const { return factor * pow(t(p), n); }
    double angle(double lng) const { return (lng-lon0) * n; }
    pair<double,double> geo(double x, double y) const {
        double a = (x-x0) * dx, b = (y-y0) * dy;
        double lng = lon0 + atan2(a,b) / n;
        double t0 = pow(hypot(a, b)/factor,1/n), p = pi/2 - 2*atan(t0);
        for(int k=0;k<8;++k) {
            double s = e * sin(p);
            p = pi/2 - 2*atan(t0 * pow((1-s)/(1+s),e/2));
        }
        return {lng / rad, p / rad};
    }
    Projection(TIFF* f) {
        auto scales = tag<double>(f,33550);
        auto ref = tag<double>(f,33922);
        auto kd = tag<uint16_t>(f,34735);
        auto vals = tag<double>(f,34736);
        require(ref.size()==6 && scales.size()>=2 && kd.size()>=4, "Bad georeferencing");
        map<int,double> keys;
        for (size_t i=4;i+3<kd.size();i+=4) {
            if(kd[i+1]==0) keys[kd[i]]=kd[i+3];
            else if(kd[i+1]==34736) keys[kd[i]]=vals.at(kd[i+3]);
        }
        require(keys.at(1025)==1 && keys.at(2048)==4269 && keys.at(3075)==8 && keys.at(3076)==9001,
            "Expected NAD83 Lambert 2SP in meters with PixelIsArea");
        double p1=keys.at(3078)*rad, p2=keys.at(3079)*rad;
        double a=keys.at(2057), f0=1/keys.at(2059);
        e=sqrt(f0*(2-f0));
        n=log(m(p1)/m(p2))/log(t(p1)/t(p2));
        factor=a*m(p1)/(n*pow(t(p1),n));
        lon0=keys.at(3084)*rad;
        dx=scales[0]; dy=scales[1];
        x0=ref[0]+(keys.at(3086)-ref[3])/dx;
        y0=ref[1]+(ref[4]-keys.at(3087)-rho(keys.at(3085)*rad))/dy;
        require(dx>35 && dx<55 && dy>35 && dy<55 && n>0 && n<1,"Unexpected original scale");
    }
};
double worldX(double lon){return world*(180+lon)/360.;}
double worldY(double lat){return 0.5*world*(1-asinh(tan(lat*rad))/pi);}

struct RGB { uint8_t r,g,b; };
struct RGBA { uint8_t r,g,b,a; };

int main(int argc,char**argv) try {
    bool inset=argc==4 && string(argv[3])=="woods";
    require(argc==3 || inset, "Usage: project source.tif output.map [woods]");
    TIFFSetWarningHandler(nullptr);
    auto* tiff=TIFFOpen(argv[1],"r");
    require(tiff,"Cannot open TIFF");
    uint32_t w=0,h=0;
    uint16_t bits=0,photo=0,orient=0,spp=0;
    TIFFGetField(tiff,TIFFTAG_IMAGEWIDTH,&w);
    TIFFGetField(tiff,TIFFTAG_IMAGELENGTH,&h);
    TIFFGetFieldDefaulted(tiff,TIFFTAG_BITSPERSAMPLE,&bits);
    TIFFGetFieldDefaulted(tiff,TIFFTAG_PHOTOMETRIC,&photo);
    TIFFGetFieldDefaulted(tiff,TIFFTAG_ORIENTATION,&orient);
    TIFFGetFieldDefaulted(tiff,TIFFTAG_SAMPLESPERPIXEL,&spp);
    require(w>0 && h>0 && w<=50000 && h<=50000 && bits==8 && photo==PHOTOMETRIC_PALETTE &&
        orient==ORIENTATION_TOPLEFT && spp==1 && TIFFScanlineSize(tiff)==w,"Unexpected image format");
    Projection p(tiff);
    double l=world,t=world,r=0,b=0;
    for(int step=0;step<=128;step++)for(int side=0;side<4;side++){
        double x=w * (side<2 ? step/128. : (side-2));
        double y=h * (side<2 ? side : step/128.);
        auto [lon,lat]=p.geo(x,y);
        double u=worldX(lon),v=worldY(lat);
        l=min(l,u);r=max(r,u);t=min(t,v);b=max(b,v);
    }
    if (inset) {
        // Twin Cities includes the Northwest Angle in a separately drawn
        // panel. The tick marks at 95 W, 49 N and 49 deg 30 min N provide
        // its own registration. Check this grid before adding new editions.
        require(w==17920 && h==12357,"Recheck the Lake of the Woods control points");
        l=worldX(-95.46);r=worldX(-94.54);
        t=worldY(49.45);b=worldY(49.025);
    }
    int left=floor(l),top=floor(t),width=ceil(r)-left,height=ceil(b)-top;
    require(width>100 && width<6200 && height>100 && height<6000,"Unexpected chart bounds");
    uint16_t *R=nullptr,*G=nullptr,*B=nullptr;
    require(TIFFGetField(tiff,TIFFTAG_COLORMAP,&R,&G,&B),"Missing palette");
    RGB table[256];
    for(int i=0;i<256;i++)table[i]={uint8_t(R[i]>>8),uint8_t(G[i]>>8),uint8_t(B[i]>>8)};
    int iw=w/block,ih=h/block;
    vector<RGB> pixels(iw*ih);
    vector<uint8_t> lines(w*block);
    // Integrate the palette in small blocks to retain thin linework and
    // avoid aliasing at the roughly 10:1 reduction in each dimension.
    for(int y=0;y<ih;y++){
        for(int j=0;j<block;j++)
            require(TIFFReadScanline(tiff,lines.data()+j*w,y*block+j,0)==1,"Missing scanline");
        for(int x=0;x<iw;x++){
            int red=0,green=0,blue=0;
            for(int j=0;j<block;j++)for(int i=0;i<block;i++){
                auto c=table[lines[j*w+x*block+i]];
                red+=c.r;green+=c.g;blue+=c.b;
            }
            constexpr int cnt=block*block;
            pixels[y*iw+x]={uint8_t((red+cnt/2)/cnt),uint8_t((green+cnt/2)/cnt),uint8_t((blue+cnt/2)/cnt)};
        }
    }
    TIFFClose(tiff);
    vector<double> colX(width*samples),colY(width*samples),rowRho(height*samples);
    for(int x=0;x<width*samples;x++){
        double a=p.angle(((left+(x+.5)/samples)/world*360-180)*rad);
        colX[x]=sin(a)/p.dx/block;
        colY[x]=cos(a)/p.dy/block;
    }
    for(int y=0;y<height*samples;y++){
        double lat=atan(sinh(pi*(1-2*(top+(y+.5)/samples)/world)));
        rowRho[y]=p.rho(lat);
    }
    ofstream out(argv[2],ios::binary);
    require(bool(out),"Cannot create map data");
    int32_t header[4]={left,top,width,height};
    out.write((char*)header,sizeof(header));
    vector<RGBA> row(width);
    for(int y=0;y<height;y++){
        for(int x=0;x<width;x++){
            float rr=0,gg=0,bb=0;
            int count=0;
            for(int j=y*samples;j<(y+1)*samples;j++)for(int i=x*samples;i<(x+1)*samples;i++){
                double u=p.x0/block+colX[i]*rowRho[j]-.5;
                double v=p.y0/block+colY[i]*rowRho[j]-.5;
                if(inset){
                    double dlon=(left+(i+.5)/samples)*360/world-85;
                    double dlat=atan(sinh(pi*(1-2*(top+(j+.5)/samples)/world)))/rad-49;
                    u=(1149.+dlon*(1734.-35.2*dlat))/block-.5;
                    v=(10795.5-dlat*2635.-11.5*dlon*dlon)/block-.5;
                }
                if(u<0 || v<0 || u>=iw-1 || v>=ih-1)continue;
                int ix=int(u),iy=int(v);
                float ex=u-ix,ey=v-iy;
                const RGB* base=pixels.data()+iy*iw+ix;
                for(int k=0;k<2;k++){
                    const RGB* c=base+k*iw;
                    float a=(k?ey:1-ey);
                    float first=a*(1-ex),second=a*ex;
                    rr+=first*c[0].r+second*c[1].r;
                    gg+=first*c[0].g+second*c[1].g;
                    bb+=first*c[0].b+second*c[1].b;
                }
                count++;
            }
            row[x]=count?RGBA{uint8_t(rr/count+.5f),uint8_t(gg/count+.5f),uint8_t(bb/count+.5f),255}:RGBA{0,0,0,0};
        }
        out.write((char*)row.data(),width*4);
    }
    require(bool(out),"Failed to save map");
    cout<<argv[2]<<" "<<left<<" "<<top<<" "<<width<<" "<<height<<endl;
    return 0;
} catch (const exception& e) {
    cerr<<e.what()<<endl;
    return 1;
}
