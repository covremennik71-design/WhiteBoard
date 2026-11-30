#include "fallmuz/geometry.hpp"
#include <algorithm>
#include <cmath>
#include <iomanip>
#include <sstream>
#include <stdexcept>
namespace fallmuz {
Rect normalized(Rect r) {
    if (!std::isfinite(r.x) || !std::isfinite(r.y) ||
        !std::isfinite(r.width) || !std::isfinite(r.height))
        throw std::invalid_argument("coordinates must be finite");
    if (r.width < 0) { r.x += r.width; r.width = -r.width; }
    if (r.height < 0) { r.y += r.height; r.height = -r.height; }
    return r;
}
Bounds bounds(const Rect& input) {
    const auto r = normalized(input);
    return {r.x, r.y, r.x + r.width, r.y + r.height, r.width, r.height};
}
Bounds union_bounds(const std::vector<Rect>& list) {
    if (list.empty()) return {0, 0, 0, 0, 0, 0};
    double left = 0, top = 0, right = 0, bottom = 0;
    bool first = true;
    for (const auto& item : list) {
        const auto v = bounds(item);
        if (first) { left = v.left; top = v.top; right = v.right; bottom = v.bottom; first = false; }
        else {
            left = std::min(left, v.left); top = std::min(top, v.top);
            right = std::max(right, v.right); bottom = std::max(bottom, v.bottom);
        }
    }
    return {left, top, right, bottom, right - left, bottom - top};
}
std::string svg_rect(const Rect& input, const std::string& fill) {
    const auto r = normalized(input);
    std::ostringstream s;
    s << std::fixed << std::setprecision(2)
      << "<rect x=\"" << r.x << "\" y=\"" << r.y
      << "\" width=\"" << r.width << "\" height=\"" << r.height
      << "\" fill=\"" << fill << "\" />";
    return s.str();
}
}
