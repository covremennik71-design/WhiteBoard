#include "fallmuz/geometry.hpp"
#include <algorithm>
#include <cmath>
#include <iomanip>
#include <sstream>
#include <stdexcept>
namespace fallmuz {
Rect normalized(Rect r){
 if(!std::isfinite(r.x)||!std::isfinite(r.y)||!std::isfinite(r.width)||!std::isfinite(r.height))throw std::invalid_argument("coordinates must be finite");
 if(r.width<0){r.x+=r.width;r.width=-r.width;}if(r.height<0){r.y+=r.height;r.height=-r.height;}return r;
}
Bounds bounds(const Rect& input){const auto r=normalized(input);return {r.x,r.y,r.x+r.width,r.y+r.height,r.width,r.height};}
Bounds union_bounds(const std::vector<Rect>& list){
 if(list.empty())return {0,0,0,0,0,0};
 double l=0,t=0,r=0,b=0;bool first=true;
 for(const auto& item:list){auto v=bounds(item);if(first){l=v.left;t=v.top;r=v.right;b=v.bottom;first=false;}else{l=std::min(l,v.left);t=std::min(t,v.top);r=std::max(r,v.right);b=std::max(b,v.bottom);}}
 return {l,t,r,b,r-l,b-t};
}
std::string svg_rect(const Rect& input,const std::string& fill){
 auto r=normalized(input);std::ostringstream s;s<<std::fixed<<std::setprecision(2)<<"<rect x=\\""<<r.x<<"\\" y=\\""<<r.y<<"\\" width=\\""<<r.width<<"\\" height=\\""<<r.height<<"\\" fill=\\""<<fill<<"\\" />";return s.str();
}
}
