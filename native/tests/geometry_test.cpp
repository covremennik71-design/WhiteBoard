#include "whiteboardmbc/geometry.hpp"

#include <cmath>
#include <iostream>
#include <limits>
#include <stdexcept>
#include <string>
#include <vector>

namespace {
int failures = 0;

void check(bool condition, const char* expression, int line) {
    if (!condition) {
        std::cerr << "FAIL line " << line << ": " << expression << "\n";
        ++failures;
    }
}
bool near(double actual, double expected) {
    return std::abs(actual - expected) < 1e-9;
}
#define CHECK(expression) check((expression), #expression, __LINE__)
}

int main() {
    const auto ordinary = whiteboardmbc::bounds({10.0, 20.0, 30.0, 40.0});
    CHECK(near(ordinary.left, 10.0));
    CHECK(near(ordinary.top, 20.0));
    CHECK(near(ordinary.right, 40.0));
    CHECK(near(ordinary.bottom, 60.0));
    CHECK(near(ordinary.width, 30.0));
    CHECK(near(ordinary.height, 40.0));

    const auto reversed = whiteboardmbc::bounds({40.0, 60.0, -30.0, -40.0});
    CHECK(near(reversed.left, 10.0));
    CHECK(near(reversed.top, 20.0));
    CHECK(near(reversed.width, 30.0));
    CHECK(near(reversed.height, 40.0));

    const auto combined = whiteboardmbc::union_bounds({
        {0.0, 0.0, 10.0, 10.0},
        {20.0, -5.0, 5.0, 20.0},
        {-3.0, 4.0, 2.0, 2.0}
    });
    CHECK(near(combined.left, -3.0));
    CHECK(near(combined.top, -5.0));
    CHECK(near(combined.right, 25.0));
    CHECK(near(combined.bottom, 15.0));
    CHECK(near(combined.width, 28.0));
    CHECK(near(combined.height, 20.0));

    const auto empty = whiteboardmbc::union_bounds({});
    CHECK(near(empty.width, 0.0));
    CHECK(near(empty.height, 0.0));

    int rejected = 0;
    for (double bad : {std::numeric_limits<double>::quiet_NaN(),
                       std::numeric_limits<double>::infinity(),
                       -std::numeric_limits<double>::infinity()}) {
        try {
            (void)whiteboardmbc::bounds({0.0, 0.0, bad, 1.0});
        } catch (const std::invalid_argument&) {
            ++rejected;
        }
    }
    CHECK(rejected == 3);

    const auto svg = whiteboardmbc::svg_rect({1.0, 2.0, -3.0, 4.0}, "#e52d3d");
    CHECK(svg.find("<rect") != std::string::npos);
    CHECK(svg.find("x=\"-2.00\"") != std::string::npos);
    CHECK(svg.find("width=\"3.00\"") != std::string::npos);
    CHECK(svg.find("#e52d3d") != std::string::npos);

    const auto escaped = whiteboardmbc::svg_rect({0.0, 0.0, 1.0, 1.0}, "\" onload=\"x&<");
    CHECK(escaped.find("fill=\"&quot; onload=&quot;x&amp;&lt;\"") != std::string::npos);
    CHECK(escaped.find("\" onload=\"") == std::string::npos);

    if (failures != 0) {
        std::cerr << failures << " geometry check(s) failed\n";
        return 1;
    }
    std::cout << "All geometry checks passed\n";
    return 0;
}
