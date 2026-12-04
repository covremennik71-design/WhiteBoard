#pragma once
#include <string>
#include <vector>
namespace whiteboardmbc {
struct Rect{double x;double y;double width;double height;};
struct Bounds{double left;double top;double right;double bottom;double width;double height;};
Rect normalized(Rect rect);
Bounds bounds(const Rect& rect);
Bounds union_bounds(const std::vector<Rect>& rects);
std::string svg_rect(const Rect& rect,const std::string& fill);
}
