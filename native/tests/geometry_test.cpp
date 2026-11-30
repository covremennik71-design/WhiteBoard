#include "fallmuz/geometry.hpp"
#include <cassert>
#include <cmath>
#include <stdexcept>
#include <string>
int main(){
 auto a=fallmuz::bounds({10,20,30,40});assert(a.left==10&&a.top==20&&a.width==30&&a.height==40);
 auto b=fallmuz::bounds({40,60,-30,-40});assert(b.left==10&&b.top==20&&b.width==30&&b.height==40);
 auto c=fallmuz::union_bounds({{0,0,10,10},{20,-5,5,20}});assert(c.left==0&&c.top==-5&&c.right==25&&c.bottom==15&&c.width==25&&c.height==20);
 auto empty=fallmuz::union_bounds({});assert(empty.width==0&&empty.height==0);
 bool rejected=false;try{(void)fallmuz::bounds({0,0,std::nan(""),1});}catch(const std::invalid_argument&){rejected=true;}assert(rejected);
 auto svg=fallmuz::svg_rect({1,2,3,4},"#e52d3d");assert(svg.find("<rect")!=std::string::npos&&svg.find("#e52d3d")!=std::string::npos);
}
