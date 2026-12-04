#include "whiteboardmbc/geometry.hpp"
#include <algorithm>
#include <cmath>
#include <iomanip>
#include <sstream>
#include <stdexcept>

namespace whiteboardmbc {
namespace {
std::string escape_xml_attribute(const std::string& value) {
    std::string escaped;
    escaped.reserve(value.size());
    for (char character : value) {
        switch (character) {
            case '&': escaped += "&amp;"; break;
            case '<': escaped += "&lt;"; break;
            case '>': escaped += "&gt;"; break;
            case '"': escaped += "&quot;"; break;
            case '\'': escaped += "&apos;"; break;
            default: escaped += character; break;
        }
    }
    return escaped;
}
}

Rect normalized(Rect rect) {
    if (!std::isfinite(rect.x) || !std::isfinite(rect.y) ||
        !std::isfinite(rect.width) || !std::isfinite(rect.height)) {
        throw std::invalid_argument("rectangle coordinates must be finite");
    }
    if (rect.width < 0.0) {
        rect.x += rect.width;
        rect.width = -rect.width;
    }
    if (rect.height < 0.0) {
        rect.y += rect.height;
        rect.height = -rect.height;
    }
    return rect;
}

Bounds bounds(const Rect& source) {
    const Rect rect = normalized(source);
    return {
        rect.x, rect.y, rect.x + rect.width, rect.y + rect.height,
        rect.width, rect.height
    };
}

Bounds union_bounds(const std::vector<Rect>& rects) {
    if (rects.empty()) return {0.0, 0.0, 0.0, 0.0, 0.0, 0.0};

    double left = 0.0, top = 0.0, right = 0.0, bottom = 0.0;
    bool first = true;
    for (const Rect& source : rects) {
        const Bounds current = bounds(source);
        if (first) {
            left = current.left; top = current.top;
            right = current.right; bottom = current.bottom;
            first = false;
        } else {
            left = std::min(left, current.left);
            top = std::min(top, current.top);
            right = std::max(right, current.right);
            bottom = std::max(bottom, current.bottom);
        }
    }
    return {left, top, right, bottom, right - left, bottom - top};
}

std::string svg_rect(const Rect& source, const std::string& fill) {
    const Rect rect = normalized(source);
    std::ostringstream output;
    output << std::fixed << std::setprecision(2)
           << "<rect x=\"" << rect.x
           << "\" y=\"" << rect.y
           << "\" width=\"" << rect.width
           << "\" height=\"" << rect.height
           << "\" fill=\"" << escape_xml_attribute(fill) << "\" />";
    return output.str();
}
}
